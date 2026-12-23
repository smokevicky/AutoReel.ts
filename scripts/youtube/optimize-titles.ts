import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { google } from 'googleapis';
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import {
  ChannelConfig,
  getChannelOAuthCredentials,
  getChannelStateDir,
  resolveTargetChannels,
} from './channels-config';
import { createOAuth2Client, hasYouTubeCredentials } from './youtube-client';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function getOptimizedLogPath(channelId: string): string {
  return path.join(getChannelStateDir(channelId), 'optimized-videos.json');
}

function loadOptimizedIds(channelId: string): Set<string> {
  const logPath = getOptimizedLogPath(channelId);
  if (!fs.existsSync(logPath)) return new Set();
  try {
    return new Set(JSON.parse(fs.readFileSync(logPath, 'utf8')) as string[]);
  } catch {
    return new Set();
  }
}

function saveOptimizedIds(channelId: string, ids: Set<string>): void {
  fs.writeFileSync(getOptimizedLogPath(channelId), JSON.stringify(Array.from(ids), null, 2));
}

async function rewriteTitleWithGemini(
  channel: ChannelConfig,
  oldTitle: string,
  description: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY missing');

  const genAI = new GoogleGenerativeAI(apiKey);
  const models = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-2.5-flash-lite'];

  const prompt = `
You are a YouTube Shorts CTR expert for "${channel.channelName}" (${channel.channelHandle} — ${channel.nicheDescription}).
This Short has < 500 views after 48 hours, so we are giving it a stronger curiosity/battle/challenge title.

OLD TITLE: "${oldTitle}"
DESCRIPTION: "${description.slice(0, 400)}"

Write a NEW high-CTR Shorts title (max 68 chars, ending with #shorts) that:
- Names specific characters/themes from the description/old title
- Uses a battle ("vs"), challenge ("Only 1%..."), or extreme curiosity hook
- Is completely different from the old title.
`;

  for (const modelName of models) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: SchemaType.OBJECT,
            properties: {
              newTitle: { type: SchemaType.STRING },
            },
            required: ['newTitle'],
          },
        },
      });
      const res = await Promise.race([
        model.generateContent(prompt),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`${modelName} timeout`)), 20000)
        ),
      ]);
      const parsed = JSON.parse(res.response.text()) as { newTitle: string };
      let title = parsed.newTitle.trim();
      if (title.length > 100) title = title.slice(0, 97) + '...';
      return title;
    } catch {
      continue;
    }
  }

  // Fallback: Groq
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${groqKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b',
          messages: [
            {
              role: 'user',
              content: `${prompt}\nReply with ONLY the new title string (no quotes, max 68 chars, ending with #shorts).`,
            },
          ],
          temperature: 0.6,
          max_tokens: 100,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        let title = String(data?.choices?.[0]?.message?.content || '')
          .trim()
          .replace(/^"|"$/g, '');
        if (title) {
          if (title.length > 100) title = title.slice(0, 97) + '...';
          return title;
        }
      }
    } catch {
      // Fall through
    }
  }

  throw new Error('All AI models failed to rewrite title');
}

async function optimizeChannel(channel: ChannelConfig): Promise<void> {
  const creds = getChannelOAuthCredentials(channel);
  if (!hasYouTubeCredentials(creds)) {
    console.warn(`[Optimizer] Skipping ${channel.id}: missing ${channel.refreshTokenEnvKey}.`);
    return;
  }

  const auth = createOAuth2Client(creds);
  const youtube = google.youtube({ version: 'v3', auth });

  const ch = await youtube.channels.list({ part: ['contentDetails'], mine: true });
  const uploadsId = ch.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsId) return;

  const pl = await youtube.playlistItems.list({
    part: ['contentDetails'],
    playlistId: uploadsId,
    maxResults: 25,
  });
  const ids = (pl.data.items || [])
    .map((i) => i.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));

  if (ids.length === 0) return;

  const vids = await youtube.videos.list({
    part: ['snippet', 'status', 'statistics'],
    id: ids,
  });

  const optimizedIds = loadOptimizedIds(channel.id);
  const nowMs = Date.now();
  const MIN_AGE_MS = 48 * 60 * 60 * 1000;
  const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
  let updatedCount = 0;

  for (const v of vids.data.items || []) {
    const id = v.id;
    if (!id || optimizedIds.has(id)) continue;
    if (v.status?.privacyStatus !== 'public') continue;

    const publishedAt = v.snippet?.publishedAt;
    if (!publishedAt) continue;
    const ageMs = nowMs - new Date(publishedAt).getTime();
    if (ageMs < MIN_AGE_MS || ageMs > MAX_AGE_MS) continue;

    const views = Number(v.statistics?.viewCount || 0);
    if (views >= 500) continue;

    const oldTitle = v.snippet?.title || '';
    const description = v.snippet?.description || '';
    const categoryId = v.snippet?.categoryId || '24';

    console.log(`[Optimizer:${channel.id}] Video ${id} has ${views} views after 48h+. Rewriting title...`);
    try {
      const newTitle = await rewriteTitleWithGemini(channel, oldTitle, description);
      await youtube.videos.update({
        part: ['snippet'],
        requestBody: {
          id,
          snippet: {
            title: newTitle,
            description,
            tags: v.snippet?.tags || undefined,
            categoryId,
          },
        },
      });
      optimizedIds.add(id);
      updatedCount++;
      console.log(`[Optimizer:${channel.id}] Updated ${id}: "${oldTitle}" -> "${newTitle}"`);
      if (updatedCount >= 3) break;
    } catch (err: any) {
      console.warn(`[Optimizer:${channel.id}] Failed to update ${id}: ${err.message}`);
    }
  }

  saveOptimizedIds(channel.id, optimizedIds);
  console.log(`[Optimizer:${channel.id}] Done. Updated ${updatedCount} underperforming video(s).`);
}

async function main() {
  const channels = resolveTargetChannels(true);
  for (const ch of channels) {
    try {
      await optimizeChannel(ch);
    } catch (err: any) {
      console.error(`[Optimizer] Error on channel ${ch.id}:`, err.message || err);
    }
  }
}

main().catch((err) => {
  console.error('[Optimizer] Error:', err.message || err);
  process.exit(1);
});

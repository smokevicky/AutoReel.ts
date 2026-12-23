import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { google } from 'googleapis';
import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  ChannelConfig,
  getChannelOAuthCredentials,
  getChannelStateDir,
  resolveTargetChannels,
} from './channels-config';
import { createOAuth2Client, hasYouTubeCredentials } from './youtube-client';
import {
  computeMedian,
  loadStreakState,
  saveStreakState,
  VideoPerfSnapshot,
} from './viral-streak';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

interface AuditState {
  repliedCommentIds: string[];
  lastBriefingDateIst: string;
}

function getAuditStatePath(channelId: string): string {
  return path.join(getChannelStateDir(channelId), 'growth-audit-state.json');
}

function loadState(channelId: string): AuditState {
  const filePath = getAuditStatePath(channelId);
  if (!fs.existsSync(filePath)) {
    return { repliedCommentIds: [], lastBriefingDateIst: '' };
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as AuditState;
  } catch {
    return { repliedCommentIds: [], lastBriefingDateIst: '' };
  }
}

function saveState(channelId: string, state: AuditState): void {
  state.repliedCommentIds = state.repliedCommentIds.slice(-500);
  fs.writeFileSync(getAuditStatePath(channelId), JSON.stringify(state, null, 2));
}

async function callSmartStrategist(prompt: string): Promise<string> {
  // Primary: Gemini 3.5 Flash
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    const genAI = new GoogleGenerativeAI(geminiKey);
    for (const m of ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-2.5-flash-lite']) {
      try {
        const model = genAI.getGenerativeModel({ model: m });
        const res = await Promise.race([
          model.generateContent(prompt),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`${m} timeout`)), 45000)
          ),
        ]);
        const text = res.response.text()?.trim();
        if (text) return text;
      } catch {
        continue;
      }
    }
  }

  // Secondary: Groq (ultra-fast live models)
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    for (const groqModel of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          headers: {
            Authorization: `Bearer ${groqKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: groqModel,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.6,
            max_tokens: 700,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as any;
          const text = data?.choices?.[0]?.message?.content?.trim();
          if (text) return text;
        }
      } catch {
        continue;
      }
    }
  }

  // Tertiary: GLM-4.7-Flash
  const glmKey = process.env.GLM_API_KEY;
  if (glmKey) {
    try {
      const res = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${glmKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'glm-4.7-flash',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.6,
          max_tokens: 700,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text) return text;
      }
    } catch {
      // Fall through
    }
  }

  return 'Audit complete. Keep posting consistently and monitoring retention.';
}

async function extractThemeKeywords(title: string, description: string): Promise<string[]> {
  const raw = await callSmartStrategist(
    `Extract 4 to 6 short lowercase theme/character keywords (comma-separated ONLY, no sentences) from this viral YouTube Short so we can match similar videos in our library.\nTitle: "${title}"\nDescription: "${description.slice(0, 300)}"`
  );
  return raw
    .split(/[,\n]+/)
    .map((s) => s.replace(/[^a-z0-9 ]/gi, '').trim().toLowerCase())
    .filter((s) => s.length >= 2 && s.length <= 24)
    .slice(0, 6);
}

async function sendWhatsAppText(bodyText: string): Promise<void> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const to = (process.env.WHATSAPP_TO || '').replace(/[^0-9]/g, '');
  if (!token || !phoneNumberId || !to) return;

  await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: bodyText.slice(0, 3500) },
    }),
  }).catch((err) => console.warn(`[Auditor] WhatsApp send warning: ${err.message}`));
}

async function auditChannel(channelCfg: ChannelConfig): Promise<void> {
  console.log(`\n====================================================`);
  console.log(`🧠 GROWTH AUDITOR: ${channelCfg.channelName} (${channelCfg.channelHandle})`);
  console.log(`====================================================`);

  const creds = getChannelOAuthCredentials(channelCfg);
  if (!hasYouTubeCredentials(creds)) {
    console.warn(`[Auditor] Skipping ${channelCfg.id}: missing ${channelCfg.refreshTokenEnvKey}.`);
    return;
  }

  const auth = createOAuth2Client(creds);
  const youtube = google.youtube({ version: 'v3', auth });
  const youtubeAnalytics = google.youtubeAnalytics({ version: 'v2', auth });

  const state = loadState(channelCfg.id);
  const streakState = loadStreakState(channelCfg.id);

  // 1. Channel stats + last 25 uploads
  const chRes = await youtube.channels.list({
    part: ['snippet', 'statistics', 'contentDetails'],
    mine: true,
  });
  const channel = chRes.data.items?.[0];
  const ytChannelId = channel?.id || channelCfg.channelId;
  const subs = Number(channel?.statistics?.subscriberCount || 0);
  const totalViews = Number(channel?.statistics?.viewCount || 0);
  const uploadsId = channel?.contentDetails?.relatedPlaylists?.uploads;

  let recentVideoIds: string[] = [];
  if (uploadsId) {
    const pl = await youtube.playlistItems.list({
      part: ['contentDetails'],
      playlistId: uploadsId,
      maxResults: 25,
    });
    recentVideoIds = (pl.data.items || [])
      .map((i) => i.contentDetails?.videoId)
      .filter((id): id is string => Boolean(id));
  }

  // 2. Compute 20-Short Baseline Median & detect 3x+ Viral Hits
  const nowMs = Date.now();
  const publicVideos: {
    id: string;
    title: string;
    description: string;
    views: number;
    publishedAt: string;
    ageHours: number;
  }[] = [];

  if (recentVideoIds.length > 0) {
    const vidsRes = await youtube.videos.list({
      part: ['snippet', 'statistics', 'status'],
      id: recentVideoIds,
    });
    for (const v of vidsRes.data.items || []) {
      if (!v.id || v.status?.privacyStatus !== 'public') continue;
      const publishedAt = v.snippet?.publishedAt || new Date().toISOString();
      const ageHours = (nowMs - new Date(publishedAt).getTime()) / (1000 * 60 * 60);
      publicVideos.push({
        id: v.id,
        title: v.snippet?.title || '',
        description: v.snippet?.description || '',
        views: Number(v.statistics?.viewCount || 0),
        publishedAt,
        ageHours,
      });
    }
  }

  const matureShorts = publicVideos.filter((v) => v.ageHours >= 24);
  const baselinePool = (matureShorts.length >= 5 ? matureShorts : publicVideos).slice(0, 20);
  const medianViews20 = computeMedian(baselinePool.map((v) => v.views));
  streakState.medianViews20 = medianViews20;

  const hitThreshold = Math.max(150, medianViews20 * 3);
  const snapshots: VideoPerfSnapshot[] = publicVideos.slice(0, 20).map((v) => ({
    videoId: v.id,
    title: v.title,
    views: v.views,
    publishedAt: v.publishedAt,
    multiplier: medianViews20 > 0 ? Number((v.views / medianViews20).toFixed(2)) : 0,
  }));
  streakState.recentPerformance = snapshots;

  let nonHits = 0;
  for (const v of matureShorts) {
    if (v.views >= hitThreshold) break;
    nonHits++;
  }
  streakState.consecutiveNonHits = nonHits;

  const recentHits = publicVideos
    .filter((v) => v.ageHours <= 14 * 24 && v.views >= hitThreshold)
    .sort((a, b) => b.views - a.views);

  for (const hit of recentHits) {
    if (streakState.notifiedHitIds.includes(hit.id)) continue;

    const multiplier =
      medianViews20 > 0 ? Number((hit.views / medianViews20).toFixed(1)) : 3.0;
    const themeKeywords = await extractThemeKeywords(hit.title, hit.description);

    streakState.notifiedHitIds.push(hit.id);
    streakState.activeStreak = {
      videoId: hit.id,
      title: hit.title,
      views: hit.views,
      multiplier,
      themeKeywords,
      remainingLockedUploads: 5,
      detectedAt: new Date().toISOString(),
    };

    const alertMsg = [
      `🔥 *VIRAL HIT on ${channelCfg.channelName} (${channelCfg.channelHandle}) — ${multiplier}x Median!*`,
      `🎬 Title: ${hit.title}`,
      `👀 Views: ${hit.views} (20-Short Median: ${medianViews20})`,
      `🔗 https://youtube.com/shorts/${hit.id}`,
      `🎯 Locked next *5 uploads* to matching theme: ${themeKeywords.join(', ')}`,
    ].join('\n');

    console.log('\n' + alertMsg);
    await sendWhatsAppText(alertMsg);
    break;
  }

  saveStreakState(channelCfg.id, streakState);

  // 3. Auto-reply to up to 5 unanswered viewer comments on recent videos
  let repliesPosted = 0;
  for (const vid of recentVideoIds.slice(0, 5)) {
    if (repliesPosted >= 5) break;
    try {
      const threads = await youtube.commentThreads.list({
        part: ['snippet', 'replies'],
        videoId: vid,
        maxResults: 10,
      });

      for (const t of threads.data.items || []) {
        const top = t.snippet?.topLevelComment;
        const commentId = top?.id;
        const authorChannelId = top?.snippet?.authorChannelId?.value;
        const text = top?.snippet?.textDisplay || '';
        const replyCount = t.snippet?.totalReplyCount || 0;

        if (!commentId || authorChannelId === ytChannelId) continue;
        if (replyCount > 0 || state.repliedCommentIds.includes(commentId)) continue;

        const replyText = await callSmartStrategist(
          `Reply in 1 short, hyped Gen-Z sentence (max 120 chars, 1 emoji) as the creator of "${channelCfg.channelHandle}" to this viewer comment: "${text}". Ask a follow-up question to keep them talking.`
        );

        await youtube.comments.insert({
          part: ['snippet'],
          requestBody: {
            snippet: {
              parentId: commentId,
              textOriginal: replyText.replace(/^"|"$/g, ''),
            },
          },
        });
        state.repliedCommentIds.push(commentId);
        repliesPosted++;
        console.log(`[Auditor] Replied to comment ${commentId} on ${vid}`);
        if (repliesPosted >= 5) break;
      }
    } catch (err: any) {
      console.warn(`[Auditor] Comment scan warning on ${vid}: ${err.message}`);
    }
  }

  // 4. Pull 90-day analytics & top retention metrics
  const endDate = new Date().toISOString().slice(0, 10);
  const start90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  let views90d = 0;
  let analyticsSummary = 'No analytics rows yet.';
  try {
    const aRes = await youtubeAnalytics.reports.query({
      ids: 'channel==MINE',
      startDate: start90d,
      endDate,
      metrics: 'views,likes,comments,subscribersGained,averageViewPercentage',
      dimensions: 'video',
      sort: '-views',
      maxResults: 10,
    });
    const rows = aRes.data.rows || [];
    views90d = rows.reduce((sum, r) => sum + Number(r[1] || 0), 0);
    analyticsSummary = rows
      .slice(0, 5)
      .map(
        (r) =>
          `vid=${r[0]} views=${r[1]} likes=${r[2]} comments=${r[3]} subs=${r[4]} retention=${Number(
            r[5] || 0
          ).toFixed(1)}%`
      )
      .join(' | ');
  } catch (err: any) {
    console.warn(`[Auditor] Analytics warning: ${err.message}`);
  }

  // 5. Check pipeline health from the latest run only in yt-auto.log
  const ytLogPath = path.resolve(__dirname, '../../logs/yt-auto.log');
  let recentErrors = 'None (latest run healthy)';
  if (fs.existsSync(ytLogPath)) {
    const rawLog = fs.readFileSync(ytLogPath, 'utf8');
    const runs = rawLog.split('YOUTUBE SHORTS AGENT');
    const latestRun = runs[runs.length - 1] || '';
    const errLines = latestRun
      .split('\n')
      .filter((l) => l.includes('FAILED') || l.includes('❌'));
    if (errLines.length > 0) recentErrors = errLines.slice(-2).join(' ; ');
  }

  // 6. Daily AI Strategist Briefing (once per IST day at/after 10:00 IST, or with --brief)
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const todayIst = istNow.toISOString().slice(0, 10);
  const hourIst = istNow.getUTCHours();

  const shouldSendDailyBrief =
    process.argv.includes('--brief') ||
    (hourIst >= 10 && state.lastBriefingDateIst !== todayIst);

  const streakLabel = streakState.activeStreak
    ? `🔥 Active (${streakState.activeStreak.multiplier}x hit: "${streakState.activeStreak.title}", ${streakState.activeStreak.remainingLockedUploads} locked uploads left)`
    : `None (${nonHits} uploads since last 3x+ hit${nonHits >= 20 ? ' ⚠️ 20-SHORT PIVOT RECOMMENDED' : ''})`;

  if (shouldSendDailyBrief) {
    const strategy = await callSmartStrategist(`
You are the 24x7 AI Growth Strategist for YouTube channel "${channelCfg.channelName}" (${channelCfg.channelHandle}).
Niche: ${channelCfg.nicheDescription}.
Goal: Reach Shorts Monetization ASAP (1,000 subscribers + 10M-20M Shorts views in 90 days).

LIVE METRICS:
- Subscribers: ${subs} / 1,000 | Total Channel Views: ${totalViews}
- 20-Short Baseline Median: ${medianViews20} views (3x Hit Threshold: ${hitThreshold} views)
- Streak Status: ${streakLabel}
- 90d Top-10 Retention: ${analyticsSummary}
- Viewer Replies Posted This Run: ${repliesPosted}
- Pipeline Health Errors: ${recentErrors}

Give a sharp, actionable 4-bullet WhatsApp briefing (max 700 chars total):
1. Monetization & Baseline progress (subs + median)
2. Streak / Winning Recipe insight (what format to double down on or pivot)
3. Retention / Frame-1 hook tip
4. Health check status
`);

    const message = [
      `🧠 *${channelCfg.channelName} (${channelCfg.channelHandle}) — Daily Growth Audit*`,
      `Subs: ${subs}/1,000 | Median: ${medianViews20} views | 90d Top10: ${views90d}`,
      `Streak: ${streakLabel}`,
      `Replies Posted: ${repliesPosted}`,
      ``,
      strategy,
    ].join('\n');

    console.log('\n' + message);
    await sendWhatsAppText(message);
    state.lastBriefingDateIst = todayIst;
  } else {
    console.log(
      `[Auditor] Silent 4h check complete (${channelCfg.id}). Subs=${subs}, Median=${medianViews20}, Streak=${streakLabel}, Replies=${repliesPosted}`
    );
  }

  saveState(channelCfg.id, state);
}

async function main() {
  const channels = resolveTargetChannels(true);
  for (const ch of channels) {
    try {
      await auditChannel(ch);
    } catch (err: any) {
      console.error(`[Auditor] Error on channel ${ch.id}:`, err.message || err);
    }
  }
}

main().catch((err) => {
  console.error('[Auditor] Error:', err.message || err);
  process.exit(1);
});

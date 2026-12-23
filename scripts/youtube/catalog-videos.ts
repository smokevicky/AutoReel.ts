import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import dotenv from 'dotenv';
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import {
  ChannelConfig,
  resolveChannelVideoDir,
  resolveTargetChannels,
} from './channels-config';
import { loadVideoCatalog, upsertCatalogEntry } from './viral-streak';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
const execFileAsync = promisify(execFile);

async function extractKeyframeBase64(filePath: string): Promise<string | null> {
  const outPath = path.join(
    os.tmpdir(),
    `cat-${Date.now()}-${Math.floor(Math.random() * 100000)}.jpg`
  );
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-ss',
      '2',
      '-i',
      filePath,
      '-frames:v',
      '1',
      '-vf',
      'scale=360:-1',
      '-q:v',
      '6',
      outPath,
    ]);
    if (!fs.existsSync(outPath)) return null;
    return fs.readFileSync(outPath).toString('base64');
  } catch {
    return null;
  } finally {
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
  }
}

async function catalogChannel(channel: ChannelConfig, limit: number): Promise<void> {
  const videoDir = resolveChannelVideoDir(channel);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY missing');
  if (!fs.existsSync(videoDir)) {
    console.warn(`[Catalog:${channel.id}] Folder missing: ${videoDir}`);
    return;
  }

  const catalog = loadVideoCatalog(channel.id);
  const uncataloged = fs
    .readdirSync(videoDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.mp4') && !catalog[e.name])
    .map((e) => e.name)
    .slice(0, limit);

  if (uncataloged.length === 0) {
    console.log(`[Catalog:${channel.id}] All videos are already indexed!`);
    return;
  }

  console.log(`[Catalog:${channel.id}] Indexing ${uncataloged.length} video(s) from ${videoDir}...`);
  const genAI = new GoogleGenerativeAI(apiKey);
  const models = ['gemini-3.1-flash-lite', 'gemini-3.7-flash'];
  let indexed = 0;

  for (const fileName of uncataloged) {
    const filePath = path.join(videoDir, fileName);
    const frameB64 = await extractKeyframeBase64(filePath);
    if (!frameB64) continue;

    for (const modelName of models) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: SchemaType.OBJECT,
              properties: {
                characters: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
                themeKeywords: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
                summary: { type: SchemaType.STRING },
              },
              required: ['characters', 'themeKeywords', 'summary'],
            },
          },
        });
        const res = await Promise.race([
          model.generateContent([
            { inlineData: { mimeType: 'image/jpeg', data: frameB64 } },
            {
              text: `Identify the main subjects/characters, 4-6 lowercase theme keywords for channel "${channel.channelName}" (${channel.nicheDescription}), and a 1-sentence summary.`,
            },
          ]),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`${modelName} timeout`)), 15000)
          ),
        ]);
        const parsed = JSON.parse(res.response.text()) as {
          characters: string[];
          themeKeywords: string[];
          summary: string;
        };
        upsertCatalogEntry(channel.id, {
          fileName,
          characters: parsed.characters,
          themeKeywords: parsed.themeKeywords.map((k) => k.toLowerCase()),
          summary: parsed.summary,
          analyzedAt: new Date().toISOString(),
        });
        indexed++;
        console.log(`[Catalog:${channel.id}] + ${fileName} -> [${parsed.themeKeywords.join(', ')}]`);
        break;
      } catch {
        continue;
      }
    }
  }

  console.log(
    `[Catalog:${channel.id}] Done. Newly indexed: ${indexed} | Total cataloged: ${Object.keys(
      loadVideoCatalog(channel.id)
    ).length}`
  );
}

async function main() {
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.split('=')[1]) : 5;
  const channels = resolveTargetChannels(true);
  for (const ch of channels) {
    try {
      await catalogChannel(ch, limit);
    } catch (err: any) {
      console.error(`[Catalog] Error on channel ${ch.id}:`, err.message || err);
    }
  }
}

main().catch((err) => {
  console.error('[Catalog] Error:', err.message || err);
  process.exit(1);
});

import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import dotenv from 'dotenv';
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { markVideoAsSkipped } from './video-picker';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
const execFileAsync = promisify(execFile);

async function extractFrameBase64(filePath: string, seekSec: number): Promise<string | null> {
  const outPath = path.join(
    os.tmpdir(),
    `frame-${Date.now()}-${Math.floor(Math.random() * 100000)}.jpg`
  );
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-ss',
      String(seekSec),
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

async function classifyVideoFrames(
  genAI: GoogleGenerativeAI,
  filePath: string
): Promise<{ isCharacterNiche: boolean; reason: string }> {
  const f1 = await extractFrameBase64(filePath, 2);
  const f2 = await extractFrameBase64(filePath, 10);
  const frames = [f1, f2].filter((x): x is string => Boolean(x));

  if (frames.length === 0) {
    return { isCharacterNiche: true, reason: 'Could not extract frames; keeping by default' };
  }

  const parts: any[] = frames.map((data) => ({
    inlineData: { mimeType: 'image/jpeg', data },
  }));
  parts.push({
    text: `Classify these frames from a short video for an AI character channel (@ai_gone_wild_1995).
Return isCharacterNiche=true if it shows ANY human/superhero/anime/movie/historical/fantasy/warrior/monster character (including characters walking, posing, transforming, or AI portraits).
Return isCharacterNiche=false ONLY if it is clearly a non-character video (e.g., cars/vehicles/Toyota trivia, random non-character "Did You Know" facts, pure gadgets/landscapes).`,
  });

  const models = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];
  for (const modelName of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: SchemaType.OBJECT,
              properties: {
                isCharacterNiche: { type: SchemaType.BOOLEAN },
                reason: { type: SchemaType.STRING },
              },
              required: ['isCharacterNiche', 'reason'],
            },
          },
        });
        const res = await model.generateContent(parts);
        const parsed = JSON.parse(res.response.text()) as {
          isCharacterNiche: boolean;
          reason: string;
        };
        return parsed;
      } catch {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }

  // Never accidentally drop a video if API is temporarily busy
  return { isCharacterNiche: true, reason: 'API fallback keep' };
}

async function main() {
  const videoDir = process.env.VIDEO_DIR || '/home/ubuntu/videos/comicsverseai';
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY missing');

  const files = fs
    .readdirSync(videoDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.mp4'))
    .map((e) => path.join(videoDir, e.name));

  console.log(`[BatchFilter] Scanning ${files.length} .mp4 files in ${videoDir}...`);
  const genAI = new GoogleGenerativeAI(apiKey);

  let idx = 0;
  let kept = 0;
  let skipped = 0;
  const skippedList: string[] = [];

  async function worker() {
    while (true) {
      const current = idx++;
      if (current >= files.length) break;
      const filePath = files[current];
      const name = path.basename(filePath);
      const res = await classifyVideoFrames(genAI, filePath);
      if (res.isCharacterNiche) {
        kept++;
      } else {
        skipped++;
        markVideoAsSkipped(videoDir, filePath);
        skippedList.push(`${name} (${res.reason})`);
        console.log(`[SKIPPED] ${name} -> ${res.reason}`);
      }
      if ((current + 1) % 50 === 0 || current + 1 === files.length) {
        console.log(`[Progress] ${current + 1}/${files.length} | kept=${kept} skipped=${skipped}`);
      }
    }
  }

  await Promise.all([worker(), worker(), worker(), worker()]);

  console.log('\n====================================================');
  console.log(`✅ FILTER COMPLETE: Kept ${kept} | Moved to skipped/ ${skipped}`);
  console.log('====================================================');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

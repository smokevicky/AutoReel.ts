import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface CleanVideoResult {
  outputPath: string;
  isTempFile: boolean;
}

/**
 * Prepares a clean upload copy:
 * - Strips all source/social metadata (-map_metadata -1)
 * - Generates a fresh file hash via visually-lossless re-encode (crf 18)
 * - Copies original punchy audio untouched (-c:a copy) with zero trimming/speed-up/overlays
 * Falls back to the original file if ffmpeg fails.
 */
export async function prepareCleanVideoForUpload(
  inputPath: string
): Promise<CleanVideoResult> {
  const tempOut = path.join(
    os.tmpdir(),
    `autoreel-clean-${Date.now()}-${Math.floor(Math.random() * 1000)}.mp4`
  );

  const args: string[] = [
    '-y',
    '-i',
    inputPath,
    '-map_metadata',
    '-1',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '18',
    '-c:a',
    'copy',
    '-movflags',
    '+faststart',
    tempOut,
  ];

  try {
    console.log('[Cleaner] Stripping source metadata & generating fresh file hash (crf 18, audio copy)...');
    await execFileAsync('ffmpeg', args);
    return {
      outputPath: tempOut,
      isTempFile: true,
    };
  } catch (err: any) {
    console.warn(`[Cleaner] ffmpeg failed (${err.message}); falling back to original file.`);
    if (fs.existsSync(tempOut)) fs.unlinkSync(tempOut);
    return {
      outputPath: inputPath,
      isTempFile: false,
    };
  }
}

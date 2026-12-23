import fs from 'fs';
import path from 'path';
import type { ActiveStreak, VideoCatalogEntry } from './viral-streak';

export interface PickedVideo {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  remainingCount: number;
  pickReason: 'streak' | 'micro-niche' | 'random';
  matchedStreak?: boolean;
  matchedKeywords?: string[];
}

export const MICRO_NICHE_KEYWORDS = [
  'marvel',
  'dc',
  'dc comics',
  'avengers',
  'superhero',
  'superheroes',
  'supervillain',
  'iron man',
  'spider-man',
  'spiderman',
  'batman',
  'superman',
  'thor',
  'hulk',
  'deadpool',
  'venom',
  'wolverine',
  'joker',
  'thanos',
  'captain america',
  'black panther',
  'flash',
];

function scoreCatalogMatches(
  mp4Files: string[],
  targetKeywords: string[],
  catalog: Record<string, VideoCatalogEntry>
): { name: string; matched: string[] }[] {
  const normalizedKw = targetKeywords
    .map((k) => k.toLowerCase().trim())
    .filter(Boolean);
  if (normalizedKw.length === 0) return [];

  let bestScore = 0;
  let bestMatches: { name: string; matched: string[] }[] = [];

  for (const fileName of mp4Files) {
    const cat = catalog?.[fileName];
    if (!cat) continue;
    const haystack = [
      ...(cat.characters || []),
      ...(cat.themeKeywords || []),
      cat.summary || '',
    ]
      .join(' ')
      .toLowerCase();

    const matched = normalizedKw.filter((kw) => {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(haystack);
    });
    if (matched.length > bestScore) {
      bestScore = matched.length;
      bestMatches = [{ name: fileName, matched }];
    } else if (matched.length > 0 && matched.length === bestScore) {
      bestMatches.push({ name: fileName, matched });
    }
  }

  return bestMatches;
}

/**
 * Picks a random unposted .mp4 file from videoDir (ignoring .jpg and posted/ folder).
 */
export function pickRandomVideo(videoDir: string): PickedVideo {
  if (!fs.existsSync(videoDir)) {
    throw new Error(`Video directory does not exist: ${videoDir}`);
  }

  const entries = fs.readdirSync(videoDir, { withFileTypes: true });
  const mp4Files = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.mp4'))
    .map((entry) => entry.name);

  if (mp4Files.length === 0) {
    throw new Error(`No unposted .mp4 files found in: ${videoDir}`);
  }

  const chosenName = mp4Files[Math.floor(Math.random() * mp4Files.length)];
  const filePath = path.join(videoDir, chosenName);
  const stats = fs.statSync(filePath);

  return {
    filePath,
    fileName: chosenName,
    sizeBytes: stats.size,
    remainingCount: mp4Files.length,
    pickReason: 'random',
    matchedStreak: false,
  };
}

/**
 * Resilient multi-tier video picker (never fails as long as 1 .mp4 exists):
 * 1. Active 3x+ viral streak match in catalog
 * 2. Proven Superhero / Marvel / DC micro-niche coherence match in catalog
 * 3. Guaranteed random unposted .mp4 fallback
 */
export function pickStreakAwareVideo(
  videoDir: string,
  activeStreak: ActiveStreak | null,
  catalog: Record<string, VideoCatalogEntry>,
  microNicheKeywords: string[] = MICRO_NICHE_KEYWORDS
): PickedVideo {
  if (!fs.existsSync(videoDir)) {
    throw new Error(`Video directory does not exist: ${videoDir}`);
  }

  const entries = fs.readdirSync(videoDir, { withFileTypes: true });
  const mp4Files = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.mp4'))
    .map((entry) => entry.name);

  if (mp4Files.length === 0) {
    throw new Error(`No unposted .mp4 files found in: ${videoDir}`);
  }

  try {
    // Tier 1: Active viral hit streak match
    if (activeStreak && activeStreak.remainingLockedUploads > 0 && activeStreak.themeKeywords.length > 0) {
      const streakMatches = scoreCatalogMatches(mp4Files, activeStreak.themeKeywords, catalog);
      if (streakMatches.length > 0) {
        const chosen = streakMatches[Math.floor(Math.random() * streakMatches.length)];
        const filePath = path.join(videoDir, chosen.name);
        const stats = fs.statSync(filePath);
        return {
          filePath,
          fileName: chosen.name,
          sizeBytes: stats.size,
          remainingCount: mp4Files.length,
          pickReason: 'streak',
          matchedStreak: true,
          matchedKeywords: chosen.matched,
        };
      }
    }

    // Tier 2: Per-channel micro-niche coherence match
    if (microNicheKeywords.length > 0) {
      const microMatches = scoreCatalogMatches(mp4Files, microNicheKeywords, catalog);
      if (microMatches.length > 0) {
        const chosen = microMatches[Math.floor(Math.random() * microMatches.length)];
        const filePath = path.join(videoDir, chosen.name);
        const stats = fs.statSync(filePath);
        return {
          filePath,
          fileName: chosen.name,
          sizeBytes: stats.size,
          remainingCount: mp4Files.length,
          pickReason: 'micro-niche',
          matchedStreak: false,
          matchedKeywords: chosen.matched,
        };
      }
    }
  } catch (err: any) {
    console.warn(`[Picker] Catalog scoring warning (${err.message}); using random fallback.`);
  }

  // Tier 3: Guaranteed random fallback
  const chosenName = mp4Files[Math.floor(Math.random() * mp4Files.length)];
  const filePath = path.join(videoDir, chosenName);
  const stats = fs.statSync(filePath);
  return {
    filePath,
    fileName: chosenName,
    sizeBytes: stats.size,
    remainingCount: mp4Files.length,
    pickReason: 'random',
    matchedStreak: false,
  };
}

/**
 * Moves a posted video into <videoDir>/posted/ so it is never picked again.
 */
export function markVideoAsPosted(videoDir: string, filePath: string): string {
  const postedDir = path.join(videoDir, 'posted');
  if (!fs.existsSync(postedDir)) {
    fs.mkdirSync(postedDir, { recursive: true });
  }
  const destPath = path.join(postedDir, path.basename(filePath));
  fs.renameSync(filePath, destPath);
  return destPath;
}

/**
 * Moves an off-niche video into <videoDir>/skipped/ so it is not uploaded or deleted.
 */
export function markVideoAsSkipped(videoDir: string, filePath: string): string {
  const skippedDir = path.join(videoDir, 'skipped');
  if (!fs.existsSync(skippedDir)) {
    fs.mkdirSync(skippedDir, { recursive: true });
  }
  const destPath = path.join(skippedDir, path.basename(filePath));
  fs.renameSync(filePath, destPath);
  return destPath;
}

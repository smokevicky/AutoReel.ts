import fs from 'fs';
import path from 'path';
import { getChannelStateDir } from './channels-config';

export interface ActiveStreak {
  videoId: string;
  title: string;
  views: number;
  multiplier: number;
  themeKeywords: string[];
  remainingLockedUploads: number;
  detectedAt: string;
}

export interface VideoPerfSnapshot {
  videoId: string;
  title: string;
  views: number;
  publishedAt: string;
  multiplier: number;
}

export interface ViralStreakState {
  updatedAt: string;
  medianViews20: number;
  consecutiveNonHits: number;
  activeStreak: ActiveStreak | null;
  notifiedHitIds: string[];
  recentPerformance: VideoPerfSnapshot[];
}

export interface VideoCatalogEntry {
  fileName: string;
  characters: string[];
  themeKeywords: string[];
  summary: string;
  analyzedAt: string;
}

function getStreakPath(channelId: string): string {
  return path.join(getChannelStateDir(channelId), 'viral-streak-state.json');
}

function getCatalogPath(channelId: string): string {
  return path.join(getChannelStateDir(channelId), 'video-catalog.json');
}

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }
  return Math.round(sorted[mid]);
}

export function loadStreakState(channelId: string): ViralStreakState {
  const filePath = getStreakPath(channelId);
  if (!fs.existsSync(filePath)) {
    return {
      updatedAt: '',
      medianViews20: 0,
      consecutiveNonHits: 0,
      activeStreak: null,
      notifiedHitIds: [],
      recentPerformance: [],
    };
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as ViralStreakState;
  } catch {
    return {
      updatedAt: '',
      medianViews20: 0,
      consecutiveNonHits: 0,
      activeStreak: null,
      notifiedHitIds: [],
      recentPerformance: [],
    };
  }
}

export function saveStreakState(channelId: string, state: ViralStreakState): void {
  const filePath = getStreakPath(channelId);
  state.notifiedHitIds = state.notifiedHitIds.slice(-200);
  state.updatedAt = new Date().toISOString();
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2));
}

export function loadVideoCatalog(channelId: string): Record<string, VideoCatalogEntry> {
  const filePath = getCatalogPath(channelId);
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, VideoCatalogEntry>;
  } catch {
    return {};
  }
}

export function upsertCatalogEntry(channelId: string, entry: VideoCatalogEntry): void {
  const catalog = loadVideoCatalog(channelId);
  catalog[entry.fileName] = entry;
  fs.writeFileSync(getCatalogPath(channelId), JSON.stringify(catalog, null, 2));
}

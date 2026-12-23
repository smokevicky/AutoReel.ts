import fs from 'fs';
import path from 'path';

export interface ChannelConfig {
  id: string;
  enabled: boolean;
  channelName: string;
  channelHandle: string;
  channelId: string;
  videoDir: string;
  refreshTokenEnvKey: string;
  clientIdEnvKey?: string;
  clientSecretEnvKey?: string;
  targetAudience: string;
  nicheDescription: string;
  microNicheKeywords: string[];
  requiredHashtags: string[];
  slotsByDay: Record<string, string[]>;
}

const CHANNELS_PATH = path.resolve(__dirname, '../../channels.json');

export function loadAllChannels(): ChannelConfig[] {
  if (!fs.existsSync(CHANNELS_PATH)) {
    throw new Error(`channels.json not found at ${CHANNELS_PATH}`);
  }
  const all = JSON.parse(fs.readFileSync(CHANNELS_PATH, 'utf8')) as ChannelConfig[];
  return all.filter((c) => c.enabled);
}

/**
 * Resolves target channel(s) from CLI args:
 * - `--channel=<id>`: runs that specific enabled channel
 * - `--all`: runs all enabled channels
 * - default (no flag): returns the first enabled channel (for yt:auto/dry-run) or all (when allowMultipleDefault=true)
 */
export function resolveTargetChannels(allowMultipleDefault = false): ChannelConfig[] {
  const enabled = loadAllChannels();
  if (enabled.length === 0) {
    throw new Error('No enabled channels found in channels.json.');
  }

  const channelArg = process.argv.find((a) => a.startsWith('--channel='));
  if (channelArg) {
    const id = channelArg.split('=')[1].trim();
    const found = enabled.find((c) => c.id === id);
    if (!found) {
      throw new Error(`Channel "${id}" not found or not enabled in channels.json.`);
    }
    return [found];
  }

  if (process.argv.includes('--all') || allowMultipleDefault) {
    return enabled;
  }

  return [enabled[0]];
}

/**
 * Resolves the source video directory for a channel, falling back to VIDEO_DIR env var if local folder differs.
 */
export function resolveChannelVideoDir(channel: ChannelConfig): string {
  if (fs.existsSync(channel.videoDir)) return channel.videoDir;
  if (process.env.VIDEO_DIR && fs.existsSync(process.env.VIDEO_DIR)) {
    return process.env.VIDEO_DIR;
  }
  return channel.videoDir;
}

/**
 * Returns the per-channel state directory under logs/channels/<channelId>/
 */
export function getChannelStateDir(channelId: string): string {
  const dir = path.resolve(__dirname, '../../logs/channels', channelId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export interface ChannelOAuthCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

export function getChannelOAuthCredentials(channel: ChannelConfig): ChannelOAuthCredentials {
  const clientId = process.env[channel.clientIdEnvKey || 'GOOGLE_CLIENT_ID'] || '';
  const clientSecret = process.env[channel.clientSecretEnvKey || 'GOOGLE_CLIENT_SECRET'] || '';
  const refreshToken = process.env[channel.refreshTokenEnvKey] || '';
  return { clientId, clientSecret, refreshToken };
}

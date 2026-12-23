import fs from 'fs';
import { google } from 'googleapis';
import type { ChannelPerformanceContext } from './gemini-analyzer';
import type { ChannelOAuthCredentials } from './channels-config';

export interface YouTubeUploadOptions {
  filePath: string;
  title: string;
  description: string;
  tags: string[];
  publishAtIso?: string;
  creds?: ChannelOAuthCredentials;
}

export interface YouTubeUploadResult {
  videoId: string;
  url: string;
  privacyStatus: string;
  publishAt?: string;
}

export function hasYouTubeCredentials(creds?: ChannelOAuthCredentials): boolean {
  if (creds) {
    return Boolean(creds.clientId && creds.clientSecret && creds.refreshToken);
  }
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.YOUTUBE_REFRESH_TOKEN
  );
}

export function createOAuth2Client(creds?: ChannelOAuthCredentials) {
  const clientId = creds?.clientId || process.env.GOOGLE_CLIENT_ID;
  const clientSecret = creds?.clientSecret || process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = creds?.refreshToken || process.env.YOUTUBE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Missing YouTube OAuth credentials (clientId, clientSecret, refreshToken).'
    );
  }

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret);
  oauth2Client.setCredentials({ refresh_token: refreshToken });
  return oauth2Client;
}

/**
 * Fetches recent & top-performing video context from the public channel RSS feed
 * (and YouTube Analytics API if OAuth credentials are configured).
 */
export async function fetchChannelPerformanceContext(
  channelId: string,
  creds?: ChannelOAuthCredentials
): Promise<ChannelPerformanceContext> {
  const recentTitles: string[] = [];
  const scoredVideos: { title: string; views: number }[] = [];

  try {
    const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    const res = await fetch(rssUrl);
    if (res.ok) {
      const xml = await res.text();
      const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
      let match: RegExpExecArray | null;
      while ((match = entryRegex.exec(xml)) !== null) {
        const block = match[1];
        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
        const viewsMatch = block.match(/views="(\d+)"/);
        if (titleMatch) {
          const title = titleMatch[1].trim();
          const views = viewsMatch ? Number(viewsMatch[1]) : 0;
          recentTitles.push(title);
          scoredVideos.push({ title, views });
        }
      }
    }
  } catch (err: any) {
    console.warn(`[YouTube] RSS context fetch warning: ${err.message}`);
  }

  scoredVideos.sort((a, b) => b.views - a.views);
  const topPerformingTitles = scoredVideos
    .slice(0, 5)
    .map((v) => `${v.title} (${v.views} views)`);

  // If OAuth is configured, also pull recent YouTube Analytics views summary
  let bestHoursSummary =
    'Channel spikes occurred around 20:53-21:15 IST; afternoon slot targets 16:30 IST weekdays / 11:30 IST weekends for under-20s.';

  if (hasYouTubeCredentials(creds)) {
    try {
      const auth = createOAuth2Client(creds);
      const youtubeAnalytics = google.youtubeAnalytics({ version: 'v2', auth });
      const endDate = new Date().toISOString().slice(0, 10);
      const startDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);

      const analyticsRes = await youtubeAnalytics.reports.query({
        ids: 'channel==MINE',
        startDate,
        endDate,
        metrics: 'views,likes,averageViewDuration',
        dimensions: 'video',
        sort: '-views',
        maxResults: 5,
      });

      const rows = analyticsRes.data.rows || [];
      if (rows.length > 0) {
        bestHoursSummary += ` Analytics 90d top video views: ${rows[0][1]}.`;
      }
    } catch (err: any) {
      console.warn(`[YouTube] Analytics API fallback to RSS: ${err.message}`);
    }
  }

  return {
    topPerformingTitles:
      topPerformingTitles.length > 0
        ? topPerformingTitles
        : ['🔥 The Ultimate Hulk Character Fusion with AI | Mind-Blowing 🤯✨'],
    recentTitles: recentTitles.slice(0, 10),
    bestHoursSummary,
  };
}

/**
 * Uploads an .mp4 as a YouTube Short (scheduled via publishAt when provided).
 */
export async function uploadYouTubeShort(
  options: YouTubeUploadOptions
): Promise<YouTubeUploadResult> {
  const auth = createOAuth2Client(options.creds);
  const youtube = google.youtube({ version: 'v3', auth });

  const isScheduled = Boolean(options.publishAtIso);
  const privacyStatus = isScheduled ? 'private' : 'public';

  console.log(
    `[YouTube] Uploading Short "${options.title}" (${privacyStatus}${
      options.publishAtIso ? `, publishAt=${options.publishAtIso}` : ''
    })...`
  );

  let response: any;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      response = await youtube.videos.insert({
        part: ['snippet', 'status'],
        requestBody: {
          snippet: {
            title: options.title,
            description: options.description,
            tags: options.tags,
            categoryId: '24', // Entertainment
          },
          status: {
            privacyStatus,
            publishAt: options.publishAtIso,
            selfDeclaredMadeForKids: false,
          },
        },
        media: {
          body: fs.createReadStream(options.filePath),
        },
      });
      break;
    } catch (err: any) {
      lastErr = err;
      console.warn(`[YouTube] Upload attempt ${attempt}/3 failed: ${err.message}`);
      if (attempt < 3) await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
  if (!response) throw lastErr;

  const videoId = response.data.id;
  if (!videoId) {
    throw new Error('YouTube upload succeeded but returned no video ID.');
  }

  return {
    videoId,
    url: `https://youtube.com/shorts/${videoId}`,
    privacyStatus,
    publishAt: options.publishAtIso,
  };
}

/**
 * Posts a debate/poll comment right after upload to spark replies & background loops.
 * Fails gracefully if OAuth token lacks youtube.force-ssl scope.
 */
export async function postFirstComment(
  videoId: string,
  commentText: string,
  creds?: ChannelOAuthCredentials
): Promise<void> {
  if (!commentText.trim()) return;
  try {
    const auth = createOAuth2Client(creds);
    const youtube = google.youtube({ version: 'v3', auth });
    await youtube.commentThreads.insert({
      part: ['snippet'],
      requestBody: {
        snippet: {
          videoId,
          topLevelComment: {
            snippet: {
              textOriginal: commentText,
            },
          },
        },
      },
    });
    console.log(`[YouTube] Posted debate-bait comment on ${videoId}`);
  } catch (err: any) {
    console.warn(`[YouTube] Skipped auto-comment (${err.message})`);
  }
}

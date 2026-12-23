import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import {
  ChannelConfig,
  getChannelOAuthCredentials,
  resolveChannelVideoDir,
  resolveTargetChannels,
} from './channels-config';
import { pickStreakAwareVideo, markVideoAsPosted } from './video-picker';
import { getNextPublishSlotIso } from './schedule-helper';
import { analyzeVideoWithGemini, ChannelPerformanceContext } from './gemini-analyzer';
import { fetchLiveDailyTrends } from './trend-fetcher';
import { prepareCleanVideoForUpload } from './video-enhancer';
import {
  loadStreakState,
  saveStreakState,
  loadVideoCatalog,
  upsertCatalogEntry,
} from './viral-streak';
import {
  fetchChannelPerformanceContext,
  hasYouTubeCredentials,
  uploadYouTubeShort,
  postFirstComment,
} from './youtube-client';
import { sendUploadNotification } from './whatsapp-notifier';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

async function processChannel(channel: ChannelConfig, isDryRun: boolean): Promise<void> {
  const videoDir = resolveChannelVideoDir(channel);
  const creds = getChannelOAuthCredentials(channel);

  console.log('====================================================');
  console.log(`🎬 ${channel.channelName.toUpperCase()} (${channel.channelHandle}) ${isDryRun ? '(DRY RUN)' : ''}`);
  console.log(`📁 Source Folder: ${videoDir}`);
  console.log('====================================================\n');

  const nextSlot = getNextPublishSlotIso({ slotsByDay: channel.slotsByDay });
  console.log(`[Schedule] Next target slot: ${nextSlot.displayIst} (${nextSlot.publishAtIso})`);

  const streakState = loadStreakState(channel.id);
  const catalog = loadVideoCatalog(channel.id);

  const [channelContext, liveTrendsSummary]: [ChannelPerformanceContext, string] = await Promise.all([
    fetchChannelPerformanceContext(channel.channelId, creds).catch(() => ({
      topPerformingTitles: [] as string[],
      recentTitles: [] as string[],
      bestHoursSummary: 'Target prime audience slots.',
      liveTrendsSummary: '',
    })),
    fetchLiveDailyTrends().catch(() => ''),
  ]);

  channelContext.channelName = channel.channelName;
  channelContext.channelHandle = channel.channelHandle;
  channelContext.targetAudience = channel.targetAudience;
  channelContext.nicheDescription = channel.nicheDescription;
  channelContext.requiredHashtags = channel.requiredHashtags;
  channelContext.liveTrendsSummary = liveTrendsSummary;
  channelContext.medianViews20 = streakState.medianViews20;

  if (streakState.activeStreak && streakState.activeStreak.remainingLockedUploads > 0) {
    channelContext.activeStreakSummary = `RIDING ${streakState.activeStreak.multiplier}x HIT STREAK (${streakState.activeStreak.views} views) on "${streakState.activeStreak.title}" | Winning keywords: ${streakState.activeStreak.themeKeywords.join(', ')} | Echo this winning hook/style!`;
  }

  console.log(
    `[Context] Loaded ${channelContext.recentTitles.length} recent videos + live trends | Median20=${streakState.medianViews20 || 'N/A'}`
  );

  const picked = pickStreakAwareVideo(
    videoDir,
    streakState.activeStreak,
    catalog,
    channel.microNicheKeywords
  );
  const pickTag =
    picked.pickReason === 'streak'
      ? `🔥 STREAK MATCH (${picked.matchedKeywords?.join(', ')})`
      : picked.pickReason === 'micro-niche'
        ? `🦸 MICRO-NICHE COHERENCE (${picked.matchedKeywords?.join(', ')})`
        : '🎲 RANDOM FALLBACK';
  console.log(
    `[Picker] Selected: ${picked.fileName} (${(picked.sizeBytes / 1024 / 1024).toFixed(2)} MB) | Remaining: ${picked.remainingCount} | ${pickTag}`
  );

  let metadata;
  try {
    metadata = await analyzeVideoWithGemini(picked.filePath, channelContext);
    upsertCatalogEntry(channel.id, {
      fileName: picked.fileName,
      characters: metadata.detectedCharacters,
      themeKeywords: metadata.themeKeywords || [],
      summary: metadata.videoSummary,
      analyzedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.warn(
      `[WARN] Gemini analysis failed (${err.message}). Checking catalog + Groq fallback so upload never loses SEO.`
    );
    const cached = catalog[picked.fileName];
    let groqFallback: typeof metadata | null = null;
    const groqKey = process.env.GROQ_API_KEY;
    if (groqKey && cached) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(12000),
          headers: {
            Authorization: `Bearer ${groqKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'openai/gpt-oss-120b',
            messages: [
              {
                role: 'user',
                content: `Generate JSON ONLY with keys: title (<=68 chars ending with #shorts), description (Line 1 search keywords, Line 2 comment question, Line 3 5-7 hashtags including ${channel.requiredHashtags.join(' ')}), pinnedComment, tags (array), hashtags (array) for ${channel.channelHandle} (${channel.nicheDescription}) based on: characters=${JSON.stringify(
                  cached.characters
                )}, summary="${cached.summary}".`,
              },
            ],
            temperature: 0.6,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as any;
          const raw = String(data?.choices?.[0]?.message?.content || '').trim();
          const jsonMatch = raw.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            groqFallback = {
              isNicheMatch: true,
              nicheReason: 'Catalog + Groq fallback',
              videoSummary: cached.summary,
              detectedCharacters: cached.characters,
              themeKeywords: cached.themeKeywords,
              pinnedComment: parsed.pinnedComment || 'Which character wins? Vote below 👇',
              title: String(parsed.title || `Epic ${channel.channelName} Short! 🤯 #shorts`).slice(0, 100),
              description:
                parsed.description ||
                `${cached.summary}\nVote below 👇\n${channel.requiredHashtags.join(' ')}`,
              tags: Array.isArray(parsed.tags) ? parsed.tags : ['shorts', channel.id],
              hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : channel.requiredHashtags,
            };
          }
        }
      } catch {
        // Fall through to deterministic fallback
      }
    }

    metadata = groqFallback || {
      isNicheMatch: true,
      nicheReason: 'Fallback metadata',
      videoSummary: cached?.summary || `${channel.channelName} showcase.`,
      detectedCharacters: cached?.characters || [channel.channelName],
      themeKeywords: cached?.themeKeywords || ['shorts', channel.id],
      pinnedComment: 'Which part was your favorite? Comment below 👇',
      title: `Mind-Blowing ${channel.channelName} Creation! 🤯🔥 #shorts`.slice(0, 100),
      description: `${channel.nicheDescription}.\nWhich moment was best? Vote below 👇\n${channel.requiredHashtags.join(' ')} #shorts #viral`,
      tags: ['shorts', channel.id, ...channel.requiredHashtags.map((h) => h.replace('#', ''))],
      hashtags: channel.requiredHashtags,
    };
  }

  console.log('\n[Gemini Plan]');
  console.log(`  - Characters     : ${metadata.detectedCharacters.join(', ')}`);
  console.log(`  - Summary        : ${metadata.videoSummary}`);
  console.log(`  - Title          : ${metadata.title}`);
  console.log(`  - Pinned Comment : ${metadata.pinnedComment}`);
  console.log(`  - Hashtags       : ${metadata.hashtags.join(' ')}`);
  console.log(`  - Description    :\n${metadata.description}\n`);

  if (isDryRun) {
    console.log('[Dry Run] Skipping YouTube upload, file move, and WhatsApp notification.');
    return;
  }

  if (!hasYouTubeCredentials(creds)) {
    throw new Error(
      `Missing YouTube OAuth credentials for ${channel.id} (${channel.refreshTokenEnvKey}). Run "npm run yt:auth -- --channel=${channel.id}".`
    );
  }

  const cleaned = await prepareCleanVideoForUpload(picked.filePath);

  try {
    const uploadResult = await uploadYouTubeShort({
      filePath: cleaned.outputPath,
      title: metadata.title,
      description: metadata.description,
      tags: metadata.tags,
      creds,
    });
    console.log(`[YouTube] Uploaded PUBLIC! Video URL: ${uploadResult.url}`);

    await postFirstComment(uploadResult.videoId, metadata.pinnedComment, creds);

    const movedPath = markVideoAsPosted(videoDir, picked.filePath);
    console.log(`[Picker] Archived posted video to: ${movedPath}`);

    if (picked.matchedStreak && streakState.activeStreak) {
      streakState.activeStreak.remainingLockedUploads = Math.max(
        0,
        streakState.activeStreak.remainingLockedUploads - 1
      );
      if (streakState.activeStreak.remainingLockedUploads === 0) {
        console.log('[Streak] Completed 5-video streak ride!');
        streakState.activeStreak = null;
      }
      saveStreakState(channel.id, streakState);
    }

    const modeTag =
      picked.pickReason === 'streak'
        ? ` | 🔥 Streak (${picked.matchedKeywords?.join(', ')})`
        : picked.pickReason === 'micro-niche'
          ? ` | 🦸 Micro-Niche (${picked.matchedKeywords?.join(', ')})`
          : '';
    await sendUploadNotification({
      channelLabel: `${channel.channelName} (${channel.channelHandle})`,
      title: metadata.title,
      videoUrl: uploadResult.url,
      scheduledIst: `LIVE NOW (${nextSlot.displayIst})${modeTag}`,
      videoSummary: metadata.videoSummary,
      remainingVideos: picked.remainingCount - 1,
    });

    console.log(`\n✅ CYCLE COMPLETE FOR ${channel.channelHandle}`);
  } finally {
    if (cleaned.isTempFile && fs.existsSync(cleaned.outputPath)) {
      fs.unlinkSync(cleaned.outputPath);
    }
  }
}

async function runYouTubeShortsAgent() {
  const isDryRun = process.argv.includes('--dry-run');
  const channels = resolveTargetChannels(false);
  let failures = 0;

  for (const channel of channels) {
    try {
      await processChannel(channel, isDryRun);
    } catch (err: any) {
      failures++;
      console.error(`\n❌ CHANNEL "${channel.id}" FAILED:`, err.message || err);
    }
  }

  if (failures > 0 && failures === channels.length) {
    process.exit(1);
  }
}

if (require.main === module) {
  runYouTubeShortsAgent().catch((err) => {
    console.error('\n❌ YOUTUBE AGENT FAILED:', err.message || err);
    process.exit(1);
  });
}

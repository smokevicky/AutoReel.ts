import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { GoogleAIFileManager, FileState } from '@google/generative-ai/server';

export interface ChannelPerformanceContext {
  channelName?: string;
  channelHandle?: string;
  targetAudience?: string;
  nicheDescription?: string;
  requiredHashtags?: string[];
  topPerformingTitles: string[];
  recentTitles: string[];
  bestHoursSummary: string;
  liveTrendsSummary?: string;
  medianViews20?: number;
  activeStreakSummary?: string;
}

export interface VideoMetadataPlan {
  isNicheMatch: boolean;
  nicheReason: string;
  videoSummary: string;
  detectedCharacters: string[];
  themeKeywords: string[];
  pinnedComment: string;
  title: string;
  description: string;
  tags: string[];
  hashtags: string[];
}

/**
 * Uploads an .mp4 to the Gemini File API, watches the actual video + audio,
 * and generates SEO-optimized YouTube Shorts metadata tailored to @ai_gone_wild_1995.
 */
export async function analyzeVideoWithGemini(
  filePath: string,
  channelContext: ChannelPerformanceContext
): Promise<VideoMetadataPlan> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not defined in .env');
  }

  const fileManager = new GoogleAIFileManager(apiKey);
  const genAI = new GoogleGenerativeAI(apiKey);

  console.log(`[Gemini] Uploading video for visual/audio analysis: ${filePath}`);
  const uploadResult = await fileManager.uploadFile(filePath, {
    mimeType: 'video/mp4',
    displayName: 'AutoReel-YouTube-Short',
  });

  let file = await fileManager.getFile(uploadResult.file.name);
  let attempts = 0;
  while (file.state === FileState.PROCESSING) {
    attempts++;
    if (attempts > 30) {
      throw new Error('Gemini File API video processing timed out.');
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
    file = await fileManager.getFile(uploadResult.file.name);
  }

  if (file.state === FileState.FAILED) {
    throw new Error('Gemini File API failed to process the video.');
  }

  try {
    const configuredModel = process.env.GEMINI_MODEL;
    const modelCandidates = Array.from(
      new Set([
        'gemini-3.5-flash',
        'gemini-2.5-flash',
        'gemini-flash-latest',
        'gemini-2.5-flash-lite',
        ...(configuredModel && configuredModel !== 'gemini-2.5-flash' ? [configuredModel] : []),
      ])
    );

    const prompt = `
You are the YouTube Shorts growth strategist for the channel "${channelContext.channelName || 'AI Gone Wild'}" (${channelContext.channelHandle || '@ai_gone_wild_1995'}).
Primary audience: ${channelContext.targetAudience || 'under-20s (teens, school & college students)'} who love ${channelContext.nicheDescription || 'AI character fusions, superhero mashups, anime/Bollywood/pop-culture crossovers, and epic transformations'}.
Required hashtags to always include: ${(channelContext.requiredHashtags || ['#shorts', '#aigonewild']).join(', ')}.

WHAT WORKED BEST IN OUR CHANNEL'S PAST:
- Channel 20-Short Baseline Median: ${channelContext.medianViews20 ? `${channelContext.medianViews20} views` : 'Building baseline'}
- Active Viral Streak Mode: ${channelContext.activeStreakSummary || 'None right now — aim to trigger a 3x+ hit!'}
- Top performing titles: ${JSON.stringify(channelContext.topPerformingTitles)}
- Recent titles (DO NOT repeat these exact generic titles): ${JSON.stringify(channelContext.recentTitles)}
- Timing insight: ${channelContext.bestHoursSummary}

TODAY'S LIVE TRENDING TOPICS (use ONLY if relevant to the video):
${channelContext.liveTrendsSummary || 'None provided.'}

CRITICAL RULES FOR THIS VIDEO:
1. NICHE CHECK FIRST ("isNicheMatch"):
   - Set "isNicheMatch": true for ANY AI-generated character video: character fusions, superheroes, anime/movie/Bollywood/pop-culture/historical/fantasy characters walking, posing, transforming, fighting, or showcasing AI art. (If characters are just walking or posing, it IS on-niche -> true!)
   - Set "isNicheMatch": false ONLY for clearly off-niche videos like car facts/trivia (e.g. Toyota), random "Did You Know" non-character facts, or unrelated tech/news clips. Explain briefly in "nicheReason".
2. Watch the attached video carefully and identify the EXACT characters, transformations, or fight/fusion happening.
3. NEVER use a generic title like "The Ultimate Character Fusion with AI". Always name the specific characters or concept you actually see in the video!
4. Keep the title punchy, curiosity-driven, and under 68 characters (including #shorts) so character names never get cut off on mobile.
5. Write "pinnedComment": a short 1-line debate/poll comment to spark replies and loops (e.g. "Which fusion is #1? Vote below 👇").
6. Format "description" using this exact 3-part Search-First structure:
   - Line 1 (max 140 chars): Pure YouTube search keywords naming the exact characters, franchise, and AI style (e.g., "Naruto, Kakashi & Sakura realistic AI live action transformation and character fusion."). No generic filler like "Watch these come to life".
   - Line 2: A short comment-bait question (e.g., "Who looks best in real life? Vote below 👇").
   - Line 3: 5-7 relevant hashtags (#shorts, #aigonewild, exact characters/franchises, and AI niche tags).
7. ONLY include a hashtag from TODAY'S LIVE TRENDING TOPICS if it genuinely matches the characters/theme in this video — never force unrelated viral tags.
8. Return valid JSON matching the schema.
`;

    let rawText = '';
    let lastError: unknown;

    for (const modelName of modelCandidates) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          console.log(`[Gemini] Analyzing video with ${modelName} (attempt ${attempt})...`);
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: SchemaType.OBJECT,
                properties: {
                  isNicheMatch: {
                    type: SchemaType.BOOLEAN,
                    description: 'True only for AI character fusions, superhero/anime/movie/pop-culture/fantasy AI art or transformations. False for car trivia, random facts, or unrelated videos.',
                  },
                  nicheReason: {
                    type: SchemaType.STRING,
                    description: 'Short 1-sentence reason why this video matches or does not match the AI character niche.',
                  },
                  videoSummary: {
                    type: SchemaType.STRING,
                    description: '1-2 sentence factual summary of what happens in the video.',
                  },
                  detectedCharacters: {
                    type: SchemaType.ARRAY,
                    items: { type: SchemaType.STRING },
                    description: 'Specific superheroes, anime/movie/Bollywood characters, or themes seen in the video.',
                  },
                  themeKeywords: {
                    type: SchemaType.ARRAY,
                    items: { type: SchemaType.STRING },
                    description: '4-6 lowercase theme/franchise keywords for streak matching (e.g. ["naruto", "anime", "live action", "kakashi"]).',
                  },
                  pinnedComment: {
                    type: SchemaType.STRING,
                    description: 'Short 1-line debate/poll comment to post right after upload.',
                  },
                  title: {
                    type: SchemaType.STRING,
                    description: 'High-CTR YouTube Shorts title (max 68 chars) naming the specific characters/hook + #shorts.',
                  },
                  description: {
                    type: SchemaType.STRING,
                    description: 'Engaging 2-4 line YouTube Shorts description with a comment-bait CTA and relevant hashtags.',
                  },
                  tags: {
                    type: SchemaType.ARRAY,
                    items: { type: SchemaType.STRING },
                    description: '8-15 YouTube SEO tags (character names, AI art, shorts, superhero fusion, etc.).',
                  },
                  hashtags: {
                    type: SchemaType.ARRAY,
                    items: { type: SchemaType.STRING },
                    description: '5-8 hashtags starting with # (always include #shorts and #aigonewild).',
                  },
                },
                required: ['isNicheMatch', 'nicheReason', 'videoSummary', 'detectedCharacters', 'themeKeywords', 'pinnedComment', 'title', 'description', 'tags', 'hashtags'],
              },
            },
          });

          const result = await Promise.race([
            model.generateContent([
              {
                fileData: {
                  mimeType: uploadResult.file.mimeType,
                  fileUri: uploadResult.file.uri,
                },
              },
              { text: prompt },
            ]),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`${modelName} timed out after 45s`)), 45000)
            ),
          ]);

          rawText = result.response.text();
          if (rawText) break;
        } catch (err: any) {
          lastError = err;
          const msg = String(err?.message || '');
          console.warn(`[Gemini] ${modelName} failed (attempt ${attempt}): ${msg}`);
          if (msg.includes('429') || msg.includes('404')) break; // Fast failover on daily quota or missing model
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
      if (rawText) break;
    }

    if (!rawText) {
      throw lastError instanceof Error
        ? lastError
        : new Error('All Gemini model candidates failed to analyze the video.');
    }

    const parsed = JSON.parse(rawText) as VideoMetadataPlan;
    // Enforce YouTube 100-char title limit
    if (parsed.title.length > 100) {
      parsed.title = parsed.title.slice(0, 97) + '...';
    }
    return parsed;
  } finally {
    // Clean up remote file from Gemini storage
    await fileManager.deleteFile(uploadResult.file.name).catch(() => {});
  }
}

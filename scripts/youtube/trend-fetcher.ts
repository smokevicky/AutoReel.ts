/**
 * Fetches live daily trending topics (Google Trends IN/US + Reddit entertainment hubs)
 * with short timeouts and graceful fallback so cron jobs never hang.
 */

const GOOGLE_TRENDS_URLS = [
  'https://trends.google.com/trending/rss?geo=IN',
  'https://trends.google.com/trending/rss?geo=US',
];

const REDDIT_HUBS = ['marvelstudios', 'movies', 'entertainment', 'IndianTeenagers'];

async function fetchWithTimeout(url: string, headers: Record<string, string> = {}): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGoogleTrends(url: string): Promise<string[]> {
  const xml = await fetchWithTimeout(url);
  if (!xml) return [];
  const items: string[] = [];
  const titleRegex = /<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/g;
  let match: RegExpExecArray | null;
  while ((match = titleRegex.exec(xml)) !== null && items.length < 8) {
    const topic = match[1].trim();
    if (topic) items.push(topic);
  }
  return items;
}

async function fetchRedditHub(subreddit: string): Promise<string[]> {
  const jsonText = await fetchWithTimeout(
    `https://www.reddit.com/r/${subreddit}/top.json?t=day&limit=4`,
    { 'User-Agent': 'AutoReel:yt-trend-checker:v1.0.0' }
  );
  if (!jsonText) return [];
  try {
    const data = JSON.parse(jsonText) as any;
    const children = data?.data?.children || [];
    return children
      .map((c: any) => String(c?.data?.title || '').trim())
      .filter(Boolean)
      .slice(0, 4);
  } catch {
    return [];
  }
}

export async function fetchLiveDailyTrends(): Promise<string> {
  const [googleResults, redditResults] = await Promise.all([
    Promise.all(GOOGLE_TRENDS_URLS.map(fetchGoogleTrends)),
    Promise.all(REDDIT_HUBS.map(fetchRedditHub)),
  ]);

  const googleTopics = Array.from(new Set(googleResults.flat())).slice(0, 12);
  const redditTopics = Array.from(new Set(redditResults.flat())).slice(0, 12);

  if (googleTopics.length === 0 && redditTopics.length === 0) {
    return 'No live external trends fetched today; rely on exact characters in the video and core AI/superhero Shorts tags.';
  }

  const parts: string[] = [];
  if (googleTopics.length > 0) {
    parts.push(`Google Trends (IN/US today): ${googleTopics.join(', ')}`);
  }
  if (redditTopics.length > 0) {
    parts.push(`Pop-Culture & Entertainment Buzz: ${redditTopics.join(' | ')}`);
  }
  return parts.join('\n');
}

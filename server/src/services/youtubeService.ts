import { metrics } from './metricsService.js';
import { config } from '../config.js';

export interface YouTubeVideo {
  id: string;
  title: string;
  videoId: string;
  thumbnail: string;
  published: string;
  channelName: string;
  description: string;
}

const CHANNEL_URL = config.youtube.channelUrl;
let cachedVideos: YouTubeVideo[] = [];
let lastFetch = 0;
const CACHE_TTL = 15 * 60 * 1000; // 15 minutes

async function getChannelId(): Promise<string | null> {
  try {
    const res = await fetch(CHANNEL_URL);
    const html = await res.text();
    // Extract channel ID from meta tag or page source
    const match = html.match(/channel_id=([a-zA-Z0-9_-]+)/) ||
                  html.match(/"channelId":"([a-zA-Z0-9_-]+)"/) ||
                  html.match(/externalId":"([a-zA-Z0-9_-]+)"/);
    return match ? match[1] : null;
  } catch (err) {
    metrics.log('error', 'youtube', `Failed to fetch YouTube channel page: ${err}`);
    return null;
  }
}

function parseAtomFeed(xml: string): YouTubeVideo[] {
  const videos: YouTubeVideo[] = [];
  const entries = xml.split('<entry>').slice(1); // skip the feed header

  for (const entry of entries) {
    const get = (tag: string) => {
      const m = entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`));
      return m ? m[1].trim() : '';
    };
    const getAttr = (tag: string, attr: string) => {
      const m = entry.match(new RegExp(`<${tag}[^>]*${attr}="([^"]*)"`, 's'));
      return m ? m[1] : '';
    };

    const videoId = get('yt:videoId');
    const title = get('title');
    const published = get('published');
    const channelName = get('name');
    const description = get('media:description') || '';
    const thumbnail = getAttr('media:thumbnail', 'url') ||
                      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    if (videoId && title) {
      videos.push({
        id: `yt-${videoId}`,
        title,
        videoId,
        thumbnail,
        published,
        channelName: channelName || config.youtube.channelName || 'Unknown',
        description: description.slice(0, 300),
      });
    }
  }

  return videos;
}

export async function fetchYouTubeVideos(): Promise<YouTubeVideo[]> {
  const now = Date.now();
  if (cachedVideos.length > 0 && now - lastFetch < CACHE_TTL) {
    return cachedVideos;
  }

  if (!CHANNEL_URL) {
    return cachedVideos;
  }

  try {
    const channelId = await getChannelId();
    if (!channelId) {
      metrics.log('error', 'youtube', 'Could not determine YouTube channel ID');
      return cachedVideos;
    }

    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    metrics.log('info', 'youtube', `Fetching YouTube feed: ${feedUrl}`);
    const res = await fetch(feedUrl);
    if (!res.ok) {
      metrics.log('error', 'youtube', `YouTube RSS feed returned ${res.status}`);
      return cachedVideos;
    }

    const xml = await res.text();
    cachedVideos = parseAtomFeed(xml);
    lastFetch = now;
    metrics.log('info', 'youtube', `Fetched ${cachedVideos.length} YouTube videos`);
    return cachedVideos;
  } catch (err) {
    metrics.log('error', 'youtube', `Failed to fetch YouTube feed: ${err}`);
    return cachedVideos;
  }
}

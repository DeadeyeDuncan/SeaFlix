import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';
import { config } from '../config.js';
import { metrics } from './metricsService.js';

// Read config.openSubtitles fresh at each use rather than capturing a ref at
// module load. Settings are live-reloaded via refreshConfig() after a PATCH;
// a captured `const API = config.openSubtitles` would keep working only by the
// accident that refreshConfig mutates in place — reading fresh removes that
// fragile dependency entirely.
const USER_AGENT = 'SeaFlix v1.0';

/** Check if an OpenSubtitles API key is configured */
export function hasOpenSubtitlesKey(): boolean {
  return !!config.openSubtitles.apiKey;
}

/** Check if OpenSubtitles login credentials are configured */
export function hasOpenSubtitlesLogin(): boolean {
  return !!config.openSubtitles.username && !!config.openSubtitles.password;
}

// Rate limiter: max 1 request per second to OpenSubtitles API
let lastRequestAt = 0;
const MIN_REQUEST_GAP_MS = 1000;

function rateLimit(): Promise<void> {
  const now = Date.now();
  const wait = MIN_REQUEST_GAP_MS - (now - lastRequestAt);
  if (wait > 0) {
    return new Promise(resolve => setTimeout(resolve, wait));
  }
  return Promise.resolve();
}

interface SearchResult {
  id: string;
  fileId: number;
  language: string;
  release: string;
  downloadCount: number;
  rating: number;
  hearingImpaired: boolean;
  fps: number;
  fromTrusted: boolean;
}

let authToken: string | null = null;
let tokenExpiry = 0;

/** API request helper using native fetch (handles redirects automatically) */
async function apiRequest(
  method: 'GET' | 'POST',
  urlPath: string,
  body?: Record<string, unknown>,
  attempt = 1,
): Promise<any> {
  // Apply rate limiting to avoid hitting API limits
  await rateLimit();
  lastRequestAt = Date.now();

  // Ensure baseUrl ends with / so relative paths append correctly
  const base = config.openSubtitles.baseUrl.endsWith('/') ? config.openSubtitles.baseUrl : config.openSubtitles.baseUrl + '/';
  const url = new URL(urlPath.startsWith('/') ? urlPath.slice(1) : urlPath, base);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Api-Key': config.openSubtitles.apiKey,
    'User-Agent': USER_AGENT,
  };
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

  const res = await fetch(url.toString(), {
    method,
    headers,
    redirect: 'follow',
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const text = await res.text();
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch (e: any) {
    metrics.log('warn', 'subtitles', e?.message || 'failed to parse API response');
    throw new Error(`Invalid JSON response: ${text.slice(0, 200)}`);
  }

  if (!res.ok) {
    // Token expired mid-session — clear and retry once with fresh login
    if (res.status === 401 && authToken && attempt === 1) {
      authToken = null;
      tokenExpiry = 0;
      await login();
      return apiRequest(method, urlPath, body, 2);
    }
    // Transient server error — retry with backoff
    if (res.status >= 500 && attempt < 3) {
      await new Promise(r => setTimeout(r, 1000 * attempt));
      return apiRequest(method, urlPath, body, attempt + 1);
    }
    throw new Error(parsed.message || `API error ${res.status}`);
  }
  return parsed;
}

/** Login to get a download token */
async function login(): Promise<string> {
  if (authToken && Date.now() < tokenExpiry) return authToken;

  if (!config.openSubtitles.username || !config.openSubtitles.password) {
    throw new Error('OpenSubtitles username and password required for downloads. Set OPENSUBTITLES_USERNAME and OPENSUBTITLES_PASSWORD in .env');
  }

  const res = await apiRequest('POST', '/login', {
    username: config.openSubtitles.username,
    password: config.openSubtitles.password,
  });

  authToken = res.token;
  // Token is valid for 24 hours, refresh after 23
  tokenExpiry = Date.now() + 23 * 60 * 60 * 1000;
  return authToken!;
}

/** Search for subtitles */
export async function searchSubtitles(opts: {
  tmdbId?: number;
  query?: string;
  season?: number;
  episode?: number;
  type?: 'movie' | 'episode';
  languages?: string; // comma-separated ISO 639-1 codes, e.g. "en,es"
}): Promise<SearchResult[]> {
  if (!hasOpenSubtitlesKey()) {
    return [];
  }

  const params = new URLSearchParams();
  if (opts.tmdbId) params.set('tmdb_id', String(opts.tmdbId));
  if (opts.query) params.set('query', opts.query);
  if (opts.season != null) params.set('season_number', String(opts.season));
  if (opts.episode != null) params.set('episode_number', String(opts.episode));
  if (opts.type) params.set('type', opts.type);
  if (opts.languages) params.set('languages', opts.languages);
  params.set('order_by', 'download_count');
  params.set('order_direction', 'desc');

  const res = await apiRequest('GET', `/subtitles?${params.toString()}`);

  return (res.data || []).map((item: any) => ({
    id: item.id,
    fileId: item.attributes?.files?.[0]?.file_id,
    language: item.attributes?.language || 'unknown',
    release: item.attributes?.release || item.attributes?.files?.[0]?.file_name || 'Unknown',
    downloadCount: item.attributes?.download_count || 0,
    rating: item.attributes?.ratings || 0,
    hearingImpaired: item.attributes?.hearing_impaired || false,
    fps: item.attributes?.fps || 0,
    fromTrusted: item.attributes?.from_trusted || false,
  }));
}

/** Download a subtitle file by fileId and save it as .srt */
function downloadFile(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doGet = (targetUrl: string, redirects = 0) => {
      if (redirects > 5) return reject(new Error('Too many redirects'));
      const parsed = new URL(targetUrl);
      const requester = parsed.protocol === 'https:' ? https : http;
      requester.get(targetUrl, (res) => {
        // Follow redirects
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return doGet(res.headers.location, redirects + 1);
        }
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }).on('error', reject);
    };
    doGet(url);
  });
}

export async function downloadSubtitle(
  fileId: number,
  savePath: string,
): Promise<string> {
  if (!hasOpenSubtitlesKey()) {
    throw new Error('OpenSubtitles API key not configured');
  }
  if (!hasOpenSubtitlesLogin()) {
    throw new Error('OpenSubtitles username and password required');
  }

  await login();

  const res = await apiRequest('POST', '/download', { file_id: fileId });
  const downloadUrl = res.link;
  if (!downloadUrl) throw new Error('No download link received');

  const fileData = await downloadFile(downloadUrl);

  // Ensure directory exists
  const dir = path.dirname(savePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  fs.writeFileSync(savePath, fileData);
  return savePath;
}

/** Build a save path for a downloaded subtitle adjacent to the video file */
export function buildSubtitlePath(
  videoFilePath: string,
  language: string,
  release: string,
): string {
  const dir = path.dirname(videoFilePath);
  const base = path.basename(videoFilePath, path.extname(videoFilePath));
  // Sanitize release name for use in filename
  const sanitizedRelease = release.replace(/[<>:"/\\|?*]/g, '_').slice(0, 40);
  return path.join(dir, `${base}.${language}.${sanitizedRelease}.srt`);
}

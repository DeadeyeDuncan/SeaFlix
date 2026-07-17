import { config } from '../config.js';

/** Returns true when a real TMDB API key is configured. */
export function hasTmdbKey(): boolean {
  return !!config.tmdbApiKey && config.tmdbApiKey !== 'YOUR_KEY_HERE';
}

const RATE_LIMIT_MS = 260; // ~4 requests per second (TMDB allows 40/10s)
let lastRequestTime = 0;

async function throttledFetch(url: string, attempt = 1): Promise<any> {
  const now = Date.now();
  const wait = RATE_LIMIT_MS - (now - lastRequestTime);
  if (wait > 0) {
    await new Promise(resolve => setTimeout(resolve, wait));
  }
  lastRequestTime = Date.now();

  const response = await fetch(url);

  if (response.ok) return response.json();

  // Bad API key — no point retrying
  if (response.status === 401) {
    throw new Error(`TMDB API key is invalid or missing (401). Check TMDB_API_KEY in .env`);
  }

  // Rate limited or server error — retry with backoff
  if ((response.status === 429 || response.status >= 500) && attempt < 3) {
    const retryAfterHeader = response.headers.get('Retry-After');
    const delay = retryAfterHeader
      ? parseInt(retryAfterHeader) * 1000
      : Math.min(1000 * 2 ** attempt, 10_000); // 2s, 4s max 10s
    await new Promise(resolve => setTimeout(resolve, delay));
    return throttledFetch(url, attempt + 1);
  }

  throw new Error(`TMDB API error: ${response.status} ${response.statusText}`);
}

function buildUrl(endpoint: string, params: Record<string, string> = {}): string {
  const url = new URL(`${config.tmdbBaseUrl}${endpoint}`);
  url.searchParams.set('api_key', config.tmdbApiKey);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export async function searchMovie(query: string, year?: number): Promise<any[]> {
  if (!hasTmdbKey()) return [];
  const params: Record<string, string> = { query };
  if (year) params.year = year.toString();
  const data = await throttledFetch(buildUrl('/search/movie', params));
  return data.results || [];
}

export async function searchTv(query: string, year?: number): Promise<any[]> {
  if (!hasTmdbKey()) return [];
  const params: Record<string, string> = { query };
  if (year) params.first_air_date_year = year.toString();
  const data = await throttledFetch(buildUrl('/search/tv', params));
  return data.results || [];
}

export async function getMovieDetails(tmdbId: number): Promise<any> {
  if (!hasTmdbKey()) return null;
  return throttledFetch(buildUrl(`/movie/${tmdbId}`));
}

export async function getTvDetails(tmdbId: number): Promise<any> {
  if (!hasTmdbKey()) return null;
  return throttledFetch(buildUrl(`/tv/${tmdbId}`));
}

export async function getSeasonDetails(tmdbId: number, seasonNum: number): Promise<any> {
  if (!hasTmdbKey()) return null;
  return throttledFetch(buildUrl(`/tv/${tmdbId}/season/${seasonNum}`));
}

export interface TmdbSeason {
  season_number: number;
  name: string;
  episode_count: number;
}

export async function getTvSeasons(tmdbId: number): Promise<TmdbSeason[]> {
  if (!hasTmdbKey()) return [];
  const data = await getTvDetails(tmdbId);
  return (data?.seasons || [])
    .filter((s: any) => typeof s.season_number === 'number' && s.season_number > 0)
    .map((s: any) => ({
      season_number: s.season_number,
      name: s.name || '',
      episode_count: s.episode_count || 0,
    }));
}

export async function getMovieVideos(tmdbId: number) {
  if (!hasTmdbKey()) return [];
  const data = await throttledFetch(buildUrl(`/movie/${tmdbId}/videos`));
  return (data?.results || [])
    .filter((v: any) => v.site === 'YouTube' && v.type === 'Trailer')
    .map((v: any) => ({ key: v.key as string, name: v.name as string }));
}

export async function getTvVideos(tmdbId: number) {
  if (!hasTmdbKey()) return [];
  const data = await throttledFetch(buildUrl(`/tv/${tmdbId}/videos`));
  return (data?.results || [])
    .filter((v: any) => v.site === 'YouTube' && v.type === 'Trailer')
    .map((v: any) => ({ key: v.key as string, name: v.name as string }));
}

export async function getMovieCredits(tmdbId: number) {
  if (!hasTmdbKey()) return { cast: [], director: null };
  const data = await throttledFetch(buildUrl(`/movie/${tmdbId}/credits`));
  const cast = (data?.cast || []).slice(0, 20).map((c: any) => ({
    id: c.id, name: c.name, character: c.character, profilePath: c.profile_path || null,
  }));
  const director = (data?.crew || []).find((c: any) => c.job === 'Director');
  return { cast, director: director?.name || null };
}

export async function getMovieKeywords(tmdbId: number): Promise<string[]> {
  const data = await throttledFetch(buildUrl(`/movie/${tmdbId}/keywords`));
  return (data?.keywords || []).map((k: any) => k.name as string);
}

export async function getTvKeywords(tmdbId: number): Promise<string[]> {
  const data = await throttledFetch(buildUrl(`/tv/${tmdbId}/keywords`));
  return (data?.results || []).map((k: any) => k.name as string);
}

export async function getTvCredits(tmdbId: number) {
  if (!hasTmdbKey()) return { cast: [], director: null };
  const data = await throttledFetch(buildUrl(`/tv/${tmdbId}/credits`));
  const cast = (data?.cast || []).slice(0, 20).map((c: any) => ({
    id: c.id, name: c.name, character: c.character, profilePath: c.profile_path || null,
  }));
  return { cast, director: null };
}

function pickImages(data: any, max = 10): { posters: string[]; backdrops: string[] } {
  const top = (arr: any[]): string[] =>
    (arr || [])
      .slice()
      .sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0))
      .slice(0, max)
      .map((img) => img.file_path as string)
      .filter(Boolean);
  return { posters: top(data?.posters), backdrops: top(data?.backdrops) };
}

export async function getMovieImages(tmdbId: number): Promise<{ posters: string[]; backdrops: string[] }> {
  if (!hasTmdbKey()) return { posters: [], backdrops: [] };
  const data = await throttledFetch(buildUrl(`/movie/${tmdbId}/images`, { include_image_language: 'en,null' }));
  return pickImages(data);
}

export async function getTvImages(tmdbId: number): Promise<{ posters: string[]; backdrops: string[] }> {
  if (!hasTmdbKey()) return { posters: [], backdrops: [] };
  const data = await throttledFetch(buildUrl(`/tv/${tmdbId}/images`, { include_image_language: 'en,null' }));
  return pickImages(data);
}

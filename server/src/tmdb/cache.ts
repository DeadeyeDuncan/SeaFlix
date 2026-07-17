import fs from 'fs';
import path from 'path';
import { config } from '../config.js';
import { atomicWriteSync } from '../utils/atomicWrite.js';
import { loadVersioned, toVersionedJSON } from '../utils/versionedData.js';
import { TmdbMetadata } from '../types/library.js';

interface CacheEntry {
  tmdbId: number;
  data: TmdbMetadata;
  fetchedAt: string;
  lastAccessedAt: string;
}

interface SeasonCacheEntry {
  data: any;
  fetchedAt: string;
  lastAccessedAt: string;
}

interface CacheData {
  movies: Record<string, CacheEntry>;
  tvShows: Record<string, CacheEntry>;
  seasons: Record<string, SeasonCacheEntry>;
}

const CACHE_FILE = path.join(config.dataDir, 'tmdb-cache.json');
const CACHE_VERSION = 4;
const CACHE_EXPIRY_DAYS = 30;
const MAX_MOVIES = 3000;
const MAX_TV_SHOWS = 2000;
const MAX_SEASONS = 10000;
const CACHE_DEFAULT: CacheData = { movies: {}, tvShows: {}, seasons: {} };

let cache: CacheData = { ...CACHE_DEFAULT };

const migrations = {
  // v1 → v2: add lastAccessedAt to all entries (default to fetchedAt)
  1: (data: any): any => {
    const backfill = (section: Record<string, any>) => {
      for (const entry of Object.values(section)) {
        if (entry && !entry.lastAccessedAt) {
          entry.lastAccessedAt = entry.fetchedAt;
        }
      }
    };
    if (data?.movies) backfill(data.movies);
    if (data?.tvShows) backfill(data.tvShows);
    if (data?.seasons) backfill(data.seasons);
    return data;
  },
  // v2 → v3: clear movies/tvShows so they re-fetch with originalLanguage + keywords
  2: (data: any): any => {
    data.movies = {};
    data.tvShows = {};
    return data;
  },
  // v3 → v4: clear movies/tvShows so they re-fetch with the new images{posters,backdrops}
  3: (data: any): any => {
    data.movies = {};
    data.tvShows = {};
    return data;
  },
};

export function loadCache(): void {
  cache = loadVersioned<CacheData>({
    filePath: CACHE_FILE,
    currentVersion: CACHE_VERSION,
    defaultValue: { ...CACHE_DEFAULT },
    migrations,
  });
}

export function saveCache(): void {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    atomicWriteSync(CACHE_FILE, toVersionedJSON(cache, CACHE_VERSION));
  } catch (err) {
    console.error('Failed to save TMDB cache:', err);
  }
}

// "Expired" here means STALE — older than the refresh window. Stale entries are
// NOT deleted: getCached* returns null for them so a fresh fetch is attempted
// when TMDB is reachable, while getStale* still returns them for offline
// fallback. Age never evicts; only the LRU cap bounds the cache size.
function isExpired(fetchedAt: string): boolean {
  return Date.now() - new Date(fetchedAt).getTime() > CACHE_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
}

// Enforce the per-section size cap by evicting least-recently-accessed entries.
// Does NOT delete by age — stale entries are kept on disk so they can be served
// offline (see getStale*). Size is bounded purely by this LRU cap.
function trimSection<T extends { lastAccessedAt: string }>(
  section: Record<string, T>,
  max: number
): boolean {
  const keys = Object.keys(section);
  if (keys.length <= max) return false;

  // Over cap — evict LRU (oldest lastAccessedAt first)
  keys.sort(
    (a, b) =>
      new Date(section[a].lastAccessedAt).getTime() -
      new Date(section[b].lastAccessedAt).getTime()
  );
  for (const key of keys.slice(0, keys.length - max)) {
    delete section[key];
  }
  return true;
}

/** Evict over-cap (LRU) entries from all sections. Saves if anything changed.
 *  Does NOT delete by age — stale entries are retained for offline fallback. */
export function pruneCache(): void {
  const a = trimSection(cache.movies, MAX_MOVIES);
  const b = trimSection(cache.tvShows, MAX_TV_SHOWS);
  const c = trimSection(cache.seasons, MAX_SEASONS);
  if (a || b || c) saveCache();
}

// Prune once per day; .unref() so it doesn't keep the process alive
setInterval(pruneCache, 24 * 60 * 60 * 1000).unref();

export function getCachedMovie(key: string): CacheEntry | null {
  const entry = cache.movies[key];
  if (!entry || isExpired(entry.fetchedAt)) return null;
  entry.lastAccessedAt = new Date().toISOString();
  return entry;
}

export function setCachedMovie(key: string, tmdbId: number, data: TmdbMetadata): void {
  const now = new Date().toISOString();
  cache.movies[key] = { tmdbId, data, fetchedAt: now, lastAccessedAt: now };
  trimSection(cache.movies, MAX_MOVIES);
  saveCache();
}

export function getCachedTvShow(key: string): CacheEntry | null {
  const entry = cache.tvShows[key];
  if (!entry || isExpired(entry.fetchedAt)) return null;
  entry.lastAccessedAt = new Date().toISOString();
  return entry;
}

export function setCachedTvShow(key: string, tmdbId: number, data: TmdbMetadata): void {
  const now = new Date().toISOString();
  cache.tvShows[key] = { tmdbId, data, fetchedAt: now, lastAccessedAt: now };
  trimSection(cache.tvShows, MAX_TV_SHOWS);
  saveCache();
}

export function getCachedSeason(tmdbId: number, seasonNum: number): any | null {
  const key = `${tmdbId}-${seasonNum}`;
  const entry = cache.seasons[key];
  if (!entry || isExpired(entry.fetchedAt)) return null;
  entry.lastAccessedAt = new Date().toISOString();
  return entry.data;
}

export function setCachedSeason(tmdbId: number, seasonNum: number, data: any): void {
  const key = `${tmdbId}-${seasonNum}`;
  const now = new Date().toISOString();
  cache.seasons[key] = { data, fetchedAt: now, lastAccessedAt: now };
  trimSection(cache.seasons, MAX_SEASONS);
  saveCache();
}

// ── Stale getters: return an entry regardless of age (offline fallback) ──────
// Used by the matcher when a fresh fetch fails (e.g. no network). Returns the
// cached data even when stale; null only if the entry was never cached.

export function getStaleMovie(key: string): CacheEntry | null {
  const entry = cache.movies[key];
  if (!entry) return null;
  entry.lastAccessedAt = new Date().toISOString();
  return entry;
}

export function getStaleTvShow(key: string): CacheEntry | null {
  const entry = cache.tvShows[key];
  if (!entry) return null;
  entry.lastAccessedAt = new Date().toISOString();
  return entry;
}

export function getStaleSeason(tmdbId: number, seasonNum: number): any | null {
  const entry = cache.seasons[`${tmdbId}-${seasonNum}`];
  if (!entry) return null;
  entry.lastAccessedAt = new Date().toISOString();
  return entry.data;
}

// Load cache on import
loadCache();

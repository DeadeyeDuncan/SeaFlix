import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../config.js', () => ({ config: { dataDir: '/test-dir' } }));
vi.mock('../utils/atomicWrite.js', () => ({ atomicWriteSync: vi.fn() }));
vi.mock('../utils/versionedData.js', () => ({
  loadVersioned: vi.fn().mockReturnValue({ movies: {}, tvShows: {}, seasons: {} }),
  toVersionedJSON: vi.fn((_data: any, _version: number) => '{}'),
}));

import {
  getCachedMovie, setCachedMovie,
  getCachedTvShow, setCachedTvShow,
  getCachedSeason, setCachedSeason,
  getStaleMovie, getStaleTvShow, getStaleSeason,
  pruneCache, loadCache,
} from './cache.js';
import { atomicWriteSync } from '../utils/atomicWrite.js';
import { loadVersioned } from '../utils/versionedData.js';
import type { TmdbMetadata } from '../types/library.js';

const fakeMeta: TmdbMetadata = {
  posterPath: '/poster.jpg',
  backdropPath: null,
  overview: 'Test overview.',
  genres: ['Action'],
  rating: 8.5,
  releaseDate: '2024-01-01',
};

const THIRTY_TWO_DAYS_AGO = new Date(Date.now() - 32 * 24 * 60 * 60 * 1000).toISOString();

function emptyCache() {
  return { movies: {} as any, tvShows: {} as any, seasons: {} as any };
}

describe('tmdb cache', () => {
  beforeEach(() => {
    vi.mocked(loadVersioned).mockReturnValue(emptyCache());
    loadCache();
    vi.mocked(atomicWriteSync).mockClear();
  });

  // ── movies ────────────────────────────────────────────────────────────────────

  describe('movies', () => {
    it('returns null on miss', () => {
      expect(getCachedMovie('not-in-cache')).toBeNull();
    });

    it('returns null for expired entry (older than 30 days)', () => {
      vi.mocked(loadVersioned).mockReturnValue({
        ...emptyCache(),
        movies: { 'old': { tmdbId: 1, data: fakeMeta, fetchedAt: THIRTY_TWO_DAYS_AGO, lastAccessedAt: THIRTY_TWO_DAYS_AGO } },
      });
      loadCache();
      expect(getCachedMovie('old')).toBeNull();
    });

    it('stores and retrieves an entry', () => {
      setCachedMovie('the-matrix', 603, fakeMeta);
      const entry = getCachedMovie('the-matrix');
      expect(entry).not.toBeNull();
      expect(entry!.tmdbId).toBe(603);
      expect(entry!.data).toEqual(fakeMeta);
    });

    it('saves to disk on set', () => {
      setCachedMovie('the-matrix', 603, fakeMeta);
      expect(vi.mocked(atomicWriteSync)).toHaveBeenCalledOnce();
    });

    it('overwrites stale entry with fresh data on re-set', () => {
      const updated = { ...fakeMeta, rating: 9.9 };
      setCachedMovie('the-matrix', 603, fakeMeta);
      setCachedMovie('the-matrix', 603, updated);
      expect(getCachedMovie('the-matrix')!.data.rating).toBe(9.9);
    });

    it('updates lastAccessedAt in memory on hit without triggering a save', () => {
      setCachedMovie('the-matrix', 603, fakeMeta);
      vi.mocked(atomicWriteSync).mockClear();

      const before = Date.now();
      const entry = getCachedMovie('the-matrix');

      expect(new Date(entry!.lastAccessedAt).getTime()).toBeGreaterThanOrEqual(before);
      expect(vi.mocked(atomicWriteSync)).not.toHaveBeenCalled();
    });
  });

  // ── TV shows ──────────────────────────────────────────────────────────────────

  describe('TV shows', () => {
    it('returns null on miss', () => {
      expect(getCachedTvShow('no-show')).toBeNull();
    });

    it('returns null for expired entry', () => {
      vi.mocked(loadVersioned).mockReturnValue({
        ...emptyCache(),
        tvShows: { 'old-show': { tmdbId: 1, data: fakeMeta, fetchedAt: THIRTY_TWO_DAYS_AGO, lastAccessedAt: THIRTY_TWO_DAYS_AGO } },
      });
      loadCache();
      expect(getCachedTvShow('old-show')).toBeNull();
    });

    it('stores and retrieves a TV show entry', () => {
      setCachedTvShow('breaking-bad', 1396, fakeMeta);
      const entry = getCachedTvShow('breaking-bad');
      expect(entry).not.toBeNull();
      expect(entry!.tmdbId).toBe(1396);
    });

    it('updates lastAccessedAt in memory on hit without triggering a save', () => {
      setCachedTvShow('breaking-bad', 1396, fakeMeta);
      vi.mocked(atomicWriteSync).mockClear();

      const before = Date.now();
      const entry = getCachedTvShow('breaking-bad');

      expect(new Date(entry!.lastAccessedAt).getTime()).toBeGreaterThanOrEqual(before);
      expect(vi.mocked(atomicWriteSync)).not.toHaveBeenCalled();
    });
  });

  // ── seasons ───────────────────────────────────────────────────────────────────

  describe('seasons', () => {
    it('returns null on miss', () => {
      expect(getCachedSeason(1396, 1)).toBeNull();
    });

    it('returns null for expired entry', () => {
      vi.mocked(loadVersioned).mockReturnValue({
        ...emptyCache(),
        seasons: { '1396-1': { data: {}, fetchedAt: THIRTY_TWO_DAYS_AGO, lastAccessedAt: THIRTY_TWO_DAYS_AGO } },
      });
      loadCache();
      expect(getCachedSeason(1396, 1)).toBeNull();
    });

    it('stores and retrieves season data', () => {
      const data = { episodes: [{ episode_number: 1, name: 'Pilot' }] };
      setCachedSeason(1396, 1, data);
      expect(getCachedSeason(1396, 1)).toEqual(data);
    });

    it('uses composite tmdbId+season key — different shows with same season number are independent', () => {
      setCachedSeason(1396, 1, { episodes: [{ name: 'Breaking Bad S1' }] });
      setCachedSeason(999, 1, { episodes: [{ name: 'Other Show S1' }] });
      expect(getCachedSeason(1396, 1).episodes[0].name).toBe('Breaking Bad S1');
      expect(getCachedSeason(999, 1).episodes[0].name).toBe('Other Show S1');
    });
  });

  // ── stale getters (offline fallback) ───────────────────────────────────────────

  describe('stale getters', () => {
    it('getStaleMovie returns an entry even when it is stale/expired', () => {
      vi.mocked(loadVersioned).mockReturnValue({
        ...emptyCache(),
        movies: { 'old': { tmdbId: 42, data: fakeMeta, fetchedAt: THIRTY_TWO_DAYS_AGO, lastAccessedAt: THIRTY_TWO_DAYS_AGO } },
      });
      loadCache();

      // getCached* treats it as stale (drives an online refresh)...
      expect(getCachedMovie('old')).toBeNull();
      // ...but getStale* still serves it (offline fallback).
      const stale = getStaleMovie('old');
      expect(stale).not.toBeNull();
      expect(stale!.tmdbId).toBe(42);
      expect(stale!.data).toEqual(fakeMeta);
    });

    it('getStaleMovie returns null on a true miss', () => {
      expect(getStaleMovie('never-cached')).toBeNull();
    });

    it('getStaleTvShow returns a stale entry', () => {
      vi.mocked(loadVersioned).mockReturnValue({
        ...emptyCache(),
        tvShows: { 'old-show': { tmdbId: 7, data: fakeMeta, fetchedAt: THIRTY_TWO_DAYS_AGO, lastAccessedAt: THIRTY_TWO_DAYS_AGO } },
      });
      loadCache();
      expect(getCachedTvShow('old-show')).toBeNull();
      expect(getStaleTvShow('old-show')!.tmdbId).toBe(7);
    });

    it('getStaleSeason returns stale season data', () => {
      const data = { episodes: [{ episode_number: 1, name: 'Pilot' }] };
      vi.mocked(loadVersioned).mockReturnValue({
        ...emptyCache(),
        seasons: { '1396-1': { data, fetchedAt: THIRTY_TWO_DAYS_AGO, lastAccessedAt: THIRTY_TWO_DAYS_AGO } },
      });
      loadCache();
      expect(getCachedSeason(1396, 1)).toBeNull();
      expect(getStaleSeason(1396, 1)).toEqual(data);
    });
  });

  // ── pruneCache ────────────────────────────────────────────────────────────────

  describe('pruneCache', () => {
    it('does NOT delete stale entries by age — they survive for offline use', () => {
      const now = new Date().toISOString();
      vi.mocked(loadVersioned).mockReturnValue({
        movies: {
          'old': { tmdbId: 1, data: fakeMeta, fetchedAt: THIRTY_TWO_DAYS_AGO, lastAccessedAt: THIRTY_TWO_DAYS_AGO },
          'new': { tmdbId: 2, data: fakeMeta, fetchedAt: now, lastAccessedAt: now },
        },
        tvShows: {},
        seasons: {},
      });
      loadCache();
      vi.mocked(atomicWriteSync).mockClear();

      pruneCache();

      // The stale entry is retained (age never evicts; only the LRU cap does).
      expect(getStaleMovie('old')).not.toBeNull();
      expect(getCachedMovie('new')).not.toBeNull();
      // Nothing was over cap, so nothing changed → no save.
      expect(vi.mocked(atomicWriteSync)).not.toHaveBeenCalled();
    });

    it('does not save when nothing was pruned', () => {
      pruneCache(); // empty cache — nothing to prune
      expect(vi.mocked(atomicWriteSync)).not.toHaveBeenCalled();
    });

    it('keeps fresh entries after pruning', () => {
      const now = new Date().toISOString();
      vi.mocked(loadVersioned).mockReturnValue({
        ...emptyCache(),
        movies: {
          'fresh': { tmdbId: 2, data: fakeMeta, fetchedAt: now, lastAccessedAt: now },
        },
      });
      loadCache();

      pruneCache();

      expect(getCachedMovie('fresh')).not.toBeNull();
    });
  });
});

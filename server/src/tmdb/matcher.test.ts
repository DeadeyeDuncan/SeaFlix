import { vi, describe, it, expect } from 'vitest';

// staleMeta is referenced inside the hoisted vi.mock factory below, so it must
// be created via vi.hoisted (plain consts are in the TDZ when the factory runs).
const { staleMeta } = vi.hoisted(() => ({
  staleMeta: {
    posterPath: '/cached.jpg',
    backdropPath: null,
    overview: 'Cached overview from a previous online run.',
    genres: ['Drama'],
    rating: 8,
    releaseDate: '2020-01-01',
  },
}));

// Simulate "offline": every TMDB fetch rejects with a network-style error.
vi.mock('./client.js', () => ({
  searchMovie: vi.fn().mockRejectedValue(new Error('ENOTFOUND api.themoviedb.org')),
  searchTv: vi.fn().mockRejectedValue(new Error('ENOTFOUND api.themoviedb.org')),
  getMovieDetails: vi.fn(),
  getTvDetails: vi.fn(),
  getMovieVideos: vi.fn(),
  getMovieCredits: vi.fn(),
  getMovieKeywords: vi.fn(),
  getTvVideos: vi.fn(),
  getTvCredits: vi.fn(),
  getTvKeywords: vi.fn(),
  getSeasonDetails: vi.fn().mockRejectedValue(new Error('ENOTFOUND')),
  getMovieImages: vi.fn().mockResolvedValue({ posters: [], backdrops: [] }),
  getTvImages: vi.fn().mockResolvedValue({ posters: [], backdrops: [] }),
  getTvSeasons: vi.fn().mockResolvedValue([]),
}));

// Cache: getCached* returns null (entry is stale → would normally refetch),
// getStale* returns the retained entry (the offline fallback under test).
vi.mock('./cache.js', () => ({
  getCachedMovie: vi.fn().mockReturnValue(null),
  getCachedTvShow: vi.fn().mockReturnValue(null),
  getCachedSeason: vi.fn().mockReturnValue(null),
  getStaleMovie: vi.fn().mockReturnValue({ tmdbId: 99, data: staleMeta }),
  getStaleTvShow: vi.fn().mockReturnValue({ tmdbId: 77, data: staleMeta }),
  getStaleSeason: vi.fn().mockReturnValue(null),
  setCachedMovie: vi.fn(),
  setCachedTvShow: vi.fn(),
  setCachedSeason: vi.fn(),
}));

vi.mock('../services/metricsService.js', () => ({ metrics: { log: vi.fn() } }));

import { matchAllWithTmdb } from './matcher.js';
import * as cache from './cache.js';
import * as tmdbClient from './client.js';
import type { Movie, Episode } from '../types/library.js';

type ShowsArg = Parameters<typeof matchAllWithTmdb>[1];

describe('matcher offline stale fallback', () => {
  it('serves stale movie metadata when the TMDB fetch fails', async () => {
    const movie = { id: 'm1', title: 'Inception', year: 2010 } as unknown as Movie;
    await matchAllWithTmdb([movie], new Map());

    expect(movie.tmdbId).toBe(99);
    expect(movie.tmdbData?.overview).toBe('Cached overview from a previous online run.');
    expect(cache.getStaleMovie).toHaveBeenCalledWith('inception');
  });

  it('serves stale TV metadata when the TMDB fetch fails', async () => {
    const episode = { id: 'e1', seasonNumber: 1, episodeNumber: 1 } as unknown as Episode;
    const shows: ShowsArg = new Map([
      ['s1', { title: 'Breaking Bad', folderPath: '/x', episodes: [episode] }],
    ]);

    await matchAllWithTmdb([], shows);

    const show = shows.get('s1')!;
    expect(show.tmdbId).toBe(77);
    expect(show.tmdbData?.overview).toBe('Cached overview from a previous online run.');
    // Episodes inherit the (stale) show-level metadata, slimmed: display fields
    // survive but overview/cast/keywords/images are dropped (read only from the show).
    expect(episode.tmdbData?.genres).toEqual(['Drama']);
    expect(episode.tmdbData?.overview).toBe('');
  });

  it('leaves a movie unmatched when offline and nothing is cached', async () => {
    vi.mocked(cache.getStaleMovie).mockReturnValueOnce(null);
    const movie = { id: 'm2', title: 'Never Seen', year: 1999 } as unknown as Movie;
    await matchAllWithTmdb([movie], new Map());

    expect(movie.tmdbId).toBeUndefined();
    expect(movie.tmdbData).toBeUndefined();
  });
});

describe('episode tmdbData slimming', () => {
  it('does not copy cast/keywords/images onto episodes, but keeps display fields', async () => {
    vi.mocked(cache.getCachedTvShow).mockReturnValueOnce(null);
    vi.mocked(tmdbClient.searchTv).mockResolvedValueOnce([{ id: 555 } as any]);
    vi.mocked(tmdbClient.getTvDetails).mockResolvedValueOnce({
      poster_path: '/show-poster.jpg',
      backdrop_path: '/show-backdrop.jpg',
      overview: 'Full show overview.',
      genres: [{ name: 'Drama' }],
      vote_average: 8.5,
      first_air_date: '2015-01-01',
      original_language: 'en',
    } as any);
    vi.mocked(tmdbClient.getTvVideos).mockResolvedValueOnce([{ key: 'trailer123' }] as any);
    vi.mocked(tmdbClient.getTvCredits).mockResolvedValueOnce({
      cast: [{ id: 1, name: 'Actor One', character: 'Hero', profilePath: null }],
      director: 'Some Director',
    } as any);
    vi.mocked(tmdbClient.getTvKeywords).mockResolvedValueOnce(['keyword-one', 'keyword-two']);
    vi.mocked(tmdbClient.getTvImages).mockResolvedValueOnce({
      posters: ['/p1.jpg', '/p2.jpg'],
      backdrops: ['/b1.jpg'],
    });
    vi.mocked(tmdbClient.getSeasonDetails).mockResolvedValueOnce({
      episodes: [
        { episode_number: 1, name: 'Pilot', overview: 'Ep overview', still_path: '/still1.jpg' },
      ],
    } as any);

    const episode = { id: 'e1', seasonNumber: 1, episodeNumber: 1 } as unknown as Episode;
    const shows: ShowsArg = new Map([
      ['s1', { title: 'Some Show', folderPath: '/x', episodes: [episode] }],
    ]);

    await matchAllWithTmdb([], shows);

    const show = shows.get('s1')!;
    // Show-level metadata keeps the full payload (cast/keywords/images).
    expect(show.tmdbData?.cast).toHaveLength(1);
    expect(show.tmdbData?.keywords).toEqual(['keyword-one', 'keyword-two']);
    expect(show.tmdbData?.images?.posters).toContain('/p1.jpg');

    // Episode metadata must NOT carry cast/keywords/images (the ~1.4MB bloat).
    expect(episode.tmdbData?.cast).toBeUndefined();
    expect(episode.tmdbData?.keywords).toBeUndefined();
    expect(episode.tmdbData?.images).toBeUndefined();

    // But display + episode-specific fields must survive.
    expect(episode.tmdbData?.episodeName).toBe('Pilot');
    expect(episode.tmdbData?.episodeOverview).toBe('Ep overview');
    expect(episode.tmdbData?.stillPath).toBe('/still1.jpg');
    expect(episode.tmdbData?.posterPath).toBe('/show-poster.jpg');
    expect(episode.tmdbData?.genres).toEqual(['Drama']);
  });

  it('slims the show-level fallback tmdbData assigned when no season data matches', async () => {
    vi.mocked(cache.getCachedTvShow).mockReturnValueOnce(null);
    vi.mocked(tmdbClient.searchTv).mockResolvedValueOnce([{ id: 556 } as any]);
    vi.mocked(tmdbClient.getTvDetails).mockResolvedValueOnce({
      poster_path: '/show-poster2.jpg',
      backdrop_path: '/show-backdrop2.jpg',
      overview: 'Full show overview 2.',
      genres: [{ name: 'Comedy' }],
      vote_average: 7,
      first_air_date: '2018-01-01',
      original_language: 'en',
    } as any);
    vi.mocked(tmdbClient.getTvVideos).mockResolvedValueOnce([]);
    vi.mocked(tmdbClient.getTvCredits).mockResolvedValueOnce({
      cast: [{ id: 2, name: 'Actor Two', character: 'Sidekick', profilePath: null }],
      director: undefined,
    } as any);
    vi.mocked(tmdbClient.getTvKeywords).mockResolvedValueOnce(['kw']);
    vi.mocked(tmdbClient.getTvImages).mockResolvedValueOnce({ posters: [], backdrops: [] });
    // No season data at all -> episodes fall back to the show-level slim projection.
    vi.mocked(tmdbClient.getSeasonDetails).mockRejectedValueOnce(new Error('no season'));
    vi.mocked(cache.getStaleSeason).mockReturnValueOnce(null);

    const episode = { id: 'e2', seasonNumber: 1, episodeNumber: 1 } as unknown as Episode;
    const shows: ShowsArg = new Map([
      ['s2', { title: 'Another Show', folderPath: '/y', episodes: [episode] }],
    ]);

    await matchAllWithTmdb([], shows);

    expect(episode.tmdbData?.cast).toBeUndefined();
    expect(episode.tmdbData?.keywords).toBeUndefined();
    expect(episode.tmdbData?.images).toBeUndefined();
    expect(episode.tmdbData?.posterPath).toBe('/show-poster2.jpg');
    expect(episode.tmdbData?.genres).toEqual(['Comedy']);
  });
});

import { buildImages, resolveUnresolvedSeasons } from './matcher.js';

describe('resolveUnresolvedSeasons (heuristic + fallback, Ollama off)', () => {
  it('assigns real season numbers to -1 episodes by arc folder', async () => {
    const seasons = [
      { season_number: 1, name: 'Haikyu!!', episode_count: 25 },
      { season_number: 2, name: 'Haikyu!! 2nd Season', episode_count: 25 },
      { season_number: 4, name: 'To the Top', episode_count: 25 },
    ];
    const episodes = [
      { seasonNumber: -1, seasonFolder: '[Anime Time] Haikyu!! 2nd Season', episodeNumber: 1 },
      { seasonNumber: -1, seasonFolder: '[Anime Time] Haikyuu!! To The Top', episodeNumber: 1 },
    ] as any[];

    await resolveUnresolvedSeasons(episodes, seasons, 'Haikyuu!!', undefined, /*useOllama*/ false);

    const bySeason = episodes.map((e) => e.seasonNumber).sort();
    expect(bySeason).toEqual([2, 4]);
    expect(episodes.every((e) => e.seasonNumber !== -1)).toBe(true);
  });
});

describe('buildImages', () => {
  it('puts the primary first and dedupes it out of the fetched list', () => {
    const result = buildImages(
      { posterPath: '/primary-p.jpg', backdropPath: '/primary-b.jpg' },
      { posters: ['/x.jpg', '/primary-p.jpg', '/y.jpg'], backdrops: ['/primary-b.jpg', '/z.jpg'] },
    );
    expect(result.posters).toEqual(['/primary-p.jpg', '/x.jpg', '/y.jpg']);
    expect(result.backdrops).toEqual(['/primary-b.jpg', '/z.jpg']);
  });

  it('handles a null primary (no dedupe, keeps fetched order)', () => {
    const result = buildImages(
      { posterPath: null, backdropPath: null },
      { posters: ['/a.jpg'], backdrops: [] },
    );
    expect(result.posters).toEqual(['/a.jpg']);
    expect(result.backdrops).toEqual([]);
  });
});

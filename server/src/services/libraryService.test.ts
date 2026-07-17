import { describe, it, expect, beforeEach } from 'vitest';
import { libraryService } from './libraryService.js';
import type { Movie, Episode } from '../types/library.js';

function makeMovie(overrides: Partial<Movie> = {}): Movie {
  return {
    id: 'movie-1',
    type: 'movie',
    title: 'Test Movie',
    year: 2020,
    filePath: '/movies/test.mp4',
    fileName: 'test.mp4',
    fileExtension: '.mp4',
    fileSizeMB: 1.0,
    canPlayInBrowser: true,
    subtitles: [],
    ...overrides,
  };
}

function makeEpisode(overrides: Partial<Episode> = {}): Episode {
  return {
    id: 'ep-1',
    type: 'tvshow',
    showId: 'show-1',
    title: 'Pilot',
    seasonNumber: 1,
    episodeNumber: 1,
    filePath: '/shows/s01e01.mp4',
    fileName: 's01e01.mp4',
    fileExtension: '.mp4',
    fileSizeMB: 0.5,
    canPlayInBrowser: true,
    subtitles: [],
    ...overrides,
  };
}

describe('libraryService', () => {
  beforeEach(() => {
    libraryService.setMovies([]);
    libraryService.setShows(new Map());
  });

  // ── Movies ──────────────────────────────────────────────────────────────────

  describe('setMovies / getMovies', () => {
    it('starts empty', () => {
      expect(libraryService.getMovies()).toHaveLength(0);
    });

    it('stores and retrieves movies', () => {
      libraryService.setMovies([makeMovie({ title: 'Dune' })]);
      expect(libraryService.getMovies()[0].title).toBe('Dune');
    });

    it('replaces the previous list on re-set', () => {
      libraryService.setMovies([makeMovie({ id: 'a' }), makeMovie({ id: 'b' })]);
      libraryService.setMovies([makeMovie({ id: 'c' })]);
      expect(libraryService.getMovies()).toHaveLength(1);
    });

    it('returns a shallow copy so external mutations do not affect internal state', () => {
      libraryService.setMovies([makeMovie()]);
      const copy = libraryService.getMovies();
      copy.push(makeMovie({ id: 'intruder' }));
      expect(libraryService.getMovies()).toHaveLength(1);
    });
  });

  // ── Shows ────────────────────────────────────────────────────────────────────

  describe('setShows / getTvShows', () => {
    it('groups episodes into seasons', () => {
      libraryService.setShows(new Map([
        ['show-1', {
          title: 'Test Show', folderPath: '/shows/test',
          episodes: [
            makeEpisode({ id: 'e1', seasonNumber: 1, episodeNumber: 1 }),
            makeEpisode({ id: 'e2', seasonNumber: 1, episodeNumber: 2 }),
            makeEpisode({ id: 'e3', seasonNumber: 2, episodeNumber: 1 }),
          ],
        }],
      ]));
      const shows = libraryService.getTvShows();
      expect(shows[0].seasons).toHaveLength(2);
      expect(shows[0].seasons[0].episodes).toHaveLength(2);
      expect(shows[0].seasons[1].episodes).toHaveLength(1);
    });

    it('sorts episodes within each season by episode number', () => {
      libraryService.setShows(new Map([
        ['show-1', {
          title: 'Show', folderPath: '/s',
          episodes: [
            makeEpisode({ id: 'e3', seasonNumber: 1, episodeNumber: 3 }),
            makeEpisode({ id: 'e1', seasonNumber: 1, episodeNumber: 1 }),
            makeEpisode({ id: 'e2', seasonNumber: 1, episodeNumber: 2 }),
          ],
        }],
      ]));
      const eps = libraryService.getTvShows()[0].seasons[0].episodes;
      expect(eps.map(e => e.episodeNumber)).toEqual([1, 2, 3]);
    });

    it('sorts seasons by season number', () => {
      libraryService.setShows(new Map([
        ['show-1', {
          title: 'Show', folderPath: '/s',
          episodes: [
            makeEpisode({ id: 's2e1', seasonNumber: 2, episodeNumber: 1 }),
            makeEpisode({ id: 's1e1', seasonNumber: 1, episodeNumber: 1 }),
          ],
        }],
      ]));
      const seasons = libraryService.getTvShows()[0].seasons;
      expect(seasons[0].seasonNumber).toBe(1);
      expect(seasons[1].seasonNumber).toBe(2);
    });

    it('sources show tmdbData from the show-level metadata, not the slim episode metadata', () => {
      libraryService.setShows(new Map([
        ['show-1', {
          title: 'Show', folderPath: '/s',
          tmdbData: {
            posterPath: '/show-poster.jpg',
            backdropPath: '/show-backdrop.jpg',
            overview: 'X',
            genres: ['Anime'],
            rating: 9,
            releaseDate: '2020-01-01',
          },
          episodes: [
            makeEpisode({
              id: 'e1',
              // Slim episode tmdbData: no overview (matches what matcher.ts now produces).
              tmdbData: {
                posterPath: '/show-poster.jpg',
                backdropPath: '/show-backdrop.jpg',
                overview: '',
                genres: ['Anime'],
                rating: 9,
                releaseDate: '2020-01-01',
                episodeName: 'Pilot',
              },
            }),
          ],
        }],
      ]));
      const show = libraryService.getTvShows()[0];
      expect(show.tmdbData?.overview).toBe('X');
      expect(show.tmdbData?.genres).toContain('Anime');
    });

    it('sorts shows alphabetically', () => {
      libraryService.setShows(new Map([
        ['z', { title: 'Zorro', folderPath: '/z', episodes: [makeEpisode({ id: 'z1', showId: 'z' })] }],
        ['a', { title: 'Archer', folderPath: '/a', episodes: [makeEpisode({ id: 'a1', showId: 'a' })] }],
      ]));
      const shows = libraryService.getTvShows();
      expect(shows[0].title).toBe('Archer');
      expect(shows[1].title).toBe('Zorro');
    });
  });

  // ── Index / getById ──────────────────────────────────────────────────────────

  describe('getById', () => {
    it('finds a movie', () => {
      libraryService.setMovies([makeMovie({ id: 'movie-abc' })]);
      expect(libraryService.getById('movie-abc')).toBeDefined();
      expect((libraryService.getById('movie-abc') as Movie).title).toBe('Test Movie');
    });

    it('finds an episode', () => {
      libraryService.setShows(new Map([
        ['show-1', { title: 'Show', folderPath: '/s', episodes: [makeEpisode({ id: 'ep-xyz' })] }],
      ]));
      expect(libraryService.getById('ep-xyz')).toBeDefined();
    });

    it('returns undefined for unknown id', () => {
      expect(libraryService.getById('does-not-exist')).toBeUndefined();
    });

    it('rebuilds index when movies are replaced', () => {
      libraryService.setMovies([makeMovie({ id: 'old' })]);
      libraryService.setMovies([makeMovie({ id: 'new' })]);
      expect(libraryService.getById('old')).toBeUndefined();
      expect(libraryService.getById('new')).toBeDefined();
    });
  });

  // ── getNextEpisode ───────────────────────────────────────────────────────────

  describe('getNextEpisode', () => {
    beforeEach(() => {
      libraryService.setShows(new Map([
        ['show-1', {
          title: 'Show', folderPath: '/s',
          episodes: [
            makeEpisode({ id: 's1e1', showId: 'show-1', seasonNumber: 1, episodeNumber: 1 }),
            makeEpisode({ id: 's1e2', showId: 'show-1', seasonNumber: 1, episodeNumber: 2 }),
            makeEpisode({ id: 's2e1', showId: 'show-1', seasonNumber: 2, episodeNumber: 1 }),
          ],
        }],
      ]));
    });

    it('returns next episode within the same season', () => {
      const ep = libraryService.getById('s1e1') as Episode;
      expect(libraryService.getNextEpisode(ep)?.id).toBe('s1e2');
    });

    it('returns first episode of the next season at season boundary', () => {
      const ep = libraryService.getById('s1e2') as Episode;
      expect(libraryService.getNextEpisode(ep)?.id).toBe('s2e1');
    });

    it('returns null for the last episode in the show', () => {
      const ep = libraryService.getById('s2e1') as Episode;
      expect(libraryService.getNextEpisode(ep)).toBeNull();
    });

    it('returns null for an episode whose show is not loaded', () => {
      const orphan = makeEpisode({ id: 'orphan', showId: 'unknown-show' });
      expect(libraryService.getNextEpisode(orphan)).toBeNull();
    });
  });

  // ── search ───────────────────────────────────────────────────────────────────

  describe('search', () => {
    beforeEach(() => {
      libraryService.setMovies([
        makeMovie({ id: 'm1', title: 'Star Wars', tmdbData: { posterPath: null, backdropPath: null, overview: 'Space opera', genres: ['Sci-Fi', 'Action'], rating: 9, releaseDate: '1977-05-25' } }),
        makeMovie({ id: 'm2', title: 'The Matrix', tmdbData: { posterPath: null, backdropPath: null, overview: 'A hacker discovers reality', genres: ['Sci-Fi', 'Action'], rating: 8.7, releaseDate: '1999-03-31' } }),
        makeMovie({ id: 'm3', title: 'Titanic', tmdbData: { posterPath: null, backdropPath: null, overview: 'Romance on a ship', genres: ['Drama', 'Romance'], rating: 7.9, releaseDate: '1997-12-19' } }),
      ]);
    });

    it('finds items by title', () => {
      expect(libraryService.search('Star Wars')).toHaveLength(1);
      expect(libraryService.search('Star Wars')[0].id).toBe('m1');
    });

    it('is case-insensitive', () => {
      expect(libraryService.search('star wars')).toHaveLength(1);
      expect(libraryService.search('MATRIX')).toHaveLength(1);
    });

    it('ranks title matches higher than genre matches', () => {
      libraryService.setMovies([
        makeMovie({ id: 'title-hit', title: 'Action Hero', tmdbData: { posterPath: null, backdropPath: null, overview: '', genres: ['Drama'], rating: 7, releaseDate: '' } }),
        makeMovie({ id: 'genre-hit', title: 'Some Drama', tmdbData: { posterPath: null, backdropPath: null, overview: '', genres: ['Action'], rating: 7, releaseDate: '' } }),
      ]);
      const results = libraryService.search('action');
      expect(results[0].id).toBe('title-hit');
    });

    it('returns results for genre match', () => {
      const results = libraryService.search('Drama');
      expect(results.map(r => r.id)).toContain('m3');
    });

    it('returns empty array for no matches', () => {
      expect(libraryService.search('xyzzy')).toHaveLength(0);
    });

    it('matches partial tokens across multi-word queries', () => {
      expect(libraryService.search('star')).toHaveLength(1);
      expect(libraryService.search('matrix')).toHaveLength(1);
    });
  });

  // ── getAllGenres ─────────────────────────────────────────────────────────────

  describe('getAllGenres', () => {
    it('returns empty when no items', () => {
      expect(libraryService.getAllGenres()).toEqual([]);
    });

    it('deduplicates genres across movies', () => {
      libraryService.setMovies([
        makeMovie({ id: 'm1', tmdbData: { posterPath: null, backdropPath: null, overview: '', genres: ['Action', 'Drama'], rating: 8, releaseDate: '' } }),
        makeMovie({ id: 'm2', tmdbData: { posterPath: null, backdropPath: null, overview: '', genres: ['Action', 'Comedy'], rating: 7, releaseDate: '' } }),
      ]);
      const genres = libraryService.getAllGenres();
      expect(genres.filter(g => g === 'Action')).toHaveLength(1); // no duplicate
    });

    it('returns genres sorted alphabetically', () => {
      libraryService.setMovies([
        makeMovie({ id: 'm1', tmdbData: { posterPath: null, backdropPath: null, overview: '', genres: ['Drama', 'Action', 'Comedy'], rating: 7, releaseDate: '' } }),
      ]);
      expect(libraryService.getAllGenres()).toEqual(['Action', 'Comedy', 'Drama']);
    });

    it('combines genres from movies and shows', () => {
      libraryService.setMovies([
        makeMovie({ id: 'm1', tmdbData: { posterPath: null, backdropPath: null, overview: '', genres: ['Action'], rating: 7, releaseDate: '' } }),
      ]);
      libraryService.setShows(new Map([
        ['s1', {
          title: 'Show', folderPath: '/s',
          episodes: [makeEpisode({
            showId: 's1',
            tmdbData: { posterPath: null, backdropPath: null, overview: '', genres: ['Thriller'], rating: 8, releaseDate: '' },
          })],
        }],
      ]));
      expect(libraryService.getAllGenres()).toContain('Thriller');
    });
  });
});

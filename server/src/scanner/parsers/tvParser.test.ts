import { describe, it, expect } from 'vitest';
import { parseTvFilename } from './tvParser.js';

describe('parseTvFilename', () => {
  describe('Pattern 1: dash-separated "Show - S01E04 - Title (extra) (specs)"', () => {
    it('parses standard dash-separated format', () => {
      const result = parseTvFilename('Fallout - S01E04 - The Ghouls.mkv');
      expect(result).toEqual({
        showNameFromFile: 'Fallout',
        seasonNumber: 1,
        episodeNumber: 4,
        episodeTitle: 'The Ghouls',
      });
    });

    it('parses with parenthetical extras', () => {
      const result = parseTvFilename('The World at War - S01E01 - A New Germany (1933-1939) (1080p).mkv');
      expect(result).toEqual({
        showNameFromFile: 'The World at War',
        seasonNumber: 1,
        episodeNumber: 1,
        episodeTitle: 'A New Germany',
      });
    });

    it('handles multi-digit season/episode', () => {
      const result = parseTvFilename('Show - S12E99 - Finale.mkv');
      expect(result).toEqual({
        showNameFromFile: 'Show',
        seasonNumber: 12,
        episodeNumber: 99,
        episodeTitle: 'Finale',
      });
    });
  });

  describe('Pattern 2: dot-separated "Show.Name.S01E01.specs"', () => {
    it('parses dot-separated format', () => {
      const result = parseTvFilename('Peaky.Blinders.S01E01.1080p.BluRay.mkv');
      expect(result).toEqual({
        showNameFromFile: 'Peaky Blinders',
        seasonNumber: 1,
        episodeNumber: 1,
        episodeTitle: undefined,
      });
    });

    it('converts dots to spaces in show name', () => {
      const result = parseTvFilename('Better.Call.Saul.S03E05.x264.mkv');
      expect(result).toEqual({
        showNameFromFile: 'Better Call Saul',
        seasonNumber: 3,
        episodeNumber: 5,
        episodeTitle: undefined,
      });
    });
  });

  describe('Pattern 3: space-separated "Show S01E01 Title specs"', () => {
    it('parses space-separated with title', () => {
      const result = parseTvFilename('House of the Dragon S01E01 The Heirs of the Dragon 2160p.mkv');
      expect(result).toEqual({
        showNameFromFile: 'House of the Dragon',
        seasonNumber: 1,
        episodeNumber: 1,
        episodeTitle: 'The Heirs of the Dragon',
      });
    });

    it('parses space-separated without title', () => {
      const result = parseTvFilename('Show Name S02E03.mkv');
      expect(result).toEqual({
        showNameFromFile: 'Show Name',
        seasonNumber: 2,
        episodeNumber: 3,
        episodeTitle: undefined,
      });
    });

    it('strips tech specs from episode title', () => {
      const result = parseTvFilename('Show S01E01 Episode Title 1080p BluRay x264.mkv');
      expect(result).toEqual({
        showNameFromFile: 'Show',
        seasonNumber: 1,
        episodeNumber: 1,
        episodeTitle: 'Episode Title',
      });
    });
  });

  describe('Pattern 4: no show name "S01E01 - Title [HASH]"', () => {
    it('parses without show name', () => {
      const result = parseTvFilename('S01E01 - Pilot [abc123].mkv');
      expect(result).toEqual({
        showNameFromFile: undefined,
        seasonNumber: 1,
        episodeNumber: 1,
        episodeTitle: 'Pilot',
      });
    });

    it('parses specials (S00)', () => {
      const result = parseTvFilename('S00E01 - Behind the Scenes.mkv');
      expect(result).toEqual({
        showNameFromFile: undefined,
        seasonNumber: 0,
        episodeNumber: 1,
        episodeTitle: 'Behind the Scenes',
      });
    });

    it('handles dash without space', () => {
      const result = parseTvFilename('S01E01- Episode Title.mkv');
      expect(result).toEqual({
        showNameFromFile: undefined,
        seasonNumber: 1,
        episodeNumber: 1,
        episodeTitle: 'Episode Title',
      });
    });
  });

  describe('Pattern 5: generic SxxExx fallback', () => {
    it('finds SxxExx anywhere in filename', () => {
      const result = parseTvFilename('random_stuff_S03E07_more_stuff.mkv');
      expect(result).toEqual({
        showNameFromFile: undefined,
        seasonNumber: 3,
        episodeNumber: 7,
        episodeTitle: undefined,
      });
    });

    it('is case-insensitive', () => {
      const result = parseTvFilename('show.s01e01.mkv');
      expect(result).toEqual({
        showNameFromFile: undefined,
        seasonNumber: 1,
        episodeNumber: 1,
        episodeTitle: undefined,
      });
    });
  });

  describe('no match', () => {
    it('returns null for non-episode filenames', () => {
      expect(parseTvFilename('Just A Movie.mkv')).toBeNull();
    });

    it('returns null for bare numbers', () => {
      expect(parseTvFilename('Episode 5.mkv')).toBeNull();
    });
  });

  describe('pattern priority', () => {
    it('prefers pattern 1 (dash) over pattern 3 (space)', () => {
      const result = parseTvFilename('Show Name - S01E01 - Title.mkv');
      expect(result?.showNameFromFile).toBe('Show Name');
      expect(result?.episodeTitle).toBe('Title');
    });

    it('prefers pattern 2 (dot) over pattern 5 (generic)', () => {
      const result = parseTvFilename('Show.Name.S01E01.1080p.mkv');
      expect(result?.showNameFromFile).toBe('Show Name');
    });
  });

  describe('Pattern 6: anime absolute numbering "Show - NN" (no SxxExx)', () => {
    it('parses "[group] Show - 01" as unresolved season, episode 1', () => {
      const result = parseTvFilename('[Anime Time] Haikyu!! 2nd Season - 01.mkv');
      expect(result).toEqual({
        showNameFromFile: undefined,
        seasonNumber: -1,
        episodeNumber: 1,
      });
    });

    it('parses bare "Show 12" without dash', () => {
      const result = parseTvFilename('[Anime Time] Haikyuu!! 12.mkv');
      expect(result).toEqual({
        showNameFromFile: undefined,
        seasonNumber: -1,
        episodeNumber: 12,
      });
    });

    it('does NOT treat a resolution token as an episode number', () => {
      // "1080p" must not parse as episode 1080; no SxxExx and no clean "- NN" => null
      expect(parseTvFilename('Some Movie 1080p.mkv')).toBeNull();
    });

    it('does NOT treat a 4-digit year as an episode number', () => {
      expect(parseTvFilename('Documentary 2019.mkv')).toBeNull();
    });

    it('still prefers SxxExx over the anime pattern (regression)', () => {
      const result = parseTvFilename('Show - S02E05 - Title.mkv');
      expect(result?.seasonNumber).toBe(2);
      expect(result?.episodeNumber).toBe(5);
    });

    it('parses dash form with a trailing resolution spec "(1080p)"', () => {
      const result = parseTvFilename('[SubsPlease] Show - 12 (1080p).mkv');
      expect(result).toEqual({ showNameFromFile: undefined, seasonNumber: -1, episodeNumber: 12 });
    });

    it('parses a bare anime name + number with no brackets or punctuation', () => {
      const result = parseTvFilename('Bleach 366.mkv');
      expect(result).toEqual({ showNameFromFile: undefined, seasonNumber: -1, episodeNumber: 366 });
    });

    it('returns null when an episode-marker word precedes the number', () => {
      expect(parseTvFilename('Part 3.mkv')).toBeNull();
    });
  });
});

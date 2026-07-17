import { describe, it, expect } from 'vitest';
import { analyzeLibrary } from './folderAnalyzer.js';
import type { ScannedFile } from '../types/library.js';

function file(relativePath: string): ScannedFile {
  const parts = relativePath.split('/');
  return {
    filePath: 'H:/The High Seas/' + relativePath,
    fileName: parts[parts.length - 1],
    relativePath,
    extension: '.mkv',
    sizeMB: 100,
    mtimeMs: 0,
  };
}

describe('analyzeLibrary — anime multi-season pack', () => {
  const videos = [
    file('TV Shows/Haikyuu!! S1-S4/[Anime Time] Haikyuu!!/[Anime Time] Haikyuu!! - 01.mkv'),
    file('TV Shows/Haikyuu!! S1-S4/[Anime Time] Haikyuu!!/[Anime Time] Haikyuu!! - 02.mkv'),
    file('TV Shows/Haikyuu!! S1-S4/[Anime Time] Haikyu!! 2nd Season/[Anime Time] Haikyu!! 2nd Season - 01.mkv'),
    file('TV Shows/Haikyuu!! S1-S4/[Anime Time] Haikyuu!! To The Top/[Anime Time] Haikyuu!! To The Top - 01.mkv'),
  ];

  it('groups all arc subfolders into a single show', () => {
    const { shows } = analyzeLibrary(videos, new Map(), 'H:/The High Seas');
    expect(shows.size).toBe(1);
  });

  it('names the single show after the container, range stripped', () => {
    const { shows } = analyzeLibrary(videos, new Map(), 'H:/The High Seas');
    const show = [...shows.values()][0];
    expect(show.title).toBe('Haikyuu!!');
    expect(show.episodes.length).toBe(4);
  });

  it('defaults anime episodes to season 1 with their arc seasonFolder (no -1 leaks)', () => {
    const { shows } = analyzeLibrary(videos, new Map(), 'H:/The High Seas');
    const eps = [...shows.values()][0].episodes;
    for (const ep of eps) {
      // seasonFolder is the resolution signal; seasonNumber is a safe visible
      // default (1) so a -1 sentinel never reaches the client without TMDB.
      expect(ep.seasonNumber).toBe(1);
      expect(ep.seasonFolder).toBeTruthy();
    }
    const folders = new Set(eps.map(e => e.seasonFolder));
    expect(folders.size).toBe(3); // three distinct arc folders in the fixture
  });
});

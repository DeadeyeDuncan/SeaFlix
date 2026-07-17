import { describe, it, expect } from 'vitest';
import { heuristicSeason } from './seasonResolver.js';

const seasons = [
  { season_number: 1, name: 'Haikyu!!', episode_count: 25 },
  { season_number: 2, name: 'Haikyu!! 2nd Season', episode_count: 25 },
  { season_number: 3, name: 'Karasuno High School vs Shiratorizawa Academy High School', episode_count: 10 },
  { season_number: 4, name: 'To the Top', episode_count: 25 },
];

describe('heuristicSeason', () => {
  it('resolves an explicit ordinal ("2nd Season") with high confidence', () => {
    const r = heuristicSeason({ folderName: '[Anime Time] Haikyu!! 2nd Season', episodeCount: 25 }, seasons);
    expect(r?.seasonNumber).toBe(2);
    expect(r!.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('resolves an arc by strong name similarity ("To The Top")', () => {
    const r = heuristicSeason({ folderName: '[Anime Time] Haikyuu!! To The Top', episodeCount: 25 }, seasons);
    expect(r?.seasonNumber).toBe(4);
    expect(r!.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('gives LOW confidence when nothing matches well', () => {
    const r = heuristicSeason({ folderName: 'Random OVA Bonus', episodeCount: 2 }, seasons);
    // either null or a low-confidence guess — must not falsely claim >=0.8
    if (r) expect(r.confidence).toBeLessThan(0.8);
  });
});

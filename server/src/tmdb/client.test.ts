import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('../config.js', () => ({
  config: { tmdbApiKey: 'testkey', tmdbBaseUrl: 'https://api.themoviedb.org/3' },
}));

import { getMovieImages, getTvImages, getTvSeasons } from './client.js';

describe('getMovieImages / getTvImages', () => {
  beforeEach(() => { vi.restoreAllMocks(); });

  it('sorts by vote, caps at 10, maps file_path, requests en+textless', async () => {
    const posters = Array.from({ length: 15 }, (_, i) => ({ file_path: `/p${i}.jpg`, vote_average: i }));
    const backdrops = [
      { file_path: '/b-low.jpg', vote_average: 2 },
      { file_path: '/b-high.jpg', vote_average: 9 },
    ];
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ posters, backdrops }) });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await getMovieImages(603);

    expect(result.posters).toHaveLength(10);
    expect(result.posters[0]).toBe('/p14.jpg');
    expect(result.backdrops).toEqual(['/b-high.jpg', '/b-low.jpg']);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('/movie/603/images');
    expect(calledUrl).toContain('include_image_language=en%2Cnull');
  });

  it('handles missing arrays', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as unknown as typeof fetch;
    const result = await getTvImages(1396);
    expect(result).toEqual({ posters: [], backdrops: [] });
  });
});

describe('getTvSeasons', () => {
  beforeEach(() => { vi.restoreAllMocks(); });

  it('returns season_number/name/episode_count, excluding Specials (0)', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        seasons: [
          { season_number: 0, name: 'Specials', episode_count: 3 },
          { season_number: 1, name: 'Haikyu!!', episode_count: 25 },
          { season_number: 3, name: 'Karasuno High School vs Shiratorizawa Academy High School', episode_count: 10 },
        ],
      }),
    }) as unknown as typeof fetch;

    const seasons = await getTvSeasons(220);
    expect(seasons).toEqual([
      { season_number: 1, name: 'Haikyu!!', episode_count: 25 },
      { season_number: 3, name: 'Karasuno High School vs Shiratorizawa Academy High School', episode_count: 10 },
    ]);
  });
});

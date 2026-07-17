import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveSeasons, warmUp } from './client.js';

const input = {
  showTitle: 'Haikyuu!!',
  tmdbSeasons: [
    { season_number: 1, name: 'Haikyu!!', episode_count: 25 },
    { season_number: 4, name: 'To the Top', episode_count: 25 },
  ],
  arcFolders: [
    { folderName: '[Anime Time] Haikyuu!! To The Top', episodeCount: 25, sampleFilenames: ['... - 01.mkv'] },
  ],
};

afterEach(() => vi.restoreAllMocks());

describe('resolveSeasons', () => {
  it('parses a valid JSON mapping from the model response', async () => {
    vi.spyOn(global, 'fetch' as any).mockResolvedValue({
      ok: true,
      json: async () => ({
        response: JSON.stringify({
          mappings: [{ folder: '[Anime Time] Haikyuu!! To The Top', seasonNumber: 4, confidence: 0.9 }],
        }),
      }),
    } as any);

    const out = await resolveSeasons(input as any);
    expect(out).toEqual([
      { folder: '[Anime Time] Haikyuu!! To The Top', seasonNumber: 4, confidence: 0.9 },
    ]);
  });

  it('returns null when Ollama is unreachable (fetch throws)', async () => {
    vi.spyOn(global, 'fetch' as any).mockRejectedValue(new Error('ECONNREFUSED'));
    expect(await resolveSeasons(input as any)).toBeNull();
  });

  it('returns null when the response is not valid JSON', async () => {
    vi.spyOn(global, 'fetch' as any).mockResolvedValue({
      ok: true,
      json: async () => ({ response: 'not json at all' }),
    } as any);
    expect(await resolveSeasons(input as any)).toBeNull();
  });

  it('warmUp never throws even if fetch rejects', async () => {
    vi.spyOn(global, 'fetch' as any).mockRejectedValue(new Error('down'));
    await expect(warmUp()).resolves.toBeUndefined();
  });
});

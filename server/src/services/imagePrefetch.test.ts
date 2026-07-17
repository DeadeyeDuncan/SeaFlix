import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('./imageCache.js', () => ({ ensureImageCached: vi.fn().mockResolvedValue(undefined) }));

import { ensureImageCached } from './imageCache.js';
import { prefetchImages } from './imagePrefetch.js';

describe('prefetchImages', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('caches posters at w185 and backdrops at w1280', async () => {
    await prefetchImages({ posters: ['/p1.jpg', '/p2.jpg'], backdrops: ['/b1.jpg'] });
    expect(ensureImageCached).toHaveBeenCalledWith('w185', '/p1.jpg');
    expect(ensureImageCached).toHaveBeenCalledWith('w185', '/p2.jpg');
    expect(ensureImageCached).toHaveBeenCalledWith('w1280', '/b1.jpg');
    expect(ensureImageCached).toHaveBeenCalledTimes(3);
  });

  it('no-ops on undefined', async () => {
    await prefetchImages(undefined);
    expect(ensureImageCached).not.toHaveBeenCalled();
  });

  it('swallows per-image failures (best-effort)', async () => {
    vi.mocked(ensureImageCached).mockRejectedValueOnce(new Error('offline'));
    await expect(prefetchImages({ posters: ['/p1.jpg'], backdrops: [] })).resolves.toBeUndefined();
  });
});

import { vi, describe, it, expect, beforeEach } from 'vitest';
import path from 'path';

vi.mock('../config.js', () => ({ config: { dataDir: '/test-data' } }));
vi.mock('fs', () => ({
  default: {
    existsSync: vi.fn(),
    mkdirSync: vi.fn(),
    createWriteStream: vi.fn(),
  },
}));

import fs from 'fs';
import { cacheFilePath, ensureImageCached } from './imageCache.js';

describe('cacheFilePath', () => {
  it('builds <dataDir>/tmdb-images/<size>/<path> and strips a leading slash', () => {
    expect(cacheFilePath('w185', '/abc.jpg')).toBe(path.join('/test-data', 'tmdb-images', 'w185', 'abc.jpg'));
    expect(cacheFilePath('w185', 'abc.jpg')).toBe(path.join('/test-data', 'tmdb-images', 'w185', 'abc.jpg'));
  });
});

describe('ensureImageCached', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('resolves immediately without downloading when the file already exists', async () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);
    await ensureImageCached('w185', '/already.jpg');
    expect(fs.createWriteStream).not.toHaveBeenCalled();
  });
});

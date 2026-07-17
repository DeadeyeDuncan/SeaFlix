import fs from 'fs';
import path from 'path';
import https from 'https';
import { config } from '../config.js';

const IMAGE_CACHE_DIR = path.join(config.dataDir, 'tmdb-images');

/** Disk path for a cached TMDB image. `imgPath` may include a leading slash. */
export function cacheFilePath(size: string, imgPath: string): string {
  const safe = imgPath.replace(/^\/+/, '').replace(/[^a-zA-Z0-9._\-/]/g, '');
  return path.join(IMAGE_CACHE_DIR, size, safe);
}

/** Download a TMDB image into the disk cache if not already present. Best-effort. */
export function ensureImageCached(size: string, imgPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const cacheFile = cacheFilePath(size, imgPath);
    if (fs.existsSync(cacheFile)) return resolve();

    const normalized = imgPath.replace(/^\/+/, '');
    const url = `https://image.tmdb.org/t/p/${size}/${normalized}`;
    https.get(url, (upstream) => {
      if (upstream.statusCode !== 200) {
        upstream.resume(); // drain
        return reject(new Error(`image fetch ${upstream.statusCode}`));
      }
      try { fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); } catch {}
      const tmp = cacheFile + '.tmp';
      const out = fs.createWriteStream(tmp);
      upstream.pipe(out);
      out.on('finish', () => {
        out.close(() => {
          try { fs.renameSync(tmp, cacheFile); resolve(); }
          catch (err) { reject(err as Error); }
        });
      });
      out.on('error', (err) => { try { fs.unlinkSync(tmp); } catch {} reject(err); });
    }).on('error', reject);
  });
}

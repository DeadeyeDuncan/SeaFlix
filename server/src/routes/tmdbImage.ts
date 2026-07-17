import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import https from 'https';
import { cacheFilePath } from '../services/imageCache.js';

export const tmdbImageRouter = Router();

// Proxy TMDB images with local disk cache
// URL pattern: /api/tmdb-image/:size/*path  (e.g. /api/tmdb-image/w342/abc123.jpg)
tmdbImageRouter.get('/:size/*', (req: Request, res: Response) => {
  const size = String(req.params.size);
  const imgPath = String(req.params[0]);
  if (!imgPath) return res.status(400).send('Missing image path');

  const cacheFile = cacheFilePath(size, imgPath);
  const cacheDir = path.dirname(cacheFile);

  // Serve from cache if available
  if (fs.existsSync(cacheFile)) {
    const ext = path.extname(cacheFile).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'public, max-age=2592000'); // 30 days
    return fs.createReadStream(cacheFile).pipe(res);
  }

  // Fetch from TMDB and cache
  const url = `https://image.tmdb.org/t/p/${size}/${imgPath}`;
  https.get(url, (upstream) => {
    if (upstream.statusCode !== 200) {
      return res.status(upstream.statusCode || 404).send('Image not found');
    }

    const contentType = upstream.headers['content-type'] || 'image/jpeg';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=2592000');

    // Write to cache while streaming to client
    try { fs.mkdirSync(cacheDir, { recursive: true }); } catch {}
    const cacheStream = fs.createWriteStream(cacheFile);
    upstream.pipe(res);
    upstream.pipe(cacheStream);
    cacheStream.on('error', () => {
      // Clean up partial file on error
      try { fs.unlinkSync(cacheFile); } catch {}
    });
  }).on('error', () => {
    res.status(502).send('Failed to fetch image');
  });
});

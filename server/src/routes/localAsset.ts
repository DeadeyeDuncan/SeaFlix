import { Router } from 'express';
import fs from 'fs';
import path from 'path';

export const localAssetRouter = Router();

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
};

localAssetRouter.get('/', (req, res) => {
  const raw = req.query.path;
  if (typeof raw !== 'string' || raw.length === 0) {
    return res.status(400).json({ error: 'Missing required query param: path' });
  }
  if (!path.isAbsolute(raw)) {
    return res.status(400).json({ error: 'path must be absolute' });
  }

  const ext = path.extname(raw).toLowerCase();
  const mime = MIME_BY_EXT[ext];
  if (!mime) {
    return res.status(415).json({ error: `Unsupported file extension: ${ext}` });
  }

  if (!fs.existsSync(raw)) {
    return res.status(404).json({ error: 'File not found' });
  }

  const stat = fs.statSync(raw);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range && mime.startsWith('video/')) {
    // Note: suffix-byte form (bytes=-N) is intentionally unsupported.
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (!match) {
      return res.status(416).json({ error: 'Invalid Range header' });
    }
    const start = parseInt(match[1], 10);
    const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
    if (start >= fileSize || end >= fileSize || start > end) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.status(206)
      .set({
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Content-Type': mime,
      });
    const stream206 = fs.createReadStream(raw, { start, end });
    stream206.on('error', () => res.destroy());
    stream206.pipe(res);
    return;
  }

  res.status(200).set({
    'Content-Type': mime,
    'Content-Length': String(fileSize),
    'Accept-Ranges': 'bytes',
  });
  const stream200 = fs.createReadStream(raw);
  stream200.on('error', () => res.destroy());
  stream200.pipe(res);
});

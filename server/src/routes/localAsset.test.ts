import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { localAssetRouter } from './localAsset.js';

let server: http.Server;
let baseUrl: string;
let tmpDir: string;
let imagePath: string;
let videoPath: string;
let textPath: string;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seaflix-asset-test-'));
  imagePath = path.join(tmpDir, 'pic.png');
  videoPath = path.join(tmpDir, 'clip.mp4');
  textPath = path.join(tmpDir, 'note.txt');
  // Minimal 1x1 PNG
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
  fs.writeFileSync(imagePath, png);
  // 1KB of zeroes as fake video — enough to exercise range logic
  fs.writeFileSync(videoPath, Buffer.alloc(1024, 0));
  fs.writeFileSync(textPath, 'hello');

  const app = express();
  app.use('/api/local-asset', localAssetRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /api/local-asset', () => {
  it('returns 200 with image/png for a valid PNG', async () => {
    const res = await fetch(`${baseUrl}/api/local-asset?path=${encodeURIComponent(imagePath)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.length).toBeGreaterThan(0);
  });

  it('returns 200 with video/mp4 for a valid mp4', async () => {
    const res = await fetch(`${baseUrl}/api/local-asset?path=${encodeURIComponent(videoPath)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
  });

  it('returns 206 partial content for a Range request on video', async () => {
    const res = await fetch(`${baseUrl}/api/local-asset?path=${encodeURIComponent(videoPath)}`, {
      headers: { Range: 'bytes=0-99' },
    });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-length')).toBe('100');
    expect(res.headers.get('content-range')).toBe('bytes 0-99/1024');
  });

  it('returns 404 for missing file', async () => {
    const res = await fetch(`${baseUrl}/api/local-asset?path=${encodeURIComponent(path.join(tmpDir, 'nope.png'))}`);
    expect(res.status).toBe(404);
  });

  it('returns 400 when path query param is missing', async () => {
    const res = await fetch(`${baseUrl}/api/local-asset`);
    expect(res.status).toBe(400);
  });

  it('returns 400 when path is relative', async () => {
    const res = await fetch(`${baseUrl}/api/local-asset?path=${encodeURIComponent('relative/path.png')}`);
    expect(res.status).toBe(400);
  });

  it('returns 415 for disallowed extension (.txt)', async () => {
    const res = await fetch(`${baseUrl}/api/local-asset?path=${encodeURIComponent(textPath)}`);
    expect(res.status).toBe(415);
  });
});

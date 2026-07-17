import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setSettingsDir } from '../services/settingsService.js';
import { settingsRouter } from './settings.js';

const MASK = '••••••••';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/settings', settingsRouter);
  return app;
}

function startServer(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('No address');
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

describe('settings route', () => {
  let tmpDir: string;
  let url: string;
  let close: () => Promise<void>;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seaflix-route-test-'));
    setSettingsDir(tmpDir);
    // setup-complete consults process.env.MEDIA_ROOT as a fallback — keep these
    // route tests hermetic by clearing it.
    delete process.env.MEDIA_ROOT;
    const server = await startServer(makeApp());
    url = server.url;
    close = server.close;
  });

  afterEach(async () => {
    await close();
    delete process.env.MEDIA_ROOT;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('GET /', () => {
    it('returns defaults when no settings file exists', async () => {
      const res = await fetch(`${url}/api/settings/`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.mediaRoot).toBe('');
      expect(body.server.port).toBe(3001);
    });

    it('masks all non-empty credentials, not just password', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify({
          mediaRoot: 'E:/Media',
          tmdb: { apiKey: 'tmdb-secret' },
          openSubtitles: { apiKey: 'os-secret', username: 'bob', password: 'hunter2' },
          server: { port: 9000 },
        }),
      );

      const res = await fetch(`${url}/api/settings/`);
      const body = await res.json();
      expect(body.mediaRoot).toBe('E:/Media');
      expect(body.tmdb.apiKey).toBe(MASK);
      expect(body.openSubtitles.apiKey).toBe(MASK);
      expect(body.openSubtitles.username).toBe(MASK);
      expect(body.openSubtitles.password).toBe(MASK);
      expect(body.server.port).toBe(9000);
    });

    it('keeps empty credentials empty (does not mask "")', async () => {
      const res = await fetch(`${url}/api/settings/`);
      const body = await res.json();
      expect(body.tmdb.apiKey).toBe('');
      expect(body.openSubtitles.password).toBe('');
    });
  });

  describe('GET /setup-complete', () => {
    it('returns false when mediaRoot is empty', async () => {
      const res = await fetch(`${url}/api/settings/setup-complete`);
      const body = await res.json();
      expect(body).toEqual({ complete: false });
    });

    it('returns true once mediaRoot is set to an existing path', async () => {
      // tmpDir is a real directory, so existsSync passes.
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify({ mediaRoot: tmpDir }),
      );
      const res = await fetch(`${url}/api/settings/setup-complete`);
      const body = await res.json();
      expect(body).toEqual({ complete: true });
    });

    it('returns false when mediaRoot is set but the path does not exist', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify({ mediaRoot: path.join(tmpDir, 'no-such-dir') }),
      );
      const res = await fetch(`${url}/api/settings/setup-complete`);
      const body = await res.json();
      expect(body).toEqual({ complete: false });
    });

    it('returns true via env MEDIA_ROOT when settings is empty (bundled .env)', async () => {
      process.env.MEDIA_ROOT = tmpDir;
      const res = await fetch(`${url}/api/settings/setup-complete`);
      const body = await res.json();
      expect(body).toEqual({ complete: true });
    });
  });

  describe('PATCH /', () => {
    it('saves and returns masked settings', async () => {
      const res = await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mediaRoot: '/movies', tmdb: { apiKey: 'k' } }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.settings.mediaRoot).toBe('/movies');
      expect(body.settings.tmdb.apiKey).toBe(MASK);

      // On disk: real value preserved
      const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf-8'));
      expect(onDisk.tmdb.apiKey).toBe('k');
    });

    it('does not clobber real values when client re-saves the mask', async () => {
      // Seed real creds
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify({
          mediaRoot: '/movies',
          tmdb: { apiKey: 'real-tmdb-key' },
          openSubtitles: { apiKey: 'real-os-key', username: 'bob', password: 'hunter2' },
        }),
      );

      // Client GET → mask. Client edits one field. PATCHes back the whole masked object.
      const get = await fetch(`${url}/api/settings/`).then((r) => r.json());
      get.mediaRoot = '/new-path';
      // tmdb.apiKey, os creds remain the mask sentinel

      const res = await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(get),
      });
      expect(res.status).toBe(200);

      const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf-8'));
      expect(onDisk.mediaRoot).toBe('/new-path');
      expect(onDisk.tmdb.apiKey).toBe('real-tmdb-key'); // not clobbered
      expect(onDisk.openSubtitles.password).toBe('hunter2'); // not clobbered
    });

    it('strips unknown top-level keys', async () => {
      await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mediaRoot: '/m', evilKey: 'pwn', __proto__: { polluted: true } }),
      });
      const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf-8'));
      expect(onDisk).not.toHaveProperty('evilKey');
      expect(onDisk.mediaRoot).toBe('/m');
    });

    it('strips unknown nested keys', async () => {
      await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tmdb: { apiKey: 'k', evil: 'no' } }),
      });
      const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf-8'));
      expect(onDisk.tmdb).toEqual({ apiKey: 'k' });
    });

    it('rejects non-object body', async () => {
      const res = await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify('not an object'),
      });
      expect(res.status).toBe(400);
    });

    it('rejects array body', async () => {
      const res = await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify([1, 2, 3]),
      });
      expect(res.status).toBe(400);
    });

    it('rejects out-of-range port', async () => {
      const res = await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ server: { port: 99999 } }),
      });
      expect(res.status).toBe(400);
    });

    it('rejects non-string mediaRoot', async () => {
      const res = await fetch(`${url}/api/settings/`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mediaRoot: 123 }),
      });
      expect(res.status).toBe(400);
    });
  });

  describe('PUT / (backward-compat)', () => {
    it('still accepts partial merge writes', async () => {
      const res = await fetch(`${url}/api/settings/`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mediaRoot: '/m' }),
      });
      expect(res.status).toBe(200);
      const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf-8'));
      expect(onDisk.mediaRoot).toBe('/m');
    });
  });
});

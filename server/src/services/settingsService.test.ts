import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadSettings, saveSettings, setSettingsDir, getSettingsPath } from './settingsService.js';

const DEFAULTS = {
  mediaRoot: '',
  tmdb: { apiKey: '' },
  openSubtitles: { apiKey: '', username: '', password: '' },
  server: { port: 3001 },
  customThemes: [],
};

describe('settingsService', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seaflix-test-'));
    setSettingsDir(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('getSettingsPath', () => {
    it('returns full path to settings.json in configured dir', () => {
      expect(getSettingsPath()).toBe(path.join(tmpDir, 'settings.json'));
    });

    it('accepts an explicit dir override', () => {
      const other = path.join(tmpDir, 'other');
      expect(getSettingsPath(other)).toBe(path.join(other, 'settings.json'));
    });
  });

  describe('loadSettings', () => {
    it('returns defaults when no file exists', () => {
      const settings = loadSettings();
      expect(settings).toEqual(DEFAULTS);
    });

    it('reads existing settings file correctly', () => {
      const custom = {
        mediaRoot: 'G:/Media',
        tmdb: { apiKey: 'abc123' },
        openSubtitles: { apiKey: 'os-key', username: 'user', password: 'pass' },
        server: { port: 8080 },
        customThemes: [],
      };
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify(custom),
      );

      const settings = loadSettings();
      expect(settings).toEqual(custom);
    });

    it('merges partial settings with defaults', () => {
      const partial = { mediaRoot: 'D:/Videos' };
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify(partial),
      );

      const settings = loadSettings();
      expect(settings.mediaRoot).toBe('D:/Videos');
      // Missing fields get defaults
      expect(settings.tmdb).toEqual({ apiKey: '' });
      expect(settings.openSubtitles).toEqual({ apiKey: '', username: '', password: '' });
      expect(settings.server).toEqual({ port: 3001 });
    });

    it('returns customThemes as empty array when no file exists', () => {
      const settings = loadSettings();
      expect(settings.customThemes).toEqual([]);
    });

    it('round-trips a custom theme through save and load', () => {
      const theme = {
        id: 'mytheme',
        name: 'My Theme',
        brandName: 'COOLFLIX',
        logo: { type: 'emoji' as const, source: 'url' as const, value: '★' },
        backgroundVideo: { source: 'url' as const, value: 'https://example.com/v.mp4' },
        palette: {
          bg: '#0d0d0d',
          surface: '#1a1a1a',
          text: '#ffffff',
          accent: '#3399ff',
        },
      };
      saveSettings({ customThemes: [theme] });
      const loaded = loadSettings();
      expect(loaded.customThemes).toEqual([theme]);

      // Verify array-replacement semantic: a second save with [] clears, not merges
      saveSettings({ customThemes: [] });
      const cleared = loadSettings();
      expect(cleared.customThemes).toHaveLength(0);
    });

    it('returns defaults when settings file contains invalid JSON', () => {
      fs.writeFileSync(path.join(tmpDir, 'settings.json'), '{ broken json!!!');
      const settings = loadSettings(tmpDir);
      expect(settings.mediaRoot).toBe('');
      expect(settings.server.port).toBe(3001);
    });

    it('deep-merges nested partial objects', () => {
      // Only apiKey set inside tmdb, rest should come from defaults
      const partial = { tmdb: { apiKey: 'my-key' } };
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify(partial),
      );

      const settings = loadSettings();
      expect(settings.tmdb.apiKey).toBe('my-key');
      // openSubtitles partial — only username set
      const partial2 = { openSubtitles: { username: 'bob' } };
      fs.writeFileSync(
        path.join(tmpDir, 'settings.json'),
        JSON.stringify(partial2),
      );

      const settings2 = loadSettings();
      expect(settings2.openSubtitles.username).toBe('bob');
      expect(settings2.openSubtitles.apiKey).toBe('');
      expect(settings2.openSubtitles.password).toBe('');
    });
  });

  describe('saveSettings', () => {
    it('creates file when none exists', () => {
      const filePath = path.join(tmpDir, 'settings.json');
      expect(fs.existsSync(filePath)).toBe(false);

      const result = saveSettings({ mediaRoot: '/movies' });

      expect(fs.existsSync(filePath)).toBe(true);
      const onDisk = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      expect(onDisk.mediaRoot).toBe('/movies');
      // Result should be fully merged with defaults
      expect(result).toEqual({
        ...DEFAULTS,
        mediaRoot: '/movies',
      });
    });

    it('merges with existing settings on disk', () => {
      // First save
      saveSettings({ mediaRoot: 'G:/Media', tmdb: { apiKey: 'key1' } });

      // Second save — should keep mediaRoot and update tmdb
      const result = saveSettings({ tmdb: { apiKey: 'key2' } });

      expect(result.mediaRoot).toBe('G:/Media');
      expect(result.tmdb.apiKey).toBe('key2');
      expect(result.server.port).toBe(3001);

      // Verify disk state
      const onDisk = JSON.parse(
        fs.readFileSync(path.join(tmpDir, 'settings.json'), 'utf-8'),
      );
      expect(onDisk.mediaRoot).toBe('G:/Media');
      expect(onDisk.tmdb.apiKey).toBe('key2');
    });

    it('creates parent directory if it does not exist', () => {
      const nested = path.join(tmpDir, 'sub', 'dir');

      const result = saveSettings({ mediaRoot: '/test' }, nested);
      expect(result.mediaRoot).toBe('/test');
      expect(fs.existsSync(path.join(nested, 'settings.json'))).toBe(true);
    });
  });
});

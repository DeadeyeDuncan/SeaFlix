import fs from 'fs';
import { Router, Request, Response } from 'express';
import { loadSettings, saveSettings } from '../services/settingsService.js';
import type { AppSettings } from '../services/settingsService.js';

export const settingsRouter = Router();

const MASK = '••••••••';

const ALLOWED_TOP_LEVEL = new Set(['mediaRoot', 'tmdb', 'openSubtitles', 'server']);
const ALLOWED_NESTED: Record<string, Set<string>> = {
  tmdb: new Set(['apiKey']),
  openSubtitles: new Set(['apiKey', 'username', 'password']),
  server: new Set(['port']),
};

/** Replace any non-empty credential with a mask. Path/port stay plaintext. */
function maskSettings(settings: AppSettings): AppSettings {
  const mask = (v: string) => (v ? MASK : '');
  return {
    mediaRoot: settings.mediaRoot,
    tmdb: { apiKey: mask(settings.tmdb.apiKey) },
    openSubtitles: {
      apiKey: mask(settings.openSubtitles.apiKey),
      username: mask(settings.openSubtitles.username),
      password: mask(settings.openSubtitles.password),
    },
    server: { port: settings.server.port },
    // customThemes carry no secrets — pass through untouched so the client
    // gets its themes back on GET (and the round-trip PATCH preserves them).
    customThemes: settings.customThemes,
  };
}

/**
 * Strip any keys not in the AppSettings schema and any value that is the mask
 * sentinel (so re-saving masked data from the GET response leaves real values
 * untouched). Returns a Partial<AppSettings> safe to pass to saveSettings.
 */
function sanitizeBody(body: unknown): Partial<AppSettings> | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object' };
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    if (!ALLOWED_TOP_LEVEL.has(key)) continue;

    if (key === 'mediaRoot') {
      if (typeof value !== 'string') return { error: 'mediaRoot must be a string' };
      out.mediaRoot = value;
      continue;
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { error: `${key} must be an object` };
    }

    const nested: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!ALLOWED_NESTED[key].has(k)) continue;
      if (v === MASK) continue;
      if (key === 'server' && k === 'port') {
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 65535) {
          return { error: 'server.port must be an integer in 1-65535' };
        }
      } else if (typeof v !== 'string') {
        return { error: `${key}.${k} must be a string` };
      }
      nested[k] = v;
    }
    if (Object.keys(nested).length > 0) out[key] = nested;
  }
  return out as Partial<AppSettings>;
}

settingsRouter.get('/', (_req: Request, res: Response) => {
  res.json(maskSettings(loadSettings()));
});

settingsRouter.get('/setup-complete', (_req: Request, res: Response) => {
  // Setup is complete if a media root is configured AND actually exists on disk.
  // Priority matches config.ts: settings.json wins, then a bundled .env's
  // MEDIA_ROOT (so a package that ships creds + path skips the wizard). The
  // existsSync guard means a stale/unmounted path — e.g. a bundled .env
  // pointing at a drive that isn't present — still triggers the wizard instead
  // of dropping the user on an empty library. (detectMediaRoot's drive-root
  // fallback is intentionally NOT consulted here — it's a guess, not config.)
  const root = loadSettings().mediaRoot || process.env.MEDIA_ROOT || '';
  res.json({ complete: !!root && fs.existsSync(root) });
});

function handleWrite(req: Request, res: Response) {
  const sanitized = sanitizeBody(req.body);
  if ('error' in sanitized) {
    res.status(400).json(sanitized);
    return;
  }
  const updated = saveSettings(sanitized);
  res.json({ success: true, settings: maskSettings(updated) });
}

settingsRouter.patch('/', handleWrite);
// Backward-compat: PUT body is also treated as a partial merge.
settingsRouter.put('/', handleWrite);

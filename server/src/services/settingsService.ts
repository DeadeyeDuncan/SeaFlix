import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import { atomicWriteSync } from '../utils/atomicWrite.js';

export interface CustomTheme {
  id: string;
  name: string;
  brandName: string;
  logo: {
    type: 'image' | 'emoji';
    source: 'url' | 'local';
    value: string;
  } | null;
  backgroundVideo: {
    source: 'url' | 'local';
    value: string;
  } | null;
  /**
   * 4-color palette. Mapped to CSS variables on documentElement at runtime:
   *   bg → --bg-primary, surface → --surface,
   *   text → --text-primary, accent → --accent
   */
  palette: {
    bg: string;
    surface: string;
    text: string;
    accent: string;
  };
}

export interface AppSettings {
  mediaRoot: string;
  tmdb: { apiKey: string };
  openSubtitles: { apiKey: string; username: string; password: string };
  server: { port: number };
  customThemes: CustomTheme[];
}

const DEFAULTS: AppSettings = {
  mediaRoot: '',
  tmdb: { apiKey: '' },
  openSubtitles: { apiKey: '', username: '', password: '' },
  server: { port: 3001 },
  customThemes: [],
};

let settingsDir = '';

/**
 * Fires after `saveSettings` writes a new settings.json.
 * Payload: `{ prev, next }` — full AppSettings before and after merge.
 * Listeners can diff fields to decide what to reload (rescan library if
 * mediaRoot moved, re-init TMDB client if key changed, etc).
 */
export const settingsEvents = new EventEmitter();

/** Set the directory where settings.json lives. */
export function setSettingsDir(dir: string): void {
  settingsDir = dir;
}

/** Return the full path to settings.json, using an explicit dir or the configured one. */
export function getSettingsPath(dir?: string): string {
  return path.join(dir ?? settingsDir, 'settings.json');
}

/**
 * Recursively merge `source` into `target`.
 * Source values overwrite target values; nested objects are merged recursively.
 */
function deepMerge<T extends object>(target: T, source: Partial<T>): T {
  const result = { ...target };
  for (const key of Object.keys(source) as Array<keyof T>) {
    const srcVal = source[key];
    const tgtVal = target[key];
    if (
      srcVal !== null &&
      srcVal !== undefined &&
      typeof srcVal === 'object' &&
      !Array.isArray(srcVal) &&
      typeof tgtVal === 'object' &&
      tgtVal !== null &&
      !Array.isArray(tgtVal)
    ) {
      result[key] = deepMerge(tgtVal as object, srcVal as object) as T[keyof T];
    } else if (srcVal !== undefined) {
      result[key] = srcVal as T[keyof T];
    }
  }
  return result;
}

/**
 * Read settings.json from the configured (or provided) directory,
 * deep-merge with defaults, and return. If the file doesn't exist, return defaults.
 */
export function loadSettings(dir?: string): AppSettings {
  const filePath = getSettingsPath(dir);
  if (!fs.existsSync(filePath)) {
    return structuredClone(DEFAULTS);
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return deepMerge(structuredClone(DEFAULTS), parsed);
  } catch {
    console.warn(`[settings] Could not read ${filePath}, using defaults`);
    return structuredClone(DEFAULTS);
  }
}

/**
 * Merge partial settings with existing settings on disk, write to disk, and return the merged result.
 * Creates the directory and file if they don't exist.
 */
export function saveSettings(
  settings: Partial<AppSettings>,
  dir?: string,
): AppSettings {
  const existing = loadSettings(dir);
  const merged = deepMerge(existing, settings);
  const filePath = getSettingsPath(dir);
  const dirPath = path.dirname(filePath);
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  // Atomic write (tmp + rename) — settings.json is the single source of truth
  // for mediaRoot + credentials and is rewritten on every wizard/SettingsPage
  // save (and every theme edit once custom-themes lands). A crash mid-write
  // would otherwise corrupt it and blank the library on next boot.
  atomicWriteSync(filePath, JSON.stringify(merged, null, 2));
  // Notify listeners *after* the write completes so they see disk + memory in sync.
  settingsEvents.emit('change', { prev: existing, next: merged });
  return merged;
}

import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { getSettingsPath, loadSettings, setSettingsDir } from './services/settingsService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// settingsDir = SEAFLIX_USER_DATA (packaged Electron) || server/data/ (dev).
// Without this, the default empty string makes path.join resolve settings.json
// to whatever cwd node was started from — usually sea-flix/, leaking the file
// out of server/data/ and causing a fresh start to miss the wizard's save.
const userDataPath = process.env.SEAFLIX_USER_DATA || '';
const settingsDirResolved = userDataPath || path.resolve(__dirname, '../data');
setSettingsDir(settingsDirResolved);
const settings = loadSettings();

function detectMediaRoot(): string {
  if (process.env.MEDIA_ROOT) return process.env.MEDIA_ROOT;
  // Walk up from the project root (server/src -> server -> sea-flix)
  // looking for a folder that contains Movies/ or TV Shows/
  let candidate = path.resolve(__dirname, '../..');
  const driveRoot = path.parse(candidate).root;
  while (candidate !== driveRoot) {
    candidate = path.dirname(candidate);
    if (
      fs.existsSync(path.join(candidate, 'Movies')) ||
      fs.existsSync(path.join(candidate, 'TV Shows'))
    ) {
      return candidate;
    }
  }
  return candidate; // fallback to drive root
}

function detectFfmpeg(): string {
  if (process.env.FFMPEG_PATH && process.env.FFMPEG_PATH !== 'ffmpeg') {
    return process.env.FFMPEG_PATH;
  }
  // Check Electron packaged location (resources/ffmpeg/ffmpeg.exe)
  const resourcesPath = process.env.SEAFLIX_RESOURCES_PATH || '';
  if (resourcesPath) {
    const packaged = path.join(resourcesPath, 'ffmpeg', 'ffmpeg.exe');
    if (fs.existsSync(packaged)) return packaged;
  }
  // Then check project-local bin/ (used in dev)
  const projectRoot = path.resolve(__dirname, '../..');
  const bundled = path.join(projectRoot, 'bin', 'ffmpeg.exe');
  if (fs.existsSync(bundled)) return bundled;
  // Resolve a system install (e.g. winget) to a FULL path. ffprobe is derived
  // from this directory (utils/ffprobe.ts) and the health check displays it, so
  // a real path beats a bare 'ffmpeg' command. The packaged app no longer
  // bundles ffmpeg (~426 MB saved) and relies on this.
  try {
    const cmd = process.platform === 'win32' ? 'where ffmpeg' : 'command -v ffmpeg';
    const found = execSync(cmd, { encoding: 'utf-8' }).split(/\r?\n/)[0].trim();
    if (found && fs.existsSync(found)) return found;
  } catch {
    // not on PATH — fall through
  }
  return 'ffmpeg'; // last resort: bare command on PATH
}

export const config = {
  // Priority: env (set by Electron to a dynamic free port) -> settings.json -> default
  port: parseInt(process.env.PORT || '', 10)
    || settings.server.port
    || 3001,
  mediaRoot: settings.mediaRoot || detectMediaRoot(),
  tmdbApiKey: settings.tmdb.apiKey || process.env.TMDB_API_KEY || '',
  tmdbBaseUrl: 'https://api.themoviedb.org/3',
  tmdbImageBase: 'https://image.tmdb.org/t/p',
  dataDir: userDataPath
    ? path.join(userDataPath, 'data')
    : path.resolve(__dirname, '../data'),
  logsDir: userDataPath
    ? path.join(path.dirname(getSettingsPath()), 'logs')
    : path.resolve(__dirname, '../logs'),
  ffmpegPath: detectFfmpeg(),
  openSubtitles: {
    apiKey: settings.openSubtitles.apiKey || process.env.OPENSUBTITLES_API_KEY || '',
    username: settings.openSubtitles.username || process.env.OPENSUBTITLES_USERNAME || '',
    password: settings.openSubtitles.password || process.env.OPENSUBTITLES_PASSWORD || '',
    baseUrl: 'https://api.opensubtitles.com/api/v1',
  },
  streaming: {
    chunkSizeBytes: parseInt(process.env.STREAM_CHUNK_SIZE || '10485760', 10),
    timeoutMs: parseInt(process.env.STREAM_TIMEOUT_MS || '30000', 10),
    transcodeCrf: process.env.TRANSCODE_CRF || '23',
    transcodePreset: process.env.TRANSCODE_PRESET || 'ultrafast',
    maxResolution: parseInt(process.env.MAX_RESOLUTION || '1080', 10),
  },
  compression: {
    timeoutMs: parseInt(process.env.ENCODE_TIMEOUT_MS || '7200000', 10),
    ffprobeTimeoutMs: parseInt(process.env.FFPROBE_TIMEOUT_MS || '15000', 10),
    scanConcurrency: parseInt(process.env.SCAN_CONCURRENCY || '5', 10),
  },
  youtube: {
    channelUrl: process.env.YOUTUBE_CHANNEL_URL || '',
    channelName: process.env.YOUTUBE_CHANNEL_NAME || '',
  },
  ollama: {
    // Local LLM used ONLY to resolve ambiguous anime season folders. Disabled via
    // OLLAMA_ENABLED=false. Never required — the scanner falls back to a heuristic.
    enabled: process.env.OLLAMA_ENABLED !== 'false',
    url: process.env.OLLAMA_URL || 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL || 'qwen2.5:7b',
    keepAlive: process.env.OLLAMA_KEEP_ALIVE || '30m',
    timeoutMs: parseInt(process.env.OLLAMA_TIMEOUT_MS || '20000', 10),
  },
};

/**
 * What changed during a refresh. `false` means a field is unchanged.
 * The string is the new value (mediaRoot) / true sentinel (creds, hidden).
 */
export interface ConfigDiff {
  mediaRoot: string | false;
  tmdbApiKey: boolean;
  openSubtitlesApiKey: boolean;
  openSubtitlesUsername: boolean;
  openSubtitlesPassword: boolean;
  portChanged: boolean;
}

/**
 * Re-read settings.json + .env, mutate the `config` object in place, and
 * return a diff describing which fields changed. Caller decides what to
 * rebuild (library, watcher, etc).
 *
 * **Mutates in place** rather than replacing nested objects, because some
 * services capture refs at module load (e.g. openSubtitlesService does
 * `const API = config.openSubtitles`). Replacing would orphan their refs.
 *
 * Port changes are reported but NOT applied — Express is already bound
 * and a port swap needs a full restart. Same priority chain as initial
 * load: env.PORT > settings > default.
 */
export function refreshConfig(): ConfigDiff {
  const fresh = loadSettings();

  const newMediaRoot = fresh.mediaRoot || detectMediaRoot();
  const newTmdb = fresh.tmdb.apiKey || process.env.TMDB_API_KEY || '';
  const newOsKey = fresh.openSubtitles.apiKey || process.env.OPENSUBTITLES_API_KEY || '';
  const newOsUser = fresh.openSubtitles.username || process.env.OPENSUBTITLES_USERNAME || '';
  const newOsPass = fresh.openSubtitles.password || process.env.OPENSUBTITLES_PASSWORD || '';
  const newPort = parseInt(process.env.PORT || '', 10)
    || fresh.server.port
    || 3001;

  const diff: ConfigDiff = {
    mediaRoot: newMediaRoot !== config.mediaRoot ? newMediaRoot : false,
    tmdbApiKey: newTmdb !== config.tmdbApiKey,
    openSubtitlesApiKey: newOsKey !== config.openSubtitles.apiKey,
    openSubtitlesUsername: newOsUser !== config.openSubtitles.username,
    openSubtitlesPassword: newOsPass !== config.openSubtitles.password,
    portChanged: newPort !== config.port,
  };

  config.mediaRoot = newMediaRoot;
  config.tmdbApiKey = newTmdb;
  config.openSubtitles.apiKey = newOsKey;
  config.openSubtitles.username = newOsUser;
  config.openSubtitles.password = newOsPass;
  // config.port intentionally not mutated — server is already bound.

  return diff;
}

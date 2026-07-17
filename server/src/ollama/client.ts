import { config } from '../config.js';
import { metrics } from '../services/metricsService.js';

export interface SeasonResolveInput {
  showTitle: string;
  year?: number;
  tmdbSeasons: { season_number: number; name: string; episode_count: number }[];
  arcFolders: { folderName: string; episodeCount: number; sampleFilenames: string[] }[];
}

export interface SeasonResolveResult {
  folder: string;
  seasonNumber: number | null;
  confidence: number;
}

/** Config gate. Actual reachability is handled by resolveSeasons returning null. */
export function hasOllama(): boolean {
  return config.ollama.enabled;
}

const SYSTEM_PROMPT =
  'You map anime season/arc folders to TMDB season numbers. ' +
  'For each arc folder, pick exactly one season_number from the provided TMDB season list, ' +
  'using the arc/subtitle name and the episode count. ' +
  'Only use season_numbers that appear in the list. If you are unsure, use null. ' +
  'Respond ONLY with the JSON object, no prose.';

// Ollama structured-output JSON schema (passed as `format`).
const FORMAT_SCHEMA = {
  type: 'object',
  properties: {
    mappings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          folder: { type: 'string' },
          seasonNumber: { type: ['integer', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['folder', 'seasonNumber', 'confidence'],
      },
    },
  },
  required: ['mappings'],
};

function buildPrompt(input: SeasonResolveInput): string {
  const seasons = input.tmdbSeasons
    .map((s) => `  season_number=${s.season_number}, name="${s.name}", episodes=${s.episode_count}`)
    .join('\n');
  const folders = input.arcFolders
    .map((f) => `  folder="${f.folderName}", episodes=${f.episodeCount}`)
    .join('\n');
  return (
    `Show: ${input.showTitle}${input.year ? ` (${input.year})` : ''}\n\n` +
    `TMDB seasons:\n${seasons}\n\n` +
    `Arc folders to map:\n${folders}\n\n` +
    `Return {"mappings":[{"folder","seasonNumber","confidence"}...]} covering every arc folder.`
  );
}

export async function resolveSeasons(
  input: SeasonResolveInput
): Promise<SeasonResolveResult[] | null> {
  if (!config.ollama.enabled) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.ollama.timeoutMs);
  try {
    const res = await fetch(`${config.ollama.url.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.ollama.model,
        system: SYSTEM_PROMPT,
        prompt: buildPrompt(input),
        stream: false,
        keep_alive: config.ollama.keepAlive,
        format: FORMAT_SCHEMA,
        options: { temperature: 0, num_ctx: 8192 },
      }),
    });
    if (!res.ok) {
      metrics.log('warn', 'ollama', `season resolve HTTP ${res.status}`);
      return null;
    }
    const envelope = await res.json();
    if (typeof envelope?.response !== 'string') return null;
    const parsed = JSON.parse(envelope.response);
    if (!parsed || !Array.isArray(parsed.mappings)) return null;
    return parsed.mappings.map((m: any) => ({
      folder: String(m.folder),
      seasonNumber: m.seasonNumber === null ? null : Number(m.seasonNumber),
      confidence: typeof m.confidence === 'number' ? m.confidence : 0,
    }));
  } catch (err) {
    metrics.log('warn', 'ollama', `season resolve failed: ${err}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Fire-and-forget model preload so the first real call isn't a cold start. */
export async function warmUp(): Promise<void> {
  if (!config.ollama.enabled) return;
  try {
    await fetch(`${config.ollama.url.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollama.model,
        prompt: '',
        stream: false,
        keep_alive: config.ollama.keepAlive,
      }),
    });
    metrics.log('info', 'ollama', 'model warm-up requested');
  } catch {
    // opportunistic — Ollama may be absent or still starting; never surface.
  }
}

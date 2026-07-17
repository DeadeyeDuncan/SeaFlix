import type { TmdbSeason } from '../tmdb/client.js';

export interface ArcFolder {
  folderName: string;
  episodeCount: number;
}

const ORDINAL_WORDS: Record<string, number> = {
  '1st': 1, first: 1, '2nd': 2, second: 2, '3rd': 3, third: 3,
  '4th': 4, fourth: 4, '5th': 5, fifth: 5, '6th': 6, sixth: 6,
};

/** Normalize to lowercase alnum tokens, dropping [group] tags and punctuation. */
function tokens(s: string): string[] {
  return s
    .replace(/\[[^\]]*\]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Explicit numeric season signal in a folder name, if any. */
function explicitSeasonNumber(folderName: string): number | null {
  const s01 = folderName.match(/\bS(\d{1,2})\b/i);
  if (s01) return parseInt(s01[1]);
  const seasonN = folderName.match(/\bSeason\s+(\d{1,2})\b/i);
  if (seasonN) return parseInt(seasonN[1]);
  for (const t of tokens(folderName)) {
    if (t in ORDINAL_WORDS) return ORDINAL_WORDS[t];
  }
  return null;
}

/** Jaccard token overlap in [0,1]. */
function similarity(a: string, b: string): number {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export function heuristicSeason(
  folder: ArcFolder,
  seasons: TmdbSeason[]
): { seasonNumber: number; confidence: number } | null {
  if (seasons.length === 0) return null;

  // 1) Explicit ordinal / SNN / "Season N" that matches a real TMDB season.
  const explicit = explicitSeasonNumber(folder.folderName);
  if (explicit !== null && seasons.some((s) => s.season_number === explicit)) {
    return { seasonNumber: explicit, confidence: 0.95 };
  }

  // 2) Name similarity, with an episode-count agreement bonus.
  let best: { seasonNumber: number; confidence: number } | null = null;
  for (const s of seasons) {
    let score = similarity(folder.folderName, s.name);
    if (folder.episodeCount > 0 && folder.episodeCount === s.episode_count) {
      score = Math.min(1, score + 0.15);
    }
    if (!best || score > best.confidence) {
      best = { seasonNumber: s.season_number, confidence: score };
    }
  }
  return best;
}

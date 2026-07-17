import { ParsedEpisode } from '../../types/library.js';
import { stripTechSpecs, cleanEpisodeTitle } from './patterns.js';

/**
 * Parse a TV episode filename to extract season, episode, and title info.
 * The showName may be empty if it's not present in the filename (e.g., Edgerunners).
 * In that case, the caller should use the folder name.
 */
export function parseTvFilename(fileName: string): {
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string;
  showNameFromFile?: string;
} | null {
  const name = fileName.replace(/\.(mp4|mkv)$/i, '');

  // Pattern 1: "Show Name - S01E04 - Episode Title (extra) (specs)"
  // Matches: Fallout, The World at War
  const p1 = name.match(/^(.+?)\s*-\s*S(\d{1,2})E(\d{1,2})\s*-\s*(.+?)(?:\s*\([\d\s\-]+\))*(?:\s*\([\w\s\.]+\))*\s*$/);
  if (p1) {
    return {
      showNameFromFile: p1[1].trim(),
      seasonNumber: parseInt(p1[2]),
      episodeNumber: parseInt(p1[3]),
      episodeTitle: stripTechSpecs(p1[4]).trim() || undefined,
    };
  }

  // Pattern 2: "Show.Name.S01E01.specs" (dot-separated, e.g., Peaky Blinders)
  const p2 = name.match(/^(.+?)\.S(\d{1,2})E(\d{1,2})\.(.*)$/);
  if (p2) {
    return {
      showNameFromFile: p2[1].replace(/\./g, ' ').trim(),
      seasonNumber: parseInt(p2[2]),
      episodeNumber: parseInt(p2[3]),
      episodeTitle: undefined, // Title is mixed with specs in dot-separated format
    };
  }

  // Pattern 3: "Show Name S01E01 Episode Title 2160p specs" (space-separated, AKTSK, HotD)
  const p3 = name.match(/^(.+?)\s+S(\d{1,2})E(\d{1,2})(?:\s+(.+?))?$/);
  if (p3) {
    const showName = p3[1].trim();
    let epTitle = p3[4] ? stripTechSpecs(p3[4]).trim() : undefined;
    if (epTitle === '') epTitle = undefined;
    return {
      showNameFromFile: showName,
      seasonNumber: parseInt(p3[2]),
      episodeNumber: parseInt(p3[3]),
      episodeTitle: epTitle,
    };
  }

  // Pattern 4: "S01E01- Episode Title [HASH]" or "S00E01 - Title" (no show name)
  const p4 = name.match(/^S(\d{1,2})E(\d{1,2})\s*-?\s*(.+?)(?:\s*\[[\w\-]+\])?\s*$/);
  if (p4) {
    return {
      showNameFromFile: undefined,
      seasonNumber: parseInt(p4[1]),
      episodeNumber: parseInt(p4[2]),
      episodeTitle: cleanEpisodeTitle(p4[3]) || undefined,
    };
  }

  // Pattern 5: Generic SxxExx anywhere in filename
  const p5 = name.match(/S(\d{1,2})E(\d{1,2})/i);
  if (p5) {
    return {
      showNameFromFile: undefined,
      seasonNumber: parseInt(p5[1]),
      episodeNumber: parseInt(p5[2]),
      episodeTitle: undefined,
    };
  }

  // Pattern 6 (LAST, lowest priority): anime absolute numbering with no SxxExx.
  // "[Anime Time] Haikyu!! 2nd Season - 01" or bare "Bleach 366".
  // Season is unknown here (-1 sentinel); the folder analyzer + TMDB resolver assign it later.
  // showNameFromFile stays undefined — the group-tagged/arc filename is a poor show name.

  // Dashed form: "…Show - 01" (allow an optional trailing "(specs)" like "(1080p)").
  // Require brackets or a 4+ char lead so "Ep - 5" style noise doesn't match. The
  // 1-3 digit capture + end-anchor means a resolution token (e.g. "720p") can never
  // be captured as the episode number, so no separate resolution guard is needed.
  const a1 = name.match(/^(.*\[.*\].*|.{4,})\s*-\s*(\d{1,3})(?:\s*\(.*\))?\s*$/);
  if (a1) {
    return { showNameFromFile: undefined, seasonNumber: -1, episodeNumber: parseInt(a1[2]) };
  }

  // Bare trailing number: "Bleach 366", "[Anime Time] Haikyuu!! 12".
  // Reject when the word before the number is an episode/volume marker (so
  // "Episode 5" stays null) or when the trailing number is a 4-digit year.
  const a2 = name.match(/^(.*\S)\s+(\d{1,3})\s*$/);
  if (a2 && !/\b(19|20)\d{2}\s*$/.test(name)) {
    const leadWord = a2[1].split(/\s+/).pop()!.toLowerCase().replace(/[^a-z]/g, '');
    const MARKER_WORDS = new Set(['episode', 'ep', 'part', 'pt', 'vol', 'volume', 'chapter', 'ch', 'disc', 'season', 'movie', 'ova', 'ona']);
    if (!MARKER_WORDS.has(leadWord)) {
      return { showNameFromFile: undefined, seasonNumber: -1, episodeNumber: parseInt(a2[2]) };
    }
  }

  return null;
}

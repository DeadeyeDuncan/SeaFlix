import fs from 'fs';
import path from 'path';
import { ScannedFile, ParsedEpisode } from '../types/library.js';
import { parseTvFilename } from './parsers/tvParser.js';
import { parseMovieFilename } from './parsers/movieParser.js';
import { cleanTitle, stripTechSpecs, stripParenthetical, extractYear } from './parsers/patterns.js';
import type { Movie, TvShow, Episode, Season, SubtitleTrack } from '../types/library.js';
import crypto from 'crypto';

const SEASON_REGEX = /^Season\s+(\d+)$/i;
// Per-season descriptor folders: "Game.of.Thrones.S01.1080p.BluRay.HEVC..." → structural
const SEASON_DESCRIPTOR_REGEX = /\.S(\d{1,2})\./i;
// Space-separated per-season folders: "Futurama Season 1 S01 DVDRip x264" → structural
const SEASON_FOLDER_REGEX = /\bSeason\s+\d+\b.*\bS(\d{1,2})\b/i;
// Bare trailing season tag: "BoJack Horseman (2014) S01" → structural
const BARE_SEASON_SUFFIX_REGEX = /\bS(\d{1,2})\s*$/i;
const SPECIALS_NAMES = new Set(['specials', 'special']);
const PASSTHROUGH_FOLDERS = new Set(['watched']);
// Passthrough "Version 1.0" / "Version 2" folders used in some torrent packs
const VERSION_FOLDER_REGEX = /^Version\s+\d+(\.\d+)?$/i;

// Multi-season pack container, e.g. "Breaking Bad Season 1-5 S01-S05" or "Haikyuu!! S1-S4".
const MULTI_SEASON = /Season\s+\d+\s*-\s*\d+|S\d{1,2}\s*-\s*S\d{1,2}/i;

// Strip a trailing multi-season range (and anything after it) from a folder name:
// "Game of Thrones (2011) Season 1-7 S01-S07 Steelbook" -> "Game of Thrones (2011)".
// Shared by determineShow's container early-return and its existing show-name cleanup.
function stripMultiSeasonRange(name: string): string {
  return name
    .replace(/\s*Season\s+\d+\s*-\s*\d+.*/i, '')
    .replace(/\s*S\d{1,2}\s*-\s*S\d{1,2}.*/i, '')
    .trim();
}

function makeId(relativePath: string): string {
  return crypto.createHash('md5').update(relativePath).digest('hex').slice(0, 12);
}

export interface AnalysisResult {
  movies: Movie[];
  shows: Map<string, {
    title: string;
    folderPath: string;
    year?: number;
    episodes: Episode[];
  }>;
}

export function analyzeLibrary(
  videos: ScannedFile[],
  subtitles: Map<string, string[]>,
  mediaRoot: string
): AnalysisResult {
  const movies: Movie[] = [];
  const showMap = new Map<string, {
    title: string;
    folderPath: string;
    year?: number;
    episodes: Episode[];
  }>();

  for (const file of videos) {
    const parts = file.relativePath.split('/');
    // parts[0] is "Movies" or "TV Shows"

    if (parts[0] === 'Movies') {
      const parsed = parseMovieFilename(file.filePath, file.fileName);
      movies.push({
        id: makeId(file.relativePath),
        type: 'movie',
        title: parsed.title,
        year: parsed.year,
        filePath: file.filePath,
        fileName: file.fileName,
        fileExtension: file.extension,
        fileSizeMB: file.sizeMB,
        canPlayInBrowser: file.extension === '.mp4' && !/[hx]\.?265|hevc/i.test(file.fileName),
        subtitles: [],
      });
      continue;
    }

    // TV Shows handling
    if (parts[0] === 'TV Shows' && parts.length >= 2) {
      const tvResult = analyzeTvFile(file, parts, subtitles, mediaRoot);
      if (tvResult) {
        const { showKey, showTitle, showFolder, year, episode } = tvResult;
        if (!showMap.has(showKey)) {
          showMap.set(showKey, {
            title: showTitle,
            folderPath: showFolder,
            year,
            episodes: [],
          });
        }
        showMap.get(showKey)!.episodes.push(episode);
      }
    }
  }

  return { movies, shows: showMap };
}

function analyzeTvFile(
  file: ScannedFile,
  parts: string[],
  subtitles: Map<string, string[]>,
  mediaRoot: string
): {
  showKey: string;
  showTitle: string;
  showFolder: string;
  year?: number;
  episode: Episode;
} | null {
  // Parse the filename for season/episode info
  const parsed = parseTvFilename(file.fileName);
  if (!parsed) return null;

  // Determine the show identity from the folder structure
  // parts = ["TV Shows", folder1, folder2?, folder3?, ..., filename]
  // We need to figure out which folder represents the show

  const folderParts = parts.slice(1, -1); // Remove "TV Shows" and filename
  const { showKey, showTitle, showFolder, year, seasonFolder } = determineShow(folderParts, parsed, file, mediaRoot);

  // Determine season number
  let seasonNumber = parsed.seasonNumber;

  // Check folder path for season info
  // Multi-season pack regex — skip these folders for season detection
  for (const folder of folderParts) {
    // Skip multi-season pack folders (e.g., "Breaking Bad Season 1-5 S01-S05 ...")
    if (MULTI_SEASON.test(folder)) continue;

    // Don't break — let the deepest (most specific) folder win.
    // e.g. "BoJack Horseman (2014) S01/Specials/" → Specials overrides S01.
    const seasonMatch = folder.match(SEASON_REGEX);
    if (seasonMatch) {
      seasonNumber = parseInt(seasonMatch[1]);
      continue;
    }
    // Per-season descriptor folders: "Game.of.Thrones.S01.1080p.BluRay..."
    const descriptorMatch = folder.match(SEASON_DESCRIPTOR_REGEX);
    if (descriptorMatch) {
      seasonNumber = parseInt(descriptorMatch[1]);
      continue;
    }
    // Space-separated per-season folders: "Futurama Season 1 S01 DVDRip x264"
    const seasonFolderMatch = folder.match(SEASON_FOLDER_REGEX);
    if (seasonFolderMatch) {
      seasonNumber = parseInt(seasonFolderMatch[1]);
      continue;
    }
    // Bare trailing season tag: "BoJack Horseman (2014) S01"
    const bareSuffixMatch = folder.match(BARE_SEASON_SUFFIX_REGEX);
    if (bareSuffixMatch) {
      seasonNumber = parseInt(bareSuffixMatch[1]);
      continue;
    }
    if (SPECIALS_NAMES.has(folder.toLowerCase())) {
      seasonNumber = 0;
      continue;
    }
  }

  // Anime unresolved-season handling: the parser returns -1 when the filename has
  // no season. NEVER store -1 as the visible season — it would render as
  // "Season -1" on the client when there is no TMDB key or before enrichment runs.
  // Default to season 1 and keep the arc folder as the resolution signal; the TMDB
  // resolver (matcher.resolveUnresolvedSeasons) overwrites seasonNumber later,
  // keying off seasonFolder rather than the sentinel.
  let episodeSeasonFolder: string | undefined;
  if (seasonNumber === -1) {
    episodeSeasonFolder = seasonFolder;
    seasonNumber = 1;
  }

  // Find subtitles for this episode
  const episodeBase = file.fileName.replace(/\.(mp4|mkv)$/i, '');
  const srtFiles = subtitles.get(episodeBase) || [];
  const subtitleTracks: SubtitleTrack[] = srtFiles.map((srtPath, idx) => {
    const srtName = path.basename(srtPath);
    const langMatch = srtName.match(/(?:^\d+_)?(\w+)\.srt$/i);
    const language = langMatch ? langMatch[1] : 'Unknown';
    // Capitalize first letter
    const displayLang = language.charAt(0).toUpperCase() + language.slice(1).toLowerCase();
    return {
      language: displayLang,
      filePath: srtPath,
      label: `${displayLang} (Track ${idx + 1})`,
    };
  });

  const episode: Episode = {
    id: makeId(file.relativePath),
    type: 'tvshow',
    title: parsed.episodeTitle || `Episode ${parsed.episodeNumber}`,
    filePath: file.filePath,
    fileName: file.fileName,
    fileExtension: file.extension,
    fileSizeMB: file.sizeMB,
    canPlayInBrowser: file.extension === '.mp4' && !/[hx]\.?265|hevc/i.test(file.fileName),
    showId: showKey,
    seasonNumber,
    episodeNumber: parsed.episodeNumber,
    episodeTitle: parsed.episodeTitle,
    seasonFolder: episodeSeasonFolder,
    subtitles: subtitleTracks,
  };

  return { showKey, showTitle, showFolder, year, episode };
}

function determineShow(
  folderParts: string[],
  parsed: ReturnType<typeof parseTvFilename> & {},
  file: ScannedFile,
  mediaRoot: string
): { showKey: string; showTitle: string; showFolder: string; year?: number; seasonFolder?: string } {
  // Simple case: "TV Shows/ShowName/file.ext" (1 folder level)
  // Could be the show directly contains episodes (e.g., Edgerunners-like but under CyberPunk)

  // Check if a folder is a "Season X", "Specials", or "Watched" folder
  const isStructuralFolder = (name: string) => {
    return SEASON_REGEX.test(name) ||
           SPECIALS_NAMES.has(name.toLowerCase()) ||
           PASSTHROUGH_FOLDERS.has(name.toLowerCase()) ||
           SEASON_DESCRIPTOR_REGEX.test(name) ||
           SEASON_FOLDER_REGEX.test(name) ||
           VERSION_FOLDER_REGEX.test(name) ||
           BARE_SEASON_SUFFIX_REGEX.test(name);
  };

  // Multi-season anime/pack container: the show is ALWAYS the top container folder,
  // and its immediate child is a season/arc boundary. This overrides the
  // "deepest non-structural folder = show" walk, which would otherwise split
  // each arc subfolder into a separate show.
  if (MULTI_SEASON.test(folderParts[0])) {
    let name = stripMultiSeasonRange(folderParts[0]);
    name = stripTechSpecs(cleanTitle(name));
    const ext = extractYear(name);
    const showKey = makeId('TV Shows/' + folderParts[0]);
    const showFolder = path
      .join(mediaRoot, 'TV Shows', folderParts[0])
      .replace(/\\/g, '/');
    return {
      showKey,
      showTitle: stripParenthetical(ext.title),
      showFolder,
      year: ext.year,
      seasonFolder: folderParts.length > 1 ? folderParts[1] : undefined,
    };
  }

  // Walk through folder parts to find the show folder
  // The show is the deepest non-structural folder
  let showFolderIndex = 0;
  let showFolderName = folderParts[0];

  // Check if this is a grouping container situation
  // A grouping container has subfolders that are NOT Season/Specials/Watched
  // For example: "Game of Thrones/HotD/" or "CyberPunk/Edgerunners/"
  for (let i = folderParts.length - 1; i >= 0; i--) {
    if (!isStructuralFolder(folderParts[i])) {
      showFolderIndex = i;
      showFolderName = folderParts[i];
      break;
    }
  }

  // Clean multi-season pack folder names when the show folder itself carries a range.
  if (MULTI_SEASON.test(showFolderName)) {
    showFolderName = stripMultiSeasonRange(showFolderName);
  }

  // Clean the show folder name (dots to spaces, strip tech specs)
  showFolderName = cleanTitle(showFolderName);
  showFolderName = stripTechSpecs(showFolderName);
  const yearExtracted = extractYear(showFolderName);
  let showTitle = stripParenthetical(yearExtracted.title);
  const year = yearExtracted.year;

  // If the filename has a fuller show name, prefer it for display
  // e.g., folder is "HotD" but filename says "House Of The Dragon"
  if (parsed.showNameFromFile) {
    // Clean the file-derived name (strip year, tech specs)
    const cleanedFileName = stripParenthetical(extractYear(parsed.showNameFromFile).title);
    const folderLower = showFolderName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const fileLower = cleanedFileName.toLowerCase().replace(/[^a-z0-9]/g, '');

    // Use file-derived name if it's significantly longer/more descriptive
    if (fileLower.length > folderLower.length + 3) {
      showTitle = cleanedFileName;
    }
  }

  // For shows where filename has no show name (e.g., Edgerunners),
  // combine parent folder names if there are multiple levels
  if (!parsed.showNameFromFile && folderParts.length > 1) {
    // Combine non-structural folder names: "CyberPunk" + "Edgerunners" -> "Cyberpunk Edgerunners"
    const nameParts = folderParts.filter(f => !isStructuralFolder(f));
    if (nameParts.length > 1) {
      showTitle = nameParts.join(' ');
    }
  }

  // Build the show folder path
  const showFolderPath = path.join(
    mediaRoot,
    'TV Shows',
    ...folderParts.slice(0, showFolderIndex + 1)
  ).replace(/\\/g, '/');

  // Use the folder path as a stable key
  const showKey = makeId(
    'TV Shows/' + folderParts.slice(0, showFolderIndex + 1).join('/')
  );

  return { showKey, showTitle, showFolder: showFolderPath, year, seasonFolder: undefined };
}

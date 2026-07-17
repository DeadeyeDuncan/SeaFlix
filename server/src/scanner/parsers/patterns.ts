/**
 * Clean a filename or folder name for TMDB searching.
 * Removes technical specs, release group tags, file extensions, etc.
 */
export function cleanTitle(name: string): string {
  return name
    .replace(/\.(mp4|mkv|avi|mov)$/i, '')  // remove extension
    .replace(/\./g, ' ')                    // dots to spaces
    .replace(/\s*\[[\w\-]+\]\s*/g, ' ')    // remove [bracketed] tags (hashes, groups, SEV, etc.)
    .replace(/\s*-\s*$/, '')               // trailing dash
    .replace(/\s+/g, ' ')                  // normalize whitespace
    .trim();
}

/**
 * Remove technical specs from a title string.
 * Strips resolution, codec, source, platform, HDR, edition, and release group info.
 * Designed to be extended: add new tokens to the relevant group as they surface.
 */
export function stripTechSpecs(title: string): string {
  return title
    // Resolution
    .replace(/\b(4320p|2160p|1080p|720p|480p|360p)\b.*$/i, '')
    // Source / release type
    .replace(/\b(BluRay|Blu-Ray|BDRip|BRRip|WEB-DL|WEBRip|WEB|HDTV|HDRip|REMUX|DVDRip|DVDSCR|HDCAM|PROPER|REPACK)\b.*$/i, '')
    // Video codec
    .replace(/\b(AV1|VP9|x264|x265|HEVC|H\.?264|H\.?265|AVC|XviD|XVID|DivX|DIVX)\b.*$/i, '')
    // Audio codec
    .replace(/\b(TrueHD|FLAC|EAC3|DTS-HD|DTS-X|DTS|Atmos|AC3|AAC|DDP?5\.1|DD5\.1)\b.*$/i, '')
    // Streaming platforms
    .replace(/\b(HMAX|AMZN|NF|DSNP|PCOK|CRAV|ATVP|STAN|HULU|PMTP|MAX|SHO|TUBI)\b.*$/i, '')
    // HDR / color formats (DV = Dolby Vision short alias)
    .replace(/\b(HDR10\+|HDR10|HDR|HLG|SDR|DoVi|DV|10bit|12bit)\b.*$/i, '')
    // Edition tags — typically appear after title+year in filenames
    .replace(/\b(Extended|Theatrical|Unrated|Director[s']?[\s.]?Cut|Remastered|IMAX|Open[\s.]Matte)\b.*$/i, '')
    // Language / localization noise
    .replace(/\b(MULTi|DUBBED|SUBBED|INTERNAL)\b.*$/i, '')
    // Release group at end (e.g., "-FGT", "-NTb")
    .replace(/\s*-\s*\w+$/, '')
    // Trailing dash
    .replace(/\s*-\s*$/, '')
    // Noise words
    .replace(/\bComplete\b\s*/i, '')
    .trim();
}

/**
 * Remove parenthetical content from a string.
 * e.g., "A Knight of the Seven(Nine) Kingdoms" -> "A Knight of the Seven Kingdoms"
 */
export function stripParenthetical(name: string): string {
  return name.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Extract a year from a string if present.
 * Supports: "Title (2008)", "Title [2008]", "Title.2008.BluRay"
 */
export function extractYear(name: string): { title: string; year?: number } {
  const maxYear = new Date().getFullYear() + 2;
  const isValidYear = (y: number) => y >= 1900 && y <= maxYear;

  // Match year in parentheses: "The World at War (1973)"
  const parenYear = name.match(/^(.+?)\s*\((\d{4})\)\s*(.*)$/);
  if (parenYear) {
    const y = parseInt(parenYear[2]);
    if (isValidYear(y)) {
      const rest = parenYear[3]?.trim();
      return { title: parenYear[1].trim() + (rest ? ' ' + rest : ''), year: y };
    }
  }
  // Match year in square brackets: "My Neighbor Totoro [1988] 1080p"
  const bracketYear = name.match(/^(.+?)\s*\[(\d{4})\]\s*(.*)$/);
  if (bracketYear) {
    const y = parseInt(bracketYear[2]);
    if (isValidYear(y)) {
      return { title: bracketYear[1].trim(), year: y };
    }
  }
  // Match year after dots/spaces: "Ponyo.2008.BluRay"
  const dotYear = name.match(/^(.+?)[\.\s](\d{4})[\.\s]/);
  if (dotYear && isValidYear(parseInt(dotYear[2]))) {
    return { title: dotYear[1].replace(/\./g, ' ').replace(/,\s*$/, '').trim(), year: parseInt(dotYear[2]) };
  }
  return { title: name };
}

/**
 * Clean an episode title — strip leading dashes and tech specs.
 */
export function cleanEpisodeTitle(title: string): string {
  return title
    .replace(/^\s*-\s*/, '')   // leading dash
    .trim();
}

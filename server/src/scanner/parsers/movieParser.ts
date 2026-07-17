import { ParsedMovie } from '../../types/library.js';
import { cleanTitle, stripTechSpecs, stripParenthetical, extractYear } from './patterns.js';

export function parseMovieFilename(filePath: string, fileName: string): ParsedMovie {
  // Remove extension
  let name = fileName.replace(/\.(mp4|mkv)$/i, '');

  // Try to extract year first (handles "Ponyo.2008.BluRay.1080p", "Totoro [1988] 1080p")
  const { title: preYearTitle, year } = extractYear(name);

  if (year) {
    // Clean, then strip parenthetical BEFORE tech specs to avoid partial matches
    // e.g., "(BD 1080p HI10 FLAC)" — stripTechSpecs would match "1080p" mid-paren
    let title = cleanTitle(preYearTitle);
    title = stripParenthetical(title);
    title = stripTechSpecs(title);
    return {
      title: title.trim(),
      year,
      filePath,
      fileName,
    };
  }

  // No year found — strip parenthetical before tech specs (same reason as above)
  let title = cleanTitle(name);
  title = stripParenthetical(title);
  title = stripTechSpecs(title);

  return {
    title: title.trim(),
    filePath,
    fileName,
  };
}

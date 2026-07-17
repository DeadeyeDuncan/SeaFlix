import { Router, Request, Response } from 'express';
import { cleanTitle, stripTechSpecs, stripParenthetical, extractYear } from '../scanner/parsers/patterns.js';
import { parseMovieFilename } from '../scanner/parsers/movieParser.js';
import { parseTvFilename } from '../scanner/parsers/tvParser.js';

export const debugRouter = Router();

/**
 * GET /api/debug/parse?filename=...&type=movie|tv
 *
 * Returns a step-by-step breakdown of filename parsing.
 * Useful for testing new filenames without touching code.
 */
debugRouter.get('/parse', (req: Request, res: Response) => {
  const filename = req.query.filename as string;
  const type = (req.query.type as string) ?? 'movie';

  if (!filename) {
    res.status(400).json({ error: 'Missing required query param: filename' });
    return;
  }

  if (type === 'tv') {
    const result = parseTvFilename(filename);
    res.json({
      input: filename,
      type: 'tv',
      result: result ?? null,
      note: result ? undefined : 'No TV pattern matched',
    });
    return;
  }

  // Movie: expose each pipeline stage
  const nameNoExt = filename.replace(/\.(mp4|mkv|avi|mov)$/i, '');
  const afterCleanTitle = cleanTitle(nameNoExt);
  const afterExtractYear = extractYear(nameNoExt);
  const afterStripParenthetical = stripParenthetical(afterExtractYear.title);
  const afterStripTechSpecs = stripTechSpecs(afterStripParenthetical);

  const finalResult = parseMovieFilename(`/fake/path/${filename}`, filename);

  res.json({
    input: filename,
    type: 'movie',
    steps: {
      removeExtension: nameNoExt,
      cleanTitle: afterCleanTitle,
      extractYear: afterExtractYear,
      stripParenthetical: afterStripParenthetical,
      stripTechSpecs: afterStripTechSpecs,
    },
    result: finalResult,
  });
});


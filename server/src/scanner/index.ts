import { config } from '../config.js';
import { walkMediaFiles } from './fileWalker.js';
import { analyzeLibrary } from './folderAnalyzer.js';
import { matchAllWithTmdb } from '../tmdb/matcher.js';
import { hasTmdbKey } from '../tmdb/client.js';
import { libraryService } from '../services/libraryService.js';
import { metrics } from '../services/metricsService.js';
import { probeEmbeddedSubtitles } from './subtitleProber.js';
import * as scanStatus from '../services/scanStatusService.js';

// Generation counter: prevents stale enrichment tasks from overwriting newer scan results
let scanGeneration = 0;

export async function scanLibrary(): Promise<void> {
  const gen = ++scanGeneration;
  metrics.log('info', 'scanner', 'Scanning media library...');
  const startTime = Date.now();
  scanStatus.beginScan();

  try {
    // Step 1: Walk the filesystem
    const { videos, subtitles } = walkMediaFiles(config.mediaRoot);
    metrics.log('info', 'scanner', `Found ${videos.length} video files`);

    // Step 2: Analyze folder structure and parse filenames
    const { movies, shows } = analyzeLibrary(videos, subtitles, config.mediaRoot);
    metrics.log('info', 'scanner', `Parsed: ${movies.length} movies, ${shows.size} TV shows`);

    // Step 3: Build library immediately so the server is usable right away
    libraryService.setMovies(movies);
    libraryService.setShows(shows);

    const elapsed = Date.now() - startTime;
    metrics.log('info', 'scanner', `Library loaded in ${elapsed}ms (without metadata/subtitles)`);

    // Step 4: Enrich in background — probe subtitles and fetch TMDB metadata in parallel
    // These run after the server starts listening so startup isn't blocked.
    const subtitleTask = (async () => {
      try {
        metrics.log('info', 'scanner', 'Probing embedded subtitles...');
        await probeEmbeddedSubtitles(movies, shows);
        if (gen !== scanGeneration) {
          metrics.log('info', 'scanner', 'Subtitle enrichment skipped — newer scan superseded this one');
          return;
        }
        libraryService.setMovies(movies);
        libraryService.setShows(shows);
        const subElapsed = Date.now() - startTime;
        metrics.log('info', 'scanner', `Embedded subtitles probed in ${subElapsed}ms`);
      } catch (err) {
        metrics.log('error', 'scanner', `Subtitle probing failed: ${err}`);
      }
    })();

    const tmdbTask = (async () => {
      if (hasTmdbKey()) {
        scanStatus.beginEnrich(movies.length + shows.size);
        try {
          await matchAllWithTmdb(movies, shows, () => scanStatus.tickEnriched());
          if (gen !== scanGeneration) {
            metrics.log('info', 'scanner', 'TMDB enrichment skipped — newer scan superseded this one');
            return;
          }
          libraryService.setMovies(movies);
          libraryService.setShows(shows);
          metrics.log('info', 'tmdb', 'TMDB metadata loaded');
        } catch (err) {
          metrics.log('error', 'tmdb', `TMDB matching failed: ${err}`);
        } finally {
          // Only the current generation owns the gate — a superseded run must not
          // flip "ready" while a newer scan is still enriching.
          if (gen === scanGeneration) scanStatus.markReady();
        }
      } else {
        console.log('[scanner] No TMDB API key — skipping metadata enrichment');
        if (gen === scanGeneration) scanStatus.markReady();
      }
    })();

    // subtitleTask and tmdbTask are fire-and-forget IIFEs with their own try-catch;
    // no need to await or chain them — server startup continues immediately.
    void subtitleTask;
    void tmdbTask;
  } catch (err) {
    // A synchronous scan failure (e.g. the media root became unreachable) must
    // not leave the status stuck on "scanning" — a later client reload would
    // then be trapped on the skeleton forever. Release the gate. Generation
    // guard so a superseded run can't clobber a newer scan's status.
    if (gen === scanGeneration) scanStatus.setError();
    throw err;
  }
}

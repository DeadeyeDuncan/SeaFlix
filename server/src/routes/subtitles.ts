import { Router } from 'express';
import fs from 'fs';
import { execFile } from 'child_process';
import { config } from '../config.js';
import { libraryService } from '../services/libraryService.js';
import { searchSubtitles, downloadSubtitle, buildSubtitlePath } from '../services/openSubtitlesService.js';
import { metrics } from '../services/metricsService.js';
import { clampInt, sanitizeString } from '../utils/validate.js';
import type { Episode, Movie, SubtitleTrack, TvShow } from '../types/library.js';

export const subtitlesRouter = Router();

/**
 * Convert SRT to WebVTT format.
 */
function srtToVtt(srt: string): string {
  let vtt = 'WEBVTT\n\n';
  vtt += srt
    .replace(/\r\n/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2'); // Replace , with . in timestamps
  return vtt;
}

/**
 * Search OpenSubtitles for a media item.
 * GET /api/subtitles/search/:id?languages=en
 * Must be registered BEFORE /:id/:trackIndex to avoid route collision.
 */
subtitlesRouter.get('/search/:id', async (req, res) => {
  try {
    const item = libraryService.getById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });

    const languages = sanitizeString(req.query.languages, 50) || 'en';

    const mediaName = item.type === 'movie' ? (item as Movie).title : `${libraryService.getShowById((item as Episode).showId)?.title || ''} S${(item as Episode).seasonNumber}E${(item as Episode).episodeNumber}`;

    if (item.type === 'movie') {
      const movie = item as Movie;
      const results = await searchSubtitles({
        tmdbId: movie.tmdbId,
        query: !movie.tmdbId ? movie.title : undefined,
        type: 'movie',
        languages,
      });
      metrics.log('info', 'subtitle', `Searched subtitles for "${mediaName}" (${languages}) — ${results.length} results`);
      return res.json({ results });
    }

    // TV episode
    const episode = item as Episode;
    const show = libraryService.getShowById(episode.showId);
    const results = await searchSubtitles({
      tmdbId: show?.tmdbId,
      query: !show?.tmdbId ? show?.title : undefined,
      season: episode.seasonNumber,
      episode: episode.episodeNumber,
      type: 'episode',
      languages,
    });
    metrics.log('info', 'subtitle', `Searched subtitles for "${mediaName}" (${languages}) — ${results.length} results`);
    return res.json({ results });
  } catch (err: any) {
    metrics.log('error', 'subtitle', `Subtitle search failed: ${err.message}`);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Download a subtitle from OpenSubtitles and save it next to the video file.
 * POST /api/subtitles/download/:id
 * Body: { fileId: number, language: string, release: string }
 */
subtitlesRouter.post('/download/:id', async (req, res) => {
  try {
    const item = libraryService.getById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Media not found' });

    const { fileId, language, release } = req.body;
    if (!fileId) return res.status(400).json({ error: 'fileId is required' });
    if (typeof fileId !== 'number') return res.status(400).json({ error: 'fileId must be a number' });

    const mediaName = item.type === 'movie' ? (item as Movie).title : `${libraryService.getShowById((item as Episode).showId)?.title || ''} S${(item as Episode).seasonNumber}E${(item as Episode).episodeNumber}`;
    metrics.log('info', 'subtitle', `Downloading subtitle for "${mediaName}" — ${language || 'en'} (${release || 'unknown'})`);

    const savePath = buildSubtitlePath(item.filePath, language || 'en', release || 'opensubtitles');
    await downloadSubtitle(fileId, savePath);

    // Add the new subtitle track to the in-memory library
    const label = `${language?.toUpperCase() || 'EN'} - ${release || 'Downloaded'}`;
    const newTrack: SubtitleTrack = {
      language: language || 'en',
      filePath: savePath,
      label,
    };

    if (item.type === 'movie') {
      (item as Movie).subtitles.push(newTrack);
    } else {
      (item as Episode).subtitles.push(newTrack);
    }

    // Return the new track index so the client can select it immediately
    const subtitles = item.type === 'movie'
      ? (item as Movie).subtitles
      : (item as Episode).subtitles;
    const trackIndex = subtitles.length - 1;

    metrics.log('info', 'subtitle', `Downloaded subtitle for "${mediaName}" — saved as ${label}`);
    return res.json({ success: true, trackIndex, label, savePath });
  } catch (err: any) {
    metrics.log('error', 'subtitle', `Subtitle download failed: ${err.message}`);
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Get a subtitle track as WebVTT.
 * GET /api/subtitles/:id/:trackIndex
 */
subtitlesRouter.get('/:id/:trackIndex', (req, res) => {
  const item = libraryService.getById(req.params.id);
  if (!item) {
    return res.status(404).json({ error: 'Media not found' });
  }

  // Support both episodes and movies
  let subtitles: SubtitleTrack[] = [];
  if (item.type === 'tvshow') {
    subtitles = (item as Episode).subtitles;
  } else if (item.type === 'movie') {
    subtitles = (item as Movie).subtitles || [];
  }

  const trackIndex = clampInt(req.params.trackIndex, 0, 99, -1);
  if (trackIndex < 0 || trackIndex >= subtitles.length) {
    return res.status(404).json({ error: 'Subtitle track not found' });
  }
  const track = subtitles[trackIndex];

  res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');

  // Handle embedded subtitles — extract on-the-fly with ffmpeg
  if (track.embedded && track.mediaFilePath && track.streamIndex !== undefined) {
    const ffmpegPath = config.ffmpegPath;
    execFile(ffmpegPath, [
      '-v', 'quiet',
      '-i', track.mediaFilePath,
      '-map', `0:${track.streamIndex}`,
      '-f', 'webvtt',
      '-',
    ], { timeout: 15000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      if (err) {
        // Fallback: try SRT output and convert
        execFile(ffmpegPath, [
          '-v', 'quiet',
          '-i', track.mediaFilePath!,
          '-map', `0:${track.streamIndex}`,
          '-f', 'srt',
          '-',
        ], { timeout: 15000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err2, stdout2) => {
          if (err2) {
            return res.status(500).json({ error: 'Failed to extract subtitle' });
          }
          res.send(srtToVtt(stdout2));
        });
        return;
      }
      res.send(stdout);
    });
    return;
  }

  // Handle external SRT files
  if (!fs.existsSync(track.filePath)) {
    return res.status(404).json({ error: 'Subtitle file not found on disk' });
  }

  const srtContent = fs.readFileSync(track.filePath, 'utf-8');
  const vttContent = srtToVtt(srtContent);
  res.send(vttContent);
});

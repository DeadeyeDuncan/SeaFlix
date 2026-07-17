// Probe video files for embedded subtitle streams using ffprobe

import type { Movie, Episode, SubtitleTrack } from '../types/library.js';
import { probeSubtitles, type SubtitleStream } from '../utils/ffprobe.js';

/** Convert ISO 639-2/3 language codes to human-readable names */
function langCodeToName(code: string): string {
  const map: Record<string, string> = {
    eng: 'English', en: 'English',
    spa: 'Spanish', es: 'Spanish',
    fre: 'French', fra: 'French', fr: 'French',
    ger: 'German', deu: 'German', de: 'German',
    ita: 'Italian', it: 'Italian',
    por: 'Portuguese', pt: 'Portuguese',
    jpn: 'Japanese', ja: 'Japanese',
    chi: 'Chinese', zho: 'Chinese', zh: 'Chinese',
    kor: 'Korean', ko: 'Korean',
    ara: 'Arabic', ar: 'Arabic',
    rus: 'Russian', ru: 'Russian',
    hin: 'Hindi', hi: 'Hindi',
    und: 'Unknown',
  };
  return map[code.toLowerCase()] || code.charAt(0).toUpperCase() + code.slice(1).toLowerCase();
}

function buildEmbeddedTracks(streams: SubtitleStream[], mediaFilePath: string, existingCount: number): SubtitleTrack[] {
  // Only include text-based subtitle codecs (skip bitmap-based like dvd_subtitle, hdmv_pgs)
  const textCodecs = new Set(['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);

  return streams
    .filter(s => textCodecs.has(s.codec))
    .map((s, i) => {
      const lang = s.language ? langCodeToName(s.language) : 'Unknown';
      const title = s.title || '';
      const label = title
        ? `${lang} - ${title} (Track ${existingCount + i + 1})`
        : `${lang} (Track ${existingCount + i + 1})`;

      return {
        language: lang,
        filePath: `embedded:${s.index}`,
        label,
        embedded: true,
        streamIndex: s.index,
        mediaFilePath,
      };
    });
}

export async function probeEmbeddedSubtitles(
  movies: Movie[],
  shows: Map<string, { title: string; folderPath: string; year?: number; episodes: Episode[] }>
): Promise<void> {
  // Collect all media items to probe
  const items: { filePath: string; addTracks: (tracks: SubtitleTrack[]) => void }[] = [];

  for (const movie of movies) {
    if (!movie.subtitles) movie.subtitles = [];
    items.push({
      filePath: movie.filePath,
      addTracks: (tracks) => { movie.subtitles.push(...tracks); },
    });
  }

  for (const show of shows.values()) {
    for (const ep of show.episodes) {
      items.push({
        filePath: ep.filePath,
        addTracks: (tracks) => { ep.subtitles.push(...tracks); },
      });
    }
  }

  // Probe in batches of 10 for reasonable speed
  const batchSize = 10;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    await Promise.all(batch.map(async (item) => {
      const streams = await probeSubtitles(item.filePath);
      if (streams.length > 0) {
        const tracks = buildEmbeddedTracks(streams, item.filePath, 0);
        item.addTracks(tracks);
      }
    }));
  }
}

import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { Movie, TvShow } from '../../stores/libraryStore';
import { TMDB_IMG } from '../../utils/constants';

interface TimelineEntry {
  id: string;
  title: string;
  type: 'movie' | 'tvshow';
  releaseDate: string;
  year: number;
  posterPath: string | null;
  rating?: number;
}

interface Props {
  movies: Movie[];
  tvShows: TvShow[];
}

export default function ReleaseTimeline({ movies, tvShows }: Props) {
  const navigate = useNavigate();

  const entries = useMemo(() => {
    const items: TimelineEntry[] = [];

    for (const m of movies) {
      const rd = m.tmdbData?.releaseDate;
      if (!rd) continue;
      items.push({
        id: m.id,
        title: m.title,
        type: 'movie',
        releaseDate: rd,
        year: parseInt(rd.slice(0, 4)),
        posterPath: m.tmdbData?.posterPath || null,
        rating: m.tmdbData?.rating,
      });
    }

    for (const s of tvShows) {
      const rd = s.tmdbData?.releaseDate;
      if (!rd) continue;
      items.push({
        id: s.id,
        title: s.title,
        type: 'tvshow',
        releaseDate: rd,
        year: parseInt(rd.slice(0, 4)),
        posterPath: s.tmdbData?.posterPath || null,
        rating: s.tmdbData?.rating,
      });
    }

    return items.sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  }, [movies, tvShows]);

  // Group by decade
  const decades = useMemo(() => {
    const map = new Map<string, TimelineEntry[]>();
    for (const e of entries) {
      const decade = `${Math.floor(e.year / 10) * 10}s`;
      if (!map.has(decade)) map.set(decade, []);
      map.get(decade)!.push(e);
    }
    return [...map.entries()];
  }, [entries]);

  if (entries.length === 0) return null;

  const earliest = entries[0].year;
  const latest = entries[entries.length - 1].year;
  const span = Math.max(latest - earliest, 1);

  return (
    <div className="release-timeline" style={{
      position: 'fixed',
      right: 10,
      top: 'var(--nav-height)',
      bottom: 0,
      width: 52,
      zIndex: 40,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      paddingTop: '1.5rem',
      paddingBottom: '1.5rem',
    }}>
      {/* Background removed — fully transparent */}

      {/* The vertical line */}
      <div style={{
        position: 'relative',
        width: 2,
        flexGrow: 1,
        background: 'var(--accent-timeline-gradient)',
        borderRadius: 1,
      }}>
        {/* Decade markers */}
        {decades.map(([decade], i) => {
          const decadeYear = parseInt(decade);
          const pos = ((decadeYear - earliest) / span) * 100;
          return (
            <motion.div
              key={decade}
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.5 + i * 0.1 }}
              style={{
                position: 'absolute',
                top: `${Math.min(Math.max(pos, 2), 95)}%`,
                right: 10,
                fontSize: '0.55rem',
                fontWeight: 700,
                color: 'var(--accent)',
                opacity: 0.6,
                whiteSpace: 'nowrap',
                transform: 'translateY(-50%)',
              }}
            >
              {decade}
            </motion.div>
          );
        })}

        {/* Entry thumbnails */}
        {entries.map((entry, i) => {
          const pos = ((entry.year - earliest) / span) * 100;
          return (
            <TimelineThumb
              key={entry.id}
              entry={entry}
              position={Math.min(Math.max(pos, 1), 99)}
              index={i}
              onClick={() => {
                if (entry.type === 'movie') {
                  navigate(`/movie/${entry.id}`);
                } else {
                  navigate(`/show/${entry.id}`);
                }
              }}
            />
          );
        })}
      </div>

      {/* Year label at bottom */}
      <motion.span
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.5 }}
        transition={{ delay: 0.8 }}
        style={{ fontSize: '0.6rem', fontWeight: 600, color: 'var(--text-muted)', marginTop: 6, position: 'relative' }}
      >
        {latest}
      </motion.span>
    </div>
  );
}

function TimelineThumb({ entry, position, index, onClick }: {
  entry: TimelineEntry;
  position: number;
  index: number;
  onClick: () => void;
}) {
  const poster = entry.posterPath ? `${TMDB_IMG}/w92${entry.posterPath}` : null;

  return (
    <motion.div
      className="tl-entry"
      initial={{ opacity: 0, scale: 0 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.3 + index * 0.06, type: 'spring', stiffness: 300 }}
      onClick={onClick}
      style={{
        position: 'absolute',
        top: `${position}%`,
        left: '50%',
        transform: 'translate(-50%, -50%)',
        cursor: 'pointer',
        zIndex: 2,
      }}
    >
      {/* Thumbnail poster */}
      <div
        className="tl-dot"
        style={{
          width: 30,
          height: 42,
          borderRadius: 4,
          overflow: 'hidden',
          border: `2px solid ${entry.type === 'movie' ? 'var(--accent)' : 'var(--accent-secondary)'}`,
          boxShadow: `0 2px 8px rgba(0,0,0,0.6), 0 0 6px ${entry.type === 'movie' ? 'var(--accent-glow)' : 'rgba(192,57,43,0.3)'}`,
          transition: 'all 0.2s',
          background: 'var(--bg-card)',
        }}
      >
        {poster ? (
          <img
            src={poster}
            alt={entry.title}
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <div style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.4rem',
            fontWeight: 700,
            color: 'var(--text-muted)',
            textAlign: 'center',
            padding: 2,
            lineHeight: 1.1,
          }}>
            {entry.title}
          </div>
        )}
      </div>

      {/* Hover tooltip — pops out to the left */}
      <div
        className="tl-tip"
        style={{
          position: 'absolute',
          right: 40,
          top: '50%',
          transform: 'translateY(-50%)',
          background: 'var(--bg-primary-97)',
          backdropFilter: 'blur(12px)',
          border: '1px solid var(--accent-border-subtle)',
          borderRadius: 'var(--radius-md)',
          padding: '8px 10px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          opacity: 0,
          pointerEvents: 'none',
          transition: 'opacity 0.2s',
          whiteSpace: 'normal',
          maxWidth: 300,
          minWidth: 160,
          boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
        }}
      >
        {poster && (
          <img
            src={poster}
            alt=""
            style={{
              width: 36,
              height: 54,
              objectFit: 'cover',
              borderRadius: 4,
              flexShrink: 0,
            }}
          />
        )}
        <div>
          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            {entry.title}
          </div>
          <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginTop: 2, display: 'flex', gap: '6px', alignItems: 'center' }}>
            <span>{entry.year}</span>
            <span style={{
              display: 'inline-block',
              padding: '1px 5px',
              borderRadius: 3,
              fontSize: '0.55rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              background: entry.type === 'movie' ? 'var(--accent-timeline-badge-bg)' : 'var(--accent-secondary-badge-bg)',
              color: entry.type === 'movie' ? 'var(--accent)' : 'var(--accent-secondary)',
            }}>
              {entry.type === 'movie' ? 'Film' : 'Series'}
            </span>
            {entry.rating != null && entry.rating > 0 && (
              <span>{'★'} {entry.rating.toFixed(1)}</span>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

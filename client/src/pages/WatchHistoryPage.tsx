import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import api from '../api/client';
import { formatTime } from '../utils/time';
import { TMDB_IMG } from '../utils/constants';

interface HistoryItem {
  mediaId: string;
  title: string;
  showTitle?: string;
  poster: string | null;
  type: 'movie' | 'tvshow';
  currentTime: number;
  duration: number;
  updatedAt: string;
  seasonNumber?: number;
  episodeNumber?: number;
  completed: boolean;
}

function groupByPeriod(items: HistoryItem[]): { label: string; items: HistoryItem[] }[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 86400000);
  const weekAgo = new Date(today.getTime() - 7 * 86400000);
  const monthAgo = new Date(today.getTime() - 30 * 86400000);

  const groups: { label: string; items: HistoryItem[] }[] = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'This Week', items: [] },
    { label: 'This Month', items: [] },
    { label: 'Earlier', items: [] },
  ];

  for (const item of items) {
    const d = new Date(item.updatedAt);
    if (d >= today) groups[0].items.push(item);
    else if (d >= yesterday) groups[1].items.push(item);
    else if (d >= weekAgo) groups[2].items.push(item);
    else if (d >= monthAgo) groups[3].items.push(item);
    else groups[4].items.push(item);
  }

  return groups.filter(g => g.items.length > 0);
}

export default function WatchHistoryPage() {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    api.get('/progress/history').then(({ data }) => {
      setHistory(data);
      setLoading(false);
    }).catch(() => {
      setError('Failed to load watch history.');
      setLoading(false);
    });
  }, []);

  const groups = groupByPeriod(history);

  return (
    <div className="page" style={{ padding: 'calc(var(--nav-height) + 2rem) var(--row-padding) 4rem' }}>
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{ fontSize: '2rem', fontWeight: 700, marginBottom: '2rem' }}
      >
        Watch History
      </motion.h1>

      {error && (
        <div style={{ color: '#e74c3c', textAlign: 'center', padding: '2rem', fontSize: '0.9rem' }}>
          {error}
        </div>
      )}

      {loading && (
        <p style={{ color: 'var(--text-secondary)' }}>Loading...</p>
      )}

      {!loading && history.length === 0 && (
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginTop: '4rem' }}>
          Nothing watched yet
        </p>
      )}

      {groups.map(group => (
        <motion.div
          key={group.label}
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          style={{ marginBottom: '2rem' }}
        >
          <h2 style={{
            fontSize: '1rem',
            fontWeight: 600,
            color: 'var(--accent)',
            textTransform: 'uppercase',
            letterSpacing: '1px',
            marginBottom: '0.75rem',
            paddingBottom: '0.5rem',
            borderBottom: '1px solid var(--accent-border-subtle)',
          }}>
            {group.label}
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {group.items.map(item => {
              const pct = item.duration > 0 ? Math.round((item.currentTime / item.duration) * 100) : 0;
              return (
                <div
                  key={item.mediaId + item.updatedAt}
                  onClick={() => navigate(`/play/${item.mediaId}?resume=1`, { state: item.poster ? { thumbSrc: `${TMDB_IMG}/w500${item.poster}` } : undefined })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1rem',
                    padding: '0.6rem 0.8rem',
                    background: 'rgba(17,24,39,0.4)',
                    borderRadius: 'var(--radius-sm)',
                    cursor: 'pointer',
                    transition: 'background 0.2s',
                    border: '1px solid transparent',
                  }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(17,24,39,0.7)'; e.currentTarget.style.borderColor = 'var(--accent-border-subtle)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'rgba(17,24,39,0.4)'; e.currentTarget.style.borderColor = 'transparent'; }}
                >
                  {/* Poster */}
                  <motion.div layoutId={prefersReducedMotion ? undefined : `play-${item.mediaId}`} style={{
                    width: 45,
                    height: 65,
                    borderRadius: 4,
                    overflow: 'hidden',
                    flexShrink: 0,
                    background: 'rgba(255,255,255,0.05)',
                  }}>
                    {item.poster && (
                      <img src={`${TMDB_IMG}/w92${item.poster}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    )}
                  </motion.div>

                  {/* Info */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.9rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.showTitle || item.title}
                    </div>
                    {item.type === 'tvshow' && item.seasonNumber !== undefined && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        S{item.seasonNumber}E{item.episodeNumber} — {item.title}
                      </div>
                    )}
                    {/* Progress bar */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: 4 }}>
                      <div style={{ flex: 1, height: 3, background: 'rgba(255,255,255,0.1)', borderRadius: 2, overflow: 'hidden', maxWidth: 200 }}>
                        <div style={{ width: `${item.completed ? 100 : pct}%`, height: '100%', background: item.completed ? '#4ade80' : 'var(--accent)', borderRadius: 2 }} />
                      </div>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {item.completed ? 'Completed' : `${formatTime(item.currentTime)} / ${formatTime(item.duration)}`}
                      </span>
                    </div>
                  </div>

                  {/* Timestamp */}
                  <div className="history-timestamp" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    {new Date(item.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>
      ))}
    </div>
  );
}

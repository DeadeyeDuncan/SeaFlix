import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { YouTubeVideo } from '../../stores/youtubeStore';

interface Props {
  video: YouTubeVideo;
  index?: number;
}

export default function YouTubeCard({ video, index = 0 }: Props) {
  const [isHovered, setIsHovered] = useState(false);
  const navigate = useNavigate();

  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const days = Math.floor(diff / 86400000);
    if (days < 1) return 'Today';
    if (days < 30) return `${days}d ago`;
    if (days < 365) return `${Math.floor(days / 30)}mo ago`;
    return `${Math.floor(days / 365)}y ago`;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, duration: 0.4 }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={() => navigate(`/youtube/${video.videoId}`)}
      className="youtube-card-wrap"
      style={{
        position: 'relative',
        flexShrink: 0,
        width: 300,
        cursor: 'pointer',
        zIndex: isHovered ? 10 : 1,
      }}
    >
      <motion.div
        animate={{
          scale: isHovered ? 1.1 : 1,
          y: isHovered ? -20 : 0,
        }}
        transition={{ type: 'tween', duration: 0.3, ease: 'easeOut' }}
        style={{
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          boxShadow: isHovered ? 'var(--shadow-hover)' : 'var(--shadow-card)',
        }}
      >
        {/* Thumbnail */}
        <div style={{
          width: '100%',
          aspectRatio: '16/9',
          position: 'relative',
          background: '#111',
        }}>
          <img
            src={video.thumbnail}
            alt={video.title}
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          {/* Play icon overlay */}
          <div style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: isHovered ? 'rgba(0,0,0,0.3)' : 'transparent',
            transition: 'background 0.3s',
          }}>
            {isHovered && (
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: '50%',
                  background: 'var(--accent)',
                  opacity: 0.9,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--accent-fill)' }}>
                  <polygon points="6,3 20,12 6,21" />
                </svg>
              </motion.div>
            )}
          </div>
        </div>

        {/* Info below thumbnail */}
        <div style={{
          padding: '0.6rem 0.8rem',
          background: 'var(--bg-primary-95)',
        }}>
          <div style={{
            fontSize: '0.85rem',
            fontWeight: 600,
            lineHeight: 1.3,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            marginBottom: '4px',
          }}>
            {video.title}
          </div>
          <div style={{
            fontSize: '0.7rem',
            color: 'var(--text-muted)',
            display: 'flex',
            gap: '6px',
            alignItems: 'center',
          }}>
            <span>{video.channelName}</span>
            <span style={{ opacity: 0.5 }}>|</span>
            <span>{timeAgo(video.published)}</span>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

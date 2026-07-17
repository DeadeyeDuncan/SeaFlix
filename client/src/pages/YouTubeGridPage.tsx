import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { useYouTubeStore } from '../stores/youtubeStore';
import YouTubeCard from '../components/cards/YouTubeCard';

export default function YouTubeGridPage() {
  const { videos, fetchVideos } = useYouTubeStore();

  useEffect(() => {
    if (videos.length === 0) fetchVideos();
  }, []);

  return (
    <div className="page grid-page" style={{ padding: 'calc(var(--nav-height) + 2rem) var(--row-padding) 4rem' }}>
      <motion.h1
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        style={{
          fontSize: '2rem',
          fontWeight: 700,
          marginBottom: '2rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem',
        }}
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="#FF0000">
          <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8zM9.5 15.6V8.4l6.3 3.6-6.3 3.6z"/>
        </svg>
        YouTube
      </motion.h1>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
        gap: '1.5rem',
      }}>
        {videos.map((video, i) => (
          <YouTubeCard key={video.id} video={video} index={i} />
        ))}
      </div>

      {videos.length === 0 && (
        <p style={{ color: 'var(--text-secondary)', textAlign: 'center', marginTop: '4rem' }}>
          No YouTube videos found
        </p>
      )}
    </div>
  );
}

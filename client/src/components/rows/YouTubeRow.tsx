import { useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import YouTubeCard from '../cards/YouTubeCard';
import type { YouTubeVideo } from '../../stores/youtubeStore';

const MAX_ROW_ITEMS = 12;

interface Props {
  videos: YouTubeVideo[];
}

export default function YouTubeRow({ videos }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const navigate = useNavigate();

  if (videos.length === 0) return null;

  const displayVideos = videos.slice(0, MAX_ROW_ITEMS);

  const scrollTicking = useRef(false);
  const checkScroll = useCallback(() => {
    if (scrollTicking.current) return;
    scrollTicking.current = true;
    requestAnimationFrame(() => {
      scrollTicking.current = false;
      if (!scrollRef.current) return;
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      const left = scrollLeft > 10;
      const right = scrollLeft < scrollWidth - clientWidth - 10;
      setCanScrollLeft(prev => prev === left ? prev : left);
      setCanScrollRight(prev => prev === right ? prev : right);
    });
  }, []);

  const scroll = (direction: 'left' | 'right') => {
    if (!scrollRef.current) return;
    const scrollAmount = scrollRef.current.clientWidth * 0.8;
    scrollRef.current.scrollBy({
      left: direction === 'left' ? -scrollAmount : scrollAmount,
      behavior: 'smooth',
    });
    setTimeout(checkScroll, 400);
  };

  return (
    <div style={{ marginBottom: '2.5rem', position: 'relative' }}>
      <div style={{
        display: 'flex',
        alignItems: 'baseline',
        gap: '0.8rem',
        padding: '0 var(--row-padding)',
        marginBottom: '0.8rem',
      }}>
        <h2 style={{
          fontSize: '1.4rem',
          fontWeight: 700,
          margin: 0,
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
        }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="#FF0000" style={{ flexShrink: 0 }}>
            <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8zM9.5 15.6V8.4l6.3 3.6-6.3 3.6z"/>
          </svg>
          YouTube
        </h2>
        <button
          onClick={() => navigate('/youtube')}
          style={{
            fontSize: '0.85rem',
            color: 'var(--accent)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 500,
            opacity: 0.8,
            transition: 'opacity 0.2s',
            padding: 0,
          }}
          onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
          onMouseLeave={e => (e.currentTarget.style.opacity = '0.8')}
        >
          See All &rsaquo;
        </button>
      </div>

      <div style={{ position: 'relative' }}>
        {canScrollLeft && (
          <button
            className="scroll-arrow"
            onClick={() => scroll('left')}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: 80,
              zIndex: 20,
              background: 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '2rem',
              opacity: 0.7,
              transition: 'opacity 0.2s',
            }}
            onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
            onMouseLeave={e => (e.currentTarget.style.opacity = '0.7')}
          >
            &#8249;
          </button>
        )}
        {canScrollRight && (
          <button
            className="scroll-arrow"
            onClick={() => scroll('right')}
            style={{
              position: 'absolute',
              right: 0,
              top: 0,
              bottom: 0,
              width: 80,
              zIndex: 20,
              background: 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '2rem',
              opacity: 0.7,
              transition: 'opacity 0.2s',
            }}
            onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
            onMouseLeave={e => (e.currentTarget.style.opacity = '0.7')}
          >
            &#8250;
          </button>
        )}

        <div
          ref={scrollRef}
          onScroll={checkScroll}
          className="hide-scrollbar"
          style={{
            display: 'flex',
            gap: '12px',
            overflowX: 'auto',
            paddingLeft: 'var(--row-padding)',
            paddingRight: '60px',
            paddingTop: '20px',
            paddingBottom: '40px',
            scrollSnapType: 'x proximity',
          }}
        >
          {displayVideos.map((video, i) => (
            <YouTubeCard key={video.id} video={video} index={i} />
          ))}
        </div>
      </div>
    </div>
  );
}

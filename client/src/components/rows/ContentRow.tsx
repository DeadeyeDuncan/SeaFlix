import { useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import MediaCard from '../cards/MediaCard';
import type { Movie, TvShow } from '../../stores/libraryStore';

const MAX_ROW_ITEMS = 11;

interface Props {
  title: string;
  items: (Movie | TvShow)[];
  linkTo?: string;
  onDismiss?: (id: string) => void;
}

export default function ContentRow({ title, items, linkTo, onDismiss }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const navigate = useNavigate();

  if (items.length === 0) return null;

  const hasMore = items.length > MAX_ROW_ITEMS;
  const displayItems = hasMore ? items.slice(0, MAX_ROW_ITEMS) : items;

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
        <h2 style={{ fontSize: '1.4rem', fontWeight: 700, margin: 0 }}>
          {title}
        </h2>
        {linkTo && (
          <button
            onClick={() => navigate(linkTo)}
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
        )}
      </div>

      <div style={{ position: 'relative', overflow: 'hidden' }}>
        {/* Scroll buttons */}
        {canScrollLeft && (
          <button
            className="scroll-arrow"
            onClick={() => scroll('left')}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: 60,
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
              width: 60,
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

        {/* Scrollable row */}
        <div
          ref={scrollRef}
          onScroll={checkScroll}
          className="hide-scrollbar"
          style={{
            display: 'flex',
            gap: '10px',
            overflowX: 'auto',
            paddingLeft: 'var(--row-padding)',
            paddingRight: '60px',
            paddingTop: '20px',
            paddingBottom: '40px',
            scrollSnapType: 'x proximity',
          }}
        >
          {displayItems.map((item, i) => (
            <MediaCard key={item.id} item={item} index={i} onDismiss={onDismiss} />
          ))}
        </div>
      </div>
    </div>
  );
}

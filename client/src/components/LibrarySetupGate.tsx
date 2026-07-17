import { useEffect, useRef, type ReactNode } from 'react';
import { useScanStatus } from '../hooks/useScanStatus';
import { useLibraryStore } from '../stores/libraryStore';
import { SkeletonHero, SkeletonRow } from './SkeletonCard';

/**
 * App-wide gate shown on first launch while the library is still being
 * TMDB-enriched. Renders the existing shimmer skeleton + a progress bar until
 * enrichment is ready, then loads the freshly-enriched library and reveals the
 * app. Latches once shown so background rescans never re-cover an active user.
 */
export default function LibrarySetupGate({ children }: { children: ReactNode }) {
  const { ready, done, total, percent } = useScanStatus();
  const fetchLibrary = useLibraryStore((s) => s.fetchLibrary);
  const shownContent = useRef(false);

  useEffect(() => {
    if (ready && !shownContent.current) {
      shownContent.current = true;
      void fetchLibrary(); // pull posters before any page renders
    }
  }, [ready, fetchLibrary]);

  if (!ready && !shownContent.current) {
    return (
      <div style={{ paddingBottom: '4rem' }}>
        <SkeletonHero />
        <div style={{ marginTop: '-5rem', position: 'relative', zIndex: 5 }}>
          <div style={{
            padding: '0 var(--row-padding)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            marginBottom: 8,
          }}>
            <span style={{ color: 'var(--text-secondary, #aaa)', fontSize: 14 }}>
              Setting up your library…{total > 0 ? ` ${done} / ${total}` : ''}
            </span>
            <div style={{
              width: '100%',
              height: 6,
              borderRadius: 3,
              background: 'rgba(255,255,255,0.12)',
              overflow: 'hidden',
            }}>
              <div style={{
                width: `${percent}%`,
                height: '100%',
                background: 'var(--accent, #e50914)',
                transition: 'width 0.4s ease',
              }} />
            </div>
          </div>
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

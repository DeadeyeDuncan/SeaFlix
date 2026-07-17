import { useState, useEffect } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { viewTransitionState } from './hooks/useViewTransitionNavigate';
import Navbar from './components/layout/Navbar';
import ThemeBackground from './components/background/ThemeBackground';
import ToastContainer from './components/ToastContainer';
import HomePage from './pages/HomePage';
import MoviesPage from './pages/MoviesPage';
import TvShowsPage from './pages/TvShowsPage';
import ShowDetailPage from './pages/ShowDetailPage';
import PlayerPage from './pages/PlayerPage';
import SearchPage from './pages/SearchPage';
import RandomPage from './pages/RandomPage';
import YouTubePlayerPage from './pages/YouTubePlayerPage';
import YouTubeGridPage from './pages/YouTubeGridPage';
import GenrePage from './pages/GenrePage';
import WatchHistoryPage from './pages/WatchHistoryPage';
import SettingsPage from './pages/SettingsPage';
import SetupWizard from './pages/SetupWizard';
import LibrarySetupGate from './components/LibrarySetupGate';
import { checkSetupComplete } from './api/settings';

const pageVariants = {
  initial: { opacity: 0, y: 20 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
};
const DEFAULT_PAGE_TRANSITION = { duration: 0.35, ease: [0.25, 0.1, 0.25, 1] as const };
const INSTANT_TRANSITION = { duration: 0 };

export default function App() {
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const isPlayerPage = location.pathname.startsWith('/play/') || (location.pathname.startsWith('/youtube/') && location.pathname !== '/youtube');

  type SetupState = 'loading' | 'incomplete' | 'complete';
  const [setupState, setSetupState] = useState<SetupState>('loading');

  useEffect(() => {
    let cancelled = false;
    // Retry the check until the server responds — packaged Electron forks the
    // server in parallel with rendering, so the first call may race.
    async function check(attempt = 0) {
      try {
        const complete = await checkSetupComplete();
        if (!cancelled) setSetupState(complete ? 'complete' : 'incomplete');
      } catch {
        if (cancelled) return;
        if (attempt < 10) {
          setTimeout(() => check(attempt + 1), 500);
        } else {
          // Server unreachable after ~5s — fall through to main app so the
          // existing in-app error states surface, instead of a blank screen.
          setSetupState('complete');
        }
      }
    }
    check();
    return () => {
      cancelled = true;
    };
  }, []);

  if (setupState === 'loading') {
    return (
      <div className="app">
        <ThemeBackground />
      </div>
    );
  }

  if (setupState === 'incomplete') {
    return <SetupWizard onComplete={() => setSetupState('complete')} />;
  }

  // Native View Transitions (Layer 1) and reduced-motion both replace the
  // per-page Framer crossfade with an instant swap — otherwise both animations
  // would run at once (the native crossfade covers the screen with a snapshot
  // for ~300ms; if Framer's fade is still running underneath when that
  // snapshot is removed, the remainder becomes visible as a jarring snap).
  const pageTransition = (viewTransitionState.active || prefersReducedMotion)
    ? INSTANT_TRANSITION
    : DEFAULT_PAGE_TRANSITION;

  return (
    <div className="app">
      {/* Theme background on all pages except the video player */}
      {!isPlayerPage && <ThemeBackground />}
      <Navbar />
      <ErrorBoundary>
        <main>
          <LibrarySetupGate>
          <AnimatePresence mode="popLayout">
            <motion.div
              key={location.pathname}
              variants={pageVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition}
            >
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/movies" element={<MoviesPage />} />
                <Route path="/tv" element={<TvShowsPage />} />
                <Route path="/show/:showId" element={<ShowDetailPage />} />
                <Route path="/movie/:movieId" element={<ShowDetailPage />} />
                <Route path="/play/:mediaId" element={<PlayerPage />} />
                <Route path="/search" element={<SearchPage />} />
                <Route path="/random" element={<RandomPage />} />
                <Route path="/history" element={<WatchHistoryPage />} />
                <Route path="/genre/:genre" element={<GenrePage />} />
                <Route path="/youtube" element={<YouTubeGridPage />} />
                <Route path="/youtube/:videoId" element={<YouTubePlayerPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Routes>
            </motion.div>
          </AnimatePresence>
          </LibrarySetupGate>
        </main>
      </ErrorBoundary>
      {/* Outside ErrorBoundary so notifications still surface if a route crashes. */}
      <ToastContainer />
    </div>
  );
}

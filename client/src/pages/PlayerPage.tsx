import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useLibraryStore, type Episode, type Movie } from '../stores/libraryStore';
import { useProgressStore } from '../stores/progressStore';
import api from '../api/client';
import { toast } from '../stores/toastStore';
import { formatTime } from '../utils/time';
import { TMDB_IMG, PROGRESS_STARTED, PROGRESS_COMPLETED } from '../utils/constants';
import { useSubtitleStyleStore } from '../stores/subtitleStyleStore';
import { useSubtitleRenderer } from '../hooks/useSubtitleRenderer';
import { useSubtitleControls } from '../hooks/useSubtitleControls';
import { useSeekPreview } from '../hooks/useSeekPreview';
import { useSkipIntro } from '../hooks/useSkipIntro';
import { useIdleControls } from '../hooks/useIdleControls';
import { useProgressSaver } from '../hooks/useProgressSaver';
import { useAutoAdvance } from '../hooks/useAutoAdvance';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 768px), (pointer: coarse)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px), (pointer: coarse)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return isMobile;
}

export default function PlayerPage() {
  const { mediaId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const thumbSrc = (location.state as { thumbSrc?: string } | null)?.thumbSrc ?? null;
  const { tvShows, movies, fetchLibrary } = useLibraryStore();
  const { progress, progressLoaded, updateProgress, fetchProgress } = useProgressStore();
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [showResumePrompt, setShowResumePrompt] = useState(false);
  const [resumeTime, setResumeTime] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [streamSrc, setStreamSrc] = useState('');
  const [resumeChoice, setResumeChoice] = useState<'pending' | 'resume' | 'restart' | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isReversing, setIsReversing] = useState(false);
  const [audioTracks, setAudioTracks] = useState<{ index: number; language: string; title: string; codec: string; channels: number; channelLayout: string }[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<number | null>(null);
  const [showSkipIndicator, setShowSkipIndicator] = useState<'fwd' | 'back' | null>(null);
  const [isPip, setIsPip] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const { fontSize: subFontSize, fontColor: subFontColor, bgOpacity: subBgOpacity, setFontSize: setSubFontSize, setFontColor: setSubFontColor, setBgOpacity: setSubBgOpacity, getVerticalOffset, setVerticalOffset } = useSubtitleStyleStore();
  const subVerticalOffset = getVerticalOffset(mediaId || '');
  const skipIndicatorTimer = useRef<ReturnType<typeof setTimeout>>();
  const hasShownResume = useRef(false);
  const hasResumed = useRef(false);
  const ffprobeDuration = useRef<number | null>(null);
  const transcodeOffset = useRef(0);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const wasPlayingBeforeSeek = useRef(false);

  // Mobile touch gesture state
  const lastTapTime = useRef(0);
  const lastTapX = useRef(0);
  const doubleTapTimer = useRef<ReturnType<typeof setTimeout>>();
  const [doubleTapSide, setDoubleTapSide] = useState<'left' | 'right' | null>(null);
  const [isSeeking, setIsSeeking] = useState(false);

  // Extracted hooks
  const { showControls, setShowControls, resetIdle } = useIdleControls(isPlaying);
  const saveProgressNow = useProgressSaver({
    mediaId,
    videoRef,
    duration,
    ffprobeDurationRef: ffprobeDuration,
    transcodeOffsetRef: transcodeOffset,
    updateProgress,
  });

  const {
    selectedSubtitle, setSelectedSubtitle,
    showSubSettings, setShowSubSettings,
    showSubSearch, setShowSubSearch,
    subSearchResults, subSearchLoading, subDownloading,
    isDraggingSub, subDragStart,
    toggleSubSearch, downloadSubtitle, startSubDrag, endSubDrag,
  } = useSubtitleControls({ mediaId });

  // Compute showId for the current media item (needed by useSkipIntro before the main useMemo)
  const currentShowId = useMemo(() => {
    for (const show of tvShows) {
      for (const season of show.seasons) {
        if (season.episodes.some(e => e.id === mediaId)) return show.id;
      }
    }
    return null;
  }, [tvShows, mediaId]);

  const {
    showSkipIntroToast, showSkipIntroBtn,
    triggerSkipIntroToast, cleanupSkipIntroTimer,
    skipToTime, skipIntro, introDuration: skipIntroDuration,
  } = useSkipIntro({ showId: currentShowId, currentTime });

  // Find the media item (memoized to avoid re-flattening on every render)
  const { episode, movie, mediaItem, allEpisodes } = useMemo(() => {
    const eps: Episode[] = [];
    for (const show of tvShows) {
      for (const season of show.seasons) {
        eps.push(...season.episodes);
      }
    }
    const ep = eps.find(e => e.id === mediaId);
    const mov = movies.find(m => m.id === mediaId);
    return { episode: ep, movie: mov, mediaItem: ep || mov, allEpisodes: eps };
  }, [tvShows, movies, mediaId]);

  // Hoisted so both the resume-choice screen and the player placeholder can use it.
  const showInfo = useMemo(() => {
    const showForEp = allEpisodes.find(e => e.id === mediaId);
    return showForEp ? tvShows.find(s => s.id === showForEp.showId) ?? null : null;
  }, [allEpisodes, mediaId, tvShows]);

  const {
    previewImage, hoverTime, setHoverTime, hoverX, setHoverX,
    previewVideoRef, previewCanvasRef,
    handleSeekBarHover, capturePreviewFrame, clearPreview,
  } = useSeekPreview({ duration, canPlayInBrowser: !!mediaItem?.canPlayInBrowser });

  // Determine if we need the custom subtitle renderer (transcoded streams, or when vertical offset is set)
  const needsCustomSubs = !mediaItem?.canPlayInBrowser || (selectedAudioTrack !== null && selectedAudioTrack > 0) || subVerticalOffset !== 0;

  // Custom subtitle renderer hook for transcoded streams
  const { activeText: activeCueText, reset: resetSubtitles } = useSubtitleRenderer({
    mediaId,
    trackIndex: selectedSubtitle,
    enabled: needsCustomSubs,
    videoRef,
    transcodeOffsetRef: transcodeOffset,
  });

  useEffect(() => {
    if (tvShows.length === 0 && movies.length === 0) fetchLibrary();
    fetchProgress();
  }, []);

  // Show brief "Resumed at X:XX" toast when auto-resuming (only for auto-resume via ?resume=1)
  useEffect(() => {
    if (hasShownResume.current) return;
    if (resumeChoice !== 'resume') return;
    if (searchParams.get('resume') !== '1') return; // only show for continue-watching clicks
    if (mediaId && progress[mediaId]) {
      const p = progress[mediaId];
      const ratio = p.duration > 0 ? p.currentTime / p.duration : 0;
      if (ratio > PROGRESS_STARTED && ratio < PROGRESS_COMPLETED && p.currentTime > 10) {
        hasShownResume.current = true;
        setResumeTime(p.currentTime);
        setShowResumePrompt(true);
        setTimeout(() => setShowResumePrompt(false), 3000);
      }
    }
  }, [mediaId, progress, resumeChoice]);

  useEffect(() => {
    const handleFullscreen = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFullscreen);
    return () => document.removeEventListener('fullscreenchange', handleFullscreen);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onEnter = () => setIsPip(true);
    const onLeave = () => setIsPip(false);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
    };
  }, [streamSrc]);

  useEffect(() => {
    const style = document.getElementById('seaflix-sub-style') || document.createElement('style');
    style.id = 'seaflix-sub-style';
    style.textContent = `video::cue { font-size: ${subFontSize}%; color: ${subFontColor}; background-color: rgba(0, 0, 0, ${subBgOpacity}); }`;
    if (!style.parentNode) document.head.appendChild(style);
    return () => { if (style.parentNode) style.remove(); };
  }, [subFontSize, subFontColor, subBgOpacity]);

  // Disable native text tracks when using custom subtitle renderer
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const syncTracks = () => {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = (!needsCustomSubs && i === selectedSubtitle) ? 'showing' : 'hidden';
      }
    };
    syncTracks();
    // Handle tracks added asynchronously by the browser
    video.textTracks.addEventListener('addtrack', syncTracks);
    return () => {
      video.textTracks.removeEventListener('addtrack', syncTracks);
    };
  }, [needsCustomSubs, selectedSubtitle]);

  // Reset subtitle text when stream source changes (seek/resume triggers new transcode)
  useEffect(() => {
    resetSubtitles();
  }, [streamSrc]);

  // Reset the entry-morph crossfade when the media item changes (e.g. auto-advance
  // navigates to the next episode without remounting this component). Intentionally
  // keyed on mediaId only, NOT streamSrc — streamSrc also changes on every seek/skip/
  // reverse-stop for transcoded media, and resetting videoReady there would pop the
  // blurred placeholder back over the video mid-playback every time the user scrubs.
  useEffect(() => {
    setVideoReady(false);
  }, [mediaId]);

  // Keyboard controls. The handler reads many frequently-changing values
  // (currentTime, volume) and freshly-created action callbacks. The old
  // [volume, isReversing, playbackRate] dep array left everything else stale —
  // notably "S" (skip intro) seeked relative to a stale currentTime. Keep the
  // handler in a ref refreshed every render and subscribe the listener once, so
  // it always sees current values without re-subscribing on every frame.
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
      // Don't capture when typing in inputs
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      switch (e.code) {
        case 'Space':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          skip(-15);
          break;
        case 'ArrowRight':
          e.preventDefault();
          skip(15);
          break;
        case 'ArrowUp':
          e.preventDefault();
          if (videoRef.current) {
            const v = Math.min(1, volume + 0.1);
            setVolume(v);
            videoRef.current.volume = v;
          }
          break;
        case 'ArrowDown':
          e.preventDefault();
          if (videoRef.current) {
            const v = Math.max(0, volume - 0.1);
            setVolume(v);
            videoRef.current.volume = v;
          }
          break;
        case 'KeyD':
          e.preventDefault();
          cycleSpeed();
          break;
        case 'KeyR':
          e.preventDefault();
          if (isReversing) {
            stopReverse();
          } else {
            startReverse();
          }
          break;
        case 'KeyF':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'KeyM':
          e.preventDefault();
          if (videoRef.current) {
            const v = volume > 0 ? 0 : 1;
            setVolume(v);
            videoRef.current.volume = v;
          }
          break;
        case 'KeyP':
          e.preventDefault();
          togglePip();
          break;
        case 'KeyS':
          e.preventDefault();
          if (currentTime < 300) { // Only during first 5 minutes
            if (skipToTime !== null) {
              // Use configured intro duration: seek to exact time
              if (videoRef.current && mediaItem?.canPlayInBrowser) {
                videoRef.current.currentTime = skipToTime;
              } else {
                skip(skipToTime - currentTime);
              }
            } else {
              skip(90);
            }
            triggerSkipIntroToast();
          }
          break;
        case 'Escape':
          if (document.fullscreenElement) {
            e.preventDefault();
            document.exitFullscreen();
          }
          break;
      }
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Mobile: tap to toggle controls, double-tap left/right to seek ±15s
  const handleVideoTap = useCallback((e: React.TouchEvent | React.MouseEvent) => {
    if (!isMobile) return;
    // Ignore taps on controls
    if ((e.target as HTMLElement).closest('.player-controls-bar, .player-top-bar, .player-bottom-controls, button, select, input, [data-controls]')) return;
    const now = Date.now();
    const rect = containerRef.current?.getBoundingClientRect();
    const tapX = 'touches' in e ? e.changedTouches[0].clientX : e.clientX;
    const timeSinceLastTap = now - lastTapTime.current;

    if (timeSinceLastTap < 300 && Math.abs(tapX - lastTapX.current) < 50) {
      // Double tap detected
      if (doubleTapTimer.current) clearTimeout(doubleTapTimer.current);
      const side = rect && tapX < rect.left + rect.width / 2 ? 'left' : 'right';
      setDoubleTapSide(side);
      skip(side === 'left' ? -15 : 15);
      setTimeout(() => setDoubleTapSide(null), 500);
      lastTapTime.current = 0; // reset so triple-tap doesn't retrigger
      return;
    }

    lastTapTime.current = now;
    lastTapX.current = tapX;

    // Single tap — wait to confirm it's not a double tap
    doubleTapTimer.current = setTimeout(() => {
      if (showControls) {
        setShowControls(false);
      } else {
        resetIdle();
      }
    }, 300);
  }, [isMobile, showControls, resetIdle]);

  // Touch seek bar handlers
  const handleSeekTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    setIsSeeking(true);
    handleSeekTouch(e.touches[0]);
  };

  const handleSeekTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isSeeking) return;
    e.stopPropagation();
    handleSeekTouch(e.touches[0]);
  };

  const handleSeekTouchEnd = () => {
    setIsSeeking(false);
    setHoverTime(null);
  };

  const handleSeekTouch = (touch: React.Touch) => {
    if (!seekBarRef.current || duration <= 0) return;
    const rect = seekBarRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
    const targetTime = ratio * duration;
    setHoverTime(targetTime);
    setHoverX(touch.clientX - rect.left);
    if (videoRef.current) {
      if (mediaItem?.canPlayInBrowser) {
        videoRef.current.currentTime = targetTime;
      } else {
        wasPlayingBeforeSeek.current = !videoRef.current.paused;
        transcodeOffset.current = targetTime;
        setCurrentTime(targetTime);
        setStreamSrc(`/api/stream/${mediaId}/transcode?t=${targetTime}`);
      }
    }
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    // Stop reverse if active
    if (isReversing) stopReverse();
    if (videoRef.current.paused) {
      videoRef.current.play();
    } else {
      videoRef.current.pause();
    }
  };

  const skip = (seconds: number) => {
    if (!videoRef.current) return;
    if (isReversing) stopReverse();
    if (mediaItem?.canPlayInBrowser) {
      videoRef.current.currentTime = Math.max(0, Math.min(videoRef.current.currentTime + seconds, duration));
    } else {
      const newTime = Math.max(0, Math.min(currentTime + seconds, duration));
      transcodeOffset.current = newTime;
      setCurrentTime(newTime);
      setStreamSrc(`/api/stream/${mediaId}/transcode?t=${newTime}`);
      wasPlayingBeforeSeek.current = true;
    }
    // Flash skip indicator
    setShowSkipIndicator(seconds > 0 ? 'fwd' : 'back');
    if (skipIndicatorTimer.current) clearTimeout(skipIndicatorTimer.current);
    skipIndicatorTimer.current = setTimeout(() => setShowSkipIndicator(null), 600);
    resetIdle();
  };

  const cycleSpeed = () => {
    if (!videoRef.current) return;
    if (isReversing) stopReverse();
    const speeds = [1, 1.5, 2, 4, 8];
    const nextIdx = (speeds.indexOf(playbackRate) + 1) % speeds.length;
    const newRate = speeds[nextIdx];
    videoRef.current.playbackRate = newRate;
    setPlaybackRate(newRate);
    resetIdle();
  };

  const reversePositionRef = useRef(0);
  const reverseRafRef = useRef<number>();

  const startReverse = (speed: number = 4) => {
    if (!videoRef.current) return;
    if (reverseRafRef.current) cancelAnimationFrame(reverseRafRef.current);
    setIsReversing(true);
    setIsPlaying(false);

    const video = videoRef.current;
    video.pause();

    // Capture starting position
    if (mediaItem?.canPlayInBrowser) {
      reversePositionRef.current = video.currentTime;
    } else {
      reversePositionRef.current = transcodeOffset.current + video.currentTime;
    }

    let lastTime = performance.now();
    const animate = (now: number) => {
      const elapsed = (now - lastTime) / 1000;
      lastTime = now;
      reversePositionRef.current -= speed * elapsed;
      if (reversePositionRef.current <= 0) {
        reversePositionRef.current = 0;
        setCurrentTime(0);
        stopReverse();
        return;
      }
      setCurrentTime(reversePositionRef.current);
      reverseRafRef.current = requestAnimationFrame(animate);
    };
    reverseRafRef.current = requestAnimationFrame(animate);
    resetIdle();
  };

  const stopReverse = () => {
    if (reverseRafRef.current) cancelAnimationFrame(reverseRafRef.current);
    reverseRafRef.current = undefined;
    setIsReversing(false);

    if (!videoRef.current) return;
    videoRef.current.playbackRate = 1;
    setPlaybackRate(1);

    // Seek to the rewound position and resume
    const pos = reversePositionRef.current;
    if (mediaItem?.canPlayInBrowser) {
      videoRef.current.currentTime = pos;
    } else {
      transcodeOffset.current = pos;
      setStreamSrc(`/api/stream/${mediaId}/transcode?t=${pos}`);
      wasPlayingBeforeSeek.current = true;
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!videoRef.current || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetTime = ratio * duration;
    if (mediaItem?.canPlayInBrowser) {
      videoRef.current.currentTime = targetTime;
    } else {
      // For transcoded streams, restart FFmpeg from the new position
      wasPlayingBeforeSeek.current = !videoRef.current.paused;
      transcodeOffset.current = targetTime;
      setCurrentTime(targetTime);
      setStreamSrc(`/api/stream/${mediaId}/transcode?t=${targetTime}`);
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      containerRef.current.requestFullscreen();
    }
  };

  const togglePip = async () => {
    if (!videoRef.current) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await videoRef.current.requestPictureInPicture();
      }
    } catch (err) {
      console.error('PiP error:', err);
    }
  };

  // Fetch real duration + audio tracks via FFprobe
  useEffect(() => {
    if (!mediaItem || !mediaId) return;
    api.get(`/stream/${mediaId}/info`).then(({ data }) => {
      if (data.duration && data.duration > 0 && !mediaItem.canPlayInBrowser) {
        ffprobeDuration.current = data.duration;
        setDuration(data.duration);
      }
      if (data.audioTracks && data.audioTracks.length > 1) {
        setAudioTracks(data.audioTracks);
      }
    }).catch(() => {});
  }, [mediaId, mediaItem]);

  // Find next episode (memoized to avoid re-scanning on every render)
  const nextEpisode = useMemo((): Episode | null => {
    if (!episode) return null;
    const show = tvShows.find(s => s.id === episode.showId);
    if (!show) return null;
    const season = show.seasons.find(s => s.seasonNumber === episode.seasonNumber);
    if (!season) return null;
    const idx = season.episodes.findIndex(e => e.id === episode.id);
    if (idx < season.episodes.length - 1) return season.episodes[idx + 1];
    const nextSeason = show.seasons.find(s => s.seasonNumber === episode.seasonNumber + 1);
    return nextSeason?.episodes[0] || null;
  }, [episode, tvShows]);

  // Get the show name for the next episode
  const currentShow = episode ? tvShows.find(s => s.id === episode.showId) : null;

  const {
    showEndOverlay, nextCountdown,
    handleVideoEnded, playNextEpisode, returnToMenu, cancelCountdown,
  } = useAutoAdvance({ nextEpisode, navigate });

  useEffect(() => {
    return () => {
      if (reverseRafRef.current) cancelAnimationFrame(reverseRafRef.current);
      if (skipIndicatorTimer.current) clearTimeout(skipIndicatorTimer.current);
      cleanupSkipIntroTimer();
    };
  }, []);

  // Check if we need to show resume/start-over choice
  useEffect(() => {
    if (!mediaItem || !mediaId || !progressLoaded) return;
    if (resumeChoice !== null) return;
    const autoResume = searchParams.get('resume') === '1';
    const savedProg = progress[mediaId];
    const hasProgress = savedProg && !savedProg.completed
      && savedProg.duration > 0
      && (savedProg.currentTime / savedProg.duration) > PROGRESS_STARTED
      && (savedProg.currentTime / savedProg.duration) < PROGRESS_COMPLETED
      && savedProg.currentTime > 10;

    if (autoResume) {
      setResumeChoice('resume');
    } else if (hasProgress) {
      setResumeChoice('pending');
    } else {
      setResumeChoice('restart');
    }
  }, [mediaId, mediaItem, progressLoaded]);

  // Build stream URL once choice is made (or audio track changes)
  useEffect(() => {
    if (!mediaItem || !mediaId) return;
    if (resumeChoice === 'pending' || resumeChoice === null) return;

    const savedProg = progress[mediaId];
    const offset = resumeChoice === 'resume' && savedProg
      && !savedProg.completed && savedProg.duration > 0
      && (savedProg.currentTime / savedProg.duration) > PROGRESS_STARTED
      && (savedProg.currentTime / savedProg.duration) < PROGRESS_COMPLETED
      ? savedProg.currentTime : 0;

    const needsTranscode = !mediaItem.canPlayInBrowser || (selectedAudioTrack !== null && selectedAudioTrack > 0);

    if (needsTranscode) {
      const params = new URLSearchParams();
      if (offset > 0) params.set('t', String(offset));
      if (selectedAudioTrack !== null && selectedAudioTrack > 0) params.set('audio', String(selectedAudioTrack));
      const qs = params.toString();
      transcodeOffset.current = offset;
      setStreamSrc(`/api/stream/${mediaId}/transcode${qs ? `?${qs}` : ''}`);
    } else {
      setStreamSrc(`/api/stream/${mediaId}`);
    }
  }, [mediaId, mediaItem?.canPlayInBrowser, resumeChoice, selectedAudioTrack]);

  const handleOpenVlc = () => {
    if (!mediaId) return;
    api.get(`/stream/${mediaId}/vlc`)
      .then(({ data }) => {
        window.open(data.vlcUrl, '_self');
      })
      .catch(() => toast.error('Could not open in VLC.'));
  };

  if (!mediaItem || resumeChoice === null) {
    return (
      <div className="page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: 'var(--bg-primary)' }}>
        <button
          onClick={() => navigate(-1)}
          style={{
            position: 'absolute', top: '1rem', left: '1.5rem',
            display: 'flex', alignItems: 'center', gap: '8px',
            fontSize: '0.9rem', color: 'white', zIndex: 10,
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
          Back
        </button>
        <p style={{ color: 'var(--text-secondary)' }}>Loading player...</p>
      </div>
    );
  }

  // Resume / Start Over choice screen
  if (resumeChoice === 'pending' && mediaId && progress[mediaId]) {
    const savedProg = progress[mediaId];
    const pct = savedProg.duration > 0 ? Math.round((savedProg.currentTime / savedProg.duration) * 100) : 0;

    return (
      <div style={{
        position: 'fixed', inset: 0, background: 'var(--bg-primary)', zIndex: 200,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {/* Background poster */}
        {(showInfo?.tmdbData?.backdropPath || mediaItem.tmdbData?.backdropPath) && (
          <div style={{
            position: 'absolute', inset: 0,
            backgroundImage: `url(${TMDB_IMG}/w1280${showInfo?.tmdbData?.backdropPath || mediaItem.tmdbData?.backdropPath})`,
            backgroundSize: 'cover', backgroundPosition: 'center',
            opacity: 0.15,
          }} />
        )}

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          style={{
            position: 'relative', textAlign: 'center', maxWidth: 480, padding: '2rem',
          }}
        >
          {/* Title */}
          <div style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: '0.5rem' }}>
            {showInfo ? showInfo.title : mediaItem.title}
          </div>
          {episode && (
            <div style={{ fontSize: '1rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
              S{episode.seasonNumber}E{episode.episodeNumber} — {episode.tmdbData?.episodeName || episode.episodeTitle || `Episode ${episode.episodeNumber}`}
            </div>
          )}

          {/* Progress info */}
          <div style={{ marginBottom: '2rem' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
              You stopped at {formatTime(savedProg.currentTime)} of {formatTime(savedProg.duration)} ({pct}%)
            </div>
            <div style={{
              height: 4, background: 'rgba(255,255,255,0.1)', borderRadius: 2,
              overflow: 'hidden', maxWidth: 300, margin: '0 auto',
            }}>
              <div style={{
                width: `${pct}%`, height: '100%',
                background: 'var(--accent)', borderRadius: 2,
              }} />
            </div>
          </div>

          {/* Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', alignItems: 'center' }}>
            <button
              onClick={() => setResumeChoice('resume')}
              style={{
                width: '100%', maxWidth: 300, padding: '14px 32px',
                fontSize: '1rem', fontWeight: 700,
                background: 'var(--accent)', color: 'var(--accent-fill)',
                borderRadius: 'var(--radius-md)',
                boxShadow: '0 0 20px var(--accent-glow)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="5,3 19,12 5,21" />
              </svg>
              Continue at {formatTime(savedProg.currentTime)}
            </button>
            <button
              onClick={() => {
                // Reset progress so it starts fresh
                if (mediaId) updateProgress(mediaId, 0, savedProg.duration);
                setResumeChoice('restart');
              }}
              style={{
                width: '100%', maxWidth: 300, padding: '12px 32px',
                fontSize: '0.95rem', fontWeight: 600,
                background: 'rgba(255,255,255,0.08)',
                color: 'var(--text-primary)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid rgba(255,255,255,0.15)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M1 4v6h6" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
              </svg>
              Start Over
            </button>
            <button
              onClick={() => navigate(-1)}
              style={{
                marginTop: '0.5rem', fontSize: '0.8rem',
                color: 'var(--text-muted)', textDecoration: 'underline',
                textUnderlineOffset: '3px',
              }}
            >
              Go Back
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  const fallbackBackdrop = showInfo?.tmdbData?.backdropPath || mediaItem.tmdbData?.backdropPath;
  const placeholderSrc = thumbSrc || (fallbackBackdrop ? `${TMDB_IMG}/w1280${fallbackBackdrop}` : null);

  return (
    <div
      ref={containerRef}
      onMouseMove={isMobile ? undefined : resetIdle}
      onTouchEnd={handleVideoTap}
      style={{
        position: 'fixed', inset: 0, background: 'black', zIndex: 200, cursor: showControls ? 'auto' : 'none',
        touchAction: 'none',
      }}
    >
      {placeholderSrc && (
        <motion.div
          layoutId={prefersReducedMotion ? undefined : `play-${mediaId}`}
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage: `url(${placeholderSrc})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: 'blur(2px)',
            opacity: videoReady ? 0 : 1,
            transition: 'opacity 0.3s ease',
            pointerEvents: 'none',
          }}
        />
      )}
      <video
        ref={videoRef}
        src={streamSrc}
        autoPlay
        playsInline
        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        onClick={isMobile ? undefined : togglePlay}
        onPlay={() => setIsPlaying(true)}
        onPause={() => { setIsPlaying(false); setShowControls(true); saveProgressNow(); }}
        onTimeUpdate={() => {
          if (!videoRef.current) return;
          const t = transcodeOffset.current + videoRef.current.currentTime;
          // Throttle UI updates to ~1Hz (avoid re-renders 4x/sec)
          if (Math.abs(t - currentTime) >= 0.9) setCurrentTime(t);
        }}
        onLoadedData={() => setVideoReady(true)}
        onLoadedMetadata={() => {
          if (videoRef.current && isFinite(videoRef.current.duration) && !ffprobeDuration.current) {
            setDuration(videoRef.current.duration);
          }
          // Auto-resume for native playable files (transcoded streams use ?t= param)
          if (!hasResumed.current && mediaId && progress[mediaId] && mediaItem?.canPlayInBrowser && resumeChoice === 'resume') {
            const p = progress[mediaId];
            const ratio = p.duration > 0 ? p.currentTime / p.duration : 0;
            if (ratio > PROGRESS_STARTED && ratio < PROGRESS_COMPLETED && videoRef.current) {
              hasResumed.current = true;
              videoRef.current.currentTime = p.currentTime;
            }
          }
          // Auto-play after seeking on transcoded streams (src changed)
          if (videoRef.current && wasPlayingBeforeSeek.current) {
            wasPlayingBeforeSeek.current = false;
            videoRef.current.play().catch(() => {});
          }
        }}
        onEnded={() => {
          if (mediaId) updateProgress(mediaId, duration, duration);
          setShowControls(true);
          handleVideoEnded();
        }}
        crossOrigin="anonymous"
      >
        {/* Subtitle tracks — always render, visibility controlled via textTracks mode */}
        {(episode?.subtitles || movie?.subtitles || []).map((sub, i) => (
          <track
            key={i}
            kind="subtitles"
            label={sub.label}
            src={`/api/subtitles/${mediaId}/${i}`}
            srcLang={sub.language.toLowerCase().slice(0, 2)}
          />
        ))}
      </video>

      {/* Hidden preview video for seek bar thumbnails (native files only) */}
      {mediaItem?.canPlayInBrowser && streamSrc && (
        <>
          <video
            ref={previewVideoRef}
            src={streamSrc}
            muted
            preload="metadata"
            onSeeked={capturePreviewFrame}
            style={{ position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' }}
          />
          <canvas ref={previewCanvasRef} style={{ display: 'none' }} />
        </>
      )}

      {/* Resume toast — non-blocking */}
      <AnimatePresence>
        {showResumePrompt && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: 'spring', damping: 20 }}
            style={{
              position: 'absolute', bottom: '6rem', left: '50%', transform: 'translateX(-50%)',
              background: 'rgba(30,30,30,0.95)', backdropFilter: 'blur(12px)',
              padding: '12px 20px', borderRadius: '12px', zIndex: 50,
              display: 'flex', alignItems: 'center', gap: '1rem',
              border: '1px solid rgba(255,255,255,0.15)',
            }}
          >
            <span style={{ fontSize: '0.9rem', whiteSpace: 'nowrap' }}>Resumed at {formatTime(resumeTime)}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Skip intro toast */}
      <AnimatePresence>
        {showSkipIntroToast && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: 'spring', damping: 20 }}
            style={{
              position: 'absolute', bottom: '6rem', left: '50%', transform: 'translateX(-50%)',
              background: 'rgba(30,30,30,0.95)', backdropFilter: 'blur(12px)',
              padding: '12px 20px', borderRadius: '12px', zIndex: 50,
              display: 'flex', alignItems: 'center', gap: '0.5rem',
              border: '1px solid rgba(255,255,255,0.15)',
            }}
          >
            <span style={{ fontSize: '0.9rem' }}>Skipped intro</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Skip Intro button - visible during first 5 minutes */}
      <AnimatePresence>
        {showControls && showSkipIntroBtn && currentTime > 5 && currentTime < 300 && !showEndOverlay && (
          <motion.button
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            onClick={() => {
              if (skipToTime !== null) {
                if (videoRef.current && mediaItem?.canPlayInBrowser) {
                  videoRef.current.currentTime = skipToTime;
                } else {
                  skip(skipToTime - currentTime);
                }
              } else {
                skip(90);
              }
              triggerSkipIntroToast();
            }}
            style={{
              position: 'absolute', bottom: '5.5rem', left: '1.5rem', zIndex: 50,
              padding: '8px 20px', fontSize: '0.85rem', fontWeight: 600,
              background: 'rgba(255,255,255,0.15)', backdropFilter: 'blur(12px)',
              border: '1px solid rgba(255,255,255,0.3)', borderRadius: 'var(--radius-md)',
              color: 'white', cursor: 'pointer', transition: 'all 0.2s',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.25)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.15)'; }}
          >
            Skip Intro
          </motion.button>
        )}
      </AnimatePresence>

      {/* End of video overlay */}
      <AnimatePresence>
        {showEndOverlay && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(0,0,0,0.85)',
              backdropFilter: 'blur(8px)',
              zIndex: 60,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '2rem',
            }}
          >
            {/* What just finished */}
            <motion.div
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.2 }}
              style={{ textAlign: 'center' }}
            >
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '1.5px', marginBottom: '8px' }}>
                Finished
              </div>
              <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>
                {episode
                  ? `${currentShow?.title || ''} - S${episode.seasonNumber}E${episode.episodeNumber}`
                  : mediaItem?.title
                }
              </div>
              {episode && (
                <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {episode.tmdbData?.episodeName || episode.episodeTitle || `Episode ${episode.episodeNumber}`}
                </div>
              )}
            </motion.div>

            {/* Action buttons */}
            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.4 }}
              style={{ display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'center', minWidth: 320 }}
            >
              {/* Next episode button (primary) */}
              {nextEpisode && (
                <button
                  onClick={playNextEpisode}
                  style={{
                    width: '100%',
                    padding: '14px 32px',
                    fontSize: '1rem',
                    fontWeight: 700,
                    background: 'var(--accent)',
                    color: 'var(--accent-fill)',
                    borderRadius: 'var(--radius-md)',
                    boxShadow: '0 0 20px var(--accent-glow)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="5,4 15,12 5,20" />
                    <line x1="19" y1="5" x2="19" y2="19" stroke="currentColor" strokeWidth="2" />
                  </svg>
                  <span>
                    Next: S{nextEpisode.seasonNumber}E{nextEpisode.episodeNumber}
                    {nextEpisode.seasonNumber !== episode?.seasonNumber ? ` (Season ${nextEpisode.seasonNumber})` : ''}
                    {' - '}{nextEpisode.tmdbData?.episodeName || nextEpisode.episodeTitle || `Episode ${nextEpisode.episodeNumber}`}
                  </span>
                </button>
              )}

              {/* Return to menu button */}
              <button
                onClick={returnToMenu}
                style={{
                  width: '100%',
                  padding: '12px 32px',
                  fontSize: '0.95rem',
                  fontWeight: 600,
                  background: nextEpisode ? 'rgba(255,255,255,0.08)' : 'var(--accent)',
                  color: nextEpisode ? 'var(--text-primary)' : 'var(--accent-fill)',
                  borderRadius: 'var(--radius-md)',
                  border: nextEpisode ? '1px solid rgba(255,255,255,0.15)' : 'none',
                  boxShadow: nextEpisode ? 'none' : '0 0 20px var(--accent-glow)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  <polyline points="9 22 9 12 15 12 15 22" />
                </svg>
                Return to Menu
              </button>
            </motion.div>

            {/* Auto-play countdown (only if there's a next episode and not cancelled) */}
            {nextEpisode && nextCountdown > 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.6 }}
                style={{ textAlign: 'center' }}
              >
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
                  Playing next in {nextCountdown}s
                </div>
                <div style={{ width: 200, height: 3, background: 'rgba(255,255,255,0.1)', borderRadius: 2, overflow: 'hidden', margin: '0 auto' }}>
                  <motion.div
                    initial={{ width: '100%' }}
                    animate={{ width: '0%' }}
                    transition={{ duration: 15, ease: 'linear' }}
                    style={{ height: '100%', background: 'var(--accent)' }}
                  />
                </div>
                <button
                  onClick={cancelCountdown}
                  style={{
                    marginTop: '8px',
                    fontSize: '0.75rem',
                    color: 'var(--text-muted)',
                    textDecoration: 'underline',
                    textUnderlineOffset: '3px',
                  }}
                >
                  Cancel auto-play
                </button>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Skip indicator */}
      <AnimatePresence>
        {showSkipIndicator && (
          <motion.div
            key={showSkipIndicator + Date.now()}
            initial={{ opacity: 0.9, scale: 0.8 }}
            animate={{ opacity: 0, scale: 1.2 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
            style={{
              position: 'absolute',
              top: '50%', left: '50%',
              transform: 'translate(-50%, -50%)',
              zIndex: 55,
              pointerEvents: 'none',
            }}
          >
            <div style={{
              background: 'rgba(0,0,0,0.5)',
              borderRadius: '50%',
              width: 80, height: 80,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexDirection: 'column',
            }}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="white" style={{ transform: showSkipIndicator === 'back' ? 'scaleX(-1)' : 'none' }}>
                <path d="M11.5 8V4L18 9l-6.5 5v-4c-3.5 0-6.5 2-6.5 7 1.5-5 4.5-6 6.5-6z" />
              </svg>
              <span style={{ fontSize: '0.65rem', fontWeight: 700, marginTop: 2 }}>15s</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reverse / speed indicator */}
      <AnimatePresence>
        {isReversing && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 55,
              pointerEvents: 'none',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0,0,0,0.5)',
            }}
          >
            {/* Rewind arrows animation */}
            <div style={{ display: 'flex', gap: '4px', marginBottom: '1rem' }}>
              {[0, 1, 2].map(i => (
                <motion.div
                  key={i}
                  animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 0.8, repeat: Infinity, delay: i * 0.15 }}
                >
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="var(--accent)">
                    <polygon points="19,5 9,12 19,19" />
                  </svg>
                </motion.div>
              ))}
            </div>
            {/* Big timecode */}
            <div style={{
              fontSize: '3rem',
              fontWeight: 700,
              fontFamily: 'monospace',
              color: 'var(--accent)',
              textShadow: '0 0 20px var(--accent-glow)',
            }}>
              {formatTime(currentTime)}
            </div>
            <div style={{
              fontSize: '0.85rem',
              color: 'var(--text-secondary)',
              marginTop: '0.5rem',
            }}>
              Rewinding — press <span style={{ color: 'var(--accent)', fontWeight: 600 }}>R</span> or <span style={{ color: 'var(--accent)', fontWeight: 600 }}>◀◀</span> to stop
            </div>
          </motion.div>
        )}
        {!isReversing && playbackRate !== 1 && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            style={{
              position: 'absolute',
              top: '5rem', left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 55,
              background: 'rgba(0,0,0,0.6)',
              backdropFilter: 'blur(8px)',
              padding: '6px 16px',
              borderRadius: 'var(--radius-md)',
              fontSize: '0.85rem',
              fontWeight: 700,
              color: 'var(--accent)',
              pointerEvents: 'none',
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          >
            ▶▶ {playbackRate}x Speed
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile double-tap seek indicator */}
      <AnimatePresence>
        {doubleTapSide && (
          <motion.div
            key={'dbtap-' + doubleTapSide + Date.now()}
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
            style={{
              position: 'absolute',
              top: 0, bottom: 0,
              [doubleTapSide]: 0,
              width: '40%',
              background: doubleTapSide === 'right'
                ? 'radial-gradient(circle at 70% 50%, rgba(255,255,255,0.15), transparent 70%)'
                : 'radial-gradient(circle at 30% 50%, rgba(255,255,255,0.15), transparent 70%)',
              pointerEvents: 'none',
              zIndex: 54,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <svg width="32" height="32" viewBox="0 0 24 24" fill="white" style={{ transform: doubleTapSide === 'left' ? 'scaleX(-1)' : 'none' }}>
                <path d="M11.5 8V4L18 9l-6.5 5v-4c-3.5 0-6.5 2-6.5 7 1.5-5 4.5-6 6.5-6z" />
              </svg>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'white' }}>15s</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom subtitle overlay for transcoded streams */}
      {needsCustomSubs && activeCueText && (
        <div
          onMouseDown={e => {
            e.preventDefault();
            startSubDrag(e.clientY, subVerticalOffset);
            const onMove = (ev: MouseEvent) => {
              if (!subDragStart.current) return;
              const deltaY = subDragStart.current.y - ev.clientY; // up = positive
              const deltaRem = deltaY / 16; // convert px to rem
              const newOffset = Math.max(-2, Math.min(20, subDragStart.current.offsetRem + deltaRem));
              setVerticalOffset(mediaId || '', Math.round(newOffset * 2) / 2); // snap to 0.5
            };
            const onUp = () => {
              endSubDrag();
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          }}
          style={{
            position: 'absolute',
            bottom: `${(showControls ? 7.5 : 2) + subVerticalOffset}rem`,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 45,
            pointerEvents: 'auto',
            textAlign: 'center',
            maxWidth: '80%',
            cursor: isDraggingSub ? 'grabbing' : 'grab',
            transition: isDraggingSub ? 'none' : 'bottom 0.2s ease',
            userSelect: 'none',
          }}
        >
          <span
            style={{
              fontSize: `${subFontSize * 0.24}px`,
              color: subFontColor,
              backgroundColor: `rgba(0, 0, 0, ${subBgOpacity})`,
              padding: '4px 10px',
              borderRadius: '4px',
              lineHeight: 1.4,
              whiteSpace: 'pre-wrap',
            }}
            dangerouslySetInnerHTML={{ __html: activeCueText.replace(/<\/?[^>]+(>|$)/g, (tag) => {
              // Allow only <b>, <i>, <u> tags
              if (/^<\/?(b|i|u)>$/i.test(tag)) return tag;
              return '';
            })}}
          />
        </div>
      )}

      {/* OpenSubtitles search panel */}
      <AnimatePresence>
        {showSubSearch && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Download subtitles"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            onClick={e => e.stopPropagation()}
            style={{
              position: isMobile ? 'fixed' : 'absolute',
              bottom: isMobile ? 0 : '6rem',
              right: isMobile ? 0 : '1.5rem',
              left: isMobile ? 0 : undefined,
              zIndex: 100,
              background: 'var(--bg-primary-95)',
              backdropFilter: 'blur(16px)',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: isMobile ? 'var(--radius-md) var(--radius-md) 0 0' : 'var(--radius-md)',
              padding: isMobile ? '1.25rem' : '1rem',
              width: isMobile ? undefined : 420,
              maxHeight: isMobile ? '60vh' : 360,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--accent)' }}>Download Subtitles</span>
              <button onClick={() => setShowSubSearch(false)} style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Close</button>
            </div>

            {subSearchLoading && (
              <div style={{ textAlign: 'center', padding: '2rem 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Searching OpenSubtitles...
              </div>
            )}

            {!subSearchLoading && subSearchResults.length === 0 && (
              <div style={{ textAlign: 'center', padding: '2rem 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                No subtitles found. Make sure your OpenSubtitles API key is set in .env
              </div>
            )}

            {!subSearchLoading && subSearchResults.length > 0 && (
              <div style={{ overflowY: 'auto', flex: 1 }}>
                {subSearchResults.map((result) => (
                  <div
                    key={result.fileId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-sm)',
                      marginBottom: 4,
                      background: 'rgba(255,255,255,0.04)',
                      gap: '8px',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontSize: '0.78rem',
                        fontWeight: 500,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}>
                        {result.release}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', gap: '8px', marginTop: 2 }}>
                        <span>{result.language.toUpperCase()}</span>
                        <span>{result.downloadCount.toLocaleString()} downloads</span>
                        {result.hearingImpaired && <span>SDH</span>}
                        {result.fromTrusted && <span style={{ color: 'var(--accent)' }}>Trusted</span>}
                      </div>
                    </div>
                    <button
                      disabled={subDownloading === result.fileId}
                      onClick={() => {
                        downloadSubtitle(result).then((data) => {
                          // Add the new track to the local subtitle list
                          if (episode) {
                            episode.subtitles.push({
                              language: result.language,
                              filePath: data.savePath,
                              label: data.label,
                            });
                          } else if (movie) {
                            movie.subtitles.push({
                              language: result.language,
                              filePath: data.savePath,
                              label: data.label,
                            });
                          }
                          // Auto-select the new subtitle
                          setSelectedSubtitle(data.trackIndex);
                        }).catch(() => { /* already logged in hook */ });
                      }}
                      style={{
                        padding: '4px 12px',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        background: subDownloading === result.fileId ? 'rgba(255,255,255,0.1)' : 'var(--accent)',
                        color: subDownloading === result.fileId ? 'var(--text-muted)' : 'var(--accent-fill)',
                        borderRadius: 'var(--radius-sm)',
                        whiteSpace: 'nowrap',
                        cursor: subDownloading === result.fileId ? 'wait' : 'pointer',
                      }}
                    >
                      {subDownloading === result.fileId ? 'Saving...' : 'Download'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Controls overlay */}
      <AnimatePresence>
        {showControls && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            {/* Top bar */}
            <div style={{
              position: 'absolute', top: 0, left: 0, right: 0,
              padding: '1rem 1.5rem',
              background: 'linear-gradient(180deg, rgba(0,0,0,0.7), transparent)',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            }}>
              <button onClick={() => navigate(-1)} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
                Back
              </button>
              <span style={{ fontWeight: 600 }}>
                {episode
                  ? `S${episode.seasonNumber}E${episode.episodeNumber} - ${episode.tmdbData?.episodeName || episode.episodeTitle || 'Episode ' + episode.episodeNumber}`
                  : mediaItem.title
                }
              </span>
              <div />
            </div>

            {/* Bottom controls */}
            <div style={{
              position: 'absolute', bottom: 0, left: 0, right: 0,
              padding: '2rem 1.5rem 1.5rem',
              background: 'linear-gradient(transparent, rgba(0,0,0,0.8))',
            }}>
              {/* Progress bar */}
              <div
                ref={seekBarRef}
                onClick={handleSeek}
                onMouseMove={isMobile ? undefined : handleSeekBarHover}
                onMouseLeave={isMobile ? undefined : (e => { e.currentTarget.style.height = '4px'; clearPreview(); })}
                onTouchStart={handleSeekTouchStart}
                onTouchMove={handleSeekTouchMove}
                onTouchEnd={handleSeekTouchEnd}
                className="player-seek-bar"
                style={{
                  height: isMobile ? 10 : 4, background: 'rgba(255,255,255,0.2)', borderRadius: 2,
                  cursor: 'pointer', marginBottom: '1rem', position: 'relative',
                  transition: 'height 0.15s',
                  touchAction: 'none',
                }}
                onMouseEnter={isMobile ? undefined : (e => (e.currentTarget.style.height = '8px'))}
              >
                <div style={{
                  width: `${duration > 0 ? (currentTime / duration) * 100 : 0}%`,
                  height: '100%', background: 'var(--accent)', borderRadius: 2,
                  transition: 'width 0.1s linear',
                }} />
                {/* Hover preview tooltip */}
                {hoverTime !== null && (
                  <div style={{
                    position: 'absolute',
                    bottom: '16px',
                    left: `clamp(100px, ${hoverX}px, calc(100% - 100px))`,
                    transform: 'translateX(-50%)',
                    pointerEvents: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                  }}>
                    {/* Thumbnail preview */}
                    {previewImage && mediaItem?.canPlayInBrowser && (
                      <div style={{
                        width: 192,
                        height: 108,
                        borderRadius: '4px',
                        overflow: 'hidden',
                        border: '2px solid rgba(255,255,255,0.3)',
                        boxShadow: '0 4px 20px rgba(0,0,0,0.8)',
                      }}>
                        <img src={previewImage} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </div>
                    )}
                    {/* Time label */}
                    <div style={{
                      background: 'rgba(0,0,0,0.85)',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                    }}>
                      {formatTime(hoverTime)}
                    </div>
                  </div>
                )}
              </div>

              <div className="player-controls-bar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: isMobile ? '0.3rem' : '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  {/* Rewind ◀◀ — desktop only */}
                  {!isMobile && (
                  <button
                    onClick={() => isReversing ? stopReverse() : startReverse()}
                    aria-label="Rewind"
                    title="Rewind (R)"
                    style={{
                      padding: 4,
                      opacity: isReversing ? 1 : 0.7,
                      color: isReversing ? 'var(--accent)' : 'white',
                      transition: 'all 0.2s',
                    }}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="12,5 2,12 12,19" />
                      <polygon points="22,5 12,12 22,19" />
                    </svg>
                  </button>
                  )}

                  {/* Skip back 15s */}
                  <button onClick={() => skip(-15)} aria-label="Skip back 15 seconds" title="Back 15s (←)" style={{ padding: isMobile ? 8 : 4, position: 'relative' }}>
                    <svg width={isMobile ? 28 : 22} height={isMobile ? 28 : 22} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                      <path d="M12.5 8V4L6 9l6.5 5v-4c3.5 0 6.5 2 6.5 7-1.5-5-4.5-6-6.5-6z" fill="white" stroke="none" />
                    </svg>
                    <span style={{ position: 'absolute', bottom: isMobile ? 0 : -2, left: '50%', transform: 'translateX(-50%)', fontSize: isMobile ? '0.55rem' : '0.5rem', fontWeight: 700 }}>15</span>
                  </button>

                  {/* Play/Pause */}
                  <button onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'} style={{ padding: isMobile ? 8 : 4 }}>
                    {isReversing ? (
                      <svg width={isMobile ? 32 : 24} height={isMobile ? 32 : 24} viewBox="0 0 24 24" fill="var(--accent)"><polygon points="19,3 5,12 19,21" /></svg>
                    ) : isPlaying ? (
                      <svg width={isMobile ? 32 : 24} height={isMobile ? 32 : 24} viewBox="0 0 24 24" fill="white"><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></svg>
                    ) : (
                      <svg width={isMobile ? 32 : 24} height={isMobile ? 32 : 24} viewBox="0 0 24 24" fill="white"><polygon points="5,3 19,12 5,21" /></svg>
                    )}
                  </button>

                  {/* Skip forward 15s */}
                  <button onClick={() => skip(15)} aria-label="Skip forward 15 seconds" title="Forward 15s (→)" style={{ padding: isMobile ? 8 : 4, position: 'relative' }}>
                    <svg width={isMobile ? 28 : 22} height={isMobile ? 28 : 22} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                      <path d="M11.5 8V4L18 9l-6.5 5v-4c-3.5 0-6.5 2-6.5 7 1.5-5 4.5-6 6.5-6z" fill="white" stroke="none" />
                    </svg>
                    <span style={{ position: 'absolute', bottom: isMobile ? 0 : -2, left: '50%', transform: 'translateX(-50%)', fontSize: isMobile ? '0.55rem' : '0.5rem', fontWeight: 700 }}>15</span>
                  </button>

                  {/* Fast Forward ▶▶ — desktop only */}
                  {!isMobile && (
                  <button
                    onClick={cycleSpeed}
                    aria-label="Fast forward"
                    title="Fast Forward (D) — cycles speed"
                    style={{
                      padding: 4,
                      opacity: playbackRate > 1 ? 1 : 0.7,
                      color: playbackRate > 1 ? 'var(--accent)' : 'white',
                      transition: 'all 0.2s',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="2,5 12,12 2,19" />
                      <polygon points="12,5 22,12 12,19" />
                    </svg>
                    {playbackRate > 1 && (
                      <span style={{ fontSize: '0.7rem', fontWeight: 700 }}>{playbackRate}x</span>
                    )}
                  </button>
                  )}

                  {/* Volume — desktop only */}
                  {!isMobile && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button onClick={() => { const v = volume > 0 ? 0 : 1; setVolume(v); if (videoRef.current) videoRef.current.volume = v; }} aria-label="Toggle mute">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                        <polygon points="11,5 6,9 2,9 2,15 6,15 11,19" fill="white" />
                        {volume > 0 && <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />}
                        {volume > 0.5 && <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />}
                      </svg>
                    </button>
                    <input
                      type="range" min="0" max="1" step="0.05" value={volume}
                      onChange={e => { const v = parseFloat(e.target.value); setVolume(v); if (videoRef.current) videoRef.current.volume = v; }}
                      className="player-volume-slider"
                      style={{ width: 70, accentColor: 'var(--accent)' }}
                    />
                  </div>
                  )}

                  {/* Time */}
                  <span style={{ fontSize: isMobile ? '0.75rem' : '0.85rem', color: 'var(--text-secondary)' }}>
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: isMobile ? '0.4rem' : '0.75rem', alignItems: 'center' }}>
                  {/* Audio track selector */}
                  {audioTracks.length > 1 && (
                    <select
                      value={selectedAudioTrack ?? 0}
                      onChange={e => {
                        const idx = parseInt(e.target.value);
                        setSelectedAudioTrack(idx);
                      }}
                      style={{
                        background: 'rgba(0,0,0,0.5)', color: 'white', border: '1px solid rgba(255,255,255,0.2)',
                        padding: '4px 8px', borderRadius: 'var(--radius-sm)', fontSize: '0.8rem',
                      }}
                    >
                      {audioTracks.map((track) => {
                        const lang = track.language === 'und' ? '' : track.language.toUpperCase();
                        const label = track.title || lang || `Track ${track.index + 1}`;
                        const ch = track.channelLayout || `${track.channels}ch`;
                        return (
                          <option key={track.index} value={track.index}>
                            {label}{ch ? ` (${ch})` : ''}
                          </option>
                        );
                      })}
                    </select>
                  )}

                  {/* Subtitle selector */}
                  <select
                    value={selectedSubtitle}
                    onChange={e => {
                      const idx = parseInt(e.target.value);
                      setSelectedSubtitle(idx);
                      resetSubtitles();
                      if (videoRef.current) {
                        for (let i = 0; i < videoRef.current.textTracks.length; i++) {
                          videoRef.current.textTracks[i].mode = (!needsCustomSubs && i === idx) ? 'showing' : 'hidden';
                        }
                      }
                    }}
                    style={{
                      background: 'rgba(0,0,0,0.5)', color: 'white', border: '1px solid rgba(255,255,255,0.2)',
                      padding: '4px 8px', borderRadius: 'var(--radius-sm)', fontSize: '0.8rem',
                    }}
                  >
                    <option value={-1}>Subtitles Off</option>
                    {(episode?.subtitles || movie?.subtitles || []).map((sub, i) => (
                      <option key={i} value={i}>{sub.label}</option>
                    ))}
                  </select>

                  {/* Download subtitles from OpenSubtitles */}
                  <button
                    onClick={toggleSubSearch}
                    aria-label="Download subtitles"
                    title="Download Subtitles"
                    style={{
                      padding: 4,
                      color: showSubSearch ? 'var(--accent)' : 'white',
                      transition: 'color 0.2s',
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                  </button>

                  {/* Subtitle settings */}
                  {((episode?.subtitles || movie?.subtitles || []).length > 0) && (
                    <div style={{ position: 'relative' }}>
                      <button
                        onClick={() => setShowSubSettings(!showSubSettings)}
                        aria-label="Subtitle settings"
                        title="Subtitle Settings"
                        style={{
                          padding: 4,
                          color: showSubSettings ? 'var(--accent)' : 'white',
                          transition: 'color 0.2s',
                        }}
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <circle cx="12" cy="12" r="3" />
                          <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                        </svg>
                      </button>

                      {showSubSettings && (
                        <div
                          onClick={e => e.stopPropagation()}
                          style={{
                            position: isMobile ? 'fixed' : 'absolute',
                            bottom: isMobile ? 0 : '100%',
                            right: isMobile ? 0 : 0,
                            left: isMobile ? 0 : undefined,
                            marginBottom: isMobile ? 0 : 8,
                            background: 'rgba(15,15,15,0.95)',
                            backdropFilter: 'blur(16px)',
                            border: '1px solid rgba(255,255,255,0.15)',
                            borderRadius: isMobile ? 'var(--radius-md) var(--radius-md) 0 0' : 'var(--radius-md)',
                            padding: isMobile ? '1.25rem' : '1rem',
                            minWidth: isMobile ? undefined : 240,
                            maxHeight: isMobile ? '50vh' : 'calc(100vh - 6rem)',
                            overflowY: 'auto',
                            zIndex: 100,
                          }}
                        >
                          <div style={{ fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.75rem', color: 'var(--accent)' }}>
                            Subtitle Settings
                          </div>

                          {/* Font Size */}
                          <div style={{ marginBottom: '0.75rem' }}>
                            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                              Font Size: {subFontSize}%
                            </label>
                            <input
                              type="range" min="50" max="200" step="10" value={subFontSize}
                              onChange={e => setSubFontSize(parseInt(e.target.value))}
                              style={{ width: '100%', accentColor: 'var(--accent)' }}
                            />
                          </div>

                          {/* Font Color */}
                          <div style={{ marginBottom: '0.75rem' }}>
                            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                              Color
                            </label>
                            <div style={{ display: 'flex', gap: 6 }}>
                              {[
                                { color: '#ffffff', label: 'White' },
                                { color: '#ffdd57', label: 'Yellow' },
                                { color: '#4ade80', label: 'Green' },
                                { color: '#22d3ee', label: 'Cyan' },
                              ].map(c => (
                                <button
                                  key={c.color}
                                  onClick={() => setSubFontColor(c.color)}
                                  title={c.label}
                                  style={{
                                    width: 28, height: 28,
                                    borderRadius: '50%',
                                    background: c.color,
                                    border: subFontColor === c.color ? '2px solid var(--accent)' : '2px solid rgba(255,255,255,0.2)',
                                    cursor: 'pointer',
                                    transition: 'border-color 0.2s',
                                  }}
                                />
                              ))}
                            </div>
                          </div>

                          {/* Background Opacity */}
                          <div style={{ marginBottom: '0.75rem' }}>
                            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                              Background: {Math.round(subBgOpacity * 100)}%
                            </label>
                            <input
                              type="range" min="0" max="1" step="0.1" value={subBgOpacity}
                              onChange={e => setSubBgOpacity(parseFloat(e.target.value))}
                              style={{ width: '100%', accentColor: 'var(--accent)' }}
                            />
                          </div>

                          {/* Vertical Position */}
                          <div>
                            <label style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>
                              Vertical Position: {subVerticalOffset > 0 ? '+' : ''}{subVerticalOffset.toFixed(1)}
                            </label>
                            <input
                              type="range" min="-2" max="20" step="0.5" value={subVerticalOffset}
                              onChange={e => setVerticalOffset(mediaId || '', parseFloat(e.target.value))}
                              style={{ width: '100%', accentColor: 'var(--accent)' }}
                            />
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.6rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                              <span>Lower</span>
                              <span
                                style={{ cursor: 'pointer', color: subVerticalOffset !== 0 ? 'var(--accent)' : 'var(--text-secondary)' }}
                                onClick={() => setVerticalOffset(mediaId || '', 0)}
                              >Reset</span>
                              <span>Higher</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Next Episode */}
                  {nextEpisode && (
                    <button
                      onClick={playNextEpisode}
                      title={`S${nextEpisode.seasonNumber}E${nextEpisode.episodeNumber}`}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '4px',
                        fontSize: '0.75rem', padding: '4px 10px',
                        border: '1px solid rgba(255,255,255,0.3)',
                        borderRadius: 'var(--radius-sm)',
                        transition: 'all 0.2s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--accent)'; e.currentTarget.style.color = 'var(--accent)'; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.3)'; e.currentTarget.style.color = 'inherit'; }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polygon points="5,4 15,12 5,20" fill="currentColor" />
                        <line x1="19" y1="5" x2="19" y2="19" />
                      </svg>
                      Next
                    </button>
                  )}

                  {/* Open in VLC — desktop only */}
                  {!isMobile && (
                  <button onClick={handleOpenVlc} style={{ fontSize: '0.75rem', padding: '4px 10px', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 'var(--radius-sm)' }}>
                    VLC
                  </button>
                  )}

                  {/* Picture-in-Picture — desktop only */}
                  {!isMobile && document.pictureInPictureEnabled && (
                    <button onClick={togglePip} aria-label="Picture in picture" title="Picture-in-Picture (P)" style={{ padding: 4, color: isPip ? 'var(--accent)' : 'white' }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="2" y="3" width="20" height="14" rx="2" />
                        <rect x="12" y="9" width="8" height="6" rx="1" fill="currentColor" />
                      </svg>
                    </button>
                  )}

                  {/* Fullscreen */}
                  <button onClick={toggleFullscreen} aria-label="Toggle fullscreen" style={{ padding: isMobile ? 8 : 4 }}>
                    <svg width={isMobile ? 26 : 20} height={isMobile ? 26 : 20} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2">
                      {isFullscreen ? (
                        <><path d="M8 3v3a2 2 0 0 1-2 2H3" /><path d="M21 8h-3a2 2 0 0 1-2-2V3" /><path d="M3 16h3a2 2 0 0 1 2 2v3" /><path d="M16 21v-3a2 2 0 0 1 2-2h3" /></>
                      ) : (
                        <><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M21 8V5a2 2 0 0 0-2-2h-3" /><path d="M3 16v3a2 2 0 0 0 2 2h3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></>
                      )}
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

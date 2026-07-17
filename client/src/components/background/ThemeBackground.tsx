import { useRef, useEffect } from 'react';
import { useThemeStore } from '../../stores/themeStore';

function BackgroundVideo({ src }: { src: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    video.muted = true;
    video.defaultMuted = true;

    const tryPlay = () => {
      video.play().catch(() => {
        const resume = () => {
          video.play().catch(() => {});
          document.removeEventListener('touchstart', resume);
          document.removeEventListener('click', resume);
          document.removeEventListener('scroll', resume);
        };
        document.addEventListener('touchstart', resume, { once: true });
        document.addEventListener('click', resume, { once: true });
        document.addEventListener('scroll', resume, { once: true });
      });
    };

    if (video.readyState >= 2) {
      tryPlay();
    } else {
      video.addEventListener('loadeddata', tryPlay, { once: true });
    }

    return () => {
      video.removeEventListener('loadeddata', tryPlay);
    };
  }, []);

  return (
    <video
      ref={videoRef}
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      src={src}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        objectFit: 'cover',
        zIndex: -2,
        pointerEvents: 'none',
        willChange: 'transform',
        transform: 'translateZ(0)',
      }}
    />
  );
}

function OceanBackground() {
  return (
    <>
      <BackgroundVideo src="/assets/Water.mp4" />
      {/* Base darkening overlay */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: -1,
          pointerEvents: 'none',
          transform: 'translateZ(0)',
          background: 'var(--gradient-ocean-overlay)',
        }}
      />
      {/* Vignette */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: -1,
          pointerEvents: 'none',
          transform: 'translateZ(0)',
          background: 'var(--gradient-ocean-vignette)',
        }}
      />
    </>
  );
}

export default function ThemeBackground() {
  const themeId = useThemeStore((s) => s.currentThemeId);
  if (themeId === 'pirate') return <OceanBackground />;
  return <OceanBackground />; // fallback for now; updated in Phase 5
}

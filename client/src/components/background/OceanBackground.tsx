import { useRef, useEffect } from 'react';

export default function OceanBackground() {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Safari requires muted set as a DOM property, not just an attribute
    video.muted = true;
    video.defaultMuted = true;

    const tryPlay = () => {
      video.play().catch(() => {
        // If autoplay still blocked, wait for first user interaction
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

    // Wait until the browser has enough data to start playback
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
    <>
      <video
        ref={videoRef}
        autoPlay
        loop
        muted
        playsInline
        preload="none"
        src="/assets/Water.mp4"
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
        }}
      />
      {/* Layered overlays for a smooth blend with all UI elements */}
      {/* Base darkening — heavier at bottom where content rows sit */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: -1,
          pointerEvents: 'none',
          transform: 'translateZ(0)',
          background: 'linear-gradient(180deg, rgba(5,10,20,0.35) 0%, rgba(10,14,23,0.55) 40%, rgba(10,14,23,0.75) 70%, rgba(10,14,23,0.85) 100%)',
        }}
      />
      {/* Subtle vignette around edges for depth */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: -1,
          pointerEvents: 'none',
          transform: 'translateZ(0)',
          background: 'radial-gradient(ellipse at center, transparent 40%, rgba(5,10,20,0.4) 100%)',
        }}
      />
    </>
  );
}

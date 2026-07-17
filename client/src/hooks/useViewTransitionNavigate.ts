import { useCallback } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, type NavigateOptions } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';

/**
 * Mutable, module-level flag so App.tsx can tell — synchronously, during the
 * render `flushSync` forces inside `document.startViewTransition` — that the
 * page-level Framer crossfade should stay out of the way and let the native
 * view transition be the only visible animation for this navigation.
 */
export const viewTransitionState = { active: false };

export function supportsViewTransitions(): boolean {
  return typeof document !== 'undefined' && typeof document.startViewTransition === 'function';
}

/**
 * Drop-in replacement for `useNavigate()` for "generic" route changes
 * (Home/Movies/TV/Search/etc). Wraps the navigation in a native View
 * Transition when the browser supports it and the user hasn't asked for
 * reduced motion; otherwise behaves exactly like plain `navigate()`.
 */
export function useViewTransitionNavigate() {
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  return useCallback((to: string, options?: NavigateOptions) => {
    if (!supportsViewTransitions() || prefersReducedMotion) {
      navigate(to, options);
      return;
    }
    viewTransitionState.active = true;
    const transition = document.startViewTransition(() => {
      flushSync(() => navigate(to, options));
    });
    // Hold the flag until the browser's own crossfade finishes (not just once
    // the synchronous callback above returns) — the transition's screenshot
    // overlay is still on screen for ~350ms after this point, and if App
    // re-renders during that window it needs to keep seeing `active: true`
    // so it doesn't fall back to the (visible-underneath) Framer crossfade.
    transition.finished.finally(() => {
      viewTransitionState.active = false;
    });
  }, [navigate, prefersReducedMotion]);
}

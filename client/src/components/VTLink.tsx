import { Link, type LinkProps } from 'react-router-dom';
import { useViewTransitionNavigate } from '../hooks/useViewTransitionNavigate';

/**
 * Drop-in replacement for react-router-dom's `<Link>` for "generic" route
 * targets. Intercepts the click so the navigation can be wrapped in a native
 * View Transition (see useViewTransitionNavigate) — plain `<Link>` has no
 * hook for this outside a Data Router, which this app doesn't use.
 */
export default function VTLink({ to, onClick, state, replace, preventScrollReset, relative, ...rest }: LinkProps) {
  const vtNavigate = useViewTransitionNavigate();

  return (
    <Link
      to={to}
      state={state}
      replace={replace}
      preventScrollReset={preventScrollReset}
      relative={relative}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (typeof to !== 'string') return; // Partial<Path> targets: fall back to plain Link behavior
        // Mirror react-router's shouldProcessLinkClick guard: only hijack a
        // plain, unmodified left-click with no special target — otherwise
        // let <Link>/the browser handle it (new-tab via ctrl/cmd/middle-click,
        // target="_blank", etc). <Link> only runs that same check itself if
        // defaultPrevented is still false, so we have to replicate it here
        // rather than always preventDefault-ing before <Link> gets a look.
        if (e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
        if (rest.target && rest.target !== '_self') return;
        e.preventDefault();
        vtNavigate(to, { state, replace, preventScrollReset, relative });
      }}
      {...rest}
    />
  );
}

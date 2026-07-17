import { useEffect, useRef, useState } from 'react';
import api from '../api/client';

export type ScanPhase = 'scanning' | 'enriching' | 'ready';

export interface ScanStatus {
  phase: ScanPhase;
  total: number;
  done: number;
  percent: number;
  ready: boolean;
}

const POLL_MS = 1500;

/**
 * Polls GET /api/scan-status until enrichment is ready, then stops.
 * Fails open: any error (e.g. an older server without the endpoint) is treated
 * as ready so the UI is never trapped behind the skeleton.
 */
export function useScanStatus(): ScanStatus {
  const [status, setStatus] = useState<ScanStatus>({
    phase: 'enriching',
    total: 0,
    done: 0,
    percent: 0,
    ready: false,
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      try {
        const { data } = await api.get('/scan-status');
        if (cancelled) return;
        const ready = data.phase === 'ready';
        setStatus({
          phase: data.phase,
          total: data.total ?? 0,
          done: data.done ?? 0,
          percent: data.percent ?? 0,
          ready,
        });
        if (ready) return; // stop polling
      } catch {
        if (cancelled) return;
        setStatus((s) => ({ ...s, phase: 'ready', percent: 100, ready: true }));
        return;
      }
      timer.current = setTimeout(poll, POLL_MS);
    }

    poll();
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return status;
}

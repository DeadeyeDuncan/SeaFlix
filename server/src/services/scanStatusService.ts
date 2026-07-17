// Tracks the library scan/enrichment lifecycle so the client can show a
// "Setting up your library…" screen instead of blank placeholder cards on
// first launch. Single responsibility — no I/O, no timers.

export type ScanPhase = 'scanning' | 'enriching' | 'ready';

export interface ScanStatusSnapshot {
  phase: ScanPhase;
  total: number;
  done: number;
  percent: number;
}

const state = {
  phase: 'scanning' as ScanPhase,
  total: 0,
  done: 0,
};

/** Reset to the scanning baseline (called at the top of each scanLibrary run). */
export function beginScan(): void {
  state.phase = 'scanning';
  state.total = 0;
  state.done = 0;
}

/** Enter the enriching phase with the number of items to enrich. */
export function beginEnrich(total: number): void {
  state.phase = 'enriching';
  state.total = Math.max(0, total);
  state.done = 0;
}

/** Mark one item enriched. Never exceeds total. */
export function tickEnriched(): void {
  if (state.done < state.total) state.done += 1;
}

/** Enrichment finished — release the client gate. */
export function markReady(): void {
  state.phase = 'ready';
}

/** Enrichment failed — still release the gate so the UI is never trapped. */
export function setError(): void {
  state.phase = 'ready';
}

export function getStatus(): ScanStatusSnapshot {
  const percent = state.total > 0
    ? Math.min(100, Math.max(0, Math.round((state.done / state.total) * 100)))
    : state.phase === 'ready' ? 100 : 0;
  return { phase: state.phase, total: state.total, done: state.done, percent };
}

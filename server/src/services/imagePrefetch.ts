import { ensureImageCached } from './imageCache.js';

const CONCURRENCY = 4;

/** Run thunks with a fixed concurrency cap; rejections are ignored (best-effort). */
async function runCapped(jobs: Array<() => Promise<void>>): Promise<void> {
  let i = 0;
  async function worker(): Promise<void> {
    while (i < jobs.length) {
      const job = jobs[i++];
      try { await job(); } catch { /* best-effort prefetch */ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
}

/**
 * Prefetch a title's cycling images into the disk cache at the sizes the UI
 * displays (posters w185, backdrops w1280). Fire-and-forget; best-effort.
 */
export async function prefetchImages(
  images: { posters: string[]; backdrops: string[] } | undefined,
): Promise<void> {
  if (!images) return;
  const jobs: Array<() => Promise<void>> = [
    ...images.posters.map((p) => () => ensureImageCached('w185', p)),
    ...images.backdrops.map((b) => () => ensureImageCached('w1280', b)),
  ];
  await runCapped(jobs);
}

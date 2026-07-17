import { Router, Request, Response } from 'express';
import { compressionService } from '../services/compressionService.js';
import { metrics } from '../services/metricsService.js';

export const compressionRouter = Router();

// SSE endpoint for real-time compression status
compressionRouter.get('/events', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  // Send current state immediately
  const state = compressionService.getState();
  res.write(`data: ${JSON.stringify({ type: 'compressionState', ...state })}\n\n`);

  const listener = (state: any) => {
    try {
      res.write(`data: ${JSON.stringify({ type: 'compressionState', ...state })}\n\n`);
    } catch (e: any) { metrics.log('warn', 'sse', e?.message || 'SSE write failed'); }
  };

  compressionService.addListener(listener);

  req.on('close', () => {
    compressionService.removeListener(listener);
  });
});

// Trigger a library scan
compressionRouter.post('/scan', (_req: Request, res: Response) => {
  compressionService.scan();
  res.json({ ok: true, message: 'Scan started' });
});

// Cancel ongoing scan
compressionRouter.post('/scan/cancel', (_req: Request, res: Response) => {
  compressionService.cancelScan();
  res.json({ ok: true });
});

// Add files to compression queue
compressionRouter.post('/enqueue', (req: Request, res: Response) => {
  const { filePaths } = req.body;
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    return res.status(400).json({ error: 'filePaths array required' });
  }
  const validPaths = filePaths.filter((p: unknown) => typeof p === 'string' && p.length <= 500 && !p.includes('\0'));
  if (validPaths.length === 0) {
    return res.status(400).json({ error: 'No valid file paths' });
  }
  compressionService.enqueue(validPaths);
  res.json({ ok: true });
});

// Enqueue all candidates
compressionRouter.post('/enqueue-all', (_req: Request, res: Response) => {
  compressionService.enqueueAll();
  res.json({ ok: true });
});

// Cancel a specific job
compressionRouter.post('/cancel/:jobId', (req: Request, res: Response) => {
  compressionService.cancelJob(req.params.jobId as string);
  res.json({ ok: true });
});

// Cancel all jobs
compressionRouter.post('/cancel-all', (_req: Request, res: Response) => {
  compressionService.cancelAll();
  res.json({ ok: true });
});

// Retry a failed job
compressionRouter.post('/retry/:jobId', (req: Request, res: Response) => {
  const ok = compressionService.retryJob(req.params.jobId as string);
  if (!ok) return res.status(404).json({ error: 'Job not found or not failed' });
  res.json({ ok: true });
});

// Get GPU-blacklisted file paths
compressionRouter.get('/gpu-blacklist', (_req: Request, res: Response) => {
  res.json({ paths: compressionService.getGpuBlacklist() });
});

// Clear the GPU blacklist
compressionRouter.post('/gpu-blacklist/clear', (_req: Request, res: Response) => {
  compressionService.clearGpuBlacklist();
  res.json({ ok: true });
});

// Get current state (non-SSE)
compressionRouter.get('/status', (_req: Request, res: Response) => {
  res.json(compressionService.getState());
});

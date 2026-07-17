import { Router } from 'express';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { metrics } from '../services/metricsService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const dashboardRouter = Router();

// Serve static dashboard assets (CSS, JS)
dashboardRouter.use(express.static(path.join(__dirname, 'dashboard')));

// SSE: real-time metrics stream
dashboardRouter.get('/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const send = (data: string) => {
    res.write(`data: ${data}\n\n`);
  };

  metrics.addSSEClient(send);

  req.on('close', () => {
    metrics.removeSSEClient(send);
  });
});

// Main dashboard page
dashboardRouter.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard', 'dashboard.html'));
});

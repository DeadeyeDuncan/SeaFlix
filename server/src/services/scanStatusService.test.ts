import { describe, it, expect, beforeEach } from 'vitest';
import {
  beginScan, beginEnrich, tickEnriched, markReady, setError, getStatus,
} from './scanStatusService.js';

describe('scanStatusService', () => {
  beforeEach(() => {
    beginScan(); // reset module state to a known baseline before each test
  });

  it('starts in the scanning phase with zeroed counters', () => {
    const s = getStatus();
    expect(s.phase).toBe('scanning');
    expect(s.total).toBe(0);
    expect(s.done).toBe(0);
    expect(s.percent).toBe(0);
  });

  it('beginEnrich sets phase + total and resets done', () => {
    beginEnrich(10);
    const s = getStatus();
    expect(s.phase).toBe('enriching');
    expect(s.total).toBe(10);
    expect(s.done).toBe(0);
    expect(s.percent).toBe(0);
  });

  it('tickEnriched increments done and tracks percent', () => {
    beginEnrich(4);
    tickEnriched();
    expect(getStatus().done).toBe(1);
    expect(getStatus().percent).toBe(25);
  });

  it('never lets done exceed total', () => {
    beginEnrich(2);
    tickEnriched();
    tickEnriched();
    tickEnriched(); // extra tick ignored
    const s = getStatus();
    expect(s.done).toBe(2);
    expect(s.percent).toBe(100);
  });

  it('markReady moves to the ready phase', () => {
    beginEnrich(5);
    markReady();
    expect(getStatus().phase).toBe('ready');
  });

  it('setError also lands on ready so the client is never trapped', () => {
    beginEnrich(5);
    setError();
    expect(getStatus().phase).toBe('ready');
  });

  it('reports 100 percent when ready with no items to enrich', () => {
    beginEnrich(0);
    markReady();
    expect(getStatus().percent).toBe(100);
  });
});

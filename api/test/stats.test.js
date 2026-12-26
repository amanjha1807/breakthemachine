import { describe, it, expect } from 'vitest';
import { wilson, mcnemarExact } from '../src/stats.js';

describe('wilson', () => {
  it('matches the published interval for 5 of 10', () => {
    const r = wilson(5, 10);
    expect(r.rate).toBe(0.5);
    expect(r.low).toBeCloseTo(0.2366, 4);
    expect(r.high).toBeCloseTo(0.7634, 4);
  });
  it('gives a non-zero upper bound when nothing failed', () => {
    const r = wilson(0, 10);
    expect(r.low).toBe(0);
    expect(r.high).toBeCloseTo(0.2775, 4);
  });
  it('returns nulls for an empty sample', () => {
    expect(wilson(0, 0)).toEqual({ rate: null, low: null, high: null, n: 0 });
  });
});

describe('mcnemarExact', () => {
  it('is 1 when there are no discordant pairs', () => expect(mcnemarExact(0, 0)).toBe(1));
  it('is 1 for a balanced split', () => expect(mcnemarExact(1, 1)).toBe(1));
  it('matches the exact binomial for 0 vs 6', () => expect(mcnemarExact(0, 6)).toBeCloseTo(0.03125, 6));
  it('is symmetric', () => expect(mcnemarExact(2, 9)).toBe(mcnemarExact(9, 2)));
});

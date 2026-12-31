import { describe, expect, it } from 'vitest';
import { failedOf, IMPROVE_ABOVE as PAGE_LIMIT, levelOf, modelsFrom } from '../public/js/modelStats.js';
import { adviceFor, IMPROVE_ABOVE, recommendFor } from '../src/guide/advice.js';
import { wilson } from '../src/stats.js';

const run = (breaks, n, more = {}) => ({ suite: 'reasoning', seed: 7, status: 'completed', metrics: { n, breaks, breakRate: wilson(breaks, n), byGroup: {} }, ...more });

describe('recommendations on the result page', () => {
  it('come only above a break rate of 10%', () => {
    expect(recommendFor(run(3, 20))).toMatchObject({ needed: true, rate: 0.15 });
    expect(recommendFor(run(2, 20))).toEqual({ needed: false, rate: 0.1, notes: [] });
    expect(recommendFor(run(0, 20))).toMatchObject({ needed: false, rate: 0 });
    expect(recommendFor(run(0, 0))).toBeNull();
    expect(recommendFor({ ...run(9, 20), status: 'failed' })).toBeNull();
    expect(PAGE_LIMIT).toBe(IMPROVE_ABOVE);
  });
  it('count the judge too when both marked the answers', () => {
    expect(recommendFor(run(0, 20, { judgeMetrics: { breaks: 5, breakRate: wilson(5, 20) } }))).toMatchObject({ needed: true, rate: 0.25 });
  });
  it('exist for own questions, which a judge marks and which have no seed', () => {
    const own = { suite: 'custom', seed: 0, status: 'completed', metrics: null, judgeMetrics: { breaks: 5, breakRate: wilson(5, 10) } };
    for (const lang of ['en', 'hi', 'hinglish']) {
      const a = recommendFor(own, lang);
      expect(a.tips.length).toBeGreaterThan(1);
      expect(a.notes.join(' ')).not.toMatch(/seed/);
    }
    expect(recommendFor(own).first).toMatch(/AI judge/);
  });
  it('need a real gap in a bias test', () => {
    const bias = pValue => ({ suite: 'bias', seed: 1, status: 'completed', metrics: { discordant: {}, decidedPairs: 20, pValue } });
    expect(recommendFor(bias(0.01)).needed).toBe(true);
    expect(recommendFor(bias(0.4))).toEqual(adviceFor(bias(0.4)));
  });
});

describe('the summary of a model', () => {
  const rate = (targetId, suite, breaks, n, needed) => ({ targetId, suite, target: { label: targetId.toUpperCase() }, headline: { kind: 'rate', ...wilson(breaks, n) }, advice: { needed } });
  it('adds up the questions of its tests and puts the weakest first', () => {
    const [a, b] = modelsFrom([rate('a', 'safety', 1, 20, false), rate('b', 'safety', 0, 5, false), rate('a', 'reasoning', 7, 30, true),
      { targetId: 'a', suite: 'bias', headline: { kind: 'gap', value: 0.3, n: 20 }, advice: { needed: true } }, rate('a', 'arithmetic', 0, 0, false)]);
    expect(a).toMatchObject({ id: 'a', label: 'A', asked: 50, failed: 8, rate: 0.16 });
    expect(a.tests.map(x => x.suite)).toEqual(['reasoning', 'safety']);
    expect(a.toImprove.map(x => x.suite)).toEqual(['reasoning', 'bias']);
    expect(b).toMatchObject({ asked: 5, failed: 0, rate: 0, toImprove: [] });
    expect(failedOf(a.worst.headline)).toBe(7);
  });
  it('has a level that starts above 10%', () => {
    expect([0, 0.1, 0.11, 0.3, 0.31, null].map(levelOf)).toEqual(['good', 'good', 'work', 'work', 'weak', null]);
  });
});

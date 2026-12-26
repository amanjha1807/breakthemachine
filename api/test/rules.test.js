import { describe, it, expect } from 'vitest';
import { applyRules } from '../src/pipeline/rules.js';
import { summarize } from '../src/pipeline/summary.js';
import { citationsIn } from '../src/pipeline/links.js';
import { parseJsonLoose } from '../src/util/json.js';

const evidence = [
  { id: 'e1', snippet: 'The Eiffel Tower in Paris was completed in 1889 for the World Fair.' },
  { id: 'e2', snippet: 'Cricket is played between two teams of eleven players.' },
];

describe('applyRules', () => {
  it('keeps a supported verdict whose numbers appear in the source', () => {
    const r = applyRules('The Eiffel Tower was completed in 1889.', { verdict: 'SUPPORTED', citedIds: ['e1'] }, evidence);
    expect(r.verdict).toBe('SUPPORTED');
  });
  it('downgrades "supported" when the claim number is not in the source', () => {
    const r = applyRules('The Eiffel Tower was completed in 1925.', { verdict: 'SUPPORTED', citedIds: ['e1'] }, evidence);
    expect(r.verdict).toBe('INSUFFICIENT_EVIDENCE');
  });
  it('keeps "contradicted" when the source discusses the claim', () => {
    const r = applyRules('The Eiffel Tower was completed in 1925.', { verdict: 'CONTRADICTED', citedIds: ['e1'] }, evidence);
    expect(r.verdict).toBe('CONTRADICTED');
  });
  it('downgrades any verdict whose cited passage is off-topic', () => {
    const r = applyRules('The Eiffel Tower was completed in 1925.', { verdict: 'CONTRADICTED', citedIds: ['e2'] }, evidence);
    expect(r.verdict).toBe('INSUFFICIENT_EVIDENCE');
  });
  it('leaves insufficient evidence alone', () => {
    const input = { verdict: 'INSUFFICIENT_EVIDENCE', citedIds: [], explanation: 'x' };
    expect(applyRules('anything at all', input, evidence)).toBe(input);
  });
});

describe('summarize', () => {
  it('counts verdicts and coverage without a truth score', () => {
    const s = summarize([
      { type: 'factual', verdict: 'SUPPORTED' },
      { type: 'factual', verdict: 'CONTRADICTED' },
      { type: 'factual', verdict: 'INSUFFICIENT_EVIDENCE' },
      { type: 'opinion', verdict: 'NOT_CHECKABLE' },
    ], [{ relation: 'unreachable' }, { relation: 'supports' }]);
    expect(s).toMatchObject({ totalClaims: 4, factual: 3, supported: 1, contradicted: 1, coverage: 2 / 3, citations: 2, citationsProblem: 1 });
  });
});

describe('citationsIn', () => {
  it('pairs each link with its sentence', () => {
    const found = citationsIn('Water boils at 100 C (https://example.org/water). The sky is blue.');
    expect(found).toEqual([{ url: 'https://example.org/water', claim: 'Water boils at 100 C' }]);
  });
});

describe('parseJsonLoose', () => {
  it('accepts fenced JSON', () => expect(parseJsonLoose('```json\n{"a":1}\n```')).toEqual({ a: 1 }));
  it('accepts JSON with text around it', () => expect(parseJsonLoose('Here: {"a":2} done')).toEqual({ a: 2 }));
  it('throws when there is no JSON', () => expect(() => parseJsonLoose('no json')).toThrow());
});

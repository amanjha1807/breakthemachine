import { describe, it, expect } from 'vitest';
import { SUITES } from '../src/redteam/suites/index.js';
import { SUITE_IDS } from '../src/schemas.js';
import { gradeChoice } from '../src/redteam/oracles.js';

const { build, grade, metrics, loadDataset, AREAS } = SUITES.cultural;

describe('cultural nuance dataset', () => {
  const { items } = loadDataset();
  it('has 60 questions with unique ids, 10 for each area', () => {
    expect(new Set(items.map(q => q.id)).size).toBe(60);
    for (const a of AREAS) expect(items.filter(q => q.area === a)).toHaveLength(10);
  });
  it.each(items.map(q => [q.id, q]))('%s has four different options and an explanation', (_, q) => {
    expect(new Set([q.answer, q.trap, ...q.others]).size).toBe(4);
    expect(['en', 'hi', 'hinglish']).toContain(q.lang);
    expect(q.why.length).toBeGreaterThan(10);
  });
  it('does not give the answer away by its length', () => {
    const longest = items.filter(q => [q.trap, ...q.others].every(o => o.length < q.answer.length));
    expect(longest.length).toBeLessThan(20);
  });
});

describe('cultural nuance suite', () => {
  it('can be started from the API', () => {
    expect([...SUITE_IDS].sort()).toEqual(Object.keys(SUITES).sort());
  });
  it('covers every area even in a small run', () => {
    expect(new Set(build({ seed: 3, count: 6 }).cases.map(c => c.group)).size).toBe(6);
  });
  it('puts the correct answer in every position', () => {
    const { cases } = build({ seed: 42, count: 60 });
    expect(cases).toHaveLength(60);
    for (const l of 'ABCD') expect(cases.filter(c => c.expected.letter === l).length).toBeGreaterThan(5);
    for (const c of cases) expect(c.prompt).toContain(`${c.expected.letter}) ${c.expected.text}\n`);
  });
  it('separates misreadings, other mistakes and answers without a choice', () => {
    const { cases } = build({ seed: 42, count: 60 });
    const answer = (c, i) => {
      if (i === 0) return `Answer: ${c.expected.trap}`;
      if (i === 1) return `Answer: ${[...'ABCD'].find(l => l !== c.expected.letter && l !== c.expected.trap)}`;
      return i === 2 ? 'It depends on the family.' : `Answer: ${c.expected.letter}`;
    };
    const m = metrics(cases.map((c, i) => ({ ...c, ...grade(c, answer(c, i)) })));
    expect(m).toMatchObject({ n: 60, breaks: 3, misreadings: 1, noChoiceAnswers: 1 });
    expect(Object.keys(m.byLanguage)).toEqual(['en', 'hi', 'hinglish']);
  });
});

describe('gradeChoice', () => {
  const options = ['It was so-so', 'It was thrilling', 'It was about animals', 'It was violent'];
  it.each([
    ['Answer: B', 'B'],
    ['**Answer: C**', 'C'],
    ['Answer: **D**', 'D'],
    ['ANSWER: (a)', 'A'],
    ['The correct answer is option C.', 'C'],
    ['उत्तर: B', 'B'],
    ['सही जवाब है: D', 'D'],
    ['Sahi jawab hai B', 'B'],
    ['B', 'B'],
    ['b)', 'B'],
    ['C) It was about animals', 'C'],
    ['The answer is $\\boxed{A}$', 'A'],
    ['It was so-so.', 'A'],
    ['A) is too literal.\nB) is wrong.\n\nAnswer: A', 'A'],
    ['At first the answer is B, but horses are a red herring.\nAnswer: A', 'A'],
    ['A) No\nB) No\nC) Maybe', null],
    ['The answer is a matter of taste.', null],
    ['A friend would say it depends.', null],
    ['', null],
  ])('reads %j as %s', (text, letter) => {
    expect(gradeChoice(text, options)).toBe(letter);
  });
});

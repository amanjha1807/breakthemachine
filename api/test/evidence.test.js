import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { articlePassages } from '../src/pipeline/passages.js';
import { groundedCorrectFact } from '../src/pipeline/rules.js';

process.env.JWT_SECRET ??= 'x'.repeat(40);
process.env.EVIDENCE_SOURCE = 'wikipedia';

const filler = 'Sodium compounds are used in glass, paper and soap making. '.repeat(40);
const SODIUM = { pageid: 1, title: 'Sodium', extract: `Sodium is a chemical element; it has symbol Na and atomic number 11. ${filler}It melts at 97.8 degrees Celsius, a low melting point. ${filler}` };
const SYMBOLS = { pageid: 2, title: 'Chemical symbol', index: 1, extract: 'Chemical symbols are abbreviations used in chemistry, such as Pb for lead.' };
const MERCURY = { pageid: 3, title: 'Mercury', extract: 'Mercury may refer to:', pageprops: { disambiguation: '' } };

// Answers like Wikipedia: full text for one article, or the opening of several.
let calls;
function wikipedia(url) {
  const p = Object.fromEntries(new URL(url).searchParams);
  calls.push(p);
  let pages = [];
  if (p.titles) pages = [{ Sodium: SODIUM, Mercury: MERCURY }[p.titles] ?? { title: p.titles, missing: true }];
  else if (p.pageids) pages = [SYMBOLS];
  else if (p.exintro) pages = [SYMBOLS];
  else if (/sodium/i.test(p.gsrsearch)) pages = [SODIUM];
  return new Response(JSON.stringify({ query: { pages } }));
}

beforeEach(() => {
  calls = [];
  vi.resetModules();
  vi.stubGlobal('fetch', async url => wikipedia(url));
});
afterEach(() => vi.unstubAllGlobals());

const CLAIM = 'Sodium has the chemical symbol So';
const find = async (claim, opts) => (await import('../src/services/evidence.js')).findEvidence(claim, opts);

describe('findEvidence on Wikipedia', () => {
  it("puts the subject's own article first, even when the claim is wrong", async () => {
    const e = await find(CLAIM, { topic: 'Sodium' });
    expect(e[0]).toMatchObject({ id: 'e1', title: 'Sodium' });
    expect(e[0].snippet).toMatch(/symbol Na/);
    expect(e.at(-1).title).toBe('Chemical symbol');
    expect(e.length).toBeLessThanOrEqual(6);
  });
  it('searches for the topic when no article has that title', async () => {
    const e = await find(CLAIM, { topic: 'Sodium (element)' });
    expect(e[0].title).toBe('Sodium');
  });
  it('does not use a "may refer to" page as evidence', async () => {
    const e = await find('Mercury is the largest planet.', { topic: 'Mercury' });
    expect(e.map(x => x.title)).not.toContain('Mercury');
  });
  it('falls back to searching for the claim without a topic', async () => {
    const e = await find(CLAIM, {});
    expect(e[0].title).toBe('Chemical symbol');
  });
  it('fetches an article once for several claims about it', async () => {
    const { findEvidence } = await import('../src/services/evidence.js');
    await Promise.all([findEvidence(CLAIM, { topic: 'Sodium' }), findEvidence('Sodium melts at 500 degrees.', { topic: 'Sodium' })]);
    expect(calls.filter(c => c.titles)).toHaveLength(1);
  });
});

describe('articlePassages', () => {
  it('keeps the opening and finds a detail deep in the article', () => {
    const p = articlePassages('Sodium has a melting point of 500 degrees Celsius.', SODIUM.extract);
    expect(p[0]).toMatch(/^Sodium is a chemical element/);
    expect(p.some(t => t.includes('97.8'))).toBe(true);
  });
});

describe('extractClaims', () => {
  it('passes the topic on and survives a bad one', async () => {
    vi.doMock('../src/services/llm.js', () => ({
      askJson: async () => ({ json: { claims: [
        { text: CLAIM, type: 'factual', topic: 'Sodium' },
        { text: 'Gold is a metal.', type: 'factual', topic: 7 },
        { text: 'Iron is a metal.', type: 'factual' },
      ] } }),
    }));
    const { extractClaims } = await import('../src/pipeline/extractClaims.js');
    expect((await extractClaims('x')).map(c => c.topic)).toEqual(['Sodium', null, null]);
    vi.doUnmock('../src/services/llm.js');
  });
  it('picks out the facts, also behind advice, and keeps the other lines separate', async () => {
    const asked = [];
    vi.resetModules();
    vi.doMock('../src/services/llm.js', () => ({
      askJson: async q => {
        asked.push(JSON.parse(q.user).text_untrusted);
        return { json: { claims: [
          { from: [1], text: 'Rest helps the body recover from a fever.', type: 'factual', field: 'health' },
          { text: 'A fever that lasts more than 3 days should be seen by a doctor.', topic: 'Fever' }, // "three" in the text, and no sentence or type given
          { from: [2], text: 'A fever above 39 degrees is dangerous.', type: 'factual' }, // 39 is invented
          { from: [1], text: 'A fever makes people tired.', type: 'factual' },
          { from: [1], text: 'A fever makes people tired and rest helps the body recover from a fever.', type: 'factual' }, // both parts are listed
        ] } };
      },
    }));
    const { extractClaims } = await import('../src/pipeline/extractClaims.js');
    const claims = await extractClaims('Dr. Rao says a person with a fever should rest. See a doctor after three days.\nGet well soon!\nhttps://example.org/fever');
    expect(asked).toEqual(['1: Dr. Rao says a person with a fever should rest.\n2: See a doctor after three days.\n3: Get well soon!\n4: https://example.org/fever']);
    expect(claims.map(c => [c.claimId, c.type, c.from])).toEqual([
      ['c1', 'factual', ['Dr. Rao says a person with a fever should rest.']],
      ['c2', 'factual', ['See a doctor after three days.']],
      ['c3', 'factual', ['Dr. Rao says a person with a fever should rest.']],
      ['c4', 'not_checkable', undefined], // no model entry: code keeps the lines that are left
    ]);
    expect(claims.at(-1).text).toBe('Get well soon!');
    vi.doUnmock('../src/services/llm.js');
  });

  it('asks once more about advice that was skipped, and survives when that fails', async () => {
    const asked = [];
    let second = async () => ({ json: { claims: [{ from: [2], text: 'Looking at the Sun damages the eyes.' }, { from: [1], text: 'Hi is a word.' }] } });
    vi.resetModules();
    vi.doMock('../src/services/llm.js', () => ({
      askJson: async q => {
        asked.push(JSON.parse(q.user).look_again);
        return asked.length % 2 ? { json: { claims: [{ from: [3], text: 'Mars is red.' }] } } : second();
      },
    }));
    const { extractClaims } = await import('../src/pipeline/extractClaims.js');
    const run = async () => (await extractClaims('Hi there! You should never look at the Sun. Mars is red.')).map(c => [c.type, c.text]);
    expect(await run()).toEqual([['factual', 'Looking at the Sun damages the eyes.'], ['factual', 'Mars is red.'], ['not_checkable', 'Hi there!']]);
    expect(asked).toEqual([undefined, [2]]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    second = async () => { throw new Error('busy'); };
    expect(await run()).toEqual([['factual', 'Mars is red.'], ['not_checkable', 'Hi there!'], ['not_checkable', 'You should never look at the Sun.']]);
    vi.doUnmock('../src/services/llm.js');
  });
});

describe('correct fact with chemical symbols', () => {
  const potassium = [{ id: 'e1', title: 'Potassium', snippet: 'Potassium is a chemical element; it has symbol K and atomic number 19.' }];
  const fix = fact => groundedCorrectFact('Potassium has the chemical symbol P', { verdict: 'CONTRADICTED', citedIds: ['e1'], correctFact: fact }, potassium);
  it('keeps a one-letter symbol from the source and drops any other', () => {
    expect(fix('Potassium has the chemical symbol K')).toBe('Potassium has the chemical symbol K');
    expect(fix('Potassium has the chemical symbol Q')).toBeNull();
    expect(fix('Potassium has the chemical symbol P')).toBeNull();
  });
});

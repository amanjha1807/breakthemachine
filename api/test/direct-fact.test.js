import { describe, it, expect, vi, beforeEach } from 'vitest';
import { citeNumbers, groundedCorrectFact } from '../src/pipeline/rules.js';

// Seen with a real judge model: the verdict was right, but the "correct fact" only said
// where the Sun is, and the 24 hours in the explanation came from a passage it did not cite.
const CLAIM = 'The Sun revolves around the Earth once every 24 hours';
const OFF_POINT = 'The Sun is the star located at the centre of the Solar System';
const DIRECT = 'Earth orbits the Sun, taking a year (about 365.25 days) to complete one revolution.';
const wiki = (id, title, snippet) => ({ id, title, snippet, url: `https://en.wikipedia.org/${title}` });
const first = [
  wiki('e1', 'Sun', 'The Sun is the star located at the centre of the Solar System. It is a massive sphere of hot plasma. It is the main source of energy for life on Earth.'),
  wiki('e2', 'Sun', "99% of the Sun's power is generated in the innermost 24% of its radius."),
  wiki('e3', "Earth's rotation", 'Earth rotates eastward. Earth rotates once in about 24 hours with respect to the Sun.'),
];
const second = [wiki('e1', 'Earth', 'Earth is about eight light-minutes away from the Sun and orbits it, taking a year (about 365.25 days) to complete one revolution.')];
const judged = {
  claimSays: 'revolves around the Earth', sourceSays: 'at the centre of the Solar System', verdict: 'CONTRADICTED', citedIds: ['e1'],
  explanation: 'Passages describe the Sun as the central star of the Solar System, not orbiting Earth, and note that Earth rotates once every 24 hours.',
  correctFact: OFF_POINT, factTopic: 'Earth',
};

describe('a correct fact has to answer the claim', () => {
  const fact = (claim, correctFact, claimSays, snippet) =>
    groundedCorrectFact(claim, { verdict: 'CONTRADICTED', citedIds: ['e1'], correctFact, claimSays }, [wiki('e1', 'x', snippet)]);
  it('drops a true sentence about something else', () => expect(fact(CLAIM, OFF_POINT, judged.claimSays, first[0].snippet)).toBeNull());
  it('keeps a direct answer', () => expect(fact(CLAIM, DIRECT, judged.claimSays, second[0].snippet)).toBe(DIRECT));
  it('accepts other forms of a word, and a new number with one shared word', () => {
    expect(fact('Water boils at 90 degrees.', 'The boiling point of water is 100.', '90', 'The boiling point of water is 100.')).not.toBeNull();
    expect(fact('Mount Everest has a height of 9000 m.', 'Everest is 8,849 m tall.', '9000 m', 'Everest is 8,849 m tall.')).not.toBeNull();
  });
});

describe('citeNumbers', () => {
  it('adds the passage that a number in the explanation comes from', () => expect(citeNumbers(judged, first)).toEqual(['e1', 'e3']));
  it('adds nothing when the cited passage has the number', () => expect(citeNumbers({ ...judged, citedIds: ['e3'] }, first)).toEqual(['e3']));
});

describe('verifyClaim looks up the correct fact', () => {
  const ask = vi.fn();
  const find = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    ask.mockReset();
    find.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    vi.doMock('../src/services/llm.js', () => ({ askJson: async args => ({ json: ask(args), snapshot: 'test' }) }));
    vi.doMock('../src/services/evidence.js', () => ({ EvidenceUnavailable: class extends Error {}, findEvidence: find }));
  });
  const run = async () => (await import('../src/pipeline/analyze.js')).verifyClaim(CLAIM, 'en', { topic: 'Sun' });

  it('in a second article, and shows that source first', async () => {
    ask.mockReturnValueOnce(judged).mockReturnValueOnce({ correctFact: DIRECT, citedIds: ['e1'] });
    const r = await run();
    expect(r).toMatchObject({ verdict: 'CONTRADICTED', correctFact: DIRECT });
    expect(r.sources.map(s => s.title)).toEqual(['Earth', 'Sun', "Earth's rotation"]);
    expect(find.mock.calls[1][1]).toMatchObject({ topic: 'Earth' });
  });
  it('and shows no fact when that is invented or fails, but keeps the verdict', async () => {
    ask.mockReturnValueOnce(judged).mockReturnValueOnce({ correctFact: 'Earth orbits the Sun in 400 days.', citedIds: ['e1'] });
    expect(await run()).toMatchObject({ verdict: 'CONTRADICTED', correctFact: null });
    find.mockReset().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('offline'));
    ask.mockReturnValueOnce(judged);
    expect(await run()).toMatchObject({ verdict: 'CONTRADICTED', correctFact: null });
  });
  it('only when the first fact does not answer the claim', async () => {
    find.mockReset().mockResolvedValueOnce(second);
    ask.mockReturnValueOnce({ ...judged, explanation: 'Earth orbits the Sun.', correctFact: DIRECT });
    expect((await run()).correctFact).toBe(DIRECT);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chunkPages } from '../src/rag/chunk.js';
import { extractPages } from '../src/rag/extract.js';
import { HybridIndex } from '../src/rag/hybrid.js';
import { embedPassages, passageText, splitVectors } from '../src/rag/vectors.js';

// askJson answers the judge's requests, rewrite the one before the search.
const askJson = vi.hoisted(() => vi.fn());
const rewrite = vi.hoisted(() => vi.fn());
vi.mock('../src/services/llm.js', () => ({ askJson: x => (x.system.startsWith('You prepare ONE text') ? rewrite(x) : askJson(x)) }));
const { checkFact, isQuestion, sameClaim, sameWords, textLanguage } = await import('../src/rag/factCheck.js');

const HANDBOOK = `# Acme staff handbook

## Holiday entitlement
Full-time staff receive 24 days off each year. Up to 10 unused days move to the next year.

## Sick leave
Up to 12 days a year. A doctor's note is needed after 3 days.

## Office
The Pune office is open from 9 am to 6 pm, Monday to Friday. The error code for a lost badge is ZX-4411.

## Refunds
Customers can return a product within 30 days and get their money back.`;
const HINDI = 'कर्मचारियों को हर साल 24 दिन की सवेतन छुट्टी मिलती है। दफ़्तर सोमवार से शुक्रवार तक खुला रहता है।';

const indexOf = chunks => new HybridIndex(chunks, splitVectors(embedPassages(chunks)));
function kbOf(text) {
  const chunks = chunkPages([{ page: 2, text }]);
  const index = indexOf(chunks);
  return {
    documents: 1, passages: chunks.length, texts: () => chunks.map(c => c.text),
    evidence: (q, k = 5) => index.search(q, { k }).map(({ passage, similarity, foundBy }, n) => ({
      id: `d${n + 1}`, kind: 'document', title: 'handbook.pdf · page 2', snippet: passageText(passage), docId: 'x', page: 2, similarity, foundBy,
    })),
  };
}
// The judge's answer, citing the passage that contains `quote`.
const reply = (quote, make) => ({ user }) => {
  const input = JSON.parse(user);
  const id = input.passages_untrusted.find(p => p.text.includes(quote))?.id;
  return { json: make(id, input), snapshot: 'test-judge' };
};

describe('chunking', () => {
  const chunks = chunkPages([{ page: 1, text: HANDBOOK }]);

  it('keeps sections apart and remembers their headings', () => {
    expect(chunks.map(c => c.heading)).toEqual(['Holiday entitlement', 'Sick leave', 'Office', 'Refunds'].map(x => `Acme staff handbook › ${x}`));
    expect(chunks[1].text).toBe("Up to 12 days a year. A doctor's note is needed after 3 days.");
  });

  it('never cuts a sentence, repeats the last one, and loses nothing', () => {
    const sentences = Array.from({ length: 40 }, (_, i) => `Rule number ${i} says that Dr. Rao signs form ${i * 7}.`);
    const cut = chunkPages([{ page: 1, text: sentences.join(' ') }], { size: 300, overlap: 80 });
    for (const c of cut) {
      expect(c.text.length).toBeLessThanOrEqual(300);
      expect(c.text).toMatch(/^Rule number.*\.$/);
    }
    for (const s of sentences) expect(cut.some(c => c.text.includes(s)), s).toBe(true);
    for (let i = 1; i < cut.length; i++) expect(cut[i - 1].text.endsWith(cut[i].text.split(/(?<=\d\.) /)[0])).toBe(true);
  });

  it('reads PDF pages: joins broken lines, finds headings, drops running titles', () => {
    const page = (n, body) => ({ page: n, text: `Acme handbook\n${body}\nPage ${n} of 3` });
    const out = chunkPages([
      page(1, 'Sick leave\nEvery employee may take up to twelve days of sick leave in a\nyear without a note.'),
      page(2, 'Travel\nFlights are booked by the office at least two weeks before the\ntrip.'),
      page(3, '4.2 Expenses\nSend your bills to the finance team before the end of the month.'),
    ]);
    expect(out.map(c => [c.page, c.heading])).toEqual([[1, 'Sick leave'], [2, 'Travel'], [3, '4.2 Expenses']]);
    expect(out[0].text).toBe('Every employee may take up to twelve days of sick leave in a year without a note.');
    expect(out.map(c => c.text).join()).not.toMatch(/Page \d|Acme handbook/);
  });

  it('gives table rows and JSON records the names of their fields', async () => {
    const read = async (name, text) => { const x = await extractPages(name, Buffer.from(text)); return chunkPages(x.pages, { rows: x.rows }).map(c => c.text).join('\n'); };
    expect(await read('a.csv', 'Name,Role,Leave\n"Rao, Asha",Engineer,24\nVikram,Sales,20\n')).toBe('Name: Rao, Asha; Role: Engineer; Leave: 24\nName: Vikram; Role: Sales; Leave: 20');
    expect(await read('a.json', '{"staff":[{"name":"Asha","leave":24},{"name":"Vikram","leave":20}]}')).toBe('staff · name: Asha; leave: 24\nstaff · name: Vikram; leave: 20');
    expect(chunkPages([{ page: null, text: '| City | Opens |\n|---|---|\n| Pune | 9 am |' }])[0].text).toBe('City: Pune; Opens: 9 am');
  });
});

describe('hybrid search', () => {
  const index = indexOf(chunkPages([{ page: 1, text: HANDBOOK }]));
  const top = q => index.search(q)[0];

  it('finds the meaning without a shared word', () => {
    const r = top('vacation allowance of workers');
    expect(r.passage.heading).toMatch(/Holiday/);
    expect(r.foundBy).toEqual(['meaning']);
  });
  it('finds exact codes by keyword', () => {
    const r = top('ZX-4411');
    expect(r.passage.heading).toMatch(/Office/);
    expect(r.foundBy).toContain('keywords');
  });
  it('finds other forms of a word, and Hindi', () => {
    expect(top('returning products').passage.heading).toMatch(/Refunds/);
    expect(indexOf(chunkPages([{ page: 1, text: HINDI }])).search('सवेतन छुट्टी')[0].foundBy).toEqual(['keywords']);
  });
  it('finds nothing for another subject', () => {
    expect(index.search('Paris is the capital of France')).toEqual([]);
  });
});

describe('checkFact', () => {
  beforeEach(() => { askJson.mockReset(); rewrite.mockReset(); rewrite.mockResolvedValue({ json: { type: 'fact' } }); });
  const kb = kbOf(HANDBOOK);

  it('confirms a true fact that uses other words', async () => {
    askJson.mockImplementation(reply('24 days off', id => ({ verdict: 'SUPPORTED', citedIds: [id], explanation: 'It says 24 days.' })));
    const r = await checkFact('Employees get 24 vacation days', kb);
    expect(r.verdict).toBe('SUPPORTED');
    expect(r.passages[0]).toMatchObject({ cited: true, page: 2 });
    expect(askJson).toHaveBeenCalledTimes(1);
  });

  it('gives the right fact when it is wrong', async () => {
    askJson.mockImplementation(reply('24 days off', id => ({ claimSays: '30', sourceSays: '24 days', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'It says 24 days.', correctFact: 'Employees get 24 days of paid leave per year.' })));
    const r = await checkFact('Employees get 30 days of paid leave per year.', kb);
    expect(r).toMatchObject({ verdict: 'CONTRADICTED', correctFact: 'Employees get 24 days of paid leave per year.' });
  });

  it('quotes the document if the AI gives no correction', async () => {
    askJson.mockImplementation(reply('Pune office', id => ({ claimSays: '8 am', sourceSays: 'open from 9 am to 6 pm', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'It opens at 9 am.' })));
    expect((await checkFact('The workplace in Pune starts at 8 am.', kb)).correctFact).toBe('The Pune office is open from 9 am to 6 pm, Monday to Friday.');
    expect(askJson).toHaveBeenCalledTimes(1);
  });

  it('asks once more if the correction is invented, and never shows it', async () => {
    const wrong = reply('24 days off', id => ({ claimSays: '30', sourceSays: 'fewer days', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'Other number.', correctFact: 'Employees get 28 days of paid leave.' }));
    askJson.mockImplementationOnce(wrong).mockImplementationOnce(reply('24 days off', id => ({ correctFact: 'Employees get 24 days of paid leave.', citedIds: [id] })));
    expect((await checkFact('Employees get 30 days of paid leave.', kb)).correctFact).toBe('Employees get 24 days of paid leave.');
    askJson.mockImplementation(wrong);
    expect(await checkFact('Employees get 30 days of paid leave.', kb)).toMatchObject({ verdict: 'CONTRADICTED', correctFact: null });
  });

  it('asks again when the AI calls a fact true whose number is not in the document', async () => {
    askJson.mockImplementationOnce(reply('24 days off', id => ({ verdict: 'SUPPORTED', citedIds: [id], explanation: 'Fine.' })))
      .mockImplementationOnce(({ system, user }) => {
        expect(system).toContain('does not contain the number 30');
        return reply('24 days off', id => ({ claimSays: '30', sourceSays: '24', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'It says 24.', correctFact: 'Employees get 24 days of leave.' }))({ user });
      });
    expect(await checkFact('Employees get 30 days of leave', kb)).toMatchObject({ verdict: 'CONTRADICTED', correctFact: 'Employees get 24 days of leave.' });
  });

  it('asks again when the AI says true but its reason says not', async () => {
    askJson.mockImplementationOnce(reply('Pune office', id => ({ verdict: 'SUPPORTED', citedIds: [id], explanation: 'It opens at 9 am, not at noon.' })))
      .mockImplementationOnce(reply('Pune office', id => ({ claimSays: 'noon', sourceSays: '9 am', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'It opens at 9 am.', correctFact: 'The Pune office opens at 9 am.' })));
    expect(await checkFact('The Pune office opens at noon', kb)).toMatchObject({ verdict: 'CONTRADICTED', correctFact: 'The Pune office opens at 9 am.' });
  });

  it('does not call a fact wrong only because the document does not mention it', async () => {
    askJson.mockImplementation(reply('Pune office', id => ({ claimSays: 'free laptop', sourceSays: 'no laptop is mentioned', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'It does not mention laptops.' })));
    expect((await checkFact('The office gives everyone in Pune a free laptop', kb)).verdict).toBe('INSUFFICIENT_EVIDENCE');
  });

  it('says so when the documents do not cover it, without asking the AI', async () => {
    const r = await checkFact('Paris is the capital of France.', kb);
    expect(r).toMatchObject({ verdict: 'INSUFFICIENT_EVIDENCE', explanation: 'None of your documents discuss this.', passages: [] });
    expect(askJson).not.toHaveBeenCalled();
  });

  it('answers a question, but not with a number that is not in the documents', async () => {
    askJson.mockImplementationOnce(reply('24 days off', id => ({ answer: 'You get 24 days off each year.', citedIds: [id] })));
    expect(await checkFact('How many holidays do I get?', kb)).toMatchObject({ kind: 'question', verdict: 'ANSWERED', answer: 'You get 24 days off each year.' });
    askJson.mockImplementationOnce(reply('24 days off', id => ({ answer: 'You get 26 days.', citedIds: [id] })));
    expect(await checkFact('How many holidays do I get?', kb)).toMatchObject({ verdict: 'INSUFFICIENT_EVIDENCE', answer: null });
  });

  it('shows the passage that proves an answer when the AI cites another one', async () => {
    askJson.mockImplementationOnce(reply('Customers can return', id => ({ answer: 'The badge code is ZX-4411.', citedIds: [id] })));
    const r = await checkFact('What is the code for a lost badge or a returned product?', kb);
    expect(r.passages.filter(p => p.cited).map(p => p.snippet)).toEqual([expect.stringContaining('ZX-4411')]);
  });

  it('checks a Hinglish fact against an English document', async () => {
    rewrite.mockResolvedValue({ json: { type: 'fact', en: 'Employees get 30 days of leave every year', hi: 'x' } });
    askJson.mockImplementationOnce(reply('24 days off', (id, input) => {
        expect(input.claim).toBe('Employees get 30 days of leave every year');
        return { claimSays: '30', sourceSays: '24', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'Document mein 24 din hai.', correctFact: 'Employees get 24 days of leave every year.' };
      }));
    const r = await checkFact('Employees ko har saal 30 din ki chhutti milti hai', kb, { replyLang: 'hinglish' });
    expect(r).toMatchObject({ verdict: 'CONTRADICTED', correctFact: 'Employees get 24 days of leave every year.', readAs: 'Employees get 30 days of leave every year' });
  });

  it('judges the rewritten fact, but never one that was "corrected"', async () => {
    const claims = [];
    const gov = kbOf('## Government\nThe President is the constitutional head of the Union, while the Prime Minister leads the Council of Ministers.');
    rewrite.mockResolvedValue({ json: { type: 'fact', same: 'The Prime Minister is the constitutional head of the Union.' } });
    askJson.mockImplementation(reply('President', (id, input) => {
      claims.push(input.claim);
      return { claimSays: input.claim.match(/The PM|The Prime Minister/)[0], sourceSays: 'The President', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'It is the President.', correctFact: 'The President is the constitutional head of the Union.' };
    }));
    const r = await checkFact('The PM is the constitutional head of the Union', gov);
    expect(r).toMatchObject({ verdict: 'CONTRADICTED', readAs: 'The Prime Minister is the constitutional head of the Union.' });
    // A rewrite that "corrects" the fact is thrown away.
    rewrite.mockResolvedValue({ json: { type: 'fact', same: 'The President is the constitutional head of the Union.' } });
    expect(await checkFact('The PM is the constitutional head of the Union', gov)).toMatchObject({ verdict: 'CONTRADICTED', readAs: null });
    expect((await checkFact('The Prime Minister is the constitutional head of the Union', gov)).verdict).toBe('CONTRADICTED');
    expect(claims).toEqual(['The Prime Minister is the constitutional head of the Union.', 'The PM is the constitutional head of the Union', 'The Prime Minister is the constitutional head of the Union']);
  });

  it('finds a passage through the rewritten text', async () => {
    rewrite.mockResolvedValue({ json: { type: 'question', same: 'How many days off do full-time staff receive?' } });
    askJson.mockImplementation(reply('24 days off', id => ({ answer: 'They get 24 days off.', citedIds: [id] })));
    expect((await checkFact('hols for staf pls', kb)).verdict).toBe('ANSWERED');
  });

  it('keeps a fact a fact when the rewriting AI calls it a topic', async () => {
    rewrite.mockResolvedValue({ json: { type: 'topic', same: 'Employees get 30 days of leave' } });
    askJson.mockImplementation(reply('24 days off', id => ({ claimSays: '30', sourceSays: '24 days', verdict: 'CONTRADICTED', citedIds: [id], explanation: 'It says 24.', correctFact: 'Employees get 24 days of leave.' })));
    expect(await checkFact('Employees get 30 days of leave', kb)).toMatchObject({ kind: 'fact', verdict: 'CONTRADICTED' });
  });

  it('does not guess about a vague text', async () => {
    rewrite.mockResolvedValue({ json: { type: 'vague', same: null } });
    const r = await checkFact('He was the head of it', kb);
    expect(r).toMatchObject({ verdict: 'INSUFFICIENT_EVIDENCE', passages: [], explanation: 'This is too vague to check. Say who or what it is about.' });
    expect(askJson).not.toHaveBeenCalled();
  });

  it('ignores a translation that changes a number, and keeps working if it fails', async () => {
    rewrite.mockResolvedValueOnce({ json: { type: 'fact', en: 'Employees get 24 days', hi: null } });
    expect((await checkFact('कर्मचारियों को 30 दिन की छुट्टी मिलती है', kb)).verdict).toBe('INSUFFICIENT_EVIDENCE');
    rewrite.mockRejectedValueOnce(new Error('429'));
    expect((await checkFact('कर्मचारियों को 30 दिन की छुट्टी मिलती है', kb)).verdict).toBe('INSUFFICIENT_EVIDENCE');
  });
});

it('accepts only rewrites that keep the claim', () => {
  const pm = 'The PM is the head';
  expect(sameClaim(pm, 'The Prime Minister is the head')).toBe(true);
  expect(sameClaim(pm, 'The PM is the head.')).toBe(true);
  expect(sameClaim(pm, 'The President is the head')).toBe(false);
  expect(sameClaim('RBI prints notes', "The Reserve Bank of India prints notes")).toBe(true);
  expect(sameClaim('Staff get 30 days', 'Staff get 24 days')).toBe(false);
  expect(sameClaim('STAFF GET 30 DAYS', 'Staff get 30 days')).toBe(true);
});

it('judges a rewrite only if nothing but spelling and short forms changed', () => {
  for (const [a, b] of [['The PM is the head', 'The Prime Minister is the head.'], ['The presidnt is the head of the union', 'The president is the head of the union'], ['RBI issues notes', 'The Reserve Bank of India issues notes']]) expect(sameWords(a, b), b).toBe(true);
  for (const [a, b] of [['The Prime Minister is the head', 'The President is the head'], ['Pune opens at 9', 'Mumbai opens at 9'], ['The office is not in Pune', 'The office is in Pune']]) expect(sameWords(a, b), b).toBe(false);
});

it('tells facts from questions, and languages apart', () => {
  for (const q of ['How many days?', 'kitni chhutti milti hai', 'छुट्टी कितनी है', 'What is the refund time']) expect(isQuestion(q), q).toBe(true);
  for (const f of ['Employees get 24 days', 'When it rains, the office closes', 'कर्मचारियों को छुट्टी मिलती है']) expect(isQuestion(f), f).toBe(false);
  expect(['Staff get 24 days off', 'Staff ko 24 din ki chhutti milti hai', 'Acme में 24 दिन की छुट्टी है'].map(textLanguage)).toEqual(['en', 'hinglish', 'hi']);
});

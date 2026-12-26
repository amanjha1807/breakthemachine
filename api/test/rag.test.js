import { describe, it, expect, vi } from 'vitest';
import { chunkPages } from '../src/rag/chunk.js';
import { Bm25Index } from '../src/rag/bm25.js';
import { extractPages, UnsupportedFile } from '../src/rag/extract.js';

const policy = `Leave policy 2026.

Employees get 24 days of paid leave per year. Unused leave can be carried over up to 10 days.

The office in Pune is open from 9 am to 6 pm, Monday to Friday.

कर्मचारियों को हर साल 24 दिन की सवेतन छुट्टी मिलती है।`;

describe('chunkPages', () => {
  it('keeps whole words and page numbers', () => {
    const long = 'alpha beta gamma delta. '.repeat(120);
    const chunks = chunkPages([{ page: 3, text: long }], { size: 300, overlap: 60 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) {
      expect(c.page).toBe(3);
      expect(c.text).toMatch(/^(alpha|beta|gamma|delta)/);
      expect(c.text.length).toBeLessThanOrEqual(300);
    }
  });
  it('drops tiny fragments', () => {
    expect(chunkPages([{ page: null, text: 'short' }])).toEqual([]);
  });
});

describe('Bm25Index', () => {
  const idx = new Bm25Index(chunkPages([{ page: 1, text: policy }], { size: 120, overlap: 20 }));
  it('finds the passage about leave days', () => {
    const [top] = idx.search('How many days of paid leave do employees get per year?');
    expect(top.passage.text).toMatch(/24 days of paid leave/);
  });
  it('works for Hindi', () => {
    const [top] = idx.search('कर्मचारियों को कितनी सवेतन छुट्टी मिलती है');
    expect(top.passage.text).toMatch(/सवेतन/);
  });
  it('returns nothing for unrelated questions', () => {
    expect(idx.search('Who won the 1983 cricket world cup final?')).toEqual([]);
  });
});

describe('extractPages', () => {
  it('reads text, markdown and html', async () => {
    expect((await extractPages('a.txt', Buffer.from('\uFEFFhello world'))).pages[0].text).toBe('hello world');
    const html = await extractPages('a.html', Buffer.from('<p>One</p><script>evil()</script><p>Two &amp; three</p>'));
    expect(html.pages[0].text).not.toMatch(/evil/);
    expect(html.pages[0].text).toMatch(/Two & three/);
  });
  it('rejects unknown types and fake PDFs', async () => {
    await expect(extractPages('a.exe', Buffer.from('MZ'))).rejects.toBeInstanceOf(UnsupportedFile);
    await expect(extractPages('a.pdf', Buffer.from('not a pdf'))).rejects.toBeInstanceOf(UnsupportedFile);
  });
});

describe('verifyClaim evidence modes', () => {
  it('falls back to documents when Wikipedia is unreachable', async () => {
    vi.resetModules();
    vi.doMock('../src/services/evidence.js', () => {
      class EvidenceUnavailable extends Error {}
      return { EvidenceUnavailable, findEvidence: async () => { throw new EvidenceUnavailable('down'); } };
    });
    vi.doMock('../src/pipeline/judge.js', () => ({
      judgeClaim: async (claim, ev) => ev.length
        ? { verdict: 'SUPPORTED', citedIds: [ev[0].id], explanation: 'Matches.', snapshot: 'test' }
        : { verdict: 'INSUFFICIENT_EVIDENCE', citedIds: [], explanation: 'No sources were found for this claim.', snapshot: null },
    }));
    const { verifyClaim } = await import('../src/pipeline/analyze.js');
    const index = new Bm25Index(chunkPages([{ page: 2, text: policy }], { size: 120, overlap: 20 }));
    const kb = {
      passages: index.size,
      evidence: q => index.search(q).map(({ passage }, n) => ({ id: `d${n + 1}`, kind: 'document', url: null, title: 'policy.pdf · page 2', snippet: passage.text, page: 2 })),
    };
    const r = await verifyClaim('Employees get 24 days of paid leave per year.', 'en', { mode: 'auto', kb });
    expect(r.verdict).toBe('SUPPORTED');
    expect(r.evidenceSource).toBe('documents');
    expect(r.sources[0]).toMatchObject({ kind: 'document', page: 2 });
    expect(r.explanation).toMatch(/Wikipedia could not be reached/);

    const none = await verifyClaim('The Pune office opens on Sundays at noon.', 'en', { mode: 'documents', kb: { passages: 0, evidence: () => [] } });
    expect(none.verdict).toBe('INSUFFICIENT_EVIDENCE');
    vi.doUnmock('../src/services/evidence.js');
    vi.doUnmock('../src/pipeline/judge.js');
  });
});

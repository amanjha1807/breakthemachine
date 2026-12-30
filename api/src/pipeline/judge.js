import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { EVAL_PROMPT } from '../prompts.js';
import { inLanguage } from '../replyLanguage.js';

const Verdict = z.object({
  verdict: z.enum(['SUPPORTED', 'CONTRADICTED', 'INSUFFICIENT_EVIDENCE']),
  citedIds: z.array(z.string()).max(5).default([]),
  explanation: z.string().default('').transform(s => s.slice(0, 600)),
  // Optional extra: a malformed value is dropped without losing the verdict.
  correctFact: z.string().trim().min(3).max(400).nullable().catch(null),
});

const withheld = (explanation, snapshot = null) => ({
  verdict: 'INSUFFICIENT_EVIDENCE',
  citedIds: [],
  correctFact: null,
  explanation,
  snapshot,
});

export async function judgeClaim(claimText, evidence, replyLang = 'en') {
  if (evidence.length === 0) return withheld('No sources were found for this claim.');

  const { json, snapshot } = await askJson({
    system: inLanguage(EVAL_PROMPT, replyLang, 'the explanation'),
    user: JSON.stringify({
      claim: claimText,
      passages_untrusted: evidence.map(e => ({ id: e.id, source: e.title, text: e.snippet })),
    }),
  });

  const parsed = Verdict.safeParse(json);
  if (!parsed.success) return withheld('Verdict withheld: the judge gave an invalid answer.', snapshot);
  const result = parsed.data;

  // The judge may only cite passages we actually gave it.
  const known = new Set(evidence.map(e => e.id));
  if (result.citedIds.some(id => !known.has(id))) {
    return withheld('Verdict withheld: the judge cited a source that does not exist.', snapshot);
  }
  // A decisive verdict must point to at least one passage.
  if (result.verdict !== 'INSUFFICIENT_EVIDENCE' && result.citedIds.length === 0) {
    return withheld('Verdict withheld: no source was cited.', snapshot);
  }
  return { ...result, snapshot };
}

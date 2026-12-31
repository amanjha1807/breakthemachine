import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { EVAL_PROMPT, EVAL_RETRY, FACT_PROMPT } from '../prompts.js';
import { inLanguage } from '../replyLanguage.js';
import { contradictionProblem } from './rules.js';

const factText = z.string().trim().min(3).max(400).nullable().catch(null);

const Verdict = z.object({
  // For CONTRADICTED: the wrong words of the claim, and what a passage says instead.
  claimSays: z.string().nullable().catch(null),
  sourceSays: z.string().nullable().catch(null),
  verdict: z.enum(['SUPPORTED', 'CONTRADICTED', 'INSUFFICIENT_EVIDENCE']),
  citedIds: z.array(z.string()).max(5).default([]),
  explanation: z.string().default('').transform(s => s.slice(0, 600)),
  // Optional extra: a malformed value is dropped without losing the verdict.
  correctFact: factText,
  // The Wikipedia article to open if the passages do not state the right fact.
  factTopic: z.string().trim().min(1).max(200).nullable().catch(null),
});

// `from` is the name of the source, such as WHO. Wikipedia passages and documents have none.
const forJudge = evidence => evidence.map(e => ({ id: e.id, source: e.from ? `${e.from}: ${e.title}` : e.title, text: e.snippet }));

const withheld = (explanation, snapshot = null) => ({
  verdict: 'INSUFFICIENT_EVIDENCE',
  citedIds: [],
  correctFact: null,
  explanation,
  snapshot,
});

// A "contradicted" verdict that does not fit the claim is sent back once. If the second
// answer does not fit either, no verdict is given: a true claim must not be called false.
// `rejected`: why an earlier answer was not accepted, if there was one.
export async function judgeClaim(claimText, evidence, replyLang = 'en', rejected = null) {
  if (evidence.length === 0) return withheld('No sources were found for this claim.');

  const first = await askJudge(claimText, evidence, replyLang, rejected);
  const problem = contradictionProblem(claimText, first, evidence);
  if (!problem) return first;
  const second = await askJudge(claimText, evidence, replyLang, problem);
  if (!contradictionProblem(claimText, second, evidence)) return second;
  return withheld("Verdict withheld: the judge's reason did not match the claim.", second.snapshot);
}

// For a claim already found to be wrong: what do these new passages say is right?
const Fact = z.object({ correctFact: factText, citedIds: z.array(z.string()).max(5).default([]) });
export async function findCorrectFact(claimText, claimSays, evidence) {
  const { json } = await askJson({
    system: FACT_PROMPT,
    user: JSON.stringify({ claim: claimText, wrong_part: claimSays, passages_untrusted: forJudge(evidence) }),
  });
  return Fact.parse(json);
}

async function askJudge(claimText, evidence, replyLang, problem = null) {
  const { json, snapshot } = await askJson({
    system: inLanguage(EVAL_PROMPT, replyLang, 'the explanation') + (problem ? `\n${EVAL_RETRY} ${problem}` : ''),
    user: JSON.stringify({
      claim: claimText,
      passages_untrusted: forJudge(evidence),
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

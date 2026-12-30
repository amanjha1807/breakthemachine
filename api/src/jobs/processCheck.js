import { Check } from '../models/Check.js';
import { analyzeText } from '../pipeline/analyze.js';
import { citationsIn } from '../pipeline/links.js';
import { checkCitation } from '../pipeline/citation.js';
import { summarize } from '../pipeline/summary.js';
import { mapLimit } from '../util/mapLimit.js';
import { PROMPT_VERSION } from '../prompts.js';
import { config } from '../config.js';
import { loadKnowledge } from '../rag/knowledge.js';

export async function processCheck(check) {
  const mode = check.evidenceMode ?? 'wikipedia';
  const kb = mode === 'wikipedia' ? null : await loadKnowledge(check.userId);
  const claims = await analyzeText(check.text, check.lang, { mode, kb, replyLang: check.replyLang });
  const citations = await mapLimit(citationsIn(check.text), 2, c => checkCitation(c.claim, c.url, { replyLang: check.replyLang }));

  // The status filter means a check the user deleted meanwhile is not overwritten.
  await Check.updateOne(
    { _id: check._id, status: 'processing' },
    {
      $set: {
        status: 'completed',
        claims,
        citations,
        summary: summarize(claims, citations),
        promptVersion: PROMPT_VERSION,
        judgeModel: config.JUDGE_MODEL,
        knowledge: kb ? { documents: kb.documents, passages: kb.passages } : null,
        error: null,
      },
    }
  );
}

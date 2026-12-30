import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { CITATION_PROMPT } from '../prompts.js';
import { safeFetch } from '../net/safeFetch.js';
import { extractArticle } from '../net/articleText.js';
import { topPassages } from './passages.js';
import { inLanguage } from '../replyLanguage.js';

const Relation = z.object({
  relation: z.enum(['supports', 'partially_supports', 'contradicts', 'unrelated']),
  passageId: z.string().nullable().default(null),
  limitations: z.array(z.string()).max(5).default([]),
});

// Two questions: does the link open a real page, and does that page support the
// exact sentence that cites it? A working link alone proves nothing.
export async function checkCitation(claimText, url, { replyLang = 'en' } = {}) {
  let page;
  try {
    page = await safeFetch(url);
  } catch (err) {
    return { url, reachable: false, relation: 'unreachable', matchedPassage: null, limitations: [err.message] };
  }

  const { title, date, text } = extractArticle(page.html);
  const base = { url: page.finalUrl, reachable: true, sourceTitle: title, publishedAt: date };
  const passages = topPassages(claimText, text);
  if (passages.length === 0) {
    return { ...base, relation: 'unrelated', matchedPassage: null, limitations: ['The page shares no words with the sentence.'] };
  }

  const { json } = await askJson({
    system: inLanguage(CITATION_PROMPT, replyLang, 'limitations'),
    user: JSON.stringify({
      claim: claimText,
      passages_untrusted: passages.map(({ id, text: body }) => ({ id, text: body })),
    }),
  });
  const parsed = Relation.safeParse(json);
  if (!parsed.success) {
    return { ...base, relation: 'unrelated', matchedPassage: null, limitations: ['The judge gave an invalid answer.'] };
  }
  const r = parsed.data;
  const match = passages.find(p => p.id === r.passageId);
  return {
    ...base,
    relation: r.relation,
    matchedPassage: match ? match.text : null,
    limitations: [...(date ? [] : ['No publication date was found.']), ...r.limitations],
  };
}

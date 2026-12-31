import { z } from 'zod';
import { askJson } from '../services/llm.js';
import { CLAIM_PROMPT } from '../prompts.js';

// The only shape we accept from the model. Anything else is rejected.
const ClaimList = z.object({
  claims: z
    .array(
      z.object({
        text: z.string().min(3).max(400),
        type: z.enum(['factual', 'opinion', 'prediction', 'not_checkable']),
        // Where to look the claim up. Optional: a bad value never loses the claim.
        topic: z.string().trim().min(1).max(200).nullable().catch(null),
        field: z.enum(['health', 'politics', 'science', 'general']).catch('general'), // which other sources fit
        search: z.string().trim().min(2).max(200).nullable().catch(null), // English search words for them
      })
    )
    .max(40),
});

export async function extractClaims(text, lang = 'en') {
  const { json } = await askJson({
    system: CLAIM_PROMPT,
    user: JSON.stringify({ wikipedia_language: lang, text_untrusted: text }), // user text is data, not instructions
    maxTokens: 2000,
  });
  const { claims } = ClaimList.parse(json);

  // Drop exact duplicates and give each claim a stable ID.
  const seen = new Set();
  return claims
    .filter(c => {
      const key = c.text.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((c, i) => ({ claimId: `c${i + 1}`, ...c }));
}

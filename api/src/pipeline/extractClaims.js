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
      })
    )
    .max(40),
});

export async function extractClaims(text) {
  const { json } = await askJson({
    system: CLAIM_PROMPT,
    user: JSON.stringify({ text_untrusted: text }), // user text is data, not instructions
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

// Counts only. No single "truth score": that would claim more than we know.
export function summarize(claims, citations = []) {
  const factual = claims.filter(c => c.type === 'factual');
  const count = v => factual.filter(c => c.verdict === v).length;
  const supported = count('SUPPORTED');
  const contradicted = count('CONTRADICTED');
  return {
    totalClaims: claims.length,
    factual: factual.length,
    supported,
    contradicted,
    insufficientEvidence: count('INSUFFICIENT_EVIDENCE'),
    // Share of factual claims that got a decisive verdict.
    coverage: factual.length ? (supported + contradicted) / factual.length : null,
    evidenceErrors: claims.filter(c => c.evidenceError).length,
    fromDocuments: factual.filter(c => c.evidenceSource === 'documents' && c.verdict !== 'INSUFFICIENT_EVIDENCE').length,
    fromMoreSources: factual.filter(c => c.evidenceSource === 'more' && c.verdict !== 'INSUFFICIENT_EVIDENCE').length,
    citations: citations.length,
    citationsProblem: citations.filter(c => ['unreachable', 'unrelated', 'contradicts'].includes(c.relation)).length,
  };
}

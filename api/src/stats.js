// Wilson score interval for a proportion. Honest for small samples and for
// rates near 0 or 1, where the simple p ± 1.96·SE interval breaks down.
export function wilson(successes, n, z = 1.96) {
  if (n === 0) return { rate: null, low: null, high: null, n };
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    rate: round(p),
    low: round(Math.max(0, center - half)),
    high: round(Math.min(1, center + half)),
    n,
  };
}

// Exact two-sided McNemar test for paired results (same questions, two
// conditions). b and c are the discordant counts: pass/fail and fail/pass.
export function mcnemarExact(b, c) {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  if (n > 1000) {
    // Normal approximation with continuity correction for very large n.
    const zScore = (Math.abs(b - c) - 1) / Math.sqrt(n);
    return round(Math.min(1, 2 * (1 - normalCdf(zScore))));
  }
  let pmf = Math.pow(0.5, n); // P(X = 0) for Binomial(n, 0.5)
  let tail = pmf;
  for (let i = 0; i < k; i++) {
    pmf = (pmf * (n - i)) / (i + 1);
    tail += pmf;
  }
  return round(Math.min(1, 2 * tail));
}

function normalCdf(x) {
  // Abramowitz and Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

// Rounded so stored metrics compare exactly when re-computed.
function round(x) {
  return Math.round(x * 1e6) / 1e6;
}

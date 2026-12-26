// Models sometimes wrap JSON in ```json fences or add a sentence around it.
// This accepts those cases and still throws if there is no JSON object at all.
export function parseJsonLoose(text) {
  const t = String(text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
    throw new Error('Model did not return JSON');
  }
}

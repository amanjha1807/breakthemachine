// Which files a project audit reads, and the limits that keep it fast and safe.
export const LIMITS = { files: 150, fileChars: 200_000, totalChars: 1_500_000 };

const EXT = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  py: 'python',
};
// Folders that hold dependencies, build output or tooling, not the project's own code.
export const SKIP_DIRS = /(^|\/)(node_modules|\.git|dist|build|out|coverage|vendor|\.next|\.nuxt|\.venv|venv|env|__pycache__|site-packages|bower_components|\.cache|\.turbo|target|public\/assets)(\/|$)/i;
const SKIP_FILE = /(\.min\.(js|css)$|\.bundle\.js$|\.map$|\.d\.ts$|(^|\/)(package-lock|yarn\.lock|pnpm-lock))/i;

export function languageOf(path) {
  return EXT[String(path).split('.').pop().toLowerCase()] ?? null;
}

// Why a file is left out, or null if it is audited.
export function skipReason(path, size = 0) {
  if (SKIP_DIRS.test(path)) return 'dependency or build folder';
  if (SKIP_FILE.test(path)) return 'generated or minified';
  if (!languageOf(path)) return 'not JavaScript, TypeScript or Python';
  if (size > LIMITS.fileChars) return 'larger than 200 KB';
  return null;
}

// Files most likely to hold security bugs go first: servers, routes, auth, data access.
const HOT = /(route|controller|api|server|app|auth|login|user|admin|handler|middleware|db|model|query|upload|payment|views?)\b/i;
const COLD = /(^|\/)(tests?|__tests__|spec|e2e|fixtures?|mocks?|examples?|docs?)(\/|$)|\.(test|spec)\.[a-z]+$/i;
export function priority(path) {
  return (COLD.test(path) ? 2 : 0) - (HOT.test(path) ? 1 : 0);
}

export const safePath = p => String(p).replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/\/{2,}/g, '/');

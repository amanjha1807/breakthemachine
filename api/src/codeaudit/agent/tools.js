import { staticScan } from '../audit.js';

// The tools the security agent can call. All of them only READ the code:
// nothing is executed, written to disk or sent anywhere.

const SOURCE = /\b(?:req|request)\.(?:params|query|body|headers|cookies|files|args|form|data|json|values)\b|\binput\s*\(|process\.argv|location\.(?:search|hash)|document\.cookie/;
const SINKS = [
  ['sql', /\.(?:query|execute|raw|exec)\s*\(|\bSELECT\b|\bINSERT\b|\bUPDATE\b|\bDELETE\s+FROM\b/i],
  ['command', /child_process|\bexecSync\b|\bspawn\s*\(|os\.system|subprocess\./],
  ['code-eval', /\beval\s*\(|new\s+Function\s*\(|\bexec\s*\(|pickle\.loads|yaml\.load\s*\(|vm\.run/],
  ['html', /res\.send\s*\(|innerHTML|document\.write|render_template_string|dangerouslySetInnerHTML/],
  ['file', /\bfs\.\w+\s*\(|open\s*\(|sendFile\s*\(|readFile/],
  ['network', /\bfetch\s*\(|axios\.|requests\.(?:get|post)|http\.get\s*\(|urllib/],
  ['database-read', /\.find(?:One|ById)?\s*\(|\.get\s*\(\s*\w*id/i],
];
const AUTH = /\b(?:auth\w*|authenticate\w*|requireAuth|isAuth\w*|protect|ensureLoggedIn|verifyToken|checkAuth|requireUser|passport\.authenticate|jwtAuth|login_required|jwt_required|Depends\()/;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(n) ? Math.trunc(n) : lo));
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function makeTools(code, language) {
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const numbered = (a, b) => lines.slice(a - 1, b).map((l, i) => `${a + i}: ${l}`).join('\n');
  let scanned = null;

  const tools = {
    // Structure of the program: routes, auth, functions, imports, sources, sinks.
    outline() {
      const routes = [];
      const functions = [];
      const imports = [];
      lines.forEach((l, i) => {
        const r = l.match(/\b(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`](.*)$/);
        if (r) routes.push({ line: i + 1, method: r[1].toUpperCase(), path: r[2], auth: AUTH.test(r[3]) });
        const p = l.match(/@\w+\.(route|get|post|put|delete)\s*\(\s*['"]([^'"]+)['"](.*)$/);
        if (p) routes.push({ line: i + 1, method: p[1] === 'route' ? (p[3].match(/methods=\[['"](\w+)/)?.[1] ?? 'GET') : p[1].toUpperCase(), path: p[2], auth: AUTH.test(lines.slice(Math.max(0, i - 2), i + 2).join(' ')) });
        const f = l.match(/\bfunction\s+(\w+)|\b(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\(|^\s*(?:async\s+)?def\s+(\w+)/);
        if (f) functions.push({ line: i + 1, name: f[1] ?? f[2] ?? f[3] });
        const m = l.match(/require\(\s*['"]([^'"]+)['"]\)|\bfrom\s+['"]([^'"]+)['"]|^\s*import\s+([\w., ]+)$|^\s*from\s+(\w+)\s+import/);
        if (m) imports.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
      });
      const sources = lines.flatMap((l, i) => (SOURCE.test(l) ? [i + 1] : []));
      const sinks = lines.flatMap((l, i) => SINKS.filter(([, re]) => re.test(l)).map(([kind]) => ({ line: i + 1, kind })));
      return {
        language,
        totalLines: lines.length,
        globalAuth: /\b(?:app|router)\.use\s*\([^)]*\b(?:auth\w*|authenticate\w*|requireAuth|protect|verifyToken|passport)/.test(code),
        routes, functions, imports: [...new Set(imports)].slice(0, 30),
        userInputLines: sources.slice(0, 40), sinks: sinks.slice(0, 40),
      };
    },

    // Deterministic scanners: 21 line rules, whole-file rules and ESLint security.
    async scan() {
      scanned ??= await staticScan(code, language);
      return {
        findings: scanned.findings.map(f => ({ ruleId: f.ruleId, title: f.title, severity: f.severity, cwe: f.cwe, line: f.line })),
        eslint: scanned.scanners.eslint,
      };
    },

    read({ start, end } = {}) {
      const a = clamp(start, 1, lines.length);
      const b = clamp(end ?? a + 20, a, Math.min(lines.length, a + 59));
      return { start: a, end: b, code: numbered(a, b) };
    },

    // Literal search (no user regex, so no catastrophic backtracking).
    search({ text } = {}) {
      const t = String(text ?? '').toLowerCase().slice(0, 100);
      if (!t) return { error: 'text is required' };
      const hits = lines.flatMap((l, i) => (l.toLowerCase().includes(t) ? [{ line: i + 1, code: l.trim().slice(0, 200) }] : []));
      return { text: t, count: hits.length, hits: hits.slice(0, 30) };
    },

    // Follows a variable or expression through the code: where user input
    // enters, where it flows, and which dangerous calls it reaches.
    trace({ name } = {}) {
      const n = String(name ?? '').trim().slice(0, 80);
      if (!n) return { error: 'name is required' };
      const re = /^[\w$]+$/.test(n) ? new RegExp(`\\b${escapeRe(n)}\\b`) : new RegExp(escapeRe(n));
      const hits = lines.flatMap((l, i) => {
        if (!re.test(l)) return [];
        const sinks = SINKS.filter(([, s]) => s.test(l)).map(([k]) => k);
        return [{ line: i + 1, code: l.trim().slice(0, 200), userInput: SOURCE.test(l), sinks }];
      });
      return { name: n, count: hits.length, hits: hits.slice(0, 30), reachesSink: hits.some(h => h.sinks.length) };
    },
  };
  return { tools, lines, staticResult: () => scanned };
}

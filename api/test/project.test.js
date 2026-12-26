import { describe, it, expect } from 'vitest';
import { unifiedDiff, auditProject } from '../src/codeaudit/project/project.js';
import { parseRepoUrl } from '../src/codeaudit/project/github.js';
import { skipReason, languageOf } from '../src/codeaudit/project/files.js';

describe('project files', () => {
  it('detects languages and skips dependencies', () => {
    expect(languageOf('src/a.tsx')).toBe('typescript');
    expect(skipReason('node_modules/x/index.js')).toMatch(/dependency/);
    expect(skipReason('dist/app.min.js')).toBeTruthy();
    expect(skipReason('README.md')).toMatch(/not JavaScript/);
    expect(skipReason('server/routes.py')).toBeNull();
  });
});

describe('parseRepoUrl', () => {
  it('reads owner, repo and tree path', () => {
    expect(parseRepoUrl('github.com/acme/api.git')).toMatchObject({ owner: 'acme', repo: 'api', treePath: [] });
    expect(parseRepoUrl('https://github.com/acme/api/tree/main/src')).toMatchObject({ treePath: ['main', 'src'] });
  });
  it('rejects other hosts and odd names', () => {
    expect(() => parseRepoUrl('https://evil.com/acme/api')).toThrow(/github\.com/);
    expect(() => parseRepoUrl('https://github.com/acme')).toThrow();
    expect(() => parseRepoUrl('https://github.com/a/b%2F..')).toThrow();
  });
});

describe('unifiedDiff', () => {
  it('builds hunks with context and correct counts', () => {
    const orig = Array.from({ length: 12 }, (_, i) => `l${i + 1}`).join('\n');
    const d = unifiedDiff('a.js', orig, [{ start: 5, end: 5, replacement: 'X\nY' }]);
    expect(d).toContain('@@ -2,7 +2,8 @@');
    expect(d).toContain('-l5\n+X\n+Y');
  });
});

describe('auditProject (static)', () => {
  it('scans every file and tags findings with their file', async () => {
    const r = await auditProject([
      { path: 'routes/search.js', language: 'javascript', code: `app.get('/s', async (req, res) => {\n  const r = await db.query("SELECT * FROM t WHERE n = '" + req.query.q + "'");\n  res.json(r);\n});` },
      { path: 'util/math.js', language: 'javascript', code: 'export const add = (a, b) => a + b;\n' },
    ]);
    expect(r.findings.some(f => f.file === 'routes/search.js' && f.cwe === 'CWE-89')).toBe(true);
    expect(r.fileStats.find(f => f.path === 'util/math.js').summary.total).toBe(0);
    expect(r.risk.before.score).toBeGreaterThan(0);
  });
});

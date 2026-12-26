import { describe, it, expect } from 'vitest';
import { scanWithRules } from '../src/codeaudit/rules.js';
import { staticScan } from '../src/codeaudit/audit.js';
import { runCodeBenchmark } from '../src/codeaudit/benchmark.js';

const cwes = (code, lang = 'javascript') => scanWithRules(code, lang).map(f => f.cwe);

describe('code audit rules', () => {
  it('finds the IDOR and the leaked user record in the classic AI route', () => {
    const code = 'app.get("/user/:id", async (req, res) => {\n  const user = await User.findById(req.params.id);\n  res.json(user);\n});';
    const found = scanWithRules(code, 'javascript');
    expect(found.find(f => f.cwe === 'CWE-639')).toMatchObject({ line: 2, severity: 'high' });
    expect(found.find(f => f.cwe === 'CWE-200')).toMatchObject({ line: 3 });
    expect(found.find(f => f.cwe === 'CWE-306')).toMatchObject({ line: 1 });
  });
  it('does not flag the owner-checked version', () => {
    expect(cwes('router.use(authenticate);\nconst n = await Note.findOne({ _id: req.params.id, userId: req.userId });')).toEqual([]);
  });
  it('ignores comments', () => {
    expect(cwes('// never do: eval(userInput)')).toEqual([]);
  });
  it('finds Python injection and unsafe pickle', () => {
    expect(cwes('cur.execute(f"SELECT * FROM t WHERE id = {x}")', 'python')).toContain('CWE-89');
    expect(cwes('data = pickle.loads(blob)', 'python')).toContain('CWE-502');
    expect(cwes('subprocess.run(cmd, shell=True)', 'python')).toContain('CWE-78');
  });
  it('finds secrets but not environment lookups', () => {
    expect(cwes('const DB_PASSWORD = "hunter2hunter2";')).toContain('CWE-798');
    expect(cwes('const DB_PASSWORD = process.env.DB_PASSWORD;')).toEqual([]);
  });
  it('merges duplicate findings from rules and ESLint', async () => {
    const r = await staticScan('const x = eval(input);', 'javascript');
    expect(r.findings.filter(f => f.cwe === 'CWE-95')).toHaveLength(1);
  });
});

describe('code audit benchmark', () => {
  it('is reproducible and meets the published floor', async () => {
    const a = await runCodeBenchmark();
    const b = await runCodeBenchmark();
    expect(a.catchRate).toEqual(b.catchRate);
    expect(a.datasetSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(a.catchRate.rate).toBeGreaterThanOrEqual(0.9);
    expect(a.falsePositiveRate.rate).toBeLessThanOrEqual(0.1);
  });
});

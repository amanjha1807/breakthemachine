import { describe, it, expect, vi } from 'vitest';
import { makeTools } from '../src/codeaudit/agent/tools.js';
import { riskScore } from '../src/codeaudit/agent/agent.js';

const CODE = `const express = require('express');
const app = express();
app.get('/search', async (req, res) => {
  const rows = await db.query("SELECT * FROM t WHERE name = '" + req.query.q + "'");
  res.json(rows);
});`;

describe('agent tools', () => {
  const { tools } = makeTools(CODE, 'javascript');
  it('outline finds routes, inputs and sinks', () => {
    const o = tools.outline();
    expect(o.routes).toEqual([{ line: 3, method: 'GET', path: '/search', auth: false }]);
    expect(o.userInputLines).toContain(4);
    expect(o.sinks.some(s => s.kind === 'sql' && s.line === 4)).toBe(true);
  });
  it('trace follows input into the SQL sink', () => {
    const t = tools.trace({ name: 'req.query.q' });
    expect(t.reachesSink).toBe(true);
    expect(t.hits[0]).toMatchObject({ line: 4, userInput: true });
  });
  it('read clamps ranges and search is literal (no regex injection)', () => {
    expect(tools.read({ start: -5, end: 999 }).start).toBe(1);
    expect(tools.search({ text: '(.*)+$' }).count).toBe(0);
  });
});

describe('riskScore', () => {
  it('grades by severity', () => {
    expect(riskScore([])).toEqual({ score: 0, grade: 'A' });
    expect(riskScore([{ severity: 'critical' }, { severity: 'high' }]).grade).toBe('D');
    expect(riskScore([{ severity: 'low' }]).grade).toBe('B');
  });
});

describe('agent loop', () => {
  it('accepts real evidence, rejects invented evidence, verifies the patch', async () => {
    vi.resetModules();
    const script = [
      { thought: 'scan', tool: 'scan', args: {} },
      { thought: 'report', tool: 'report', args: { title: 'SQL injection', severity: 'critical', line: 4, cwe: 'CWE-89', evidence: 'db.query("SELECT', why: 'x', exploit: 'y', patch: { start: 4, end: 4, replacement: `  const rows = await db.query("SELECT * FROM t WHERE name = ?", [req.query.q]);` } } },
      { thought: 'guess', tool: 'report', args: { title: 'Secret', severity: 'high', line: 2, evidence: 'password = "x"' } },
      { thought: 'done', tool: 'finish', args: { summary: 'ok' } },
    ];
    let i = 0;
    vi.doMock('../src/services/llm.js', () => ({ chatJson: async () => ({ json: script[i++], raw: '', snapshot: 'test-model' }) }));
    const { runAgent } = await import('../src/codeaudit/agent/agent.js');
    const steps = [];
    const r = await runAgent(CODE, 'javascript', { onStep: s => steps.push(s) });
    expect(steps.map(s => s.tool)).toEqual(['scan', 'report', 'report', 'finish']);
    expect(steps[2].ok).toBe(false);
    expect(r.agent.rejected).toBe(1);
    const sql = r.findings.find(f => f.cwe === 'CWE-89');
    expect(sql.fixCheck.status).toBe('verified');
    expect(r.patchedCode).toMatch(/name = \?", \[req\.query\.q\]/);
    expect(r.risk.after.score).toBeLessThan(r.risk.before.score);
    vi.doUnmock('../src/services/llm.js');
  });
});

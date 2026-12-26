import { describe, it, expect, vi } from 'vitest';

vi.mock('openai', () => ({
  default: class {
    constructor() {
      this.chat = { completions: { create: async () => { const e = new Error('404 status code (no body)'); e.status = 404; throw e; } } };
    }
  },
}));
process.env.JUDGE_MODEL = 'retired-model';
process.env.JWT_SECRET ??= 'x'.repeat(40);

describe('provider errors', () => {
  it('marks a missing model as permanent with a clear message', async () => {
    const { askJson } = await import('../src/services/llm.js');
    const err = await askJson({ system: 's', user: 'u' }).catch(e => e);
    expect(err.permanent).toBe(true);
    expect(err.userMessage).toMatch(/retired-model.*not found \(404\)/);
  });
});

import { describe, it, expect, vi } from 'vitest';

const create = vi.fn(async () => { throw Object.assign(new Error('404 status code (no body)'), { status: 404 }); });
vi.mock('openai', () => ({
  default: class {
    constructor() {
      this.chat = { completions: { create: (...args) => create(...args) } };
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

  // Groq counts the room kept for the answer as part of the request.
  const tooLarge = requested => Object.assign(new Error(`413 Request too large on tokens per minute (TPM): Limit 8000, Requested ${requested}, please reduce`), { status: 413 });
  it('leaves less room for the answer when a free plan is too small for the request', async () => {
    const { askText } = await import('../src/services/llm.js');
    create.mockReset().mockRejectedValueOnce(tooLarge(9000)).mockResolvedValueOnce({ choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }] });
    expect(await askText({ system: 's', user: 'u', maxTokens: 5000, minTokens: 2000 })).toMatchObject({ text: 'hi', cutOff: false });
    expect(create.mock.calls.map(([p]) => p.max_tokens)).toEqual([5000, 3950]);
  });
  it('says that the text is too long when that cannot help', async () => {
    const { askText } = await import('../src/services/llm.js');
    create.mockReset().mockRejectedValue(tooLarge(15000));
    const err = await askText({ system: 's', user: 'u', maxTokens: 5000, minTokens: 2000 }).catch(e => e);
    expect(create).toHaveBeenCalledTimes(1);
    expect(err).toMatchObject({ permanent: true, userMessage: expect.stringContaining('too long for your plan') });
  });
});

import { describe, it, expect } from 'vitest';
import { createLimiter, retryDelayMs } from '../src/services/rateLimit.js';

const GROQ = 'Rate limit reached for model `x` on requests per minute (RPM): Limit 10, Used 10, Requested 1. Please try again in 6s. Need more tokens?';
const limitError = (message = GROQ, extra = {}) => Object.assign(new Error(message), { status: 429 }, extra);

// A clock that jumps forward instead of really waiting.
function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async ms => { const end = t + ms; await null; t = Math.max(t, end); } };
}

describe('retryDelayMs', () => {
  it('reads headers first, then the message', () => {
    expect(retryDelayMs(limitError(GROQ, { headers: { 'retry-after': '7' } }))).toBe(7000);
    expect(retryDelayMs(limitError())).toBe(6000);
    expect(retryDelayMs(limitError('Please try again in 1m2.5s.'))).toBe(62_500);
    expect(retryDelayMs(limitError('Please retry in 340ms'))).toBe(340);
    expect(retryDelayMs(limitError('slow down'))).toBeNull();
  });
});

describe('createLimiter', () => {
  it('finishes 31 calls against a limit of 10 a minute', async () => {
    const clock = fakeClock();
    const run = createLimiter(clock);
    let tokens = 10; // refills one every 6 s, like Groq
    let last = 0;
    const provider = async () => {
      tokens = Math.min(10, tokens + (clock.now() - last) / 6000);
      last = clock.now();
      if (tokens < 1) throw limitError();
      tokens--;
      return 'ok';
    };
    const results = await Promise.all(Array.from({ length: 31 }, () => run(provider)));
    expect(results).toHaveLength(31);
    expect(results.every(r => r === 'ok')).toBe(true);
    expect(clock.now()).toBeLessThan(180_000);
  });
  it('gives up at once on a daily limit or missing credit', async () => {
    let calls = 0;
    const daily = async () => { calls++; throw limitError('Limit reached on tokens per day (TPD). Please try again in 2h3m.'); };
    await expect(createLimiter(fakeClock())(daily)).rejects.toMatchObject({ longLimitMs: 7_380_000 });
    const broke = async () => { calls++; throw limitError('No credit', { code: 'insufficient_quota' }); };
    await expect(createLimiter(fakeClock())(broke)).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(2);
  });
  it('retries a server error twice, and a bad key never', async () => {
    let calls = 0;
    const fail = status => async () => { calls++; throw Object.assign(new Error('x'), { status }); };
    await expect(createLimiter(fakeClock())(fail(503))).rejects.toThrow();
    expect(calls).toBe(3);
    await expect(createLimiter(fakeClock())(fail(401))).rejects.toThrow();
    expect(calls).toBe(4);
  });
});

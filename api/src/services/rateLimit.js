// Free AI plans allow only a few requests a minute. A check makes one call per
// claim, so it can pass that limit. Instead of failing, calls wait for as long
// as the provider asks and then continue where they were.
const MAX_WAIT_MS = 90_000; // a longer wait means an hourly or daily limit: give up
const MAX_LIMITED = 10; // rate-limit answers accepted for one call
const MAX_TRANSIENT = 2; // retries after a server or network error
const CALM_MS = 60_000; // after this long without a 429, calls run in parallel again

const UNIT_MS = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

// How long the provider asks us to wait, in ms, or null if it does not say.
export function retryDelayMs(err) {
  const header = name => err?.headers?.get?.(name) ?? err?.headers?.[name];
  const ms = Number(header('retry-after-ms'));
  if (ms > 0) return ms;
  const seconds = Number(header('retry-after'));
  if (seconds > 0) return seconds * 1000;
  // Groq: "try again in 1m2.5s". Gemini: "Please retry in 34.1s".
  const text = String(err?.message ?? '').match(/(?:try again|retry) in ((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)/i)?.[1];
  if (!text) return null;
  return [...text.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/gi)].reduce((sum, [, n, u]) => sum + Number(n) * UNIT_MS[u.toLowerCase()], 0);
}

const isTransient = err =>
  err?.status >= 500 || err?.status === 408 || err?.status === 409 ||
  (err?.status === undefined && /^APIConnection/.test(err?.constructor?.name)); // no answer, or timed out

const realSleep = ms => new Promise(r => setTimeout(r, ms));

// One limiter per model. After a 429 every caller pauses, then calls go out one
// at a time until the provider has been calm for a minute.
// maxParallel: a model on someone's own computer answers one question at a time.
export function createLimiter({ sleep = realSleep, now = Date.now, maxParallel = Infinity } = {}) {
  let active = 0;
  let resumeAt = 0;
  let lastLimited = -Infinity;
  let tickets = 0;
  const queue = []; // [ticket, start], oldest call first

  const slots = () => (now() - lastLimited < CALM_MS ? 1 : maxParallel);
  function release() {
    while (queue.length && active < slots()) {
      active++;
      queue.shift()[1]();
    }
  }
  // A call keeps its ticket when it lines up again, so none is overtaken for ever.
  function acquire(ticket) {
    return new Promise(resolve => {
      const at = queue.findIndex(([t]) => t > ticket);
      queue.splice(at < 0 ? queue.length : at, 0, [ticket, resolve]);
      release();
    });
  }

  return async function run(call) {
    const ticket = tickets++;
    let limited = 0;
    let transient = 0;
    let turn = acquire(ticket);
    for (;;) {
      await turn;
      try {
        while (now() < resumeAt) await sleep(resumeAt - now());
        return await call();
      } catch (err) {
        if (err?.status === 429) {
          const wait = retryDelayMs(err) ?? 10_000;
          if (err.code === 'insufficient_quota' || wait > MAX_WAIT_MS) {
            err.longLimitMs = wait;
            throw err;
          }
          if (++limited > MAX_LIMITED) throw err;
          lastLimited = now();
          resumeAt = Math.max(resumeAt, now() + wait + 250);
        } else if (!err?.permanent && isTransient(err) && transient++ < MAX_TRANSIENT) {
          await sleep(1000 * transient);
        } else {
          throw err;
        }
        // Line up again before giving up the slot, so a newer call cannot slip in first.
        turn = acquire(ticket);
      } finally {
        active--;
        release();
      }
    }
  };
}

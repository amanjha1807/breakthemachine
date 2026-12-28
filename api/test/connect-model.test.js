import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addressAllowed, cleanModelUrl, guardedFetch } from '../src/net/modelUrl.js';
import { UnsafeUrlError } from '../src/net/safeFetch.js';
import { ModelConnect } from '../src/schemas.js';
import { open, seal } from '../src/util/secretBox.js';

process.env.JWT_SECRET ??= 'x'.repeat(40);
const llm = await import('../src/services/llm.js');

describe('model addresses', () => {
  it.each([
    ['8.8.8.8', 'https:', false, true], ['8.8.8.8', 'http:', true, false],
    ['127.0.0.1', 'http:', true, true], ['127.0.0.1', 'https:', false, false], ['::1', 'http:', true, true],
    ['192.168.1.5', 'http:', true, true], ['10.0.0.1', 'https:', false, false],
    ['169.254.169.254', 'http:', true, false], ['::ffff:169.254.169.254', 'http:', true, false],
    ['fe80::1', 'http:', true, false], ['0.0.0.0', 'http:', true, false],
  ])('%s over %s, local allowed %s: %s', (address, protocol, allowLocal, ok) => expect(addressAllowed(address, protocol, allowLocal)).toBe(ok));

  it('tidies pasted addresses', () => {
    expect(cleanModelUrl(' https://api.x.com/v1/ ')).toBe('https://api.x.com/v1');
    expect(cleanModelUrl('https://api.x.com/v1/chat/completions')).toBe('https://api.x.com/v1');
    expect(cleanModelUrl('http://localhost:11434/v1', { allowLocal: true })).toBe('http://localhost:11434/v1');
  });
  it.each(['http://api.x.com/v1', 'https://127.0.0.1/v1', 'https://[::1]/v1', 'https://2130706433/v1', 'https://169.254.169.254', 'https://u:p@x.com', 'ftp://x.com', 'nonsense', 'https://x.com/v1?key=1'])(
    'refuses %s on a public server', url => expect(() => cleanModelUrl(url)).toThrow(UnsafeUrlError));
  it('refuses a name that leads to this computer on a public server', async () => {
    await expect(guardedFetch()('https://localhost:18999/v1')).rejects.toMatchObject({ cause: expect.any(UnsafeUrlError) });
  });
});

describe('stored API keys', () => {
  it('opens only with the same secret and owner', () => {
    const sealed = seal('gsk_123', 's'.repeat(32), 'user1');
    expect(sealed).not.toContain('gsk_123');
    expect(open(sealed, 's'.repeat(32), 'user1')).toBe('gsk_123');
    expect(() => open(sealed, 's'.repeat(32), 'user2')).toThrow();
    expect(() => open(sealed, 't'.repeat(32), 'user1')).toThrow();
  });
  it('refuses keys that cannot be sent in a header', () => {
    const ok = { baseUrl: 'https://x.com/v1', model: 'm' };
    expect(ModelConnect.safeParse({ ...ok, apiKey: 'a\r\nHost: b' }).success).toBe(false);
    expect(ModelConnect.parse({ ...ok, apiKey: ' sk-1 ' }).apiKey).toBe('sk-1');
  });
});

describe('calling a connected model', () => {
  let server;
  let base;
  let seen = [];
  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      let raw = '';
      for await (const c of req) raw += c;
      const body = raw ? JSON.parse(raw) : null;
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      if (req.url.startsWith('/moved')) { res.writeHead(302, { Location: 'http://169.254.169.254/' }); return res.end(); }
      if (req.url.startsWith('/page')) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<h1>hi</h1>'); }
      if (req.headers.authorization !== 'Bearer good') return json(res, 401, { error: { message: 'bad key good-secret' } });
      if (req.url === '/v1/models') return json(res, 200, { data: [{ id: 'models/b-chat' }, { id: 'a-chat' }, { id: 'text-embedding-3' }] });
      if (body.model === 'new' && 'max_tokens' in body) return json(res, 400, { error: { param: 'max_tokens', message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." } });
      if (body.model === 'new' && 'temperature' in body) return json(res, 400, { error: { param: 'temperature', message: 'Only the default (1) value is supported.' } });
      json(res, 200, { model: `${body.model}-2026`, choices: [{ message: { content: 'ready' }, finish_reason: 'stop' }] });
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    base = `http://localhost:${server.address().port}`;
  });
  afterAll(() => server.close());

  it('reaches a local model and reports its exact version', async () => {
    expect(await llm.tryTarget({ baseUrl: `${base}/v1`, apiKey: 'good', model: 'm' })).toEqual({ text: 'ready', cutOff: false, snapshot: 'm-2026' });
  });
  it('drops settings that a newer model refuses, and remembers it', async () => {
    seen = [];
    const target = { id: 'my-1', mine: true, baseUrl: `${base}/v1`, apiKey: 'good', model: 'new' };
    await llm.askTarget({ target, user: 'q1', maxTokens: 50 });
    await llm.askTarget({ target, user: 'q2', maxTokens: 60 });
    expect(seen).toHaveLength(4);
    expect(seen[3].body).toEqual({ model: 'new', messages: [{ role: 'user', content: 'q2' }], max_completion_tokens: 60 });
  });
  it('lists chat models only', async () => {
    expect(await llm.listModels({ baseUrl: `${base}/v1`, apiKey: 'good' })).toEqual(['a-chat', 'b-chat']);
  });
  it.each([
    ['/v1', 'bad', /API key/], ['/page', 'good', /not in the format/], ['/moved', 'good', /redirects/],
  ])('explains a problem at %s with a %s key', async (path, apiKey, message) => {
    for (const call of [llm.tryTarget, llm.listModels]) {
      const err = await call({ baseUrl: base + path, apiKey, model: 'm' }).catch(e => e);
      expect(err.userMessage).toMatch(message);
      expect(err.userMessage).not.toContain('good-secret');
    }
  });
  it('explains that nothing is running', async () => {
    await expect(llm.tryTarget({ baseUrl: 'http://127.0.0.1:18999/v1', apiKey: '', model: 'm' })).rejects.toMatchObject({ userMessage: expect.stringMatching(/Nothing is running/) });
  });
});

import dns from 'node:dns/promises';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent, fetch } from 'undici';

// Fetches a URL that a user supplied without letting them reach internal
// networks (SSRF): private IPs, localhost, cloud metadata at 169.254.169.254.

export class UnsafeUrlError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

// Allow only ordinary public addresses. ipaddr.process() turns an IPv4-mapped
// IPv6 address such as ::ffff:127.0.0.1 back into IPv4, so it cannot sneak past.
export function isPublicAddress(address) {
  try {
    return ipaddr.process(address).range() === 'unicast';
  } catch {
    return false;
  }
}

async function resolvePublic(hostname) {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (records.length === 0) throw new UnsafeUrlError('The host did not resolve');
  for (const { address } of records) {
    if (!isPublicAddress(address)) throw new UnsafeUrlError('That address is not allowed');
  }
  return records;
}

// The address is checked inside the connection itself, so a DNS server cannot
// answer "safe" during a check and "private" during the connect (DNS rebinding).
const agent = new Agent({
  connect: {
    lookup(hostname, options, callback) {
      resolvePublic(hostname).then(
        records =>
          options?.all
            ? callback(null, records)
            : callback(null, records[0].address, records[0].family),
        err => callback(err)
      );
    },
  },
});

async function readCapped(res, maxBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new UnsafeUrlError('The page is too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function safeFetch(input, { timeoutMs = 8000, maxBytes = 2_000_000, maxRedirects = 3 } = {}) {
  let url = new URL(input);
  for (let hop = 0; ; hop++) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new UnsafeUrlError('Only http and https links are allowed');
    }
    if (url.username || url.password) throw new UnsafeUrlError('Links with passwords are not allowed');
    const host = url.hostname.replace(/^\[|\]$/g, ''); // [::1] -> ::1
    if (net.isIP(host)) throw new UnsafeUrlError('Links to raw IP addresses are not allowed');

    // redirect: 'manual' so every hop goes through the checks above.
    let res;
    try {
      res = await fetch(url, {
        dispatcher: agent,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': 'BreakTheMachineBot/1.0', Accept: 'text/html' },
      });
    } catch (err) {
      // fetch wraps the lookup's refusal in a generic error. Surface the real reason.
      if (err.cause instanceof UnsafeUrlError) throw err.cause;
      throw new UnsafeUrlError(`Could not reach the page (${err.cause?.code ?? err.name})`);
    }

    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      if (hop >= maxRedirects) throw new UnsafeUrlError('Too many redirects');
      url = new URL(location, url);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new UnsafeUrlError(`The page returned status ${res.status}`);
    }
    const type = res.headers.get('content-type') ?? '';
    if (!/text\/html|application\/xhtml\+xml|text\/plain/.test(type)) {
      await res.body?.cancel();
      throw new UnsafeUrlError('The link is not a web page');
    }
    return { finalUrl: url.toString(), html: await readCapped(res, maxBytes) };
  }
}

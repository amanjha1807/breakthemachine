import dns from 'node:dns/promises';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent, Response, fetch } from 'undici';
import { UnsafeUrlError, isPublicAddress } from './safeFetch.js';

// Users can connect a model at an address they type, and this server then calls
// it. These rules stop that from reaching systems it should not (SSRF):
//   public addresses    https only, so an API key is never sent unencrypted
//   this computer, LAN  only when allowLocal is on (Ollama or LM Studio on a laptop)
//   everything else     never, including cloud metadata at 169.254.169.254
const LOCAL_RANGES = new Set(['loopback', 'private', 'uniqueLocal']);
const MAX_BYTES = 4_000_000;

export function addressAllowed(address, protocol, allowLocal) {
  if (isPublicAddress(address)) return protocol === 'https:';
  try {
    return allowLocal && LOCAL_RANGES.has(ipaddr.process(address).range());
  } catch {
    return false;
  }
}

function refuse(address, allowLocal) {
  if (isPublicAddress(address)) return new UnsafeUrlError('Use an address that starts with https://, so your API key is encrypted on the way.');
  return new UnsafeUrlError(allowLocal
    ? 'That address is not allowed.'
    : 'That address is on a private network, which this server may not call. Use a public https:// address.');
}

const hostOf = url => url.hostname.replace(/^\[|\]$/g, ''); // [::1] -> ::1

function checkUrl(url, allowLocal) {
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowLocal)) {
    throw new UnsafeUrlError(`The address must start with https://${allowLocal ? ' (or http:// for a model on your own computer)' : ''}.`);
  }
  if (url.username || url.password) throw new UnsafeUrlError('Put the key in the API key box, not in the address.');
  // A raw IP address never goes through the DNS lookup below, so check it here.
  const host = hostOf(url);
  if (net.isIP(host) && !addressAllowed(host, url.protocol, allowLocal)) throw refuse(host, allowLocal);
}

// Tidies what people paste: spaces, a final slash, or the full chat address.
export function cleanModelUrl(input, { allowLocal = false } = {}) {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    throw new UnsafeUrlError('That is not a web address. It should look like https://api.example.com/v1');
  }
  checkUrl(url, allowLocal);
  if (url.search || url.hash) throw new UnsafeUrlError('Remove everything from the "?" or "#" onwards in the address.');
  return url.origin + url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

// The address is checked inside the connection itself, so a DNS server cannot
// answer "safe" during a check and "private" during the connect (DNS rebinding).
function makeAgent(protocol, allowLocal) {
  return new Agent({
    // The OpenAI client has its own time limit. These must not cut in before it.
    headersTimeout: 0,
    bodyTimeout: 0,
    connect: {
      lookup(hostname, options, callback) {
        dns.lookup(hostname, { all: true, verbatim: true }).then(records => {
          const bad = records.find(r => !addressAllowed(r.address, protocol, allowLocal));
          if (bad) return callback(refuse(bad.address, allowLocal));
          return options?.all ? callback(null, records) : callback(null, records[0].address, records[0].family);
        }, err => callback(err));
      },
    },
  });
}

// A fetch() for the OpenAI client that follows the rules above.
export function guardedFetch({ allowLocal = false } = {}) {
  const agents = { 'https:': makeAgent('https:', allowLocal), 'http:': makeAgent('http:', allowLocal) };
  return async function (input, init = {}) {
    const url = new URL(input);
    checkUrl(url, allowLocal);
    const { method, headers, body, signal } = init;
    const res = await fetch(url, { method, headers, body, signal, redirect: 'manual', dispatcher: agents[url.protocol] });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      throw new UnsafeUrlError('That address redirects somewhere else. Use the final address from the provider\'s documentation.');
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body ?? []) {
      total += chunk.byteLength;
      if (total > MAX_BYTES) throw new UnsafeUrlError('The answer from that address is too large.');
      chunks.push(chunk);
    }
    return new Response(total ? Buffer.concat(chunks) : null, { status: res.status, headers: res.headers });
  };
}

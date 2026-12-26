import { describe, it, expect } from 'vitest';
import { safeFetch, isPublicAddress, UnsafeUrlError } from '../src/net/safeFetch.js';

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '192.168.0.10', '172.16.5.4', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:169.254.169.254',
  ])('blocks %s', addr => expect(isPublicAddress(addr)).toBe(false));

  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])('allows %s', addr =>
    expect(isPublicAddress(addr)).toBe(true));
});

describe('safeFetch refuses unsafe targets before connecting', () => {
  it.each([
    'https://127.0.0.1/',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://localhost:8000/',
    'http://user:pass@example.com/',
  ])('rejects %s', async url => {
    await expect(safeFetch(url)).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it('rejects non-web schemes', async () => {
    await expect(safeFetch('file:///etc/passwd')).rejects.toThrow('Only http');
  });
});

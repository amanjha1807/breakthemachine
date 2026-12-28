import crypto from 'node:crypto';

// Encrypts users' API keys before they are stored (AES-256-GCM), so a copy of the
// database alone does not reveal them. The owner's id is bound to the text, so an
// encrypted key copied to another user's record does not open.
const keyFrom = secret => Buffer.from(crypto.hkdfSync('sha256', secret, '', 'btm connected-model keys v1', 32));

export function seal(text, secret, owner) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv).setAAD(Buffer.from(String(owner)));
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map(b => b.toString('base64url')).join('.');
}

// Throws if the secret or the owner is not the one used to seal it.
export function open(sealed, secret, owner) {
  const [iv, tag, data] = sealed.split('.').map(s => Buffer.from(s, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), iv, { authTagLength: 16 }).setAAD(Buffer.from(String(owner))).setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString('utf8');
}

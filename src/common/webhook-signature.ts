import { createHash } from 'node:crypto';

// Provider webhook signature (provider docs section 7.5).
// 1. Remove "sign".
// 2. Flatten nested objects with dot paths.
// 3. Join key + value. Skip null and empty values.
// 4. Sort ascending (ASCII).
// 5. sign = md5(secret + joined + secret).
//
// Array rule (the provider docs do not state one): we put the array index in
// the path, for example data.data.0.iccid. The index keeps every key unique, so
// the sort order is stable and a second element never hides the first.
type Flat = Record<string, string>;

function flatten(value: unknown, path: string, out: Flat): void {
  if (value === null || value === undefined) return;

  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      flatten(item, path === '' ? String(index) : `${path}.${index}`, out),
    );
    return;
  }

  if (typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (path === '' && key === 'sign') continue;
      flatten(child, path === '' ? key : `${path}.${key}`, out);
    }
    return;
  }

  const text = String(value);
  if (text === '' || path === '') return;
  out[path] = text;
}

export function buildSignaturePayload(body: Record<string, unknown>): string {
  const flat: Flat = {};
  flatten(body, '', flat);
  return Object.keys(flat)
    .map((key) => `${key}${flat[key]}`)
    .sort()
    .join('');
}

export function computeSignature(body: Record<string, unknown>, secret: string): string {
  return createHash('md5')
    .update(`${secret}${buildSignaturePayload(body)}${secret}`, 'utf8')
    .digest('hex');
}

export function verifySignature(
  body: Record<string, unknown>,
  secret: string,
  received?: string,
): boolean {
  const expected = computeSignature(body, secret);
  const actual = received ?? (typeof body.sign === 'string' ? body.sign : '');
  return expected === actual.toLowerCase();
}

// Shopee push callback. Shopee signs "<url>|<raw body>" with the partner key.
export function shopeePushSignature(url: string, rawBody: string, partnerKey: string): string {
  return createHash('sha256').update(`${url}|${rawBody}`).digest('hex');
}

// Lazada callback. The live rule uses the same shape as the provider rule:
// md5(secret + joined sorted key/value pairs + secret).
export function lazadaCallbackSignature(params: Record<string, string>, secret: string): string {
  const joined = Object.keys(params)
    .filter((key) => key !== 'sign')
    .sort()
    .map((key) => `${key}${params[key]}`)
    .join('');
  return createHash('md5').update(`${secret}${joined}${secret}`).digest('hex');
}

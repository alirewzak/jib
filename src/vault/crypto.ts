import { en } from '../core/digits.ts';

export type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const IV = 12;

/** Slow on purpose: every guess of the passcode costs this much work. */
export const ROUNDS = 600_000;
const MAX_ROUNDS = 5_000_000;

export const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

export function toB64(bytes: Bytes): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export const fromB64 = (text: string): Bytes => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** One spelling for a passcode, so the phone's Persian keyboard and the laptop's Latin one agree. */
const normal = (pass: string): string => en(pass.normalize('NFKC')).replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
export const passLength = (pass: string): number => [...normal(pass)].length;
export const samePass = (a: string, b: string): boolean => normal(a) === normal(b);

export async function passKey(pass: string, salt: Bytes, rounds: number): Promise<CryptoKey> {
  if (!(rounds >= 1 && rounds <= MAX_ROUNDS)) throw new RangeError('rounds');
  const base = await crypto.subtle.importKey('raw', encoder.encode(normal(pass)), 'PBKDF2', false, ['deriveKey']);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds };
  return crypto.subtle.deriveKey(how, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** A key from the secret that Face ID or Windows Hello gives back. */
export async function secretKey(secret: BufferSource): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const how = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: encoder.encode('jib-face') };
  return crypto.subtle.deriveKey(how, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export const dataKey = (raw: Bytes): Promise<CryptoKey> => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

/** Locks bytes. The label is not hidden, but the bytes open only under the same label. */
export async function seal(key: CryptoKey, data: Bytes, label: string): Promise<Bytes> {
  const iv = random(IV);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(label) }, key, data);
  const out = new Uint8Array(IV + body.byteLength);
  out.set(iv);
  out.set(new Uint8Array(body), IV);
  return out;
}

/** Opens what `seal` made. Throws when the key, the label or a single bit is different. */
export async function open(key: CryptoKey, sealed: Bytes, label: string): Promise<Bytes> {
  const how = { name: 'AES-GCM', iv: sealed.subarray(0, IV), additionalData: encoder.encode(label) };
  return new Uint8Array(await crypto.subtle.decrypt(how, key, sealed.subarray(IV)));
}

export const encode = (value: unknown): Bytes => encoder.encode(JSON.stringify(value)) as Bytes;
export const decode = (bytes: Bytes): unknown => JSON.parse(new TextDecoder().decode(bytes));

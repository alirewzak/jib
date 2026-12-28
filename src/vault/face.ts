import { type Bytes, fromB64, open, random, seal, secretKey, toB64 } from './crypto.ts';
import { type Disk, readLocal, writeAll } from './db.ts';
import { type Vault, vaultFrom } from './vault.ts';

/** This device has no Face ID or Windows Hello that can hold a key, or the user turned it down. */
export class NoFace extends Error {}

interface Face { id: string; salt: string; key: string }

const LABEL = 'face';

export async function canUseFace(): Promise<boolean> {
  try {
    return 'PublicKeyCredential' in window && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export const hasFace = async (db: Disk): Promise<boolean> => Boolean((await readLocal(db)).face);

const secretOf = (c: Credential | null): BufferSource | undefined =>
  (c as PublicKeyCredential | null)?.getClientExtensionResults().prf?.results?.first;

async function askFace(id: Bytes, salt: Bytes): Promise<BufferSource | undefined> {
  return secretOf(await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: salt } } },
    },
  }));
}

/** Locks the data key a second time, with a secret that only this device gives back after Face ID or Windows Hello. */
export async function addFace(db: Disk, raw: Bytes): Promise<void> {
  const salt = random(32);
  const made = await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'جیب', id: location.hostname },
      user: { id: random(16), name: 'جیب', displayName: 'جیب' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
      extensions: { prf: { eval: { first: salt } } },
    },
  }) as PublicKeyCredential | null;
  if (!made) throw new NoFace();
  const id = new Uint8Array(made.rawId);
  // Some systems give the secret only when asked a second time.
  const secret = secretOf(made) ?? (made.getClientExtensionResults().prf?.enabled ? await askFace(id, salt) : undefined);
  if (!secret) throw new NoFace();
  const face: Face = { id: toB64(id), salt: toB64(salt), key: toB64(await seal(await secretKey(secret), raw, LABEL)) };
  await writeAll(db, [], { face });
}

export async function openWithFace(db: Disk): Promise<Vault> {
  const face = (await readLocal(db)).face as Face | undefined;
  const secret = face && (await askFace(fromB64(face.id), fromB64(face.salt)));
  if (!secret) throw new NoFace();
  return vaultFrom(db, await open(await secretKey(secret), fromB64(face.key), LABEL));
}

export const removeFace = (db: Disk): Promise<void> => writeAll(db, [], { face: undefined });

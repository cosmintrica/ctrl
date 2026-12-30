// All cryptography lives here. Primitives: Argon2id (hash-wasm) for the master
// password, and WebCrypto for HKDF-SHA-256, AES-256-GCM and ECDH P-256.
//
//   master password --Argon2id--> stretched --+
//   secret key (random, never uploaded) ------+--HKDF--> key-encryption key
//   key-encryption key --AES-GCM--> wraps the random vault key
//   vault key --AES-GCM--> encrypts the whole vault, header authenticated
//
// The secret key means the synced copy cannot be guessed offline, even with a
// weak master password. The recovery code and a key on a phone wrap the same vault key.
import { argon2id } from "hash-wasm";
import {
  concat,
  fromBase64,
  fromBase64Url,
  random,
  text,
  toBase64,
  toBase64Url,
  utf8,
  type Bytes,
} from "./bytes";

export interface Box {
  iv: string;
  ct: string;
}

export interface KdfParams {
  alg: "argon2id";
  m: number; // KiB
  t: number;
  p: number;
  salt: string;
}

export interface Header {
  v: 1 | 2 | 3 | 4 | 5; // 2: CTRL 2.2 and older must not write to this vault, 3: nor 2.3, 4: nor 2.4, 5: nor 2.8 (vault.ts, formatOf)
  vaultId: string;
  kdf: KdfParams;
  password: Box;
  recovery: Box;
  inbox: string; // public key that can add sealed captures while locked
  at: number; // when the header last changed
  passwordAt?: number; // and each of its two locks, since every device can
  recoveryAt?: number; // change one of them on its own
  spares?: Record<string, Spare>; // by the id of the passkey
  paper?: string; // the iv of the recovery box whose code the person has put away
  keyAt?: number; // when the vault got another key than its first one
}

// A key that is kept elsewhere, on a phone or a security key. It opens the vault like the
// recovery code does, so it goes with the vault to every device and into every backup.
export interface Spare {
  name: string; // where it is kept, for the person
  via: string[]; // how the browser reaches it
  at: number;
  boxes: Box[]; // the vault key, once for each answer. None when the person took it away
}

// What is written to disk and to the sync target. `header` stays a string so
// the exact bytes can be authenticated together with the encrypted body.
export interface Container {
  app: "ctrl";
  v: 1;
  header: string;
  iv: string;
  ct: string;
}

export class WrongKeyError extends Error {
  constructor(message = "That did not open the vault. Check it and try again.") {
    super(message);
    this.name = "WrongKeyError";
  }
}

export const DEFAULT_KDF = { alg: "argon2id", m: 65536, t: 3, p: 1 } as const;

async function hkdf(secret: Uint8Array, info: string): Promise<Bytes> {
  const base = await crypto.subtle.importKey(
    "raw",
    secret as Bytes,
    "HKDF",
    false,
    ["deriveBits"],
  );
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: utf8("ctrl/v1"),
        info: utf8(info),
      },
      base,
      256,
    ),
  );
}

async function aesEncrypt(key: Uint8Array, data: Bytes, aad: string) {
  const iv = random(12);
  const k = await crypto.subtle.importKey("raw", key as Bytes, "AES-GCM", false, [
    "encrypt",
  ]);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8(aad) },
    k,
    data,
  );
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) } satisfies Box;
}

async function aesDecrypt(
  key: Uint8Array,
  box: Box,
  aad: string,
): Promise<Bytes> {
  const k = await crypto.subtle.importKey("raw", key as Bytes, "AES-GCM", false, [
    "decrypt",
  ]);
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: fromBase64(box.iv),
          additionalData: utf8(aad),
        },
        k,
        fromBase64(box.ct),
      ),
    );
  } catch {
    throw new WrongKeyError();
  }
}

// A synced header comes from outside, so its cost settings are bounded: too low
// would weaken the password, too high would freeze the device.
function checkKdf(kdf: KdfParams) {
  if (
    kdf?.alg !== "argon2id" ||
    !(kdf.m >= 8 && kdf.m <= 262144) ||
    !(kdf.t >= 1 && kdf.t <= 10) ||
    kdf.p !== 1
  )
    throw new Error("This vault uses key settings this version cannot open.");
}

async function passwordKey(
  password: string,
  secretKey: Uint8Array,
  kdf: KdfParams,
  vaultId: string,
): Promise<Bytes> {
  checkKdf(kdf);
  const stretched = await argon2id({
    password: password.normalize("NFKC"),
    salt: fromBase64(kdf.salt),
    parallelism: kdf.p,
    iterations: kdf.t,
    memorySize: kdf.m,
    hashLength: 32,
    outputType: "binary",
  }).catch((error: Error) => {
    // It takes all its memory at once, and a computer that is full gives none.
    throw error instanceof RangeError ? new Error("This device has too little free memory right now. Close something and try again.") : error;
  });
  return hkdf(concat(stretched, secretKey), `password/${vaultId}`);
}

// Recovery code: 160 random bits in Crockford base32, grouped for paper.
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function newRecoveryCode(): string {
  let bits = "";
  for (const byte of random(20)) bits += byte.toString(2).padStart(8, "0");
  const chars = bits.match(/.{5}/g)!.map((b) => B32[parseInt(b, 2)]);
  return chars.join("").match(/.{4}/g)!.join("-");
}

function recoveryBytes(code: string): Bytes {
  const clean = code
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/[^0-9A-Z]/g, "");
  if (clean.length !== 32 || [...clean].some((c) => !B32.includes(c)))
    throw new WrongKeyError("A recovery code has 32 letters and digits.");
  const bits = [...clean]
    .map((c) => B32.indexOf(c).toString(2).padStart(5, "0"))
    .join("");
  return new Uint8Array(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}

export const SECRET_KEY_BYTES = 32;

export interface NewKeys {
  header: Header;
  vaultKey: Bytes;
  secretKey: Bytes;
  recoveryCode: string;
  inboxPrivate: JsonWebKey;
}

// For a new vault, and for one that gets another key. That one keeps only its id: nothing that
// opened it `before` opens what is made here.
export async function createKeys(
  password: string,
  kdf: Omit<KdfParams, "salt"> = DEFAULT_KDF,
  before?: Header,
): Promise<NewKeys> {
  const vaultKey = random(32);
  const secretKey = random(SECRET_KEY_BYTES);
  const vaultId = before?.vaultId ?? crypto.randomUUID();
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const recoveryCode = newRecoveryCode();
  const header: Header = {
    v: 1,
    vaultId,
    kdf: { ...kdf, salt: "" },
    password: { iv: "", ct: "" },
    recovery: await wrapRecovery(vaultKey, recoveryCode, vaultId),
    inbox: toBase64(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
    ),
    at: Date.now(),
    ...(before && { keyAt: Math.max(Date.now(), (before.keyAt ?? 0) + 1) }),
  };
  return {
    header: await rewrapPassword(header, vaultKey, secretKey, password),
    vaultKey,
    secretKey,
    recoveryCode,
    inboxPrivate: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
}

type Lock = "password" | "recovery";
const lockTimes = (header: Header): Record<Lock, number> => {
  const times = { password: header.passwordAt ?? 0, recovery: header.recoveryAt ?? 0 };
  // The first version moved only `at`, whichever lock it changed.
  return header.at > Math.max(times.password, times.recovery) ? { password: header.at, recovery: header.at } : times;
};

function relock(header: Header, lock: Lock, change: Partial<Header>): Header {
  const at = Math.max(Date.now(), header.at + 1);
  const times = { ...lockTimes(header), [lock]: at };
  return { ...header, ...change, at, passwordAt: times.password, recoveryAt: times.recovery };
}

// Each lock goes by its own time, so a new master password from one device and a
// new recovery code from another both stay. The key settings follow the password.
export function mergeHeaders(mine: Header, theirs: Header): Header {
  const [a, b] = [lockTimes(mine), lockTimes(theirs)];
  const last = (lock: Lock) =>
    b[lock] > a[lock] || (b[lock] === a[lock] && theirs[lock].ct > mine[lock].ct) ? theirs : mine;
  const { kdf, password } = last("password");
  const passwordAt = Math.max(a.password, b.password);
  const recoveryAt = Math.max(a.recovery, b.recovery);
  const { recovery } = last("recovery");
  const next: Header = { ...mine, kdf, password, recovery, passwordAt, recoveryAt, at: Math.max(passwordAt, recoveryAt) };
  const spares = { ...mine.spares };
  for (const [id, spare] of Object.entries(theirs.spares ?? {}))
    if (!spares[id] || spare.at > spares[id].at) spares[id] = spare;
  if (Object.keys(spares).length) next.spares = spares;
  next.paper = [mine.paper, theirs.paper].find((iv) => iv === recovery.iv);
  return next;
}

// For a device that comes in with the password of the shared file. Its own can be newer. So the time
// comes from the file too, or the old password would win over the new one of another device.
export function takePassword(mine: Header, theirs: Header): Header {
  const { kdf, password } = theirs;
  const passwordAt = lockTimes(theirs).password;
  const merged = mergeHeaders(mine, theirs);
  return { ...merged, kdf, password, passwordAt, at: Math.max(passwordAt, merged.recoveryAt!) };
}

// The recovery code itself is nowhere. Which one it is, and from when, is known.
export const codeOf = (header: Header) => ({ mark: header.recovery.iv, made: lockTimes(header).recovery });
export const hasPaper = ({ paper, recovery }: Header) => paper === recovery.iv;
export const keepPaper = (header: Header): Header => ({ ...header, paper: header.recovery.iv });

const sparesMark = ({ spares = {} }: Header) => Object.entries(spares).map(([id, { at }]) => `${id} ${at}`).sort().join();
export const sameLocks = (a: Header, b: Header) =>
  a.password.ct === b.password.ct && a.recovery.ct === b.recovery.ct && a.paper === b.paper && sparesMark(a) === sparesMark(b);

export async function rewrapPassword(
  header: Header,
  vaultKey: Bytes,
  secretKey: Uint8Array,
  password: string,
): Promise<Header> {
  const kdf = { ...header.kdf, salt: toBase64(random(16)) };
  const key = await passwordKey(password, secretKey, kdf, header.vaultId);
  return relock(header, "password", {
    kdf,
    password: await aesEncrypt(key, vaultKey, `password/${header.vaultId}`),
  });
}

const wrapRecovery = async (key: Bytes, code: string, vaultId: string) =>
  aesEncrypt(
    await hkdf(recoveryBytes(code), `recovery/${vaultId}`),
    key,
    `recovery/${vaultId}`,
  );

export async function rewrapRecovery(header: Header, vaultKey: Bytes) {
  const recoveryCode = newRecoveryCode();
  const recovery = await wrapRecovery(vaultKey, recoveryCode, header.vaultId);
  return { recoveryCode, header: relock(header, "recovery", { recovery }) };
}

export const openWithPassword = async (
  header: Header,
  password: string,
  secretKey: Uint8Array,
): Promise<Bytes> =>
  aesDecrypt(
    await passwordKey(password, secretKey, header.kdf, header.vaultId),
    header.password,
    `password/${header.vaultId}`,
  );

export const openWithRecovery = async (
  header: Header,
  code: string,
): Promise<Bytes> =>
  aesDecrypt(
    await hkdf(recoveryBytes(code), `recovery/${header.vaultId}`),
    header.recovery,
    `recovery/${header.vaultId}`,
  );

// What a phone is asked with. It is no secret, and the same for every key of one vault.
export const spareSalt = ({ vaultId }: Header) => hkdf(utf8(vaultId), "spare salt");

export async function addSpare(header: Header, vaultKey: Bytes, id: string, about: Pick<Spare, "name" | "via">, answers: Uint8Array[]): Promise<Header> {
  const info = `spare/${header.vaultId}`;
  const boxes = await Promise.all(answers.map(async (answer) => aesEncrypt(await hkdf(answer, info), vaultKey, info)));
  return changeSpare(header, id, { ...about, boxes });
}

export const dropSpare = (header: Header, id: string): Header =>
  header.spares?.[id] ? changeSpare(header, id, { ...header.spares[id], boxes: [] }) : header;

// The times of the other two locks stay as they are.
const changeSpare = (header: Header, id: string, spare: Omit<Spare, "at">): Header => ({
  ...header,
  spares: { ...header.spares, [id]: { ...spare, at: Math.max(Date.now(), (header.spares?.[id]?.at ?? 0) + 1) } },
});

export async function openWithSpare(header: Header, id: string, answers: Uint8Array[]): Promise<Bytes> {
  const info = `spare/${header.vaultId}`;
  for (const answer of answers)
    for (const box of header.spares?.[id]?.boxes ?? []) {
      const key = await aesDecrypt(await hkdf(answer, info), box, info).catch(() => undefined);
      if (key) return key;
    }
  throw new WrongKeyError("That key does not open this vault.");
}

// Windows Hello, Touch ID or Face ID: the authenticator returns a stable secret
// (WebAuthn PRF) that wraps the vault key on this device only.
export const wrapForDevice = async (vaultKey: Bytes, prf: Uint8Array) =>
  aesEncrypt(await hkdf(prf, "device"), vaultKey, "device");
export const openWithDevice = async (box: Box, prf: Uint8Array) =>
  aesDecrypt(await hkdf(prf, "device"), box, "device");

// The setup code of another device carries the sync token and the secret key. It
// passes through cameras, clipboards and browser histories, so only the master
// password opens it. The first three bytes tell a cut-off code from a wrong
// password.
const setupKey = (password: string, salt: Uint8Array) =>
  passwordKey(password, new Uint8Array(), { ...DEFAULT_KDF, salt: toBase64(salt) }, "setup");
const setupSum = async (body: Bytes) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", body)).slice(0, 3);

export async function sealSetup(parts: string[], password: string): Promise<string> {
  const salt = random(16);
  const box = await aesEncrypt(await setupKey(password, salt), utf8(JSON.stringify(parts)), "setup");
  const body = concat(salt, fromBase64(box.iv), fromBase64(box.ct));
  return `CTRL2.${toBase64Url(concat(await setupSum(body), body))}`;
}

export async function openSetup(code: string, password: string): Promise<string[]> {
  const [, version, body] = code.match(/CTRL([12])\.([\w-]+)/) ?? [];
  if (!body) throw new Error("This is not a CTRL setup code.");
  let plain: Bytes | undefined;
  try {
    const bytes = fromBase64Url(body);
    if (version === "1") return JSON.parse(text(bytes)) as string[]; // codes of CTRL 2.0.0 were not encrypted
    if (String(await setupSum(bytes.slice(3))) === String(bytes.slice(0, 3))) plain = bytes.slice(3);
  } catch {
    // Said below.
  }
  if (!plain) throw new Error("The setup code is incomplete. Copy it again.");
  const box = { iv: toBase64(plain.slice(16, 28)), ct: toBase64(plain.slice(28)) };
  return JSON.parse(text(await aesDecrypt(await setupKey(password, plain.slice(0, 16)), box, "setup"))) as string[];
}

export function parseContainer(value: unknown): Container {
  let c = value as Container;
  if (typeof value === "string") {
    try {
      c = JSON.parse(value) as Container;
    } catch {
      throw new Error("This is not a CTRL vault file.");
    }
  }
  if (
    c?.app !== "ctrl" ||
    c.v !== 1 ||
    typeof c.header !== "string" ||
    typeof c.iv !== "string" ||
    typeof c.ct !== "string"
  )
    throw new Error("This is not a CTRL vault file.");
  return { app: "ctrl", v: 1, header: c.header, iv: c.iv, ct: c.ct };
}

export function parseHeader(container: Container): Header {
  const header = JSON.parse(container.header) as Header;
  if (![1, 2, 3, 4, 5].includes(header?.v) || typeof header.vaultId !== "string")
    throw new Error("This vault was made by a newer version of CTRL.");
  checkKdf(header.kdf);
  // Whoever has an old copy can write anything there, and it is all that the next key takes along from
  // here. What cannot be a time counts for nothing.
  if (typeof header.keyAt !== "number" || header.keyAt > Date.now() + 36_500 * 86_400_000) delete header.keyAt;
  return header;
}

async function pipe(data: Bytes, stream: GenericTransformStream) {
  const out = new Blob([data]).stream().pipeThrough(
    stream as unknown as TransformStream<Uint8Array, Uint8Array>,
  );
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const pack = (value: unknown) =>
  pipe(utf8(JSON.stringify(value)), new CompressionStream("gzip"));
const unpack = async <T>(packed: Bytes) =>
  JSON.parse(text(await pipe(packed, new DecompressionStream("gzip")))) as T;

export async function sealVault(
  header: Header,
  vaultKey: Uint8Array,
  body: unknown,
): Promise<Container> {
  const json = JSON.stringify(header);
  const box = await aesEncrypt(vaultKey, await pack(body), `vault/${json}`);
  return { app: "ctrl", v: 1, header: json, ...box };
}

export async function unsealVault<T>(
  container: Container,
  vaultKey: Uint8Array,
): Promise<T> {
  const packed = await aesDecrypt(
    vaultKey,
    container,
    `vault/${container.header}`,
  );
  return unpack<T>(packed);
}

// The log of what was used. It never leaves the device, so it is no part of the
// vault, but only the open vault can read it.
const logKey = (vaultKey: Bytes) => hkdf(vaultKey, "log");
export const sealLog = async (vaultKey: Bytes, uses: unknown): Promise<Box> =>
  aesEncrypt(await logKey(vaultKey), await pack(uses), "log");
export const openLog = async <T>(vaultKey: Bytes, log: Box): Promise<T> =>
  unpack<T>(await aesDecrypt(await logKey(vaultKey), log, "log"));

// Sealed inbox. While the vault is locked the extension still notices logins,
// encrypts each one to the vault's public key and forgets the plain text. Only
// the unlocked vault holds the private key.
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;

async function inboxKey(priv: CryptoKey, pub: CryptoKey, context: string) {
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: pub },
    priv,
    256,
  );
  return hkdf(new Uint8Array(shared), `inbox/${context}`);
}

export async function sealToInbox(
  publicKey: string,
  value: unknown,
): Promise<string> {
  const pub = await crypto.subtle.importKey(
    "raw",
    fromBase64(publicKey),
    P256,
    false,
    [],
  );
  const once = await crypto.subtle.generateKey(P256, true, ["deriveBits"]);
  const epk = toBase64(
    new Uint8Array(await crypto.subtle.exportKey("raw", once.publicKey)),
  );
  const key = await inboxKey(once.privateKey, pub, epk);
  const box = await aesEncrypt(key, utf8(JSON.stringify(value)), epk);
  return JSON.stringify({ epk, ...box });
}

export async function openFromInbox<T>(
  privateKey: JsonWebKey,
  sealed: string,
): Promise<T> {
  const { epk, iv, ct } = JSON.parse(sealed) as Box & { epk: string };
  const priv = await crypto.subtle.importKey("jwk", privateKey, P256, false, [
    "deriveBits",
  ]);
  const pub = await crypto.subtle.importKey(
    "raw",
    fromBase64(epk),
    P256,
    false,
    [],
  );
  const key = await inboxKey(priv, pub, epk);
  return JSON.parse(text(await aesDecrypt(key, { iv, ct }, epk))) as T;
}

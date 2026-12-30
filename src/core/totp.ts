// Two-factor codes (RFC 6238).
import type { Bytes } from "./bytes";

export interface Totp {
  secret: Bytes;
  digits: number;
  period: number;
  algorithm: "SHA-1" | "SHA-256" | "SHA-512";
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(value: string): Bytes | null {
  const clean = value.toUpperCase().replace(/[\s=-]/g, "");
  if (clean.length < 8 || /[^A-Z2-7]/.test(clean)) return null;
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    buffer = ((buffer << 5) | ALPHABET.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

export function parseTotp(value: string | undefined): Totp | null {
  if (!value?.trim()) return null;
  let secret = value.trim();
  let digits = 6;
  let period = 30;
  let algorithm: Totp["algorithm"] = "SHA-1";
  if (/^otpauth:/i.test(secret)) {
    let url: URL;
    try {
      url = new URL(secret);
    } catch {
      return null;
    }
    if (!/^otpauth:\/\/totp/i.test(secret)) return null;
    secret = url.searchParams.get("secret") ?? "";
    digits = Number(url.searchParams.get("digits") ?? 6);
    period = Number(url.searchParams.get("period") ?? 30);
    const name = (url.searchParams.get("algorithm") ?? "SHA1")
      .toUpperCase()
      .replace("-", "");
    if (name === "SHA256") algorithm = "SHA-256";
    else if (name === "SHA512") algorithm = "SHA-512";
    else if (name !== "SHA1") return null;
  }
  const bytes = base32(secret);
  if (!bytes || !(digits >= 6 && digits <= 8) || !(period >= 10 && period <= 120))
    return null;
  return { secret: bytes, digits, period, algorithm };
}

export async function totpCode(totp: Totp, now = Date.now()) {
  const step = Math.floor(now / 1000 / totp.period);
  const message = new DataView(new ArrayBuffer(8));
  message.setUint32(0, Math.floor(step / 2 ** 32));
  message.setUint32(4, step >>> 0);
  const key = await crypto.subtle.importKey(
    "raw",
    totp.secret,
    { name: "HMAC", hash: totp.algorithm },
    false,
    ["sign"],
  );
  const mac = new DataView(
    await crypto.subtle.sign("HMAC", key, message.buffer),
  );
  const offset = mac.getUint8(mac.byteLength - 1) & 0xf;
  const number = (mac.getUint32(offset) & 0x7fffffff) % 10 ** totp.digits;
  return {
    code: String(number).padStart(totp.digits, "0"),
    period: totp.period,
    left: totp.period - (Math.floor(now / 1000) % totp.period),
  };
}

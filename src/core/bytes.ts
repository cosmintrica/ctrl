// Small byte helpers shared by the crypto code.
export type Bytes = Uint8Array<ArrayBuffer>;

export const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
export const text = (bytes: BufferSource): string =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);

export const random = (length: number): Bytes =>
  crypto.getRandomValues(new Uint8Array(length));

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

export function fromBase64(value: string): Bytes {
  const raw = atob(value.replace(/\s/g, ""));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export const toBase64Url = (bytes: Uint8Array): string =>
  toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const fromBase64Url = (value: string): Bytes =>
  fromBase64(value.replace(/-/g, "+").replace(/_/g, "/"));

export const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

// The same text for the same content, in whatever order the fields come. The browser's
// storage does not keep that order, and neither does an AI that says something twice.
export const textOf = (value: unknown, without: string[] = []): string =>
  JSON.stringify(value, (key, one: unknown) => {
    if (without.includes(key)) return undefined;
    return one && typeof one === "object" && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))) : one;
  });

export async function hex(algorithm: "SHA-1" | "SHA-256", value: string) {
  return toHex(new Uint8Array(await crypto.subtle.digest(algorithm, utf8(value))));
}

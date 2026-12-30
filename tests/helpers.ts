import { Engine, type Store } from "../src/core/engine";
import type { Draft } from "../src/core/vault";

// The browser gives an object back with its fields in the order of the alphabet.
const inOrder = (_: string, value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value;
export const asStored = <T>(value: T): T => JSON.parse(JSON.stringify(value, inOrder)) as T;

export class MemoryStore implements Store {
  data = new Map<string, string>();
  async get<T>(key: string) {
    const v = this.data.get(key);
    return v === undefined ? undefined : (JSON.parse(v) as T);
  }
  async set(values: Record<string, unknown>) {
    for (const [k, v] of Object.entries(values)) this.data.set(k, JSON.stringify(v, inOrder));
  }
  async remove(...keys: string[]) {
    for (const k of keys) this.data.delete(k);
  }
  dump() {
    return [...this.data].map(([k, v]) => `${k}=${v}`).join("\n");
  }
}

export const FAST = { alg: "argon2id", m: 64, t: 1, p: 1 } as const;
export const MASTER = "tavilo-renuka-sobemi-47";

export function device() {
  const store = new MemoryStore();
  const session = new MemoryStore();
  return { store, session, engine: new Engine(store, session, { kdf: FAST }) };
}

export const login = (extra: Partial<Draft> = {}): Draft => ({
  kind: "login",
  title: "GitHub",
  url: "https://github.com/login",
  username: "martin",
  secret: "Xy7!kLm2@pQr9",
  tags: [],
  ...extra,
});

// A GitHub Contents API with the same status codes and compare-and-swap rule.
export class FakeGitHub {
  file: { sha: string; content: string } | null = null;
  isPrivate = true;
  token = `github_pat_${crypto.randomUUID()}`; // background syncs of other tests miss
  writes = 0;
  beforeWrite: (() => Promise<void>) | null = null;
  private n = 0;
  constructor(readonly repo = "me/ctrl-vault") {}
  fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname.toLowerCase(); // big and small letters are the same there
    const auth = new Headers(init.headers).get("authorization");
    const json = (body: unknown, status = 200, headers = {}) =>
      new Response(JSON.stringify(body), { status, headers });
    if (auth !== `Bearer ${this.token}`) return json({}, 401);
    if (path === `/repos/${this.repo}`)
      return json({ private: this.isPrivate }, 200, {
        "github-authentication-token-expiration": "2027-12-01 10:00:00 UTC",
      });
    if (path !== `/repos/${this.repo}/contents/vault.ctrl`) return json({}, 404);
    if (init.method !== "PUT") return this.file ? json(this.file) : json({}, 404);
    const hook = this.beforeWrite;
    this.beforeWrite = null;
    await hook?.();
    const body = JSON.parse(String(init.body)) as { content: string; sha?: string };
    if (this.file && body.sha !== this.file.sha) return json({}, body.sha ? 409 : 422);
    this.writes++;
    this.file = { sha: `sha${++this.n}`, content: body.content };
    return json({ content: { sha: this.file.sha } }, 201);
  };
}

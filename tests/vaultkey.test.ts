// Another key for the whole vault: what is old opens nothing that is new, nothing gets lost, and
// whatever stops CTRL on the way, the vault opens.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromBase64, textOf, toBase64 } from "../src/core/bytes";
import * as C from "../src/core/crypto";
import { Engine, LockedError, type Doubt, type Joined, type Kit, type Store, type Told } from "../src/core/engine";
import { GitHubFile, TokenError } from "../src/core/github";
import type { Vault } from "../src/core/vault";
import { device, FakeGitHub, FAST, login, MASTER, MemoryStore } from "./helpers";

const REPO = "me/ctrl-vault";
const NEXT = "bokari-lunefa-tosemi-12";
const PHONE = { id: "phone", answers: ["cGhvbmUgYW5zd2Vy"] };
const HELLO = "aGVsbG8gYW5zd2Vy";

// GitHub with several repositories and tokens. `before` and `after` see every request: they can
// save or lock something meanwhile, or lose the answer.
class Hub {
  repos = new Map<string, FakeGitHub>();
  reach = new Map<string, string[]>(); // which repositories a token gets to
  asked: { token: string; what: string }[] = [];
  before?: (what: string) => unknown;
  after?: (what: string) => unknown;
  add(repo: string) {
    this.repos.set(repo, new FakeGitHub(repo));
    return this.token(repo);
  }
  token(...repos: string[]) {
    const token = `github_pat_${crypto.randomUUID()}`;
    this.reach.set(token, repos);
    return token;
  }
  text = (repo = REPO) => atob(this.repos.get(repo)!.file!.content);
  put(text: string, repo = REPO) {
    this.repos.get(repo)!.file = { sha: crypto.randomUUID(), content: btoa(text) };
  }
  fetch = async (input: string, init: RequestInit = {}) => {
    const path = new URL(input).pathname;
    const token = new Headers(init.headers).get("authorization")!.slice(7);
    const what = `${init.method ?? "GET"} ${path.endsWith("vault.ctrl") ? "file" : "repo"}`;
    this.asked.push({ token, what });
    await this.before?.(what);
    const reach = this.reach.get(token);
    const repo = [...this.repos.values()].find((one) => `${path}/`.startsWith(`/repos/${one.repo}/`));
    const answer = !reach ? new Response("{}", { status: 401 })
      : !repo || !reach.includes(repo.repo) ? new Response("{}", { status: 404 })
      : await repo.fetch(input, { ...init, headers: { authorization: `Bearer ${repo.token}` } });
    await this.after?.(what);
    return answer;
  };
}

let hub: Hub;
let old: string; // the token that the old copies hold
beforeEach(() => {
  hub = new Hub();
  old = hub.add(REPO);
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => hub.fetch(input, init));
});
afterEach(() => vi.unstubAllGlobals());

type Device = ReturnType<typeof device>;
const keyOf = async ({ session }: Device) => fromBase64((await session.get<string>("key"))!);
const headerOf = (text: unknown) => C.parseHeader(C.parseContainer(text));
const inside = async (d: Device, text?: string) => C.unsealVault<Vault>(C.parseContainer(text ?? (await d.store.get("vault"))), await keyOf(d));
const titles = async (d: Device) => (await d.engine.snapshot()).items.filter((i) => !i.deletedAt).map((i) => i.title).sort();
const isKit = (got: Kit | Doubt): Kit => {
  if ("doubt" in got) throw new Error(`It asks: ${got.doubt}`);
  return got;
};
const renew = async (d: Device, token = "", told: Told = {}) => isKit(await d.engine.renew(MASTER, token, told));
// What a person does on GitHub first: delete the old token and make a new one.
const swap = () => {
  hub.reach.delete(old);
  return hub.token(REPO);
};
const inStep = (d: Device) => vi.waitFor(async () => expect((await d.engine.snapshot()).sync).toEqual({ at: expect.any(Number) as number, repo: REPO, busy: false, pending: false }));

// Everything but what a new key changes, and when something was last used.
const contents = ({ former: _, inboxPrivate: __, secretKey: ___, sync: ____, ...vault }: Vault) =>
  textOf({ ...vault, items: Object.fromEntries(Object.entries(vault.items).filter(([, i]) => i.title !== "CTRL sync token")) }, ["usedAt"]);

// One vault with something of everything in it.
async function full() {
  const a = device();
  const { engine } = a;
  const { recoveryCode } = await engine.create(MASTER);
  const id = await engine.save(login({ notes: "very private", totp: "JBSWY3DPEHPK3PXP" }));
  await engine.save(login({ secret: "Second-One-7!" }), id); // so there is an old password
  await engine.save({ kind: "key", title: "Map tiles", secret: "tiles-51ab", tags: ["maps"], expires: "2027-05-01" });
  const { id: pool } = await engine.addCodes({ kind: "codes", title: "Promo codes", tags: [] }, [{ code: "AAAA-1111" }, { code: "BBBB-2222" }]);
  await engine.giveCodes(pool, ["Ana"]);
  await engine.keepProjects([{ title: "Corner Bakery", folders: ["Projects/Bakery"], uses: [{ item: id, at: 1 }] }]);
  await engine.trash(await engine.save(login({ title: "Old forum", url: "https://forum.example" })));
  await engine.purge(await engine.save(login({ title: "Gone", url: "https://gone.example" })));
  await engine.make("https://made.example/join", "ana");
  await engine.never("https://never.example/login");
  await engine.keepIcons({ "icon.example": "data:image/png;base64,iVBORw0KGgo=" });
  await engine.setSettings({ lockAfter: 60 });
  await engine.addSpare(PHONE, { name: "in Apple Passwords", via: ["hybrid"] }, { password: MASTER });
  await engine.enableDevice("hello", "c2FsdA==", HELLO, { password: MASTER });
  return { a, id, pool, recoveryCode };
}
// The same with sync, and a second device.
async function pair() {
  const { a, ...rest } = await full();
  hub.repos.get(REPO)!.file = null;
  old = hub.token(REPO);
  await a.engine.connectSync(REPO, old);
  const setup = await a.engine.setupCode(MASTER);
  const b = device();
  await b.engine.join(setup, MASTER);
  return { a, b, setup, ...rest };
}

describe("another key for the whole vault", () => {
  it("changes everything that opens it, and nothing of what is in it", async () => {
    const { a, recoveryCode } = await pair();
    const [before, log, settings, header] = [await inside(a), await a.engine.activity(), await a.engine.settings(), headerOf(await a.store.get("vault"))];
    const token = swap();
    const kit = await renew(a, token);
    const after = await inside(a);
    expect(contents(after)).toBe(contents(before));
    for (const lock of ["former", "inboxPrivate", "secretKey", "sync"] as const) expect(after[lock]).not.toEqual(before[lock]);
    expect(after.former).toEqual([toBase64(await C.openWithRecovery(header, recoveryCode))]);
    expect(after.sync).toMatchObject({ repo: REPO, token });
    // The token has its entry, and the one before stays in its history.
    const entry = Object.values(after.items).find((i) => i.title === "CTRL sync token")!;
    expect([entry.secret, entry.history!.map((h) => h.secret)]).toEqual([token, [old]]);
    expect(await a.engine.settings()).toEqual(settings);
    const [row, ...rest] = await a.engine.activity();
    expect([row, rest]).toEqual([expect.objectContaining({ by: "you", did: "changed", what: "vault" }), log]);

    // Phone, paper and Windows Hello are for the old key. The screen with the code belongs to this vault.
    expect(await a.engine.snapshot()).toMatchObject({ state: "open", opened: kit.opened, device: false, spares: { keys: [], paper: false, mark: kit.mark, made: kit.made } });
    await inStep(a);
    await a.engine.addSpare(PHONE, { name: "in Apple Passwords", via: ["hybrid"] }, { code: kit.recoveryCode });
    await a.engine.syncNow(true);
    // CTRL 2.8 must not write there any more. A backup it can still open.
    expect([headerOf(hub.text()).v, headerOf(await a.engine.backup()).v]).toEqual([5, 1]);
    await a.engine.lock();
    await a.engine.unlock(MASTER);
    expect(contents(await inside(a))).toBe(contents(before));

    // Each new thing opens the new backup on a new computer.
    const backup = await a.engine.backup();
    for (const open of [(e: Engine) => e.recover(kit.recoveryCode, NEXT, backup), (e: Engine) => e.recoverWithSpare(PHONE, NEXT, backup)]) {
      const c = device();
      await open(c.engine);
      expect(contents(await inside(c))).toBe(contents(before));
    }
  });

  it("leaves nothing for somebody with an old copy and everything that opened it", async () => {
    const { a, setup, recoveryCode } = await pair();
    const copy = await a.engine.backup();
    const [box, header] = [(await a.store.get<{ box: C.Box }>("device"))!.box, headerOf(copy)];
    // What is in the hands of a thief: the key, everything in the vault, and even the master password.
    const key = await C.openWithRecovery(header, recoveryCode);
    const stolen = await C.unsealVault<Vault>(C.parseContainer(copy), key);
    expect([stolen.sync!.token, toBase64(await C.openWithPassword(header, MASTER, fromBase64(stolen.secretKey!)))]).toEqual([old, toBase64(key)]);

    await renew(a, swap());
    await inStep(a);
    await a.engine.save(login({ title: "Later", url: "https://later.example" }));
    await a.engine.syncNow(true);
    for (const text of [hub.text(), await a.engine.backup(), (await a.store.get("vault"))!]) {
      const [container, now] = [C.parseContainer(text), headerOf(text)];
      expect((await inside(a, text as string)).items).toMatchObject(Object.fromEntries((await a.engine.snapshot()).items.map(({ id }) => [id, { id }])));
      for (const open of [
        () => Promise.resolve(key),
        () => C.openWithRecovery(now, recoveryCode),
        () => C.openWithPassword(now, MASTER, fromBase64(stolen.secretKey!)),
        () => C.openWithDevice(box, fromBase64(HELLO)),
      ]) await expect(open().then((one) => C.unsealVault(container, one))).rejects.toThrow(C.WrongKeyError);
      await expect(C.openWithSpare(now, PHONE.id, PHONE.answers.map(fromBase64))).rejects.toThrow();
    }
    await expect(C.openLog(key, (await a.store.get<C.Box>("log"))!)).rejects.toThrow();
    await a.engine.lock();
    await a.engine.seal({ type: "login", url: "https://sealed.example/login", username: "ana", secret: "Sealed-4!", at: Date.now() });
    const [sealed] = (await a.store.get<string[]>("inbox"))!;
    await expect(C.openFromInbox(stolen.inboxPrivate, sealed!)).rejects.toThrow();
    // GitHub does not know the token any more, whether it comes alone or in an old setup code.
    await expect(new GitHubFile(REPO, old).read()).rejects.toThrow(TokenError);
    await expect(device().engine.join(setup, MASTER)).rejects.toThrow(TokenError);
    // The old copy itself opens as before. That cannot be taken back, and it stays what it was.
    const thief = device();
    await thief.engine.recover(recoveryCode, NEXT, copy);
    expect(await titles(thief)).not.toContain("Later");
    await expect(thief.engine.syncNow(true)).rejects.toThrow("rejected the sync token");
  });

  it("works without sync, and then asks nobody", async () => {
    const { a, recoveryCode } = await full();
    const [before, copy] = [await inside(a), await a.engine.backup()];
    const kit = await renew(a);
    expect(hub.asked).toEqual([]);
    const after = await inside(a);
    expect([contents(after), after.sync]).toEqual([contents(before), undefined]);
    await expect(device().engine.recover(recoveryCode, NEXT, await a.engine.backup())).rejects.toThrow(C.WrongKeyError);
    await expect(device().engine.recover(kit.recoveryCode, NEXT, copy)).rejects.toThrow(C.WrongKeyError);
    // It takes the password itself, and an open vault.
    await expect(a.engine.renew("not the password")).rejects.toThrow(C.WrongKeyError);
    await a.engine.lock();
    await expect(a.engine.renew(MASTER)).rejects.toThrow(LockedError);
    // An old backup does not bring the old key back over it.
    await expect(a.engine.recover(recoveryCode, NEXT, copy)).rejects.toThrow("another key of this vault");
    await a.engine.unlock(MASTER);
    expect(contents(await inside(a))).toBe(contents(before));
    // And a third key makes the second one a former one too.
    const second = toBase64(await keyOf(a));
    await renew(a);
    expect((await inside(a)).former).toEqual([...after.former!, second].sort());
    expect(headerOf(await a.store.get("vault")).keyAt).toBeGreaterThan(headerOf(copy).keyAt ?? 0);
  });

  it("takes along what was noticed while it was locked", async () => {
    const { a } = await full();
    await a.engine.lock();
    await a.engine.seal({ type: "login", url: "https://sealed.example/login", username: "ana", secret: "Sealed-4!", at: Date.now() });
    await a.engine.note({ by: "program", name: "Claude Code", did: "refused", what: "names" });
    // So that it waits until then: the disk was full at the unlock.
    const [inbox, uses] = [await a.store.get("inbox"), await a.store.get("uses")];
    await a.engine.unlock(MASTER);
    await a.store.set({ inbox, uses, log: null });
    await renew(a);
    expect(await titles(a)).toContain("sealed.example");
    expect((await a.engine.activity()).map(({ by, did, what }) => [by, did, what])).toEqual([["you", "changed", "vault"], ["program", "refused", "names"]]);
    expect([await a.store.get("inbox"), await a.store.get("uses")]).toEqual([[], []]);
    // What comes while it is locked again is for the new key.
    await a.engine.lock();
    await a.engine.seal({ type: "login", url: "https://after.example/login", username: "ana", secret: "After-4!", at: Date.now() });
    await a.engine.unlock(MASTER);
    expect(await titles(a)).toContain("after.example");
  });

  it("locks another tab of the web app, which opens with the same password", async () => {
    const { a } = await full();
    const tab = new Engine(a.store, new MemoryStore(), { kdf: FAST });
    await tab.unlock(MASTER);
    await renew(a);
    expect((await tab.snapshot()).state).toBe("locked");
    await expect(tab.save(login())).rejects.toThrow(LockedError);
    await tab.unlock(MASTER);
    expect((await tab.snapshot()).items).toHaveLength((await a.engine.snapshot()).items.length);
  });
});

describe("a new key and GitHub", () => {
  const unchanged = async (d: Device, task: () => Promise<unknown>, says: string) => {
    const [before, file] = [d.store.dump(), hub.text()];
    await expect(task()).rejects.toThrow(says);
    expect([d.store.dump() === before, hub.text() === file]).toEqual([true, true]);
  };

  it("changes nothing while an old token still works, wherever it is known from", async () => {
    const { a, b } = await pair();
    const token = hub.token(REPO);
    await unchanged(a, () => a.engine.renew(MASTER), "Paste the new token");
    await unchanged(a, () => a.engine.renew(MASTER, old), "had that token before");
    await unchanged(a, () => a.engine.renew(MASTER, token), "An old token still works");
    // The one before the last, which only the history of its entry knows.
    const [first, second] = [old, hub.token(REPO)];
    await a.engine.connectSync(REPO, second);
    hub.reach.delete(second);
    await unchanged(a, () => a.engine.renew(MASTER, token), "An old token still works");
    hub.reach.delete(first);
    // One that another device got since then, which only the shared file knows.
    const third = hub.token(REPO);
    await b.engine.connectSync(REPO, third);
    await unchanged(a, () => a.engine.renew(MASTER, token), "An old token still works");
    await unchanged(a, () => a.engine.renew(MASTER, third), "had that token before");
    hub.reach.delete(third);
    await renew(a, token);
    await inStep(a);
  });

  it("asks the same with sync turned off, and says when nobody can know", async () => {
    const { a } = await pair();
    await a.engine.disconnectSync();
    await unchanged(a, () => a.engine.renew(MASTER), "An old token still works");
    hub.before = () => { throw new TypeError("offline"); };
    await unchanged(a, () => a.engine.renew(MASTER), "GitHub did not say");
    hub.before = undefined;
    hub.reach.set(old, ["me/another"]); // it may live on elsewhere
    await renew(a);
    const { sync } = await inside(a);
    expect(sync).toEqual({ repo: REPO, token: "", off: true, at: 0 });
    expect(await a.engine.snapshot()).toMatchObject({ sync: {}, synced: REPO });
    // Of a repository that was never theirs nobody has to be asked.
    const c = await pair().then((two) => two.a);
    hub.asked = [];
    await renew(c, "", { notMyRepo: true });
    expect([hub.asked, (await inside(c)).sync, (await c.engine.snapshot()).synced]).toEqual([[], undefined, undefined]);
  });

  it("asks about every repository that the sync was in", async () => {
    const { a, b } = await pair();
    // This one moved, and nobody thought of the other one, which still saves in the first.
    const second = hub.add("me/second");
    await a.engine.connectSync("me/second", second);
    await b.engine.syncNow(true);
    hub.reach.delete(second);
    const token = hub.token("me/second");
    const asks = async (d: Device, ...given: [string?, Told?]) => {
      const before = await d.store.get("vault");
      expect(await d.engine.renew(MASTER, ...given)).toEqual({ doubt: "before", repo: REPO });
      expect(await d.store.get("vault")).toEqual(before);
    };
    await asks(a, token);
    // The same once sync was off in between.
    await a.engine.disconnectSync();
    await asks(a);
    hub.reach.delete(old);
    await renew(a);
    expect((await inside(a)).sync).toEqual({ repo: "me/second", token: "", off: true, at: 0 });
  });

  it.each(["in this vault", "only in the shared file"])("goes on past a repository that somebody else put there, %s", async (where) => {
    const { a, b } = await pair();
    // Whoever has the old copy writes into the shared file: a repository and a token of their own.
    const [key, theirs] = [await keyOf(a), hub.add("thief/vault")];
    const shared = C.parseContainer(hub.text());
    const vault = await C.unsealVault<Vault>(shared, key);
    const entry = Object.values(vault.items).find((i) => i.title === "CTRL sync token")!;
    Object.assign(entry, { history: [{ secret: theirs, at: 1 }], updatedAt: Date.now() + 1 });
    Object.assign(vault.sync!, { before: ["thief/vault", "../../user", 7, null], at: Date.now() + 1 });
    hub.put(JSON.stringify(await C.sealVault(C.parseHeader(shared), key, vault)));
    if (where === "in this vault") await a.engine.syncNow(true);
    expect(Boolean((await inside(a)).sync!.before)).toBe(where === "in this vault");
    await b.engine.syncNow(true);
    const token = swap();
    expect(await a.engine.renew(MASTER, token)).toEqual({ doubt: "before", repo: "thief/vault" });
    await renew(a, token, { notMine: ["thief/vault"] });
    await inStep(a);
    expect((await inside(a)).sync).toEqual({ repo: REPO, token, at: expect.any(Number) as number, expires: "2027-12-01" });
    // The other device has heard of it too. That is no reason to ask again next time.
    await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
    await b.engine.syncNow(true);
    await a.engine.syncNow(true);
    hub.reach.delete(token);
    await renew(a, hub.token(REPO));
  });

  it.each(["in this vault", "only in the shared file"])("asks once when somebody wrote more there than anybody has, %s", async (where) => {
    const { a } = await pair();
    // Any token gets to a repository that is public. So this one would be a question for each name.
    const names = Array.from({ length: 300 }, (_, i) => `stranger/public-${i}`);
    for (const one of names) hub.repos.set(one, new FakeGitHub(one));
    const spoil = async (change: (vault: Vault, entry: Vault["items"][string]) => void) => {
      const vault = await inside(a, hub.text());
      const entry = Object.values(vault.items).find((i) => i.title === "CTRL sync token")!;
      change(vault, entry);
      Object.assign(vault.sync!, { at: Date.now() + 1000 });
      hub.put(JSON.stringify(await C.sealVault(headerOf(hub.text()), await keyOf(a), vault)));
      if (where === "in this vault") await a.engine.syncNow(true);
    };
    await spoil((vault, entry) => {
      Object.assign(entry, { history: [{ secret: hub.token(...names), at: 1 }], updatedAt: entry.updatedAt + 1 });
      vault.sync!.before = names;
    });
    const asks = async (many: Doubt["many"], told: Told = {}) => {
      const before = a.store.dump();
      hub.asked = [];
      expect(await a.engine.renew(MASTER, told.notMyRepo ? "" : token, told)).toEqual({ doubt: "many", many });
      expect([a.store.dump() === before, hub.asked.length < 5]).toEqual([true, true]);
    };
    // The token of this device is asked about all the same.
    let token = hub.token(REPO);
    await expect(a.engine.renew(MASTER, token, { allGone: true })).rejects.toThrow("An old token still works");
    hub.reach.delete(old);
    await asks({ tokens: 2, repos: 300 });
    if (where === "in this vault") await asks({ tokens: 2, repos: 300 }, { notMyRepo: true });
    await renew(a, token, { allGone: true });
    await inStep(a);
    expect((await inside(a)).sync).toMatchObject({ repo: REPO, token });
    expect((await inside(a)).sync!.before).toBeUndefined();

    // The same with tokens that nobody ever had. GitHub shuts out whoever asks about all of them.
    await spoil((vault, entry) => {
      for (let i = 0; i < 60; i++) vault.items[`token-${i}`] = { ...entry, id: `token-${i}`, secret: `github_pat_invented_${i}`, history: [] };
    });
    hub.reach.delete(token);
    token = hub.token(REPO);
    await asks({ tokens: 63, repos: 0 });
    await renew(a, token, { allGone: true });
    await inStep(a);
  });

  it("keeps every repository of before, whatever somebody leaves out in the shared file", async () => {
    const { a } = await pair();
    const second = hub.add("me/second");
    await a.engine.connectSync("me/second", second);
    // Whoever has an old copy and a token can write there.
    const vault = await inside(a, hub.text("me/second"));
    expect(vault.sync!.before).toEqual([REPO]);
    vault.sync = { repo: "me/second", token: second, at: Date.now() + 5000 };
    hub.put(JSON.stringify(await C.sealVault(headerOf(hub.text("me/second")), await keyOf(a), vault)), "me/second");
    await a.engine.syncNow(true);
    hub.reach.delete(second);
    expect(await a.engine.renew(MASTER, hub.token("me/second"))).toEqual({ doubt: "before", repo: REPO });
  });

  it("asks about the repositories of before too when the one in use is not theirs", async () => {
    const { a, b } = await pair();
    const second = hub.add("me/second");
    for (const d of [a, b]) await d.engine.connectSync("me/second", second);
    const told = { notMyRepo: true };
    const before = a.store.dump();
    expect(await a.engine.renew(MASTER, "", told)).toEqual({ doubt: "before", repo: REPO });
    expect(a.store.dump() === before).toBe(true);
    await renew(b, "", { ...told, notMine: [REPO] }); // that is not theirs either
    hub.reach.delete(old);
    await renew(a, "", told);
    for (const d of [a, b]) expect((await inside(d)).sync).toBeUndefined();
  });

  it("goes on without a repository that is not theirs when GitHub says nothing", async () => {
    const { a } = await pair();
    await a.engine.connectSync("me/second", hub.add("me/second"));
    hub.before = () => { throw new TypeError("offline"); };
    await renew(a, "", { notMyRepo: true });
    expect((await inside(a)).sync).toBeUndefined();
  });

  it("finds a way back for two devices that each took the new key of the other one", async () => {
    const { a, b } = await pair();
    const first = hub.add("me/second");
    await b.engine.connectSync("me/second", first);
    await renew(a, swap());
    hub.reach.delete(first);
    await renew(b, hub.token("me/second"));
    const [one, two] = [await a.engine.setupCode(MASTER), await b.engine.setupCode(MASTER)];
    await a.engine.join(two, MASTER, "me/second");
    await b.engine.join(one, MASTER, REPO);
    await a.engine.save(login({ title: "On A" }));
    await b.engine.save(login({ title: "On B" }));
    await a.engine.syncNow(true);
    await b.engine.syncNow(true);
    // Neither is from before the other one. So nobody writes over what is there, without a word.
    const file = hub.text();
    await expect(a.engine.connectSync(REPO, hub.token(REPO))).rejects.toThrow("This vault got a new key on another device.");
    expect(hub.text()).toBe(file);
    expect(await a.engine.join(await b.engine.setupCode(MASTER), MASTER, REPO)).toEqual({ came: 1, hello: false });
    await a.engine.syncNow(true);
    await b.engine.syncNow(true);
    for (const d of [a, b]) expect(await titles(d)).toEqual(expect.arrayContaining(["On A", "On B"]));
    const [mine, theirs] = [await inside(a), await inside(b)];
    expect(mine.former).toEqual(theirs.former);
    expect(mine.former).not.toContain(toBase64(await keyOf(a)));
    expect(contents(mine)).toBe(contents(theirs));
  });

  it.each([["the same key", false], ["a new one", true]])("hears where a device was that comes back, to a vault with %s", async (_, renewed) => {
    const { a, b } = await pair();
    await b.engine.connectSync("me/second", hub.add("me/second"));
    if (renewed) await renew(a, swap());
    if (renewed) await inStep(a);
    expect(await b.engine.join(await a.engine.setupCode(MASTER), MASTER, REPO)).toHaveProperty("came");
    await b.engine.syncNow(true);
    await a.engine.syncNow(true);
    expect((await inside(a)).sync!.before).toEqual(["me/second"]);
    hub.reach.delete((await inside(a)).sync!.token);
    expect(await a.engine.renew(MASTER, hub.token(REPO))).toEqual({ doubt: "before", repo: "me/second" });
  });

  it("knows the entry of the token under another name", async () => {
    const { a } = await pair();
    const entry = async () => (await a.engine.snapshot()).items.filter((i) => i.url?.includes("personal-access-tokens")).map((i) => i.title);
    const { id } = (await a.engine.snapshot()).items.find((i) => i.title === "CTRL sync token")!;
    await a.engine.patch(id, { title: "GitHub, for CTRL" });
    const second = hub.token(REPO);
    await a.engine.connectSync(REPO, second);
    expect(await entry()).toEqual(["GitHub, for CTRL"]);
    hub.reach.delete(second);
    await unchanged(a, () => a.engine.renew(MASTER, hub.token(REPO)), "An old token still works");
    await a.engine.disconnectSync();
    await unchanged(a, () => a.engine.renew(MASTER), "An old token still works");
    // Where there are two, the one that CTRL named itself is the one in use.
    await a.engine.save({ kind: "key", title: "CTRL sync token", secret: second, issuer: "github", tags: [] });
    const third = hub.token(REPO);
    await a.engine.connectSync(REPO, third);
    const all = Object.values((await inside(a)).items);
    expect(all.filter((i) => i.secret === third).map((i) => i.title)).toEqual(["CTRL sync token"]);
  });

  it("keeps the token of a repository that is not theirs from AIs", async () => {
    const { a } = await pair();
    await renew(a, "", { notMyRepo: true });
    const { noAgents, forSync } = (await a.engine.snapshot()).items.find((i) => i.title === "CTRL sync token")!;
    expect([noAgents, forSync]).toEqual([true, undefined]);
  });

  it("does not turn sync on again that somebody turned off meanwhile", async () => {
    const { a } = await pair();
    const token = swap();
    let off: Promise<void> | undefined;
    hub.after = (what) => { if (what.startsWith("PUT")) off ??= a.engine.disconnectSync(); };
    await expect(a.engine.renew(MASTER, token)).rejects.toThrow("has just changed");
    hub.after = undefined;
    await off;
    expect([(await inside(a)).former, (await a.engine.snapshot()).sync]).toEqual([undefined, {}]);
  });

  it("shows a way past a file that is behind the key of somebody else, with sync off", async () => {
    const { a } = await pair();
    await a.engine.disconnectSync();
    const other = await C.createKeys(NEXT, FAST, headerOf(JSON.parse(hub.text()!)));
    hub.put(JSON.stringify(await C.sealVault(other.header, other.vaultKey, await inside(a))));
    const token = swap();
    await renew(a);
    await expect(a.engine.connectSync(REPO, token)).rejects.toThrow("delete vault.ctrl");
    hub.repos.get(REPO)!.file = null;
    await a.engine.connectSync(REPO, token);
    await inStep(a);
  });

  it("does not ask twice about a token that GitHub does not know", async () => {
    const { a } = await pair();
    for (let i = 0; i < 3; i++) {
      const next = swap();
      await a.engine.connectSync(REPO, next);
      old = next;
    }
    const token = swap();
    // Whoever comes with too many of those is shut out for a while.
    let wrong = 0;
    const { fetch } = hub;
    hub.fetch = async (input, init) => {
      const known = hub.reach.has(new Headers(init?.headers).get("authorization")!.slice(7));
      if (wrong >= 3) return new Response("{}", { status: 403 });
      if (!known) wrong++;
      return fetch(input, init);
    };
    await unchanged(a, () => a.engine.renew(MASTER, token), "GitHub did not say");
    wrong = 0;
    await renew(a, token); // it goes on with the last one
    hub.fetch = fetch;
    vi.stubGlobal("fetch", fetch);
    await a.engine.syncNow(true);
    await inStep(a);
  });

  it("needs a token that can write there, before anything changes", async () => {
    const { a } = await pair();
    const token = swap();
    const { fetch } = hub;
    hub.fetch = async (input, init) => (init?.method === "PUT" ? new Response("{}", { status: 403 }) : fetch(input, init));
    await unchanged(a, () => a.engine.renew(MASTER, token), "can write contents");
    hub.fetch = fetch;
    hub.repos.get(REPO)!.isPrivate = false;
    await unchanged(a, () => a.engine.renew(MASTER, token), "public");
  });

  it("brings along what only the shared file has, also what comes while it works", async () => {
    const { a, b } = await pair();
    await b.engine.save(login({ title: "Only there", url: "https://there.example" }));
    await b.engine.syncNow(true);
    const token = swap();
    // Another device saves between the reading and the writing. Here it still has a way to do that.
    const own = await b.engine.backup();
    let once = true;
    hub.after = async (what) => {
      if (what !== "GET file" || !once) return;
      once = false;
      const vault = await inside(b, own);
      const { id } = Object.values(vault.items).find((i) => i.title === "Only there")!;
      vault.items.late = { ...vault.items[id]!, id: "late", title: "In between" };
      hub.put(JSON.stringify(await C.sealVault(headerOf(hub.text()), await keyOf(b), vault)));
    };
    await renew(a, token);
    expect(once).toBe(false);
    await inStep(a);
    expect(await titles(a)).toEqual(expect.arrayContaining(["Only there", "In between"]));
    expect((await inside(a, hub.text())).items.late!.title).toBe("In between");
  });

  it("wins over a device whose clock is far ahead", async () => {
    const { a, b } = await pair();
    const far = Date.now() + 9e10;
    const clock = vi.spyOn(Date, "now").mockReturnValue(far);
    const third = hub.token(REPO);
    await b.engine.connectSync(REPO, third);
    clock.mockRestore();
    await a.engine.syncNow(true);
    expect((await inside(a)).sync).toMatchObject({ token: third, at: far });
    hub.reach.delete(third);
    const token = swap();
    await renew(a, token);
    await inStep(a);
    expect([(await inside(a)).sync!.token, (await inside(a, hub.text())).sync!.token]).toEqual([token, token]);
  });

  it("asks who made what it cannot open, and who moved the sync", async () => {
    const { a, b, recoveryCode } = await pair();
    const copy = await a.engine.backup();
    await b.engine.save(login({ title: "Only there", url: "https://there.example" }));
    await b.engine.syncNow(true);
    // Whoever has an old copy and the token can lead away or shut out.
    const thief = device();
    await thief.engine.recover(recoveryCode, NEXT, copy);
    const theirs = hub.add("thief/box");
    await thief.engine.connectSync("thief/box", theirs);
    hub.put(hub.text("thief/box"));
    const token = swap();
    const [before, file] = [a.store.dump(), hub.text()];
    expect(await a.engine.renew(MASTER, token)).toEqual({ doubt: "moved", repo: "thief/box" });
    expect([a.store.dump() === before, hub.text() === file]).toEqual([true, true]);
    await renew(a, token, { notMyFile: true });
    await inStep(a);
    expect((await inside(a)).sync).toMatchObject({ repo: REPO, token });

    // The same with a key that nobody here knows.
    await renew(thief, "", { notMyRepo: true }).catch(() => undefined);
    await thief.engine.changePassword({ password: NEXT }, MASTER);
    await renew(thief, "", { notMyRepo: true });
    hub.put(await thief.engine.backup());
    old = token;
    const next = swap();
    expect(await a.engine.renew(MASTER, next)).toEqual({ doubt: "key" });
    const mine = contents(await inside(a));
    await renew(a, next, { notMyFile: true });
    await inStep(a);
    expect([contents(await inside(a)), contents(await inside(a, hub.text()))]).toEqual([mine, mine]);
    // Another vault that lies there is never written over.
    const other = device();
    await other.engine.create(MASTER);
    hub.put(await other.engine.backup());
    old = next;
    const last = swap();
    await unchanged(a, () => a.engine.renew(MASTER, last, { notMyFile: true }), "different vault");
  });

  it("does not take a token that the sync has used under the old key", async () => {
    const { a } = await pair();
    // CTRL notices a new key on the page of GitHub and keeps it. Alone, that is no use of it.
    const token = swap();
    const noticed = await a.engine.save({ kind: "key", title: "GitHub key", url: "https://github.com/settings/personal-access-tokens", secret: token, tags: [] });
    const entry = (await a.engine.snapshot()).items.find((i) => i.title === "CTRL sync token")!;
    const other = hub.token(REPO);
    await a.engine.save({ ...(await a.engine.item(entry.id)), secret: other }, entry.id); // here the sync goes on with it
    await a.engine.syncNow(true);
    await unchanged(a, () => a.engine.renew(MASTER, other), "had that token before");
    hub.reach.delete(other);
    await renew(a, token);
    await inStep(a);
    expect((await a.engine.item(noticed)).secret).toBe(token);
  });
});

describe("a new key, and something stops CTRL", () => {
  // Counts what goes to disk and to the session. At one of them everything stops: before it is
  // done, or right after, when only the answer is lost.
  class Fragile implements Store {
    static left = Infinity;
    static after = false;
    constructor(private readonly inner: MemoryStore) {}
    private async write(task: () => Promise<void>) {
      const stops = --Fragile.left < 0;
      if (stops && !Fragile.after) throw new Error("stopped");
      if (Fragile.left < -1) throw new Error("stopped"); // nothing works any more after that
      await task();
      if (stops) throw new Error("stopped");
    }
    get = <T>(key: string) => this.inner.get<T>(key);
    set = (values: Record<string, unknown>) => this.write(() => this.inner.set(values));
    remove = (...keys: string[]) => this.write(() => this.inner.remove(...keys));
  }
  const copyOf = (store: MemoryStore) => Object.assign(new MemoryStore(), { data: new Map(store.data) });
  beforeEach(() => { [Fragile.left, Fragile.after] = [Infinity, false]; });

  // Each round starts from the same devices and the same GitHub.
  async function rounds(sync: boolean, stopAt: (n: number) => void, over: () => boolean, clear: () => void) {
    const { a, b } = await pair();
    await b.engine.save(login({ title: "Only there", url: "https://there.example" }));
    await b.engine.syncNow(true);
    if (!sync) await a.engine.syncNow(true).then(() => a.engine.disconnectSync());
    await a.engine.save(login({ title: "Only here", url: "https://here.example" }));
    const token = swap();
    const [file, wanted] = [hub.text(), [...new Set([...(await titles(a)), "Only there", "Only here"])].sort()];
    const [data, open] = [a.store, a.session];
    const seen = { old: 0, fresh: 0 };
    for (let n = 0; n < 200; n++) {
      const [store, session] = [copyOf(data), copyOf(open)];
      hub.put(file);
      stopAt(n);
      const got = await new Engine(new Fragile(store), new Fragile(session), { kdf: FAST }).renew(MASTER, sync ? token : "").then(isKit, () => undefined);
      const done = !over();
      clear();
      const isNew = Boolean(headerOf(await store.get("vault")).keyAt);
      if (got) expect(isNew).toBe(true);
      seen[isNew ? "fresh" : "old"]++;
      // The browser goes on with what the session has, or it has started anew.
      for (const kept of [session, new MemoryStore()]) {
        const again = { store: copyOf(store), session: copyOf(kept), engine: null as unknown as Engine };
        again.engine = new Engine(again.store, again.session, { kdf: FAST });
        if ((await again.engine.snapshot()).state === "locked") await again.engine.unlock(MASTER);
        // It is whole, whichever key it has, and can go on from there.
        if (!isNew) isKit(await again.engine.renew(MASTER, sync ? token : ""));
        expect(await titles(again)).toEqual(wanted);
        if (sync) {
          await again.engine.syncNow(true);
          expect(Object.keys((await inside(again, hub.text())).items)).toEqual(Object.keys((await inside(again)).items));
        }
        const { recoveryCode } = await again.engine.newRecoveryCode({ password: MASTER }); // whoever never saw the code
        const c = device();
        await c.engine.recover(recoveryCode, NEXT, await again.engine.backup(), true);
        expect(await titles(c)).toEqual(wanted);
        hub.put(file);
      }
      if (done) return { ...seen, rounds: n };
    }
    throw new Error("It never ends.");
  }

  it.each([true, false])("opens after a stop at any write, with sync: %s", async (sync) => {
    for (const after of [false, true]) {
      const { old: before, fresh, rounds: writes } = await rounds(
        sync,
        (n) => { [Fragile.left, Fragile.after] = [n, after]; },
        () => Fragile.left < 0,
        () => { Fragile.left = Infinity; },
      );
      expect([before > 0, fresh > 1, writes > 3]).toEqual([true, true, true]);
    }
  });

  it("opens after GitHub stops answering at any request, also when only the answer was lost", async () => {
    for (const when of ["before", "after"] as const) {
      let left = Infinity;
      const { rounds: requests } = await rounds(
        true,
        (n) => { left = n; hub[when] = () => { if (--left < 0) throw new TypeError("offline"); }; },
        () => left < 0,
        () => { hub[when] = undefined; },
      );
      expect(requests).toBeGreaterThanOrEqual(4);
    }
  });

  it("keeps what is saved here meanwhile, and stops when it is locked or its password changes", async () => {
    const { a } = await pair();
    const token = swap();
    const [data, open, file] = [a.store, a.session, hub.text()];
    const at = async (n: number, task: (engine: Engine) => Promise<unknown>) => {
      const d = { store: copyOf(data), session: copyOf(open), engine: null as unknown as Engine };
      d.engine = new Engine(d.store, d.session, { kdf: FAST });
      hub.put(file);
      let [left, done] = [n, Promise.resolve<unknown>(undefined)];
      hub.before = () => (left-- === 0 ? (done = task(d.engine)) : undefined);
      const got = await d.engine.renew(MASTER, token).then(() => "done", (error: Error) => error.message);
      hub.before = undefined; // first, or the sync after it could still start one that nobody waits for
      await done;
      return { d, got, met: left < 0 };
    };
    let n = 0;
    for (; ; n++) {
      const { d, got, met } = await at(n, (engine) => engine.save(login({ title: "Meanwhile", url: "https://meanwhile.example" })));
      expect(got).toBe("done");
      if (!met) break;
      expect(await titles(d)).toContain("Meanwhile");
    }
    // The last requests are those of the sync after it.
    for (let i = 0; i < n; i++) {
      const locked = await at(i, (engine) => engine.lock());
      if (!locked.met) break; // that one came later, with the sync
      const isNew = Boolean(headerOf(await locked.d.store.get("vault")).keyAt);
      expect([(await locked.d.engine.snapshot()).state, locked.got]).toEqual(["locked", isNew ? "done" : "CTRL is locked."]);
      await locked.d.engine.unlock(MASTER);
      const changed = await at(i, (engine) => engine.changePassword({ password: MASTER }, NEXT));
      if (!changed.met) break;
      if (changed.got !== "done") expect([changed.got, headerOf(await changed.d.store.get("vault")).keyAt]).toEqual([expect.stringContaining("just changed somewhere else"), undefined]);
      await changed.d.engine.lock();
      await changed.d.engine.unlock(NEXT);
    }
    expect(n).toBeGreaterThanOrEqual(4);
  });
  it("sees a password that changes right after the old one was checked", async () => {
    const { a } = await full();
    const prove = a.engine.prove.bind(a.engine);
    let left = 1;
    a.engine.prove = async (proof) => {
      await prove(proof);
      if (left-- === 1) await a.engine.changePassword({ password: MASTER }, NEXT);
    };
    await expect(a.engine.renew(MASTER)).rejects.toThrow("just changed somewhere else");
    await a.engine.lock();
    await expect(a.engine.unlock(MASTER)).rejects.toThrow();
    await a.engine.unlock(NEXT);
  });
});

describe("the other devices after a new key", () => {
  const joined = (got: Joined) => ("elsewhere" in got ? `It asks about ${got.elsewhere}` : got);
  const offline = async (d: Device, task: () => Promise<unknown>) => {
    hub.before = () => { throw new TypeError("offline"); };
    await task();
    await d.engine.syncNow();
    hub.before = undefined;
  };

  it("say why they stopped, and come back with everything that only they have", async () => {
    const { a, b, id } = await pair();
    await b.engine.enableDevice("hello", "c2FsdA==", HELLO, { password: MASTER });
    await a.engine.syncNow(true);
    await offline(b, async () => {
      await b.engine.save(login({ title: "Only on B", url: "https://b.example" }));
      await b.engine.patch(id, { notes: "from B" });
    });
    await renew(a, swap());
    await a.engine.save(login({ title: "Later on A", url: "https://a.example" }));
    await a.engine.syncNow(true);
    const file = hub.text();
    await b.engine.syncNow();
    expect((await b.engine.snapshot()).sync).toMatchObject({ error: expect.stringContaining("rejected the sync token"), way: "token", pending: true });
    expect([await titles(b).then((all) => all.includes("Only on B")), hub.text() === file]).toEqual([true, true]);
    // It opens as before, and still saves for itself.
    await b.engine.lock();
    await b.engine.unlockWithDevice(HELLO);
    await b.engine.save(login({ title: "Then on B", url: "https://then.example" }));

    const mine = await b.engine.activity();
    const code = await a.engine.setupCode(MASTER);
    expect(await b.engine.join(code, MASTER)).toEqual({ came: 3, hello: true });
    await inStep(b);
    await a.engine.syncNow(true);
    for (const d of [a, b]) expect(await titles(d)).toEqual(expect.arrayContaining(["Only on B", "Then on B", "Later on A"]));
    expect([contents(await inside(b)), toBase64(await keyOf(b))]).toEqual([contents(await inside(a)), toBase64(await keyOf(a))]);
    expect((await b.engine.item(id)).notes).toBe("from B");
    expect(await b.engine.activity()).toEqual(mine);
    // What opens it is the new key, also here.
    expect(await b.engine.snapshot()).toMatchObject({ device: false, waiting: 0 });
    await b.engine.lock();
    await expect(b.engine.unlockWithDevice(HELLO)).rejects.toThrow("not set up");
    await b.engine.unlock(MASTER);
    expect(await b.engine.join(code, MASTER)).toEqual({ came: 0, hello: false }); // once more does no harm
  });

  it("come back locked too, with what they noticed, and with a password that has changed since", async () => {
    const { a, b } = await pair();
    await b.engine.lock();
    await b.engine.seal({ type: "login", url: "https://sealed.example/login", username: "ana", secret: "Sealed-4!", at: Date.now() });
    await renew(a, swap());
    await a.engine.changePassword({ password: MASTER }, NEXT);
    const code = await a.engine.setupCode(NEXT);
    const before = b.store.dump();
    await expect(b.engine.join(code, MASTER)).rejects.toThrow(C.WrongKeyError);
    expect([b.store.dump() === before, (await b.engine.snapshot()).state]).toEqual([true, "locked"]);
    expect(await b.engine.join(code, NEXT)).toEqual({ came: 1, hello: false });
    await inStep(b);
    expect(await titles(b)).toContain("sealed.example");
    await a.engine.syncNow(true);
    expect(await titles(a)).toContain("sealed.example");
    await b.engine.lock();
    await expect(b.engine.unlock(MASTER)).rejects.toThrow(C.WrongKeyError);
    await b.engine.unlock(NEXT);
  });

  it("keep both when the same entry changed on two of them", async () => {
    const { a, b, id } = await pair();
    await offline(b, () => b.engine.patch(id, { secret: "From-B-1!" }));
    await renew(a, swap());
    await a.engine.patch(id, { secret: "From-A-2!" });
    expect(joined(await b.engine.join(await a.engine.setupCode(MASTER), MASTER))).toMatchObject({ came: 1 });
    await inStep(b);
    await a.engine.syncNow(true);
    for (const { engine } of [a, b]) {
      const { secret, history } = await engine.item(id);
      expect([secret, history!.map((h) => h.secret)]).toEqual(["From-A-2!", expect.arrayContaining(["From-B-1!"])]);
    }
  });

  it.each(["open", "locked"])("say so and come back whatever somebody wrote as former keys, %s", async (state) => {
    const { a, b } = await pair();
    // Whoever has the old copy still gets to the shared file.
    const vault = await inside(a, hub.text());
    Object.assign(vault, { former: ["+", 7, null, "AAAA", { a: 1 }, toBase64(await keyOf(a))] });
    hub.put(JSON.stringify(await C.sealVault(headerOf(hub.text()), await keyOf(a), vault)));
    await a.engine.syncNow(true);
    expect(joined(await b.engine.join(await a.engine.setupCode(MASTER), MASTER))).toMatchObject({ came: 0 });
    await b.engine.syncNow(true);
    await b.engine.save(login({ title: "Only on B", url: "https://b.example" }));
    const token = swap();
    await renew(a, token);
    await inStep(a);
    await expect(b.engine.connectSync(REPO, token)).rejects.toThrow("This vault got a new key on another device.");
    if (state === "locked") await b.engine.lock();
    expect(joined(await b.engine.join(await a.engine.setupCode(MASTER), MASTER))).toMatchObject({ came: 1 });
    await inStep(b);
    expect((await inside(b)).former).toHaveLength(1);
  });

  it.each([["a word", "soon"], ["an object", {}], ["the last one there is", 1e300]])("say so when somebody wrote %s as the time of the key", async (_, keyAt) => {
    const { a, b } = await pair();
    hub.put(JSON.stringify(await C.sealVault({ ...headerOf(hub.text()), keyAt: keyAt as number }, await keyOf(a), await inside(a, hub.text()))));
    // A new device takes over what it finds there, and then it makes the new key.
    const c = device();
    await c.engine.join(await a.engine.setupCode(MASTER), MASTER);
    const token = swap();
    await renew(c, token);
    await inStep(c);
    expect(Math.abs(headerOf(await c.store.get("vault")).keyAt! - Date.now())).toBeLessThan(60_000);
    await expect(b.engine.connectSync(REPO, token)).rejects.toThrow("This vault got a new key on another device.");
  });

  it("may miss a key in between, and may have made one of their own", async () => {
    const { a, b } = await pair();
    const c = device();
    await c.engine.join(await a.engine.setupCode(MASTER), MASTER);
    const token = swap();
    await renew(a, token);
    await inStep(a);
    old = token;
    // B makes a key too, from what it still has. It says that somebody else did.
    const next = swap();
    expect(await b.engine.renew(MASTER, next)).toEqual({ doubt: "key" });
    await renew(b, next, { notMyFile: true });
    await b.engine.save(login({ title: "Only on B", url: "https://b.example" }));
    await b.engine.syncNow(true);
    // A cannot open that, and writes nothing over it.
    const file = hub.text();
    await a.engine.save(login({ title: "Only on A", url: "https://a.example" }));
    await a.engine.syncNow();
    expect((await a.engine.snapshot()).sync).toMatchObject({ way: "token" });
    await expect(a.engine.connectSync(REPO, next)).rejects.toThrow("got a new key on another device");
    expect(hub.text() === file).toBe(true);
    expect(joined(await a.engine.join(await b.engine.setupCode(MASTER), MASTER))).toMatchObject({ came: 1 });
    await inStep(a);
    expect((await inside(a)).former).toHaveLength(2);
    // C had neither of the two. Locked, only the former keys in the file open what it has.
    await offline(c, () => c.engine.save(login({ title: "Only on C", url: "https://c.example" })));
    await c.engine.lock();
    expect(joined(await c.engine.join(await a.engine.setupCode(MASTER), MASTER))).toMatchObject({ came: 1 });
    await inStep(c);
    for (const { engine } of [a, b]) await engine.syncNow(true);
    for (const d of [a, b, c]) expect(await titles(d)).toEqual(expect.arrayContaining(["Only on A", "Only on B", "Only on C"]));
  });

  it("go to another repository only with their own password and a yes to its name", async () => {
    const { a, b } = await pair();
    hub.reach.delete(old);
    await a.engine.disconnectSync();
    await renew(a);
    const token = hub.add("me/second");
    await a.engine.connectSync("me/second", token);
    const code = await a.engine.setupCode(MASTER);
    const before = b.store.dump();
    expect(await b.engine.join(code, MASTER)).toEqual({ elsewhere: "me/second" });
    expect(b.store.dump() === before).toBe(true);
    expect(await b.engine.join(code, MASTER, "me/second")).toEqual({ came: 0, hello: false });
    expect((await inside(b)).sync).toMatchObject({ repo: "me/second", token });
    // With another password it takes that of this device first.
    const c = device();
    await c.engine.join(await a.engine.setupCode(MASTER), MASTER);
    await c.engine.changePassword({ password: MASTER }, NEXT);
    await c.engine.disconnectSync();
    await expect(c.engine.join(await a.engine.setupCode(MASTER), MASTER)).rejects.toThrow("First change the master password here");
    await c.engine.lock();
    await expect(c.engine.join(await a.engine.setupCode(MASTER), MASTER)).rejects.toThrow("Open it with its own master password");
  });

  it("do not go back to an old key", async () => {
    const { a, b } = await pair();
    // B still has a token that works, so its own code opens the old file.
    const code = await b.engine.setupCode(MASTER);
    const file = hub.text();
    await a.engine.renew(MASTER, "", { notMyRepo: true });
    hub.put(file);
    const before = a.store.dump();
    await expect(a.engine.join(code, MASTER)).rejects.toThrow("before this vault got its new key");
    expect(a.store.dump() === before).toBe(true);
  });

  it("bring what they synced under the old key once, when the sync is turned on again", async () => {
    const { a, b } = await pair();
    await a.engine.disconnectSync();
    await b.engine.save(login({ title: "Only there", url: "https://there.example" }));
    await b.engine.syncNow(true);
    hub.reach.delete(old);
    await renew(a);
    // The old file may hold a token that this device never saw, and that one has to be gone too.
    hub.reach.set(old, [REPO]);
    const third = hub.token(REPO);
    await b.engine.connectSync(REPO, third);
    hub.reach.delete(old);
    const token = hub.token(REPO);
    await expect(a.engine.connectSync(REPO, token)).rejects.toThrow("An old token still works");
    await expect(a.engine.connectSync(REPO, third)).rejects.toThrow("had that token before");
    hub.reach.delete(third);
    await a.engine.connectSync(REPO, token);
    await inStep(a);
    expect(await titles(a)).toContain("Only there");
    // From then on nothing that comes under the old key counts. Only a thief writes that.
    const stale = await inside(b);
    const some = Object.values(stale.items)[0]!;
    stale.items.trap = { ...some, id: "trap", title: "Trap", updatedAt: Date.now() + 1e6 };
    hub.put(JSON.stringify(await C.sealVault(headerOf(await b.store.get("vault")), await keyOf(b), stale)));
    await a.engine.syncNow(true);
    expect([(await titles(a)).includes("Trap"), "trap" in (await inside(a, hub.text())).items]).toEqual([false, false]);
  });

  it("ask GitHub only now and then about a token that it does not take", async () => {
    const { b } = await pair();
    hub.reach.delete(old);
    hub.asked = [];
    for (let i = 0; i < 5; i++) await b.engine.syncNow();
    expect(hub.asked).toHaveLength(1);
    await expect(b.engine.syncNow(true)).rejects.toThrow("rejected the sync token"); // somebody pressed the button
    expect(hub.asked).toHaveLength(2);
    // The same one can work again only here. Then everything goes on.
    hub.reach.set(old, [REPO]);
    await b.engine.syncNow(true);
    await b.engine.syncNow();
    expect(hub.asked.length).toBeGreaterThan(5);
    await inStep(b);
  });
});

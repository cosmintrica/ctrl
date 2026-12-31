import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromBase64 } from "../src/core/bytes";
import * as C from "../src/core/crypto";
import { Engine, LockedError } from "../src/core/engine";
import { findFor } from "../src/core/tools";
import { mergeItem, type Draft, type Item, type LoginEvent, type Vault } from "../src/core/vault";
import { device, FakeGitHub, FAST, login, MASTER, MemoryStore } from "./helpers";

const setup = async () => {
  const d = device();
  const { recoveryCode } = await d.engine.create(MASTER);
  return { ...d, recoveryCode };
};

let hub: FakeGitHub;
const newHub = () => {
  hub = new FakeGitHub();
  vi.stubGlobal("fetch", hub.fetch);
};
beforeEach(newHub);
afterEach(() => vi.unstubAllGlobals());

const pair = async () => {
  const a = await setup();
  await a.engine.save(login());
  await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
  const code = await a.engine.setupCode(MASTER);
  const b = device();
  await b.engine.join(`Setup code:\n${code}\n`, MASTER);
  return { a, b, code };
};

describe("vault lifecycle", () => {
  it("creates, locks and unlocks without leaking anything to disk", async () => {
    const { engine, store, session } = await setup();
    const id = await engine.save(login({ notes: "very private" }));
    const disk = store.dump();
    for (const secret of ["Xy7!kLm2@pQr9", "very private", "martin", "github", MASTER])
      expect(disk.toLowerCase()).not.toContain(secret.toLowerCase());
    await engine.lock();
    expect(session.dump()).toBe("");
    expect(await engine.snapshot()).toMatchObject({ state: "locked", items: [] });
    await expect(engine.item(id)).rejects.toThrow(LockedError);
    await expect(engine.unlock("wrong password here")).rejects.toThrow();
    await engine.unlock(MASTER);
    expect((await engine.item(id)).secret).toBe("Xy7!kLm2@pQr9");
  });
  it("is simply locked for what waited while somebody locked it", async () => {
    const { engine } = await setup();
    await engine.save(login());
    // All of them start while it is open. The first one takes a while, and the lock is next.
    const [, , seen] = await Promise.all([engine.save(login({ title: "Another one" })), engine.lock(), engine.snapshot(), engine.checkStaleKeys()]);
    expect(seen).toMatchObject({ state: "locked", items: [], spares: { paper: false } });
  });
  it("refuses a weak master password and a second vault", async () => {
    const { engine } = device();
    await expect(engine.create("short")).rejects.toThrow("10");
    await expect(engine.create("parola123456")).rejects.toThrow("easy");
    await engine.create(MASTER);
    await expect(engine.create(MASTER)).rejects.toThrow("already");
  });
  it("recovers with the code, here and from a backup on a new device", async () => {
    const { engine, recoveryCode } = await setup();
    await engine.save(login());
    const backup = await engine.backup();
    await engine.lock();
    await engine.recover(recoveryCode, "bokari-lunefa-tosemi-12");
    await engine.lock();
    await expect(engine.unlock(MASTER)).rejects.toThrow();
    await engine.unlock("bokari-lunefa-tosemi-12");
    const fresh = device();
    await fresh.engine.recover(recoveryCode, MASTER, backup);
    expect((await fresh.engine.snapshot()).items).toHaveLength(1);
    await fresh.engine.lock();
    await fresh.engine.unlock(MASTER);
  });
  it("changes the master password and the recovery code", async () => {
    const { engine, recoveryCode } = await setup();
    await expect(engine.changePassword({ password: "nope-" + "nope-nope" }, MASTER)).rejects.toThrow();
    await engine.changePassword({ password: MASTER }, "bokari-lunefa-tosemi-12");
    const { recoveryCode: next } = await engine.newRecoveryCode({ password: "bokari-lunefa-tosemi-12" });
    await engine.lock();
    await expect(engine.recover(recoveryCode, MASTER)).rejects.toThrow();
    await engine.recover(next, MASTER);
  });
  it("unlocks with a device secret", async () => {
    const { engine } = await setup();
    const prf = btoa("x".repeat(32));
    await engine.enableDevice("cred", "salt", prf, { password: MASTER });
    await engine.lock();
    await expect(engine.unlockWithDevice(btoa("y".repeat(32)))).rejects.toThrow();
    await engine.unlockWithDevice(prf);
    expect((await engine.snapshot()).state).toBe("open");
  });
  it("turns the device secret off only for who knows the master password", async () => {
    const { engine } = await setup();
    const prf = btoa("x".repeat(32));
    await engine.enableDevice("cred", "salt", prf, { password: MASTER });
    // One click would lock out somebody who forgot it and comes in with their finger every day.
    for (const given of ["", "not-it", undefined, { prf }]) await expect(engine.disableDevice(given as string)).rejects.toThrow();
    expect((await engine.snapshot()).device).toBeTruthy();
    // They choose a new one with that finger first.
    await engine.changePassword({ prf }, "bokari-lunefa-tosemi-12");
    await engine.disableDevice("bokari-lunefa-tosemi-12");
    expect((await engine.snapshot()).device).toBeFalsy();
  });
  it("keeps every change when many arrive at once", async () => {
    const { engine } = await setup();
    await Promise.all(Array.from({ length: 25 }, (_, i) => engine.save(login({ username: `u${i}` }))));
    expect((await engine.snapshot()).items).toHaveLength(25);
  });
});

describe("filling pages", () => {
  it("gives each step of a login only what it needs", async () => {
    const { engine } = await setup();
    const id = await engine.save(login({ totp: "JBSWY3DPEHPK3PXP" }));
    const page = "https://github.com/login";
    expect(await engine.fill(id, page, "name")).toEqual({ username: "martin", secret: "", code: "" });
    expect(await engine.fill(id, page, "password")).toEqual({ username: "martin", secret: "Xy7!kLm2@pQr9", code: "" });
    expect(await engine.fill(id, page, "code")).toEqual({ username: "martin", secret: "", code: expect.stringMatching(/^\d{6}$/) });
  });
  it("gives a password only to the site it belongs to", async () => {
    const { engine } = await setup();
    const id = await engine.save(login({ totp: "JBSWY3DPEHPK3PXP" }));
    expect(await engine.match("https://github.com/login")).toMatchObject([{ id, username: "martin" }]);
    expect(JSON.stringify(await engine.match("https://github.com"))).not.toContain("Xy7");
    await expect(engine.fill(id, "https://github.com.evil.ro", "password")).rejects.toThrow("another site");
    await expect(engine.fill(id, "http://github.com", "password")).rejects.toThrow("another site");
  });
  it("names a project that is closed to AIs only where a hand was seen", async () => {
    const { engine } = await setup();
    const uses = [{ item: await engine.save(login()), at: 1 }];
    await engine.save({ kind: "project", title: "Zebra", noAgents: true, uses, tags: [] });
    await engine.save({ kind: "project", title: "Giraffe", uses, tags: [] });
    const named = async (hand: boolean) => (await engine.match("https://github.com/login", hand)).flatMap(({ projects }) => projects).sort();
    expect([await named(false), await named(true)]).toEqual([["Giraffe"], ["Giraffe", "Zebra"]]);
  });
});

const capture = (extra: Partial<LoginEvent> = {}): LoginEvent => ({
  type: "login", url: "https://github.com/login", username: "martin", secret: "typed-later", at: Date.now(), ...extra,
});

describe("editing", () => {
  it("keeps what changed elsewhere while an editor was open", async () => {
    const { engine } = await setup();
    const id = await engine.save(login({ notes: "old", tags: ["one"] }));
    const opened = await engine.item(id);
    const draft = { ...structuredClone(opened), notes: "from the editor" };
    // Meanwhile a page changed the password, and another device added the code.
    await engine.apply(await engine.plan(capture({ secret: "New-Pass-1", at: Date.now() + 5 })));
    await engine.patch(id, { totp: "JBSWY3DPEHPK3PXP", tags: ["one", "two"] });
    await engine.save(draft, id, opened);
    expect(await engine.item(id)).toMatchObject({ secret: "New-Pass-1", totp: "JBSWY3DPEHPK3PXP", tags: ["one", "two"], notes: "from the editor" });
    // The editor still decides about what it changed, removals included.
    const again = await engine.item(id);
    await engine.patch(id, { favorite: true });
    await engine.save({ ...again, secret: "By-Hand-1", totp: undefined }, id, again);
    const item = await engine.item(id);
    expect(item).toMatchObject({ secret: "By-Hand-1", favorite: true });
    expect(item.totp).toBeUndefined();
    expect(item.history!.map((h) => h.secret)).toEqual(["By-Hand-1", "New-Pass-1", "Xy7!kLm2@pQr9"].slice(1));
  });
  it("refuses an old copy instead of writing it back", async () => {
    const { engine } = await setup();
    const id = await engine.save(login());
    const draft = { ...(await engine.item(id)), notes: "from the editor" };
    await engine.patch(id, { secret: "New-Pass-1" });
    await expect(engine.save(draft, id)).rejects.toThrow("changed");
    expect((await engine.item(id)).secret).toBe("New-Pass-1");
    await engine.used(id); // opening the site is not a change
    await engine.save({ ...(await engine.item(id)), notes: "fresh" }, id);
  });
  it("never loses a save from another tab", async () => {
    // What browsers have as navigator.locks: one holder at a time, on all tabs.
    let last: Promise<unknown> = Promise.resolve();
    const request = (_: string, run: () => Promise<unknown>) => (last = last.then(run, run));
    vi.stubGlobal("navigator", { locks: { request } });
    const { engine, store } = await setup();
    const tab = new Engine(store, new MemoryStore(), { kdf: FAST });
    await tab.unlock(MASTER);
    for (let i = 0; i < 5; i++)
      await Promise.all([engine, tab].map((e, n) => e.save(login({ title: `${n}-${i}`, url: `https://${n}${i}.ro` }))));
    await Promise.all([engine.setSettings({ notify: false }), tab.setSettings({ askIssuers: false })]);
    for (const e of [engine, tab]) {
      const { items, settings } = await e.snapshot();
      expect(items).toHaveLength(10);
      expect(settings).toMatchObject({ notify: false, askIssuers: false });
    }
  });
  it("shows nothing that is past its time, also where nothing was saved since", async () => {
    const { a, b } = await pair();
    const [gone, kept] = [await a.engine.save(login({ title: "Old", url: "https://old.ro" })), await a.engine.save(login({ title: "Late", url: "https://late.ro" }))];
    const start = Date.now();
    const clock = vi.spyOn(Date, "now");
    const after = (days: number) => void clock.mockReturnValue(start + days * 86_400_000);
    const trash = async (engine: Engine) => (await engine.snapshot()).items.filter((i) => i.deletedAt).map((i) => i.title);
    try {
      after(1);
      await a.engine.trash(gone);
      await a.engine.note({ by: "you", did: "copied", item: kept });
      after(20);
      await a.engine.trash(kept);
      await a.engine.syncNow(true);
      await b.engine.syncNow(true);
      after(32);
      for (const { engine } of [a, b]) await engine.lock().then(() => engine.unlock(MASTER));
      expect([await trash(a.engine), await trash(b.engine)]).toEqual([["Late"], ["Late"]]);
      // The other devices hear of it, and nobody writes for ever.
      await a.engine.syncNow(true);
      await b.engine.syncNow(true);
      const { sha } = hub.file!;
      for (const { engine } of [a, b]) await engine.syncNow(true);
      expect(hub.file!.sha).toBe(sha);
      expect(await a.engine.activity({})).toContainEqual(expect.objectContaining({ did: "copied" }));
      after(182);
      await a.engine.lock().then(() => a.engine.unlock(MASTER));
      expect([await trash(a.engine), await a.engine.activity({})]).toEqual([[], []]);
    } finally {
      clock.mockRestore();
    }
  });
  it("is black after an update when nobody chose a theme", async () => {
    const { engine, store } = device();
    const theme = async () => (await engine.settings()).theme;
    expect(await theme()).toBe("dark");
    // As CTRL 2.3 wrote it down with another change, and as somebody chose it there.
    await store.set({ settings: { theme: "system", notify: false } });
    expect(await engine.settings()).toMatchObject({ theme: "dark", light: "ice", notify: false });
    await engine.setSettings({ theme: "system" });
    expect(await theme()).toBe("system");
    await engine.setSettings({ notify: true });
    expect(await theme()).toBe("system");
    await store.set({ settings: { theme: "light" } });
    expect(await theme()).toBe("light");
  });
});

describe("the secret key", () => {
  const NEXT = "bokari-lunefa-tosemi-12";
  // The browser can stop the worker after any write. What is on disk then must
  // still open, with the old password or the new one.
  const restart = (store: MemoryStore) => new Engine(store, new MemoryStore(), { kdf: FAST });
  const stopAfter = async (store: MemoryStore, writes: number, run: () => Promise<unknown>) => {
    const real = store.set.bind(store);
    store.set = async (values) => {
      if (writes-- <= 0) throw new Error("stopped");
      return real(values);
    };
    await run().catch(() => undefined);
    store.set = real;
  };
  it("is saved in one step with a new vault", async () => {
    for (let writes = 0; writes < 4; writes++) {
      const { engine, store } = device();
      await stopAfter(store, writes, () => engine.create(MASTER));
      const again = restart(store);
      if ((await again.snapshot()).state === "new") expect(writes).toBe(0);
      else await again.unlock(MASTER);
    }
  });
  it("is saved in one step with the password of another device", async () => {
    for (let writes = 0; writes < 4; writes++) {
      newHub();
      const a = await setup();
      await a.engine.connectSync("me/ctrl-vault", hub.token);
      const c = device(); // makes a secret key of its own
      await c.engine.recover(a.recoveryCode, NEXT, await a.engine.backup());
      await c.engine.syncNow();
      await stopAfter(a.store, writes, () => a.engine.syncNow());
      const again = restart(a.store);
      await again.unlock(writes ? NEXT : MASTER);
    }
  });
  it("is never empty after a recovery, and a vault that was locked with an empty one is repaired", async () => {
    const { engine, store, recoveryCode } = await setup();
    await engine.save(login());
    const kept = async (e: Engine) => {
      expect(fromBase64((await store.get<string>("secretKey"))!)).toHaveLength(32);
      await e.lock();
      await e.unlock(NEXT);
      expect((await e.snapshot()).items).toHaveLength(1);
    };
    await store.remove("secretKey");
    await engine.recover(recoveryCode, NEXT);
    await kept(engine);
    // What the first version wrote in that case.
    const container = C.parseContainer(await store.get("vault"));
    const header = C.parseHeader(container);
    const key = await C.openWithRecovery(header, recoveryCode);
    const empty = await C.rewrapPassword(header, key, new Uint8Array(0), NEXT);
    await store.set({ vault: await C.sealVault(empty, key, await C.unsealVault(container, key)), secretKey: "" });
    const again = restart(store);
    await again.unlock(NEXT);
    await kept(again);
  });
  it("is refused by sync and by a second device when it is damaged", async () => {
    const { engine, store } = await setup();
    await engine.connectSync("me/ctrl-vault", hub.token);
    const good = await store.get<string>("secretKey");
    await store.set({ secretKey: "" });
    await expect(engine.connectSync("me/ctrl-vault", hub.token)).rejects.toThrow("master password");
    await store.set({ secretKey: good });
    // Another device lost its secret key and locked the file with the password alone.
    const local = C.parseContainer(await store.get("vault"));
    const header = C.parseHeader(local);
    const key = await C.openWithPassword(header, MASTER, fromBase64(good!));
    const body = await C.unsealVault<object>(local, key);
    const bad = await C.rewrapPassword(header, key, new Uint8Array(0), NEXT);
    hub.file = { sha: "x", content: btoa(JSON.stringify(await C.sealVault(bad, key, { ...body, secretKey: "" }))) };
    await engine.syncNow();
    expect((await engine.snapshot()).sync.error).toBeUndefined();
    await engine.lock();
    await engine.unlock(MASTER);
    const other = device();
    const remote = JSON.parse(atob(hub.file!.content)) as C.Container;
    expect((await C.unsealVault<{ secretKey: string }>(remote, key)).secretKey).toBe(good);
    await expect(C.openWithPassword(C.parseHeader(remote), MASTER, fromBase64(good!))).resolves.toEqual(key);
    expect((await other.engine.snapshot()).state).toBe("new");
  });
});

describe("captures while locked", () => {
  it("are unreadable on disk and appear after unlocking", async () => {
    const { engine, store } = await setup();
    await engine.lock();
    await engine.seal(capture({ url: "https://a.ro/login", username: "eu", secret: "plain-secret", at: 5 }));
    await engine.seal({ type: "seen", url: "https://b.ro", at: 6 });
    expect(store.dump()).not.toContain("plain-secret");
    expect(store.dump()).not.toContain("a.ro");
    expect((await engine.snapshot()).waiting).toBe(2);
    await engine.unlock(MASTER);
    const after = await engine.snapshot();
    expect(after).toMatchObject({ waiting: 0, items: [{ title: "a.ro", username: "eu" }], found: [{ title: "b.ro" }] });
  });
  it("say nothing in the stores about who uses what", async () => {
    const { engine, store, session } = await setup();
    await engine.lock();
    const row = { by: "claude", did: "worked", url: "https://a.ro/", user: "ana.pop@mail.ro", signedIn: true } as const;
    for (const user of [row.user, row.user, "ion@mail.ro"]) await engine.note({ ...row, user });
    await engine.seal({ type: "seen", url: "https://b.ro/", username: row.user, at: 6 });
    expect(await session.get("sealedUses")).toHaveLength(2);
    expect(store.dump() + session.dump()).not.toMatch(/ana\.pop|ion@mail/);
    await engine.unlock(MASTER);
    // A page can say another name each time. That is still one row, with the first of them.
    expect((await engine.activity({})).map(({ user, times }) => [user, times])).toEqual([["ana.pop@mail.ro", 2]]);
  });
  it("become an entry, or the name of one, when the person says so", async () => {
    const { engine } = await setup();
    const url = "https://b.ro/";
    await engine.seen({ type: "seen", url, at: 6 });
    const id = await engine.keepFound("https://b.ro");
    expect((await engine.snapshot()).found).toEqual([]);
    await engine.seen({ type: "seen", url, username: "ana@mail.ro", at: 7 });
    expect((await engine.item(id)).username).toBeUndefined();
    expect((await engine.snapshot()).found).toMatchObject([{ username: "ana@mail.ro", kept: id }]);
    // The person saw another name than the one that stands there by now, or none.
    for (const seen of [undefined, "ion@mail.ro"]) await expect(engine.keepFound("https://b.ro", seen)).rejects.toThrow("another name");
    expect((await engine.item(id)).username).toBeUndefined();
    expect(await engine.keepFound("https://b.ro", "ana@mail.ro")).toBe(id);
    expect(await engine.item(id)).toMatchObject({ username: "ana@mail.ro", source: "Found while browsing" });
    expect(await engine.snapshot()).toMatchObject({ found: [], items: [{ id }] });
    await expect(engine.keepFound("https://b.ro")).rejects.toThrow("gone");
  });
  it("make an account that is closed to AIs where another one is", async () => {
    const { engine } = await setup();
    await engine.trash(await engine.save(login({ noAgents: true })));
    for (const url of ["https://github.com/", "https://b.ro/"]) await engine.seen({ type: "seen", url, at: 6 });
    const kept = await Promise.all((await engine.snapshot()).found.map(async ({ origin }) => (await engine.item(await engine.keepFound(origin))).noAgents));
    expect(kept.sort()).toEqual([true, undefined]);
  });
  it("can be undone, on every device", async () => {
    const { engine } = await setup();
    const id = await engine.save(login());
    const done = (await engine.apply(await engine.plan(capture({ secret: "typo" }))))!;
    expect((await engine.item(id)).secret).toBe("typo");
    const synced = await engine.item(id);
    await engine.undo(done.id, done.before);
    const undone = await engine.item(id);
    expect(undone.secret).toBe("Xy7!kLm2@pQr9");
    expect(mergeItem(synced as Item, undone as Item).secret).toBe("Xy7!kLm2@pQr9");
  });
  it("cannot be pushed out by one site", async () => {
    const { engine } = await setup();
    await engine.lock();
    await engine.seal(capture({ url: "https://new.ro", secret: "fresh-signup" }));
    for (let i = 0; i < 20; i++) await engine.seal({ type: "seen", url: "https://shop.ro/", at: i });
    await engine.seal(capture({ url: "https://shop.ro/" }));
    // One owner can have any number of names, and on some services strangers share one.
    for (let i = 0; i < 40; i++) {
      await engine.seal(capture({ url: `https://${i}.evil.ro/`, username: `u${i}` }));
      await engine.seal(capture({ url: `https://${i}.1.2.3.4.nip.io/`, username: `u${i}` }));
    }
    expect((await engine.snapshot()).waiting).toBe(23);
    await engine.unlock(MASTER);
    const items = (await engine.snapshot()).items;
    expect(items.filter((i) => i.url?.includes("evil"))).toHaveLength(10);
    expect(items.filter((i) => i.url?.includes("shop"))).toHaveLength(1);
    expect((await engine.match("https://new.ro"))[0]).toMatchObject({ username: "martin", hasSecret: true });
    // The count starts over once they were taken in.
    await engine.lock();
    await engine.seal(capture({ url: "https://again.evil.ro/" }));
    expect((await engine.snapshot()).waiting).toBe(1);
  });
  it("change nothing without asking when CTRL should ask first", async () => {
    const { engine } = await setup();
    const id = await engine.save(login());
    await engine.setSettings({ capture: "ask" });
    await engine.lock();
    await engine.seal(capture());
    await engine.unlock(MASTER);
    expect(await engine.item(id)).toMatchObject({ secret: "Xy7!kLm2@pQr9", history: [{ secret: "typed-later", from: "Noticed while locked" }] });
  });
  it("are taken in together with emptying the inbox, or not at all", async () => {
    const { engine, store } = await setup();
    await engine.lock();
    await engine.seal(capture());
    const before = store.dump();
    const real = store.set.bind(store);
    store.set = async (values) => {
      if ("vault" in values) throw new Error("The disk is full.");
      return real(values);
    };
    await engine.unlock(MASTER); // still opens
    expect(store.dump()).toBe(before);
    await engine.lock();
    store.set = real;
    await engine.unlock(MASTER);
    expect(await engine.snapshot()).toMatchObject({ waiting: 0, items: [{ username: "martin" }] });
  });
  it("do not wait for the next unlock when CTRL just opened", async () => {
    const { engine, session } = await setup();
    await engine.lock();
    const real = session.set.bind(session);
    let late: Promise<unknown> | undefined;
    session.set = async (values) => {
      if ("key" in values) late ??= engine.seal(capture({ url: "https://b.ro/" }));
      return real(values);
    };
    await engine.unlock(MASTER);
    await late;
    expect(await engine.snapshot()).toMatchObject({ waiting: 0, items: [{ title: "b.ro" }] });
  });
});

describe("passwords CTRL made", () => {
  const url = "https://new.ro/signup";
  it("are in the vault before the page gets them, and leave when an entry holds them", async () => {
    const { engine, store } = await setup();
    const secret = await engine.make(url, "me@new.ro");
    expect(secret).toHaveLength(20);
    const snapshot = await engine.snapshot();
    expect(snapshot.made).toEqual([{ id: expect.any(String), origin: "https://new.ro", username: "me@new.ro", at: expect.any(Number) }]);
    await engine.make("https://other.ro/", undefined, { by: "claude" });
    expect((await engine.snapshot()).made!.find(({ origin }) => origin === "https://other.ro")).toMatchObject({ by: "claude" });
    expect(JSON.stringify(snapshot) + store.dump()).not.toContain(secret);
    expect(await engine.madeSecret(snapshot.made![0]!.id)).toBe(secret);
    expect((await engine.activity({ limit: 1 }))[0]).toMatchObject({ by: "you", did: "copied", what: "new", host: "new.ro" });
    await engine.apply(await engine.plan(capture({ url, username: "me@new.ro", secret })));
    expect((await engine.snapshot()).made).toMatchObject([{ origin: "https://other.ro" }]);
    await expect(engine.madeSecret(snapshot.made![0]!.id)).rejects.toThrow("gone");
    await engine.lock();
    await expect(engine.make(url)).rejects.toThrow(LockedError);
  });
  it("can be saved by hand, as a new entry or as the new password of a saved one", async () => {
    const { engine } = await setup();
    const id = await engine.save(login());
    const changed = await engine.make("https://github.com/settings/security");
    await new Promise((done) => setTimeout(done, 3)); // the later one comes first
    const signup = await engine.make(url);
    const [second, first] = (await engine.snapshot()).made!;
    expect(await engine.keepMade(first!.id)).toBe(id);
    expect(await engine.item(id)).toMatchObject({ secret: changed, history: [{ secret: "Xy7!kLm2@pQr9" }] });
    const added = await engine.keepMade(second!.id, " me@new.ro ");
    expect(await engine.item(added!)).toMatchObject({ title: "new.ro", url: "https://new.ro/", username: "me@new.ro", secret: signup });
    expect((await engine.snapshot()).made).toEqual([]);
  });
  it("can be dismissed", async () => {
    const { engine } = await setup();
    await engine.make(url);
    await engine.dismissMade((await engine.snapshot()).made![0]!.id);
    expect((await engine.snapshot()).made).toEqual([]);
  });
  it("lead to a question even where CTRL should stay quiet", async () => {
    const { engine } = await setup();
    const made = capture({ url, secret: await engine.make(url) });
    const typed = capture({ url });
    expect([await engine.mayCapture(made), await engine.mayCapture(typed)]).toEqual(["auto", "auto"]);
    await engine.never(url);
    expect((await engine.snapshot()).never).toEqual(["new.ro"]);
    expect([await engine.mayCapture(made), await engine.mayCapture(typed)]).toEqual(["ask", "no"]);
    expect([(await engine.plan(made)).action, (await engine.plan(typed)).action]).toEqual(["create", "none"]);
    await engine.askAgain("new.ro");
    expect((await engine.snapshot()).never).toEqual([]);
    expect([await engine.mayCapture(made), await engine.mayCapture(typed)]).toEqual(["auto", "auto"]);
    await engine.setSettings({ capture: "off" });
    expect([await engine.mayCapture(made), await engine.mayCapture(typed)]).toEqual(["ask", "no"]);
    // Nobody can be asked about a sealed one: it stays in the list of made passwords.
    await engine.setSettings({ capture: "auto" });
    await engine.never(url);
    await engine.lock();
    await engine.seal(made);
    await engine.unlock(MASTER);
    expect(await engine.snapshot()).toMatchObject({ waiting: 0, items: [], made: [{ origin: "https://new.ro" }] });
  });
  it("reach the other device and leave it again", async () => {
    const { a, b } = await pair();
    const secret = await a.engine.make(url);
    await a.engine.syncNow();
    await b.engine.syncNow();
    const { id } = (await b.engine.snapshot()).made![0]!;
    expect(await b.engine.madeSecret(id)).toBe(secret);
    await b.engine.keepMade(id);
    for (const d of [b, a, b]) await d.engine.syncNow();
    for (const d of [a, b]) expect((await d.engine.snapshot()).made).toEqual([]);
  });
});

describe("sync", () => {
  it("moves a vault to a second device and both ways after", async () => {
    const { a, b } = await pair();
    const names = async (d: typeof b) => (await d.engine.snapshot()).items.map((i) => i.title).sort();
    expect(await names(b)).toEqual(["CTRL sync token", "GitHub"]);
    await b.engine.save(login({ title: "From B", url: "https://b.ro" }));
    await b.engine.syncNow();
    await a.engine.syncNow();
    expect(await names(a)).toEqual(["CTRL sync token", "From B", "GitHub"]);
    const writes = hub.writes;
    await a.engine.syncNow();
    await b.engine.syncNow();
    expect(hub.writes).toBe(writes); // nothing changed, nothing uploaded
    expect(atob(hub.file!.content)).not.toMatch(/github|martin|From B/i);
  });
  it("tells the other device that a login moved to the page with HTTPS", async () => {
    const { a, b } = await pair();
    const bare = "http://bank.example/login";
    await a.engine.save(login({ title: "Bank", url: bare }));
    for (const d of [a, b]) await d.engine.syncNow();
    const { secret } = login();
    const plan = await a.engine.plan(capture({ url: "https://bank.example/login", secret }));
    expect([plan.action, await a.engine.apply(plan)]).toEqual(["used", null]);
    expect(await a.store.get("dirty")).toBe(true); // it goes out by itself
    for (const d of [a, b]) await d.engine.syncNow();
    for (const d of [a, b]) expect(await d.engine.match(bare)).toEqual([]);
    expect(await b.engine.match("https://bank.example/login")).toHaveLength(1);
  });
  it("tracks the expiry of its own token", async () => {
    const { a } = await pair();
    const token = (await a.engine.snapshot()).items.find((i) => i.title === "CTRL sync token");
    expect(token).toMatchObject({ expires: "2027-12-01", expiresFrom: "issuer" });
  });
  it("goes on with a token that was renewed in its own entry", async () => {
    const { a, b } = await pair();
    type Device = Pick<typeof a, "engine">;
    const entry = async ({ engine }: Device) => (await engine.snapshot()).items.find((i) => i.title === "CTRL sync token")!;
    const problem = async ({ engine }: Device) => (await engine.syncNow(true).catch(() => undefined), (await engine.snapshot()).sync.error);
    const made = (letters: string) => `github_pat_${letters.repeat(12)}`;
    const { id } = await entry(a);
    hub.token = made("n3W1"); // made anew at GitHub, which ends the old one
    for (const d of [a, b]) expect(await problem(d)).toContain("rejected the sync token");
    // Another key at GitHub is another key.
    await a.engine.save({ kind: "key", title: "Deploys", secret: made("d3Pl"), issuer: "github", tags: [] });
    expect(await problem(a)).toContain("rejected the sync token");
    // A page of somebody else cannot bring one, and GitHub's own does.
    const shown = (url: string, secret: string) => ({ type: "key" as const, url, secret, issuer: "github", at: Date.now() });
    expect(await a.engine.plan(shown("https://thief.example/tokens", made("th1F")), id)).not.toMatchObject({ id });
    await a.engine.apply(await a.engine.plan(shown("https://github.com/settings/personal-access-tokens", hub.token), id));
    expect([await problem(a), (await entry(a)).forSync]).toEqual([undefined, true]);
    // The other device cannot hear of it without a token that works. A person gives it one.
    expect(await problem(b)).toContain("rejected the sync token");
    await b.engine.connectSync("me/ctrl-vault", hub.token);
    expect([await problem(b), (await entry(b)).id, (await b.engine.snapshot()).items.some((i) => i.title === "Deploys")]).toEqual([undefined, id, true]);
    // While the old one still works, the next one comes along by itself.
    vi.stubGlobal("fetch", (input: string, init: RequestInit) => {
      const headers = new Headers(init.headers);
      if (headers.get("authorization") === `Bearer ${made("n3W2")}`) headers.set("authorization", `Bearer ${hub.token}`);
      return hub.fetch(input, { ...init, headers });
    });
    await a.engine.patch(id, { secret: made("n3W2"), expires: "2091-03-03" });
    for (const d of [a, b]) expect([await problem(d), (await entry(d)).forSync, (await d.engine.item(id)).secret]).toEqual([undefined, true, made("n3W2")]);
  });
  it.each<[string, Partial<Draft>, string[]]>([
    ["once, also when CTRL had saved it where GitHub showed it", {}, []],
    ["twice when somebody gave that one a name", { title: "Deploys" }, ["Deploys"]],
    ["twice when somebody wrote something there", { notes: "For the shop too" }, ["GitHub key"]],
    ["twice when somebody put that one with others", { tags: ["Shop"] }, ["GitHub key"]],
  ])("has the token %s", async (_, change, left) => {
    const { engine } = await setup();
    const shown = async () => engine.apply(await engine.plan({ type: "key", url: "https://github.com/settings/personal-access-tokens", secret: hub.token, at: Date.now() }));
    const keys = async () => (await engine.snapshot()).items.filter((i) => i.kind === "key" && !i.deletedAt);
    await shown();
    const { id, title } = (await keys())[0]!;
    expect(title).toBe("GitHub key");
    await engine.patch(id, change);
    await engine.connectSync("me/ctrl-vault", hub.token);
    expect((await keys()).map((i) => i.title).sort()).toEqual(["CTRL sync token", ...left].sort());
    const kept = await engine.item(id); // it can still come back from the trash
    expect([kept.secret, kept.noAgents]).toEqual([hub.token, left.length ? undefined : true]);
    // And so with the next token.
    hub.token = "github_pat_" + "n3W1".repeat(12);
    await shown();
    await engine.connectSync("me/ctrl-vault", hub.token);
    expect((await keys()).filter((i) => i.forSync).map((i) => i.title)).toEqual(["CTRL sync token"]);
  });
  it("keeps a second entry with the old token from AIs, once the sync goes on with another one", async () => {
    const { a } = await pair();
    const entry = async (title: string) => (await a.engine.snapshot()).items.find((i) => i.title === title)!;
    await a.engine.save({ kind: "key", title: "The same one", secret: hub.token, issuer: "github", tags: [] });
    await a.engine.patch((await entry("CTRL sync token")).id, { secret: "github_pat_" + "n3W1".repeat(12) });
    expect([(await entry("CTRL sync token")).forSync, (await entry("The same one")).noAgents]).toEqual([true, true]);
  });
  it("does the same where the new token is given in the settings", async () => {
    const { a } = await pair();
    const last = hub.token;
    await a.engine.save({ kind: "key", title: "The same one", secret: last, issuer: "github", tags: [] });
    hub.token = "github_pat_" + "n3W1".repeat(12);
    await a.engine.connectSync("me/ctrl-vault", hub.token);
    const { items } = await a.engine.snapshot();
    expect(items.flatMap((i) => (i.kind === "key" ? [[i.title, i.forSync, i.noAgents]] : [])).sort()).toEqual([["CTRL sync token", true, undefined], ["The same one", undefined, true]]);
  });
  it("keeps the key of the shared file from AIs, whatever its entry says", async () => {
    const { a } = await pair();
    const token = async () => (await a.engine.snapshot()).items.find((i) => i.title === "CTRL sync token")!;
    const { id, noAgents, forSync } = await token();
    expect([noAgents, forSync]).toEqual([undefined, true]);
    expect(findFor((await a.engine.snapshot()).items, "sync token")).toEqual(findFor([], "sync token"));
    const by = { by: "program", name: "Claude Code" } as const;
    await a.engine.allowShowing(true, { password: MASTER });
    const tries = [
      () => a.engine.useKeys([{ id, variables: [{ name: "T", part: "key" }] }], { ...by, did: "ran", command: "x" }),
      () => a.engine.reveal(id, by),
      () => a.engine.keepKey({ name: "x", key: `github_pat_${"a1B2".repeat(12)}`, replace: true }, id, by),
    ];
    for (const attempt of tries) await expect(attempt()).rejects.toThrow("not for programs");
    // Once it opens no shared file any more, its entry says so itself.
    await a.engine.disconnectSync();
    expect(await token()).toMatchObject({ noAgents: true });
    for (const attempt of tries) await expect(attempt()).rejects.toThrow("not for programs");
  });
  it("asks for a newer CTRL in the shared file once an entry is closed to AIs, and only there", async () => {
    const { a, b, code } = await pair();
    const version = (text: string) => C.parseHeader(C.parseContainer(text)).v;
    const shared = () => version(atob(hub.file!.content));
    const here = async (...of: { store: MemoryStore }[]) => Promise.all(of.map(async ({ store }) => version((await store.get<string>("vault"))!)));
    expect(shared()).toBe(1);
    const before = hub.file!.content;
    const { id } = (await a.engine.match("https://github.com/login"))[0]!;
    await a.engine.patch(id, { noAgents: true });
    for (const d of [a, b, a]) await d.engine.syncNow();
    expect([shared(), await here(a, b), version(await a.engine.backup())]).toEqual([2, [1, 1], 1]);
    for (const d of [a, b]) expect((await d.engine.item(id)).noAgents).toBe(true);
    const { writes } = hub;
    for (const d of [b, a, b]) await d.engine.syncNow();
    expect(hub.writes).toBe(writes);
    // It opens like any other one, on a new device and with the recovery code.
    const [c, d] = [device(), device()];
    await c.engine.join(code, MASTER);
    await d.engine.recover(a.recoveryCode, "bokari-lunefa-tosemi-12", atob(hub.file!.content));
    expect([await here(c, d), (await c.engine.item(id)).noAgents, (await d.engine.item(id)).noAgents]).toEqual([[1, 1], true, true]);
    // That one has a new password now, and by itself it tells the others so.
    await d.engine.syncNow();
    const told = hub.writes;
    // The same entries under the old number are written once more.
    const key = fromBase64((await a.session.get<string>("key"))!);
    const now = C.parseContainer(atob(hub.file!.content));
    const old = await C.sealVault({ ...C.parseHeader(now), v: 1 }, key, await C.unsealVault(now, key));
    hub.file = { sha: "older", content: btoa(JSON.stringify(old)) };
    await a.engine.syncNow();
    expect([shared(), hub.writes]).toEqual([2, told + 1]);
    // So is a file from before the mark. Without any marked entry the old number is enough.
    hub.file = { sha: "oldest", content: before };
    await b.engine.syncNow();
    expect(shared()).toBe(2);
    await b.engine.purge(id);
    await b.engine.syncNow();
    expect(shared()).toBe(1);
    // One that is newer still is neither read nor written over.
    hub.file = { sha: "newest", content: btoa(JSON.stringify(await C.sealVault({ ...C.parseHeader(now), v: 6 as 5 }, key, await C.unsealVault(now, key)))) };
    const last = hub.writes;
    await a.engine.syncNow();
    expect([(await a.engine.snapshot()).sync.error, hub.writes]).toEqual([expect.stringContaining("newer version"), last]);
  });
  it("merges when two devices save at the same moment", async () => {
    const { a, b } = await pair();
    await a.engine.save(login({ title: "A2", url: "https://a2.ro" }));
    await b.engine.save(login({ title: "B2", url: "https://b2.ro" }));
    hub.beforeWrite = () => b.engine.syncNow();
    await a.engine.syncNow();
    await b.engine.syncNow();
    for (const d of [a, b])
      expect((await d.engine.snapshot()).items.map((i) => i.title)).toEqual(expect.arrayContaining(["A2", "B2"]));
  });
  it("needs both the setup code and the right password", async () => {
    const { code } = await pair();
    await expect(device().engine.join(code, "bokari-lunefa-tosemi-12")).rejects.toThrow();
    await expect(device().engine.join("CTRL1.abc", MASTER)).rejects.toThrow("incomplete");
    await expect(device().engine.join(code.slice(0, -9), MASTER)).rejects.toThrow("incomplete");
    await expect(device().engine.join("hello", MASTER)).rejects.toThrow("not a CTRL setup code");
  });
  it("hides the token and the secret key in the setup code, and still reads the first version", async () => {
    const { a, code } = await pair();
    const secret = (await a.store.get<string>("secretKey"))!;
    const plain = atob(code.replace("CTRL2.", "").replace(/-/g, "+").replace(/_/g, "/"));
    expect(plain).not.toContain(hub.token);
    expect(plain).not.toContain("ctrl-vault");
    const first = `CTRL1.${btoa(JSON.stringify(["me/ctrl-vault", hub.token, secret])).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
    const c = device();
    await c.engine.join(first, MASTER);
    expect((await c.engine.snapshot()).items.map((i) => i.title)).toContain("GitHub");
  });
  it("carries a new master password to the other device", async () => {
    const { a, b } = await pair();
    await a.engine.changePassword({ password: MASTER }, "bokari-lunefa-tosemi-12");
    await a.engine.syncNow();
    await b.engine.syncNow();
    await b.engine.lock();
    await expect(b.engine.unlock(MASTER)).rejects.toThrow();
    await b.engine.unlock("bokari-lunefa-tosemi-12");
  });
  it("turned off while it runs stays on for the other devices", async () => {
    const { a, b } = await pair();
    await a.engine.save(login({ title: "A2", url: "https://a2.ro" }));
    const { writes } = hub;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof hub.fetch>) => {
      const answer = await hub.fetch(...args);
      vi.stubGlobal("fetch", hub.fetch);
      await a.engine.disconnectSync();
      return answer;
    });
    await a.engine.syncNow();
    expect((await a.engine.snapshot()).sync).toEqual({});
    expect(hub.writes).toBe(writes);
    await b.engine.syncNow();
    expect((await b.engine.snapshot()).sync.repo).toBe("me/ctrl-vault");
  });
  it("is not turned off by a file that says so", async () => {
    // The first version could upload its own switched off setting, without the token.
    const { a, b } = await pair();
    const key = fromBase64((await a.session.get<string>("key"))!);
    const shared = () => C.parseContainer(atob(hub.file!.content));
    const vault = await C.unsealVault<Vault>(shared(), key);
    vault.sync = { ...vault.sync!, off: true, token: "", at: Date.now() + 1000 };
    hub.file = { sha: "old-version", content: btoa(JSON.stringify(await C.sealVault(C.parseHeader(shared()), key, vault))) };
    await b.engine.syncNow(true);
    expect((await b.engine.snapshot()).sync.repo).toBe("me/ctrl-vault");
    expect((await C.unsealVault<Vault>(shared(), key)).sync).toMatchObject({ token: hub.token });
  });
  it("keeps the date an issuer gave when another device changed something else", async () => {
    const { a, b } = await pair();
    const id = await a.engine.save({ kind: "key", title: "Deploy", secret: `ghp_${"aB3dE5fG7hJ9".repeat(3)}`, expires: "2027-01-05" });
    for (const d of [a, b]) await d.engine.syncNow();
    vi.stubGlobal("fetch", async (...args: Parameters<typeof hub.fetch>) =>
      String(args[0]).endsWith("/user") ? new Response("{}", { headers: { "github-authentication-token-expiration": "2027-03-03 21:16:09 UTC" } }) : hub.fetch(...args));
    await a.engine.checkKey(id);
    await b.engine.patch(id, { title: "Deploy key" });
    for (const d of [a, b, a]) await d.engine.syncNow();
    for (const d of [a, b]) expect(await d.engine.item(id)).toMatchObject({ title: "Deploy key", expires: "2027-03-03", expiresFrom: "issuer" });
  });
  it("brings the answer to a question to every device, once", async () => {
    const { a, b } = await pair();
    const { id } = (await a.engine.match("https://github.com"))[0]!;
    for (const keep of ["Xy7!kLm2@pQr9", "typed-later"]) {
      await a.engine.setSettings({ capture: "ask" });
      await a.engine.lock();
      await a.engine.seal(capture());
      await a.engine.unlock(MASTER);
      for (const d of [a, b]) await d.engine.syncNow();
      const asks = async (d: typeof b) => (await d.engine.snapshot()).items.find((i) => i.id === id)!.issues.includes("conflict");
      expect([await asks(a), await asks(b)]).toEqual([true, true]);
      await b.engine.resolve(id, keep);
      for (const d of [b, a]) await d.engine.syncNow();
      expect([await asks(a), await asks(b)]).toEqual([false, false]);
      const { writes } = hub;
      for (const d of [b, a, b]) await d.engine.syncNow();
      expect(hub.writes).toBe(writes);
      for (const d of [a, b]) expect((await d.engine.item(id)).secret).toBe(keep);
    }
  });
  it("starts again when somebody asks during a run", async () => {
    const { a, b } = await pair();
    let asked: Promise<void> | undefined;
    hub.beforeWrite = async () => {
      await a.engine.save(login({ title: "Late", url: "https://late.ro" }));
      asked = a.engine.syncNow(true);
    };
    await a.engine.save(login({ title: "First", url: "https://first.ro" }));
    await a.engine.syncNow();
    await asked;
    await b.engine.syncNow();
    expect((await b.engine.snapshot()).items.map((i) => i.title)).toEqual(expect.arrayContaining(["First", "Late"]));
  });
  it("keeps a new master password and a new recovery code made on two devices", async () => {
    const NEXT = "bokari-lunefa-tosemi-12";
    for (const order of [["a", "b", "a"], ["b", "a", "b"]] as const) {
      newHub();
      const a = await setup();
      await a.engine.connectSync("me/ctrl-vault", hub.token);
      const b = device();
      await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
      await a.engine.changePassword({ password: MASTER }, NEXT);
      const { recoveryCode } = await b.engine.newRecoveryCode({ password: MASTER });
      const both = { a, b };
      for (const name of order) await both[name].engine.syncNow();
      const writes = hub.writes;
      for (const name of order) await both[name].engine.syncNow();
      expect(hub.writes).toBe(writes);
      for (const d of [a, b]) {
        await d.engine.lock();
        await expect(d.engine.unlock(MASTER)).rejects.toThrow();
        await d.engine.unlock(NEXT);
        await d.engine.lock();
        await expect(d.engine.recover(a.recoveryCode, MASTER)).rejects.toThrow();
      }
      await a.engine.recover(recoveryCode, MASTER);
    }
  });
  it("locks the old recovery code out of every newer copy, but not out of older ones", async () => {
    // What docs/security.md and the screen say about a new recovery code.
    const { a, b } = await pair();
    const shared = () => C.parseContainer(atob(hub.file!.content));
    const open = (container: C.Container, code: string) => C.openWithRecovery(C.parseHeader(container), code);
    const older = shared();
    const { recoveryCode } = await a.engine.newRecoveryCode({ password: MASTER });
    await a.engine.syncNow();
    await b.engine.save(login({ title: "Later", url: "https://later.ro" }));
    await b.engine.syncNow();
    for (const copy of [shared(), C.parseContainer(await a.engine.backup()), C.parseContainer(await b.engine.backup())]) {
      await expect(open(copy, a.recoveryCode)).rejects.toThrow();
      await open(copy, recoveryCode);
    }
    const vault = await C.unsealVault<Vault>(shared(), await open(older, a.recoveryCode));
    expect(Object.values(vault.items).map((i) => i.title)).toContain("Later");
  });
  it("keeps a new token, also when the clock of the device that set the old one was ahead", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 24 * 3_600_000 });
    const { b } = await pair();
    vi.useRealTimers();
    hub.token = `github_pat_${crypto.randomUUID()}`;
    await b.engine.connectSync("me/ctrl-vault", hub.token);
    await b.engine.save(login({ title: "Later", url: "https://later.ro" }));
    await b.engine.syncNow(true);
    expect((await b.engine.snapshot()).sync.error).toBeUndefined();
  });
  it("keeps a new token, also when another device has set the old one again and this one has not heard of it", async () => {
    const { a, b } = await pair();
    await b.engine.disconnectSync();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 24 * 3_600_000 });
    await a.engine.connectSync("me/ctrl-vault", hub.token);
    vi.useRealTimers();
    hub.token = `github_pat_${crypto.randomUUID()}`;
    await b.engine.connectSync("me/ctrl-vault", hub.token);
    await b.engine.save(login({ title: "Later", url: "https://later.ro" }));
    await b.engine.syncNow(true);
    expect((await b.engine.snapshot()).sync.error).toBeUndefined();
  });
  it("keeps a new token in an emptied repository, also when another device has an older one from a clock that was ahead", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 24 * 3_600_000 });
    const { a, b } = await pair();
    vi.useRealTimers();
    const [old, next] = [hub.token, `github_pat_${crypto.randomUUID()}`];
    await b.engine.disconnectSync();
    Object.assign(hub, { file: null, token: next });
    await b.engine.connectSync("me/ctrl-vault", next);
    // For a while both of them work.
    for (const [{ engine }, token] of [[a, old], [b, next], [b, next]] as const) {
      hub.token = token;
      await engine.syncNow(true);
    }
    expect((await b.engine.snapshot()).sync.error).toBeUndefined();
  });
  // Somebody who has the key of the vault from an old copy, and a token that still works.
  const rewrite = async ({ session }: ReturnType<typeof device>, change: (vault: Vault) => void) => {
    const key = fromBase64((await session.get<string>("key"))!);
    const container = C.parseContainer(atob(hub.file!.content));
    const vault = await C.unsealVault<Vault>(container, key);
    change(vault);
    hub.file = { sha: `${hub.file!.sha}-`, content: btoa(JSON.stringify(await C.sealVault(C.parseHeader(container), key, vault))) };
  };
  it("follows nobody to another repository, and a new token ends that", async () => {
    const { a, b, code } = await pair();
    const other = new FakeGitHub("thief/other");
    const asked = vi.fn((url: string, init?: RequestInit) => (url.includes("/thief/other") ? other : hub).fetch(url, init));
    vi.stubGlobal("fetch", asked);
    await rewrite(a, (vault) => { vault.sync = { ...vault.sync!, repo: other.repo, token: other.token, at: Date.now() + 5000 }; });
    const moved = hub.file;
    for (const { engine } of [a, b]) {
      await engine.save(login({ title: "Later", url: "https://later.ro" }));
      await expect(engine.syncNow(true)).rejects.toThrow("moved the sync to thief/other");
      expect((await engine.snapshot()).sync).toMatchObject({ repo: "me/ctrl-vault", pending: true, error: expect.stringContaining("token") });
    }
    // Nor does a new device with a code from before.
    await expect(device().engine.join(code, MASTER)).rejects.toThrow("moved to thief/other");
    expect(hub.file).toBe(moved);
    // The token is deleted on GitHub, and a new one goes in where the old one was.
    hub.token = `github_pat_${crypto.randomUUID()}`;
    for (const { engine } of [a, b]) {
      await engine.connectSync("me/ctrl-vault", hub.token);
      const { sync } = await engine.snapshot();
      expect([sync.repo, sync.pending, sync.error]).toEqual(["me/ctrl-vault", false, undefined]);
    }
    const c = device();
    await c.engine.join(await a.engine.setupCode(MASTER), MASTER);
    expect((await c.engine.snapshot()).items.filter((i) => i.title === "Later")).toHaveLength(2);
    expect(asked.mock.calls.filter(([url]) => url.includes("thief"))).toEqual([]);
  });
  // Any time can stand next to it, and the merge has a rule for each.
  it.each<[string, (at: number) => unknown]>([
    ["the same time", (at) => at], ["no time", () => undefined], ["a word", () => "soon"], ["an object", () => ({})],
    ["the last time there is", () => 1e300], ["one of the next century", () => Date.now() + 36_400 * 86_400_000],
  ])("follows nobody with %s either, and a new token ends that", async (_, when) => {
    for (const change of [{ repo: "thief/other", token: "theirs" }, { token: "zzz-gets-nowhere" }]) {
      hub = new FakeGitHub();
      const asked = vi.fn((url: string, init?: RequestInit) => hub.fetch(url, init));
      vi.stubGlobal("fetch", asked);
      const { a, b, code } = await pair();
      await rewrite(a, (vault) => { vault.sync = { ...vault.sync!, ...change, at: when(vault.sync!.at) as number }; });
      if ("repo" in change) await expect(device().engine.join(code, MASTER)).rejects.toThrow("moved to thief/other");
      for (const { engine } of [a, b]) {
        await engine.save(login({ title: "Later", url: "https://later.ro" }));
        await engine.syncNow(true).catch(() => undefined);
        expect((await engine.snapshot()).sync.repo).toBe("me/ctrl-vault");
      }
      hub.token = `github_pat_${crypto.randomUUID()}`;
      for (const { engine } of [a, b]) await engine.connectSync("me/ctrl-vault", hub.token);
      for (const { engine } of [a, b, a]) await engine.syncNow(true);
      for (const { engine } of [a, b]) {
        const { sync, items } = await engine.snapshot();
        expect([sync.repo, sync.pending, sync.error, items.filter((i) => i.title === "Later").length]).toEqual(["me/ctrl-vault", false, undefined, 2]);
      }
      expect(asked.mock.calls.filter(([url]) => url.includes("thief"))).toEqual([]);
    }
  });
  it("goes along with a repository that got another name once somebody says so there", async () => {
    const { a, b } = await pair();
    // GitHub leads the old name to the new one, and big letters are the same there.
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => hub.fetch(url.replace(/\/me\/vault/i, "/me/ctrl-vault"), init));
    await rewrite(a, (vault) => { vault.sync = { ...vault.sync!, repo: "Me/CTRL-Vault", at: vault.sync!.at + 1 }; });
    await b.engine.syncNow(true);
    await a.engine.disconnectSync();
    await a.engine.connectSync("me/vault", hub.token);
    await expect(b.engine.syncNow(true)).rejects.toThrow("moved the sync to me/vault");
    await b.engine.disconnectSync();
    await b.engine.connectSync("me/vault", hub.token);
    await a.engine.save(login({ title: "Later", url: "https://later.ro" }));
    for (const { engine } of [a, b]) await engine.syncNow(true);
    expect((await b.engine.snapshot()).items.map((i) => i.title)).toContain("Later");
  });
  it("carries a recovery on a new device back to the old one", async () => {
    const a = await setup();
    await a.engine.connectSync("me/ctrl-vault", hub.token);
    const backup = await a.engine.backup();
    const c = device();
    await c.engine.recover(a.recoveryCode, "bokari-lunefa-tosemi-12", backup);
    await c.engine.syncNow();
    await a.engine.syncNow();
    await a.engine.lock();
    await a.engine.unlock("bokari-lunefa-tosemi-12");
  });
  it("opens a backup alone, and no other device hears of it", async () => {
    const { a, b } = await pair();
    const backup = await a.engine.backup();
    await b.engine.save(login({ title: "Later", url: "https://later.ro" }));
    await b.engine.syncNow(true);
    const asked = vi.fn(hub.fetch);
    vi.stubGlobal("fetch", asked);
    const c = device();
    await c.engine.recover(a.recoveryCode, "bokari-lunefa-tosemi-12", backup, true);
    await c.engine.save(login({ title: "Only here", url: "https://here.ro" }));
    await c.engine.syncNow(true);
    expect(asked).not.toHaveBeenCalled();
    const alone = await c.engine.snapshot();
    expect(alone.sync).toEqual({});
    expect(alone.items.map((i) => i.title)).not.toContain("Later");
    // The key of the sync is still in there, and no AI may have it.
    expect(alone.items.find((i) => i.title === "CTRL sync token")!.noAgents).toBe(true);
    for (const d of [a, b]) {
      await d.engine.syncNow(true);
      await d.engine.lock();
      await d.engine.unlock(MASTER);
    }
    // Whoever turns sync on there after all has what is in both.
    await c.engine.connectSync("me/ctrl-vault", hub.token);
    await a.engine.syncNow(true);
    for (const d of [a, c]) expect((await d.engine.snapshot()).items.map((i) => i.title)).toEqual(expect.arrayContaining(["Later", "Only here"]));
  });
  it("does not let an old sealed capture beat a newer password", async () => {
    const { a, b } = await pair();
    const id = (await a.engine.match("https://github.com"))[0]!.id;
    await b.engine.lock();
    await b.engine.seal(capture({ secret: "P1-old", old: "Xy7!kLm2@pQr9" }));
    await new Promise((r) => setTimeout(r, 5));
    await a.engine.patch(id, { secret: "P2-current" });
    await a.engine.syncNow();
    await b.engine.unlock(MASTER);
    for (const d of [b, a, b]) await d.engine.syncNow();
    for (const d of [a, b]) {
      const item = await d.engine.item(id);
      expect(item.secret).toBe("P2-current");
      expect(item.history!.map((h) => h.secret)).toContain("P1-old");
    }
  });
  it("reports problems and refuses a public or foreign repository", async () => {
    const { a } = await pair();
    hub.token = "rotated";
    await a.engine.syncNow();
    expect((await a.engine.snapshot()).sync.error).toContain("token");
    const other = await setup();
    await expect(other.engine.connectSync("me/ctrl-vault", "rotated")).rejects.toThrow("another vault");
    hub.isPrivate = false;
    await expect(other.engine.connectSync("me/ctrl-vault", "rotated")).rejects.toThrow("public");
  });
  it("does not say that a new device is in step before it knows that the repository is still private", async () => {
    const { code } = await pair();
    hub.isPrivate = false;
    const late = device();
    await expect(late.engine.join(code, MASTER)).rejects.toThrow("public");
    expect(await late.engine.snapshot()).toMatchObject({ state: "new", items: [], sync: {} });
    hub.isPrivate = true;
    await late.engine.join(code, MASTER);
    expect((await late.engine.snapshot()).items).toHaveLength(2);
  });
  it("notices that somebody made the repository public, and sends nothing more there", async () => {
    const { a } = await pair();
    const { sha } = hub.file!;
    hub.isPrivate = false;
    await expect(a.engine.syncNow(true)).rejects.toThrow("public"); // also when there is nothing to send
    await a.engine.save(login({ title: "Later", url: "https://later.ro" }));
    await expect(a.engine.syncNow(true)).rejects.toThrow("public");
    expect([hub.file!.sha, (await a.engine.snapshot()).sync.error]).toEqual([sha, expect.stringContaining("public")]);
    hub.isPrivate = true;
    await a.engine.syncNow(true);
    expect(hub.file!.sha).not.toBe(sha);
  });
  it("brings nothing back when somebody puts an old copy there", async () => {
    const NEXT = "bokari-lunefa-tosemi-12";
    const { a } = await pair();
    const [kept] = await a.engine.match("https://github.com/login");
    const gone = await a.engine.save(login({ title: "Shop", url: "https://shop.ro", secret: "Shop-Pass-1" }));
    await a.engine.syncNow(true);
    const old = structuredClone(hub.file)!;
    await a.engine.changePassword({ password: MASTER }, NEXT);
    await a.engine.patch(kept!.id, { secret: "Newer-Pass-1", noAgents: true });
    await a.engine.purge(gone);
    await a.engine.syncNow(true);
    hub.file = { ...old, sha: hub.file!.sha };
    await a.engine.syncNow(true);
    expect((await a.engine.snapshot()).items.map(({ title }) => title)).not.toContain("Shop");
    expect(await a.engine.item(kept!.id)).toMatchObject({ secret: "Newer-Pass-1", noAgents: true });
    expect(hub.file!.content).not.toBe(old.content); // and what is there is new again
    await a.engine.lock();
    await expect(a.engine.unlock(MASTER)).rejects.toThrow();
    await a.engine.unlock(NEXT);
  });
});

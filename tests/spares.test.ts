// A second key on a phone. It opens the vault like the recovery code does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromBase64, random, toBase64 } from "../src/core/bytes";
import * as C from "../src/core/crypto";
import { Engine, LockedError } from "../src/core/engine";
import type { Vault } from "../src/core/vault";
import { device, FakeGitHub, FAST, login, MASTER } from "./helpers";

const NEXT = "bokari-lunefa-tosemi-12";
const said = (n: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(n)));
const PHONE = { id: "cGhvbmU=", answers: [said(1), said(2)] };
const OTHER = { id: "b3RoZXI=", answers: [said(3), said(4)] };
const NAME = "in Apple Passwords";
const APPLE = { name: NAME, via: ["hybrid", "internal"] };
const ANDROID = { name: "on your phone", via: ["hybrid"] };
const names = async (engine: Engine) => (await engine.snapshot()).spares!.keys.map(({ name }) => name);

const setup = async () => {
  const d = device();
  const kit = await d.engine.create(MASTER);
  await d.engine.save(login());
  return { ...d, kit, recoveryCode: kit.recoveryCode };
};
// What a passer-by at an open vault could try.
const NO_PROOFS = [undefined, null, {}, { password: "" }, { password: "wrong password here" }, { prf: said(5) }, { code: "x" }] as never[];
const withPhone = async () => {
  const d = await setup();
  await d.engine.addSpare(PHONE, APPLE, { code: d.recoveryCode });
  return d;
};

let hub: FakeGitHub;
beforeEach(() => {
  hub = new FakeGitHub();
  vi.stubGlobal("fetch", hub.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe("a second key on a phone", () => {
  it("opens the vault when the master password is forgotten, here and on a new computer", async () => {
    const { engine } = await withPhone();
    const backup = await engine.backup();
    await engine.lock();
    expect((await engine.snapshot()).spares!.keys).toMatchObject([{ id: PHONE.id, ...APPLE }]);
    await engine.recoverWithSpare(PHONE, NEXT);
    expect((await engine.snapshot()).items).toHaveLength(1);
    await engine.lock();
    await expect(engine.unlock(MASTER)).rejects.toThrow(C.WrongKeyError);
    await engine.unlock(NEXT);

    const fresh = device();
    expect((await fresh.engine.snapshot()).spares).toBeUndefined();
    const inside = await fresh.engine.sparesIn(backup);
    expect(inside).toMatchObject({ salt: (await engine.snapshot()).spares!.salt, keys: [{ id: PHONE.id }] });
    await fresh.engine.recoverWithSpare(PHONE, MASTER, backup);
    expect((await fresh.engine.snapshot()).items).toHaveLength(1);
    expect(await names(fresh.engine)).toEqual([NAME]);
  });

  it("opens with either answer, because some managers count in another way over a QR code", async () => {
    const { engine } = await withPhone();
    for (const answers of [[said(1)], [said(2)], [said(2), said(9)], [said(9), said(1)]]) {
      await engine.trySpare({ id: PHONE.id, answers });
      await engine.lock();
      await engine.recoverWithSpare({ id: PHONE.id, answers }, NEXT);
    }
  });

  it("refuses another phone, a phone without an answer and a weak new password", async () => {
    const { engine } = await withPhone();
    await engine.lock();
    for (const wrong of [{ id: PHONE.id, answers: [said(7)] }, { id: PHONE.id, answers: [] }, { id: OTHER.id, answers: PHONE.answers }])
      await expect(engine.recoverWithSpare(wrong, NEXT), JSON.stringify(wrong)).rejects.toThrow(C.WrongKeyError);
    await expect(engine.recoverWithSpare(PHONE, "parola")).rejects.toThrow("10");
    expect((await engine.snapshot()).state).toBe("locked");
    await engine.unlock(MASTER);
  });

  it("belongs to one vault: its lock opens nothing when it is put into another", async () => {
    const [a, b] = [await C.createKeys(MASTER, FAST), await C.createKeys(MASTER, FAST)];
    const answers = PHONE.answers.map(fromBase64);
    const mine = await C.addSpare(a.header, a.vaultKey, PHONE.id, APPLE, answers);
    expect(await C.openWithSpare(mine, PHONE.id, answers)).toEqual(a.vaultKey);
    await expect(C.openWithSpare({ ...b.header, spares: mine.spares }, PHONE.id, answers)).rejects.toThrow(C.WrongKeyError);
    expect(await C.spareSalt(a.header)).not.toEqual(await C.spareSalt(b.header));
  });

  it("is good only when it opens the very vault that asks, not when it merely opens something", async () => {
    const { store, session } = await setup();
    const key = fromBase64((await session.get<string>("key"))!);
    const container = C.parseContainer(await store.get("vault"));
    const header = await C.addSpare(C.parseHeader(container), random(32), PHONE.id, APPLE, PHONE.answers.map(fromBase64));
    await store.set({ vault: await C.sealVault(header, key, await C.unsealVault(container, key)) });
    const engine = new Engine(store, session, { kdf: FAST });
    expect(await names(engine)).toEqual([NAME]);
    await expect(engine.trySpare(PHONE)).rejects.toThrow("does not open this vault");
  });

  it("is added and taken away only by the person, and never while locked", async () => {
    const { engine, recoveryCode } = await setup();
    const stranger = await setup();
    for (const proof of [...NO_PROOFS, { code: stranger.recoveryCode }])
      await expect(engine.addSpare(PHONE, APPLE, proof), JSON.stringify(proof)).rejects.toThrow(C.WrongKeyError);
    expect(await names(engine)).toEqual([]);
    await expect(engine.addSpare({ id: PHONE.id, answers: [] }, APPLE, { password: MASTER })).rejects.toThrow("no key");
    await engine.enableDevice("cred", "salt", said(5), { password: MASTER });
    await engine.addSpare(PHONE, APPLE, { prf: said(5) });
    await engine.addSpare(OTHER, ANDROID, { password: MASTER });
    expect(await names(engine)).toEqual([NAME, "on your phone"]);
    await expect(engine.removeSpare(PHONE.id)).rejects.toThrow(C.WrongKeyError);
    await engine.lock();
    await expect(engine.addSpare(PHONE, APPLE, { code: recoveryCode })).rejects.toThrow(LockedError);
    await expect(engine.removeSpare(PHONE.id, { password: MASTER })).rejects.toThrow(LockedError);
    await expect(engine.trySpare(PHONE)).rejects.toThrow(LockedError);
  });

  it("cannot be had through a Windows Hello that a passer-by turns on", async () => {
    // Windows Hello changes the password, the code and the phones. So whoever knows only the
    // PIN of the computer must not get that far at a vault that somebody left open.
    const { engine, recoveryCode, store } = await withPhone();
    const stranger = await setup();
    for (const proof of [...NO_PROOFS, { code: stranger.recoveryCode }])
      await expect(engine.enableDevice("cred", "salt", said(5), proof), JSON.stringify(proof)).rejects.toThrow(C.WrongKeyError);
    expect([(await engine.snapshot()).device, await store.get("device")]).toEqual([false, undefined]);
    await expect(engine.changePassword({ prf: said(5) }, NEXT)).rejects.toThrow(C.WrongKeyError);
    await engine.enableDevice("cred", "salt", said(5), { code: recoveryCode });
    expect((await engine.activity())[0]).toMatchObject({ by: "you", did: "changed", what: "device" });
    // One that is on proves nothing for another one with another secret.
    await expect(engine.enableDevice("other", "salt", said(6), { prf: said(6) })).rejects.toThrow(C.WrongKeyError);
    await engine.changePassword({ prf: said(5) }, NEXT);
    await engine.lock();
    await expect(engine.enableDevice("other", "salt", said(6), { password: NEXT })).rejects.toThrow(LockedError);
    await engine.unlockWithDevice(said(5));
  });

  it("opens nothing any more once it was taken away", async () => {
    const { engine, store } = await withPhone();
    await engine.removeSpare(PHONE.id, { password: MASTER });
    expect(await names(engine)).toEqual([]);
    await expect(engine.trySpare(PHONE)).rejects.toThrow(C.WrongKeyError);
    await engine.lock();
    await expect(engine.recoverWithSpare(PHONE, NEXT)).rejects.toThrow(C.WrongKeyError);
    expect(C.parseHeader(C.parseContainer(await store.get("vault"))).spares![PHONE.id]!.boxes).toEqual([]);
    await engine.unlock(MASTER);
    await engine.addSpare(PHONE, APPLE, { password: MASTER });
    await engine.trySpare(PHONE);
  });

  it("goes to the other devices, and so does its end", async () => {
    const a = await setup();
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    const b = device();
    await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
    // Each device gets one of its own before they meet again.
    await a.engine.addSpare(PHONE, APPLE, { password: MASTER });
    await b.engine.addSpare(OTHER, ANDROID, { password: MASTER });
    for (const one of [a, b, a]) await one.engine.syncNow(true);
    expect((await names(a.engine)).sort()).toEqual([NAME, "on your phone"]);
    expect((await names(b.engine)).sort()).toEqual([NAME, "on your phone"]);
    await b.engine.trySpare(PHONE);

    await b.engine.removeSpare(PHONE.id, { password: MASTER });
    for (const one of [b, a]) await one.engine.syncNow(true);
    expect(await names(a.engine)).toEqual(["on your phone"]);
    await a.engine.lock();
    await expect(a.engine.recoverWithSpare(PHONE, NEXT)).rejects.toThrow(C.WrongKeyError);
    await a.engine.recoverWithSpare(OTHER, NEXT);
    for (const one of [a, b]) await one.engine.syncNow(true);
    await b.engine.lock();
    await b.engine.unlock(NEXT);
  });

  it("opens a backup alone too, and then the other devices hear nothing of it", async () => {
    const a = await withPhone();
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    const backup = await a.engine.backup();
    const asked = vi.fn(hub.fetch);
    vi.stubGlobal("fetch", asked);
    const fresh = device();
    await fresh.engine.recoverWithSpare(PHONE, NEXT, backup, true);
    await fresh.engine.syncNow(true);
    expect(await names(fresh.engine)).toEqual([NAME]);
    expect((await fresh.engine.snapshot()).sync).toEqual({});
    expect(asked).not.toHaveBeenCalled();
    await a.engine.syncNow(true);
    await a.engine.lock();
    await a.engine.unlock(MASTER);
  });

  it("is not needed once the code is on paper, and CTRL knows only from the person that it is", async () => {
    const sheet = async (engine: Engine) => (await engine.snapshot()).spares!;
    const paper = async (engine: Engine) => (await sheet(engine)).paper;
    const before = Date.now();
    const a = await setup();
    const { mark, made } = a.kit;
    expect(await sheet(a.engine)).toMatchObject({ mark, made, paper: false });
    expect(made).toBeGreaterThanOrEqual(before);
    expect(made).toBeLessThanOrEqual(Date.now());
    await a.engine.keptCode(mark);
    expect(await paper(a.engine)).toBe(true);
    await a.engine.changePassword({ password: MASTER }, NEXT);
    expect(await sheet(a.engine)).toMatchObject({ mark, made, paper: true }); // the date on the sheet stays right
    // It is known on the other devices too, and in every backup.
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    const b = device();
    await b.engine.join(await a.engine.setupCode(NEXT), NEXT);
    expect(await paper(b.engine)).toBe(true);
    expect(await a.engine.sparesIn(await a.engine.backup())).toMatchObject({ mark, made, paper: true });
    // A new code is on nobody's paper yet, and the old sheet must not pass for it.
    const next = await b.engine.newRecoveryCode({ password: NEXT });
    expect(await sheet(b.engine)).toMatchObject({ mark: next.mark, made: next.made, paper: false });
    expect(next.made).toBeGreaterThan(made);
    for (const one of [b, a]) await one.engine.syncNow(true);
    for (const one of [a, b]) {
      await expect(one.engine.keptCode(mark)).rejects.toThrow("newer code");
      await expect(one.engine.keptCode(undefined as never)).rejects.toThrow("newer code");
      expect(await paper(one.engine)).toBe(false);
    }
    await a.engine.keptCode(next.mark);
    for (const one of [a, b]) await one.engine.syncNow(true);
    expect(await paper(b.engine)).toBe(true);
    // Whoever can type it has it.
    const c = await setup();
    await c.engine.lock();
    await expect(c.engine.keptCode(c.kit.mark)).rejects.toThrow(LockedError);
    await c.engine.recover(c.recoveryCode, NEXT);
    expect(await paper(c.engine)).toBe(true);
    await a.engine.lock();
    await a.engine.recover(next.recoveryCode, MASTER);
  });

  it("keeps CTRL 2.4 away from the shared file, because that one would lose it or bring it back", async () => {
    const version = (text: unknown) => C.parseHeader(C.parseContainer(text)).v;
    const shared = () => version(atob(hub.file!.content));
    const a = await setup();
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    await a.engine.keptCode(a.kit.mark); // this alone is no reason
    await a.engine.syncNow(true);
    expect(shared()).toBe(1);
    await a.engine.addSpare(PHONE, APPLE, { password: MASTER });
    await a.engine.syncNow(true);
    expect([shared(), version(await a.store.get("vault")), version(await a.engine.backup())]).toEqual([4, 1, 1]);
    await a.engine.removeSpare(PHONE.id, { password: MASTER });
    await a.engine.syncNow(true);
    expect(shared()).toBe(4);
    const b = device();
    await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
    expect(await names(b.engine)).toEqual([]);
    const { writes } = hub;
    for (const one of [a, b, a]) await one.engine.syncNow(true);
    expect(hub.writes).toBe(writes);
  });

  it("lets a device that stayed locked in with the new password, and what only that one has stays", async () => {
    const titles = async (engine: Engine) => (await engine.snapshot()).items.map(({ title }) => title).sort();
    const a = await setup();
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    const b = device();
    await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
    // Saved there without the internet, and noticed there while it was locked.
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    await b.engine.save(login({ title: "Only here", url: "https://only.ro" }));
    await b.engine.syncNow();
    await b.engine.lock();
    await b.engine.seal({ type: "login", url: "https://sealed.ro/login", username: "eu", secret: "plain-secret", at: 5 } as never);
    vi.stubGlobal("fetch", hub.fetch);
    // The phone opens the other one, and this one knows neither the phone nor the password.
    await a.engine.addSpare(PHONE, APPLE, { password: MASTER });
    await a.engine.lock();
    await a.engine.recoverWithSpare(PHONE, NEXT);
    await a.engine.syncNow(true);
    await expect(b.engine.unlock(NEXT)).rejects.toThrow(C.WrongKeyError);
    expect(await b.engine.snapshot()).toMatchObject({ spares: { keys: [] }, sync: { at: expect.any(Number) as number } }); // it was in step once, so CTRL offers the way
    const code = await a.engine.setupCode(NEXT);
    await expect(b.engine.join(code, MASTER)).rejects.toThrow(C.WrongKeyError);
    expect((await b.engine.snapshot()).state).toBe("locked");

    const { writes } = hub;
    await b.engine.join(code, NEXT);
    await vi.waitFor(() => expect(hub.writes).toBeGreaterThan(writes)); // what it had goes out at once
    expect(await titles(b.engine)).toEqual(["CTRL sync token", "GitHub", "Only here", "sealed.ro"]);
    expect(await names(b.engine)).toEqual([NAME]);
    expect((await b.engine.snapshot()).waiting).toBe(0);
    for (const one of [b, a]) await one.engine.syncNow(true);
    expect(await titles(a.engine)).toEqual(await titles(b.engine));
    await b.engine.lock();
    await expect(b.engine.unlock(MASTER)).rejects.toThrow(C.WrongKeyError);
    await b.engine.unlock(NEXT);
    expect(await b.engine.join(code, NEXT)).toEqual({ came: 0, hello: false }); // open and in step: nothing to do

    // Another vault stays what it is.
    const c = await setup();
    await c.engine.lock();
    expect((await c.engine.snapshot()).sync.at).toBeUndefined();
    await expect(c.engine.join(code, NEXT)).rejects.toThrow("different vault");
    await c.engine.unlock(MASTER);
    expect(await titles(c.engine)).toEqual(["GitHub"]);
  });

  it("lets nobody in with an old device or an old backup of yours and a repository of their own", async () => {
    const theirs = new FakeGitHub("thief/box");
    const theirWord = "lepoku-labeva-fepava-laketu";
    vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) =>
      (new Headers(init.headers).get("authorization") === `Bearer ${theirs.token}` ? theirs : hub).fetch(input, init));
    const a = await setup();
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    const lost = device();
    await lost.engine.join(await a.engine.setupCode(MASTER), MASTER);
    const backup = await lost.engine.backup();
    // It is lost. So you take its token away on GitHub, and choose a new password.
    hub.token = `github_pat_${crypto.randomUUID()}`;
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    await a.engine.changePassword({ password: MASTER }, NEXT);
    await a.engine.syncNow(true);
    await a.engine.lock();
    const before = a.store.dump();
    const refused = async (from: Engine, password: string) => {
      await from.connectSync("https://github.com/thief/box", theirs.token);
      await expect(a.engine.join(await from.setupCode(password), password)).rejects.toThrow("does not sync with");
      expect([(await a.engine.snapshot()).state, a.store.dump() === before]).toEqual(["locked", true]);
      theirs.file = null;
    };
    await refused(lost.engine, MASTER); // as it was lost
    await lost.engine.changePassword({ password: MASTER }, theirWord);
    await refused(lost.engine, theirWord); // with a password that is newer than yours
    const third = device();
    await third.engine.recover(a.recoveryCode, theirWord, backup);
    await refused(third.engine, theirWord); // from a backup and an old sheet
    await a.engine.unlock(NEXT);
    expect((await a.engine.snapshot()).sync.repo).toBe("me/ctrl-vault");

    // Your own code still works, however GitHub writes the name. But not once sync is off here.
    const b = device();
    await b.engine.join(await a.engine.setupCode(NEXT), NEXT);
    await b.engine.lock();
    await a.engine.connectSync("https://github.com/Me/CTRL-Vault", hub.token);
    await a.engine.changePassword({ password: NEXT }, MASTER);
    await a.engine.syncNow(true);
    await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
    await b.engine.disconnectSync();
    await b.engine.lock();
    const mine = b.store.dump();
    // Its own password goes with that code, so it asks about the repository and does nothing yet.
    expect(await b.engine.join(await a.engine.setupCode(MASTER), MASTER)).toEqual({ elsewhere: "Me/CTRL-Vault" });
    expect([(await b.engine.snapshot()).state, b.store.dump() === mine]).toEqual(["locked", true]);
    await b.engine.unlock(MASTER);
  });

  it("tells one opening from the next, so that no screen shows a code after a lock", async () => {
    const { engine, kit } = await setup();
    const opened = async () => (await engine.snapshot()).opened;
    expect(kit.opened).toBeTruthy();
    await engine.unlock(MASTER); // another window was still at the lock
    expect([await opened(), (await engine.newRecoveryCode({ password: MASTER })).opened]).toEqual([kit.opened, kit.opened]);
    await engine.lock();
    expect(await opened()).toBeUndefined();
    await engine.unlock(MASTER);
    const next = await opened();
    expect(next).toBeTruthy();
    expect(next).not.toBe(kit.opened);
    expect((await engine.newRecoveryCode({ password: MASTER })).opened).toBe(next);
  });

  it("lets it in with what the setup code says, even when its own password and token are newer", async () => {
    const forgotten = "cireasa-munte-lampa-verde";
    const a = await setup();
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    const b = device();
    await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    await b.engine.changePassword({ password: MASTER }, forgotten);
    await b.engine.syncNow();
    await b.engine.lock();
    vi.stubGlobal("fetch", hub.fetch);
    // Its token is dead, and the first version of CTRL could lose the secret key.
    const key = fromBase64((await a.session.get<string>("key"))!);
    const container = C.parseContainer(await b.store.get("vault"));
    const own = await C.unsealVault<Vault>(container, key);
    Object.assign(own, { sync: { ...own.sync, token: "github_pat_dead", at: Date.now() + 60_000 }, secretKey: "" });
    await b.store.set({ vault: await C.sealVault(C.parseHeader(container), key, own), secretKey: "" });

    await b.engine.join(await a.engine.setupCode(MASTER), MASTER);
    for (const one of [b, a, b]) {
      await one.engine.syncNow(true);
      expect((await one.engine.snapshot()).sync.error).toBeUndefined();
    }
    for (const one of [a, b]) {
      await one.engine.lock();
      await expect(one.engine.unlock(forgotten)).rejects.toThrow(C.WrongKeyError);
      await one.engine.unlock(MASTER);
    }
    const c = device();
    await c.engine.join(await b.engine.setupCode(MASTER), MASTER); // it can hand on what it got
  });

  it("comes in again with the old password, and then takes the new one of another device", async () => {
    const a = await setup();
    await a.engine.connectSync("https://github.com/me/ctrl-vault", hub.token);
    const code = await a.engine.setupCode(MASTER);
    const b = device();
    await b.engine.join(code, MASTER);
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    await a.engine.changePassword({ password: MASTER }, NEXT);
    await b.engine.changePassword({ password: MASTER }, "cireasa-munte-lampa-verde"); // later, and nobody hears of it
    await b.engine.lock();
    vi.stubGlobal("fetch", hub.fetch);
    await b.engine.join(code, MASTER);
    for (const one of [b, a, b]) await one.engine.syncNow(true);
    for (const one of [a, b]) {
      await one.engine.lock();
      await expect(one.engine.unlock(MASTER)).rejects.toThrow(C.WrongKeyError);
      await one.engine.unlock(NEXT);
    }
  });

  it("comes back when an older CTRL wrote the vault without it, and wins no other lock", async () => {
    const keys = await C.createKeys(MASTER, FAST);
    const mine = await C.addSpare(keys.header, keys.vaultKey, PHONE.id, APPLE, PHONE.answers.map(fromBase64));
    // Adding it moves no time of the other locks. Else it would bring an old password back.
    expect({ ...mine, spares: undefined }).toEqual({ ...keys.header, spares: undefined });
    const { spares: _, ...older } = await C.rewrapPassword(mine, keys.vaultKey, keys.secretKey, NEXT);
    for (const merged of [C.mergeHeaders(mine, older), C.mergeHeaders(older, mine)]) {
      expect(merged.spares).toEqual(mine.spares);
      expect(merged.password).toEqual(older.password);
      expect(C.sameLocks(merged, older)).toBe(false); // so it is uploaded again
      expect(await C.openWithSpare(merged, PHONE.id, PHONE.answers.map(fromBase64))).toEqual(keys.vaultKey);
    }
    // A vault that never had one stays as it was, sign by sign.
    expect("spares" in C.mergeHeaders(keys.header, keys.header)).toBe(false);
  });

  it("still opens what 2.5.0 made", async () => {
    // Somebody may need a phone only years later. So neither the question for it nor the lock
    // may ever change.
    const frozen = { vaultId: "e08e0d85-2c98-4fe9-ad04-0db9186cb381", spares: { [PHONE.id]: { ...APPLE, at: 1, boxes: [
      { iv: "AQ4Y3UFvqcFYMzz0", ct: "R9DQnZdt7QjE5tYyfFCB+qNA0H0De8ZvuFSa04CkeqqvDtaA62h46X5CI8CMqKH3" },
      { iv: "e84/AexOMNgy6AKJ", ct: "BZVRsu6nnLe2i3lzNvo9236zQxScCU+g6BNV+ZeqQsiHlSGYXi/8xkhsXoA5VweH" },
    ] } } } as Partial<C.Header> as C.Header;
    expect(toBase64(await C.spareSalt(frozen))).toBe("7kPd/7jkmdVd6nYBbWETD8RzZh5y+O2JfR/g02Q3gZ0=");
    for (const answer of PHONE.answers)
      expect(toBase64(await C.openWithSpare(frozen, PHONE.id, [fromBase64(answer)]))).toBe("+wPFpwPowKBKaHZaRRsCzy5sEFN2mRK8lB/SOL8W0zY=");
  });

  it("leaves its answers nowhere, and says in the log that it was made", async () => {
    const { engine, store, session } = await withPhone();
    for (const answer of PHONE.answers) expect(store.dump() + session.dump()).not.toContain(answer);
    await engine.removeSpare(PHONE.id, { password: MASTER });
    expect((await engine.activity()).slice(0, 2).map((use) => [use.did, use.what]).sort()).toEqual([["changed", "spare"], ["exported", "spare"]]);
  });
});

import { describe, expect, it } from "vitest";
import { addUse, canBeYou, isFirst, pickUses, place, sayUse, tidyUses, whoDid, type Did, type Use } from "../src/core/activity";
import { MINUTE } from "../src/core/agents";
import { DAY } from "../src/core/dates";
import { Engine } from "../src/core/engine";
import { emptyVault, saveItem, setNever, type Vault } from "../src/core/vault";
import { device, FAST, login, MASTER } from "./helpers";

const NOON = new Date(2027, 2, 10, 12).getTime();
let n = 0;
const use = (more: Partial<Use> = {}): Use => ({ id: `u${n++}`, at: NOON, by: "you", did: "filled", what: "password", item: "github", host: "github.com", ...more });
const vaultWith = (...names: string[]): [Vault, ...string[]] => {
  const vault = emptyVault({});
  return [vault, ...names.map((username) => saveItem(vault, login({ username })).id)];
};

describe("which entry a row is about", () => {
  const url = "https://github.com/settings/tokens?user=martin#new";
  it("comes from the page and the name on it, and of the address only the site stays", () => {
    const [vault, martin, work] = vaultWith("martin", "work");
    expect(place(vault, { by: "you", did: "typed", what: "password", url, user: "Work ", at: NOON })).toEqual({
      id: expect.any(String), at: NOON, by: "you", did: "typed", what: "password", item: work, host: "github.com",
    });
    expect(place(vault, { by: "claude", did: "filled", what: "code", url, item: martin })).toMatchObject({ item: martin, host: "github.com" });
  });
  it("stays open when the name is another one, or could be one of two", () => {
    const [vault] = vaultWith("martin", "work");
    expect(place(vault, { by: "you", did: "typed", url, user: "ana" })).toMatchObject({ user: "ana" });
    expect(place(vault, { by: "you", did: "typed", url, user: "ana" })).not.toHaveProperty("item");
    expect(place(vault, { by: "claude", did: "worked", url })).not.toHaveProperty("item");
    const [one, only] = vaultWith("martin");
    expect(place(one, { by: "claude", did: "worked", url, user: "martin@example.com" })).toMatchObject({ item: only });
    expect(place(one, { by: "you", did: "typed", url, user: "ana" })).not.toHaveProperty("item");
  });
  it("leaves out where a program went, unless the person has an account there", () => {
    const [vault] = vaultWith("martin");
    // A site that CTRL is to leave alone: the program is noted, whose account it saw is not.
    const alone = structuredClone(vault);
    setNever(alone, "https://b.example.com/");
    expect(place(alone, { by: "claude", did: "worked", url: "https://b.example.com/", user: "ana@example.com", signedIn: true })).toEqual(expect.not.objectContaining({ user: "ana@example.com" }));
    expect(place(vault, { by: "claude", did: "worked", url: "https://b.example.com/", user: "ana@example.com", signedIn: true })).toMatchObject({ user: "ana@example.com" });
    const news = { by: "claude", did: "worked", url: "https://news.example.com/politics" } as const;
    expect(place(vault, news)).toBeNull();
    expect(place(vault, { ...news, signedIn: true, user: "martin@example.com" })).toMatchObject({ host: "news.example.com", user: "martin@example.com" });
    expect(place(vault, { ...news, url })).toMatchObject({ item: expect.any(String) });
    expect(place(vault, { by: "program", name: "Claude Code", did: "worked", item: "x" })).toMatchObject({ item: "x" });
  });
  it("leaves out what a page can have sent by itself", () => {
    const [vault, id] = vaultWith("martin");
    const sent = { by: "you", did: "other", what: "password", url: "https://evil.example.com/", user: "martin" } as const;
    expect(place(vault, sent)).toBeNull();
    expect(place(vault, { ...sent, url })).toMatchObject({ item: id });
    expect(place(vault, { ...sent, by: "claude" })).toMatchObject({ host: "evil.example.com" });
  });
  it("holds no password that was typed as the name", () => {
    const [vault] = vaultWith("martin");
    const typed = (user: string) => place(vault, { by: "claude", did: "typed", url, user })!.user;
    for (const user of ["ana", "ana.pop+shop@example.com", "Ana Pop", "CORP\\ana", "07700 900 123", "Ștefan-2", "a.very.long.name.of.somebody1985@mail.example.com"]) expect(typed(user)).toBe(user);
    for (const no of ["Xy7!kLm2@pQr9", "correct#horse", "sk-proj-" + "Zq8Xw3Rt7Yp2Lm5NvB9cD4", "Zq8Xw3Rt7Yp2Lm5NvB9cD4fG", "Key AKIA" + "Q7ZM3KX5WP2LR4TB", "a\u202eb", "x".repeat(101)]) expect([no, typed(no)]).toEqual([no, undefined]);
  });
  it("respects a site that CTRL should not watch, for a person and not for a program", () => {
    const [vault] = vaultWith("martin");
    setNever(vault, url);
    expect(place(vault, { by: "you", did: "typed", url, user: "martin" })).toBeNull();
    expect(place(vault, { by: "claude", did: "typed", url, user: "martin" })).not.toBeNull();
    expect(place(vault, { by: "you", did: "copied", item: "x" })).not.toBeNull();
  });
});

describe("the list", () => {
  it("counts the same thing within an hour in one row", () => {
    const first = use();
    let uses = addUse([], first);
    uses = addUse(uses, use({ at: NOON + 40 * MINUTE }));
    uses = addUse(uses, use({ at: NOON + 80 * MINUTE }));
    expect(uses).toEqual([{ ...first, from: NOON, at: NOON + 80 * MINUTE, times: 3 }]);
    expect(addUse(uses, use({ at: NOON + 141 * MINUTE }))).toHaveLength(2);
    for (const other of [{ by: "claude" }, { did: "copied" }, { what: "code" }, { item: "mail" }, { host: "gist.github.com" }, { failed: true }, { beside: "claude" }] as const)
      expect(addUse(uses, use({ at: NOON + 81 * MINUTE, ...other })), JSON.stringify(other)).toHaveLength(2);
    // A page can say another name each time that a program works in it.
    const named = Array.from({ length: 50 }, (_, i) => use({ at: NOON + i, by: "claude", did: "worked", item: undefined, host: "shop.ro", user: `a${i}@example.com` }));
    expect(named.reduce(addUse, [])).toMatchObject([{ user: "a0@example.com", times: 50 }]);
  });
  it("puts the row of a command right when Windows could not start it", () => {
    const ran = (more: Partial<Use> = {}) => use({ by: "program", name: "Claude Code", did: "ran", what: "key", command: "pnpm test", host: undefined, ...more });
    const other = ran({ item: "openai" });
    const once = addUse(addUse([], other), ran());
    expect(addUse(once, ran({ failed: true }))).toMatchObject([{ id: other.id }, { failed: true }]);
    // It had worked before.
    const twice = addUse(once, ran({ at: NOON + MINUTE }));
    expect(addUse(twice, ran({ at: NOON + MINUTE, failed: true })).map(({ item, times = 1, failed = false }) => [item, times, failed])).toEqual([["openai", 1, false], ["github", 1, false], ["github", 1, true]]);
    expect(addUse([], ran({ failed: true }))).toHaveLength(1);
    // For everything else that fails, the try itself is what happened.
    expect(addUse([use({ did: "typed" })], use({ did: "typed", failed: true }))).toHaveLength(2);
  });
  it("starts a new row on a new day, and keeps a corrected one as it is", () => {
    const night = new Date(2027, 2, 10, 23, 50).getTime();
    expect(addUse([use({ at: night })], use({ at: night + 20 * MINUTE }))).toHaveLength(2);
    expect(addUse([use({ by: "unknown", mine: true })], use({ by: "unknown", at: NOON + MINUTE }))).toHaveLength(2);
  });
  it("forgets yours after 180 days and those of programs after a year", () => {
    const old = (days: number, by: Use["by"]) => use({ at: NOON - days * DAY, by });
    const uses = [old(366, "claude"), old(364, "claude"), old(181, "you"), old(179, "you")];
    expect(tidyUses(uses, NOON).map((u) => (NOON - u.at) / DAY)).toEqual([364, 179]);
  });
  it("cannot be emptied by a program that fills it", () => {
    const taken = [use({ by: "claude", at: NOON - 9 * DAY }), use({ by: "program", name: "Claude Code", did: "filled", at: NOON - 9 * DAY })];
    const yours = [use({ at: NOON - 9 * DAY })];
    const noise = Array.from({ length: 9000 }, (_, i) =>
      use({ by: "claude", at: NOON - i, did: (["worked", "refused", "typed"] as const)[i % 3], item: i % 3 < 2 ? `item${i}` : undefined, host: `site${i}.ro` }),
    );
    const kept = tidyUses([...noise, ...taken, ...yours], NOON);
    for (const one of [...taken, ...yours]) expect(kept).toContain(one);
    expect(kept).toHaveLength(1503); // a no needs a click of the person each time
  });
  it("keeps what the person answered, whatever a program calls itself and however often it looks", () => {
    const old = { at: NOON - 9 * DAY, by: "program", item: undefined, host: undefined } as const;
    const answers = [
      use({ ...old, name: "Bad", did: "refused", what: "key", command: "node evil.js" }),
      use({ ...old, name: "Every AI", did: "allowed", what: "names", lasts: "hour" }),
      use({ ...old, by: "you", did: "stopped", what: undefined }),
      use({ ...old, by: "you", did: "exported", what: "csv" }),
    ];
    const taken = use({ ...old, name: "Bad", did: "ran", what: "key", item: "openai", command: "node build.js" });
    const looks = Array.from({ length: 3000 }, (_, i) => use({ ...old, at: NOON - i, name: `Tool ${i}`, did: "shown", what: "names" }));
    const kept = tidyUses([...answers, taken, ...looks], NOON);
    for (const one of [...answers, taken]) expect(kept).toContain(one);
    expect(kept).toHaveLength(305);
  });
  it("cannot be filled by pages, neither by one nor by many", () => {
    const [mine, theirs] = [use({ at: NOON - 9 * DAY }), use({ at: NOON - 9 * DAY, by: "claude", did: "typed", item: undefined, host: "shop.ro" })];
    // Ten tenths fill a pile, so it takes ten sites, and there is one of its own for each kind.
    const from = (count: number, more: (i: number) => Partial<Use>) => Array.from({ length: count }, (_, i) => use({ at: NOON - i, did: "typed", ...more(i) }));
    const sameSite = [...from(3000, (i) => ({ item: "evil", host: `a${i}.evil.com` })), ...from(900, (i) => ({ by: "claude", item: undefined, host: `a${i}.evil.com` }))];
    const one = tidyUses([mine, theirs, ...sameSite], NOON);
    expect([one.includes(mine), one.includes(theirs), one.length]).toEqual([true, true, 2 + 200 + 50]);
    const many = tidyUses([mine, theirs, ...from(3000, (i) => ({ item: undefined, host: `site${i}.com` }))], NOON);
    expect([many.includes(mine), many.includes(theirs), many.length]).toEqual([true, true, 302]);
  });
  it("tells when a program comes to an account for the first time", () => {
    const worked = use({ by: "claude", did: "worked" });
    expect(isFirst([use()], worked)).toBe(true);
    expect(isFirst([use({ by: "claude", did: "refused" })], worked)).toBe(true);
    expect(isFirst([use({ by: "unknown", did: "typed" })], worked)).toBe(false);
    expect(isFirst([use({ by: "unknown", did: "typed", mine: true })], worked)).toBe(false); // the person knows already
    expect(isFirst([use({ by: "claude", did: "worked", item: "mail", host: "github.com" })], worked)).toBe(true);
    // Nobody has to hear of what they have just allowed, or of what they did.
    expect(isFirst([], use({ by: "claude", did: "filled" }))).toBe(false);
    expect(isFirst([], use({ did: "typed" }))).toBe(false);
  });
  it("counts what CTRL did by itself as the person's own", () => {
    const own = use({ by: "ctrl" });
    expect([pickUses([own], { who: "programs" }), pickUses([own], { who: "you" })]).toEqual([[], [own]]);
    expect(isFirst([own], use({ by: "claude", did: "typed" }))).toBe(true); // it says nothing about programs
    expect(tidyUses([use({ by: "ctrl", at: NOON - 181 * DAY })], NOON)).toEqual([]);
  });
  it("can be read by entry, by who and by day, newest first", () => {
    const uses = [use({ at: 1 }), use({ at: 2, by: "claude" }), use({ at: 3, by: "claude", mine: true }), use({ at: 4, item: "mail" })];
    const at = (...args: Parameters<typeof pickUses>) => pickUses(...args).map((u) => u.at);
    expect(at(uses, {})).toEqual([4, 3, 2, 1]);
    expect(at(uses, { item: "github", limit: 2 })).toEqual([3, 2]);
    expect(at(uses, { who: "programs" })).toEqual([2]);
    expect(at(uses, { who: "you", since: 3 })).toEqual([4, 3]);
  });
});

describe("in words", () => {
  const say = (more: Partial<Use>) => `${whoDid(use(more))} ${sayUse(use(more))}`;
  it("reads like a sentence", () => {
    expect(say({})).toBe("You filled in the password on github.com");
    expect(say({ by: "claude", times: 3 })).toBe("Claude filled in the password on github.com, 3 times");
    expect(say({ by: "unknown", did: "typed", failed: true })).toBe("Maybe an AI typed a password that github.com did not accept");
    expect(say({ did: "typed", what: "new", beside: "claude" })).toBe("You typed a new password on github.com, in a tab that Claude uses");
    expect(say({ did: "provider", what: "google" })).toBe("You signed in on github.com with Google");
    expect(say({ by: "claude", did: "worked", what: undefined, times: 9 })).toBe("Claude worked on github.com");
    expect(say({ did: "shown", what: "key", host: undefined })).toBe("You looked at the key");
    expect(say({ did: "copied", what: "old", host: undefined })).toBe("You copied an old one from the history");
    expect(say({ did: "exported", what: "csv", host: undefined })).toBe("You exported every password as plain text");
    expect(say({ did: "exported", what: "setup", host: undefined })).toBe("You made a setup code for another device");
    expect(say({ by: "claude", did: "refused", what: undefined })).toBe("Claude asked to sign in on github.com. You said no");
    expect(say({ by: "claude", did: "allowed", lasts: "hour" })).toBe("Claude may sign in on github.com for an hour. You said yes");
    expect(say({ by: "program", name: "Claude Code" })).toBe("Claude Code filled in the password on github.com");
    expect(say({ by: "unknown", did: "typed", mine: true })).toBe("You typed the password on github.com");
    expect(say({ by: "ctrl" })).toBe("CTRL filled in the password on github.com when the page opened");
    const command = { by: "program", name: "Claude Code", what: "key", host: undefined, command: "pnpm test" } as const;
    expect(say({ ...command, did: "ran", times: 2 })).toBe("Claude Code ran pnpm test with the key, 2 times");
    expect(say({ ...command, did: "ran", failed: true })).toBe("Claude Code tried to run pnpm test with the key, but Windows could not start it");
    expect(say({ ...command, did: "allowed", lasts: "unlocked" })).toBe("Claude Code may run pnpm test with the key until CTRL locks. You said yes");
    expect(say({ ...command, did: "refused" })).toBe("Claude Code asked to run pnpm test with the key. You said no");
    expect(say({ ...command, name: "A terminal", did: "took" })).toBe("A terminal got the key itself, to run pnpm test");
    expect(say({ ...command, did: "ran", command: `node ${"x".repeat(200)}` }).length).toBeLessThan(130);
    const brought = { by: "program", name: "Cursor", what: "key", host: undefined } as const;
    expect(say({ ...brought, did: "saved" })).toBe("Cursor saved a new key");
    expect(say({ ...brought, did: "saved", seen: true })).toBe("Cursor saved a new key. The AI has seen this key");
    expect(say({ ...brought, did: "changed", seen: true })).toBe("Cursor renewed the key. The AI has seen this key");
    expect(say({ ...brought, did: "refused", what: "added" })).toBe("Cursor asked to save a new key. You said no");
    expect(say({ ...brought, did: "took", what: "password" })).toBe("Cursor got the password itself");
    expect(say({ ...brought, did: "refused", what: "itself" })).toBe("Cursor asked to see a password or key itself. You said no");
  });
  it("has words for everything, also without a site", () => {
    const all: Did[] = ["filled", "typed", "browser", "other", "provider", "worked", "copied", "shown", "made", "saved", "changed", "exported", "ran", "took", "allowed", "refused", "cleared"];
    for (const did of all) for (const host of ["github.com", undefined]) expect(sayUse(use({ did, host }))).not.toMatch(/undefined|null| {2}|\u2014|\u2013/);
  });
  it("lets a person take over only what can have been theirs", () => {
    expect(canBeYou(use({ by: "unknown", did: "typed" }))).toBe(true);
    for (const no of [{ by: "you" }, { by: "ctrl" }, { by: "program" }, { by: "claude", did: "filled" }, { by: "claude", did: "refused" }, { by: "claude", did: "worked", mine: true }] as const) expect(canBeYou(use(no)), JSON.stringify(no)).toBe(false);
  });
});

describe("the log in the engine", () => {
  const page = "https://github.com/login";
  const setup = async () => {
    const own = device();
    await own.engine.create(MASTER);
    const id = await own.engine.save(login());
    return { ...own, id };
  };
  const SECRET = "Xy7!kLm2@pQr9";

  it("notes every login that CTRL fills, and who took it", async () => {
    const { engine, id } = await setup();
    await engine.fill(id, page, "password");
    await engine.fill(id, page, "password", { by: "claude" });
    await engine.make("https://new.example.com/join", "martin", { by: "you", beside: "claude" });
    expect(await engine.activity()).toMatchObject([
      { by: "you", beside: "claude", did: "made", host: "new.example.com" },
      { by: "claude", did: "filled", what: "password", item: id, host: "github.com" },
      { by: "you", did: "filled", what: "password", item: id, host: "github.com" },
    ]);
    await expect(engine.fill(id, "https://evil.example.com", "password")).rejects.toThrow();
    expect(await engine.activity()).toHaveLength(3);
    // By itself, CTRL fills nothing that is closed to AIs: one of them can have opened the page.
    await engine.patch(id, { noAgents: true });
    await expect(engine.fill(id, page, "password", { by: "ctrl" })).rejects.toThrow();
  });
  it("holds no secret, and nobody can read it from the disk", async () => {
    const { engine, store, id } = await setup();
    await engine.fill(id, page, "password", { by: "claude" });
    await engine.touched(id, "copied", "password");
    expect(JSON.stringify(await engine.activity())).not.toContain(SECRET);
    expect(store.data.has("log")).toBe(true);
    for (const word of [SECRET, "github", "claude", "copied", id]) expect(store.data.get("log")).not.toContain(word);
  });
  it("is no part of the vault, so nothing is synced because of it", async () => {
    const { engine, store, id } = await setup();
    const before = [store.data.get("vault"), store.data.get("rev"), store.data.get("dirty")];
    await engine.touched(id, "shown", "password");
    expect([store.data.get("vault"), store.data.get("rev"), store.data.get("dirty")]).toEqual(before);
  });
  it("seals what happens while CTRL is locked, and finds the entry later", async () => {
    const { engine, store, id } = await setup();
    await engine.touched(id, "copied", "password");
    await engine.lock();
    const worked = { by: "claude", did: "worked", url: `${page}?secret=1`, at: Date.now() } as const;
    await engine.note(worked);
    await engine.note({ ...worked, url: "https://github.com/other" }); // the same site again
    await engine.note({ ...worked, url: "https://news.example.com/" });
    await engine.note({ by: "claude", did: "typed", what: "password", url: page, user: "martin" });
    await expect(engine.activity()).rejects.toThrow("locked");
    for (const word of ["github", "claude", "news.example"]) expect(store.data.get("uses")).not.toContain(word);
    expect(JSON.parse(store.data.get("uses")!)).toHaveLength(3);
    await engine.unlock(MASTER);
    expect((await engine.activity()).map((u) => [u.by, u.did, u.item, u.host])).toEqual([
      ["claude", "typed", id, "github.com"],
      ["claude", "worked", id, "github.com"],
      ["you", "copied", id, undefined],
    ]);
    expect(store.data.get("uses")).toBe("[]");
    await engine.lock();
    await engine.note(worked);
    expect(JSON.parse(store.data.get("uses")!)).toHaveLength(1);
  });
  it("keeps the first rows when something floods it while locked", async () => {
    const { engine, store } = await setup();
    await engine.lock();
    await engine.note({ by: "claude", did: "typed", what: "password", url: page, user: "martin" });
    for (let i = 0; i < 320; i++) await engine.note({ by: "claude", did: "worked", url: `https://site${i}.example${i}.com/` });
    await engine.note({ by: "claude", did: "worked", url: page, user: "martin", signedIn: true });
    expect(JSON.parse(store.data.get("uses")!)).toHaveLength(302);
    await engine.unlock(MASTER);
    expect((await engine.activity()).map((u) => u.did)).toEqual(["worked", "typed"]);
  }, 60_000); // 322 rows, each sealed on its own, take long on a busy computer
  it("gives no site all the room while CTRL is locked, and keeps no endless address", async () => {
    const { engine, store } = await setup();
    await engine.lock();
    for (let i = 0; i < 50; i++) await engine.note({ by: "claude", did: "typed", what: "password", url: `https://a${i}.github.com/${"x".repeat(5_000)}`, user: `u${i}${"y".repeat(5_000)}` });
    expect(JSON.parse(store.data.get("uses")!)).toHaveLength(30);
    await engine.note({ by: "claude", did: "typed", what: "password", url: "https://other.ro/" });
    expect(JSON.parse(store.data.get("uses")!)).toHaveLength(31);
    expect(store.data.get("uses")!.length).toBeLessThan(31 * 1_000);
    for (const path of [`session?token=${"1".repeat(5_000)}`, "x".repeat(50_000)]) await engine.seal({ type: "login", url: `https://long.ro/${path}`, username: "ana", secret: "Some-Pass-71", at: Date.now() });
    expect(store.data.get("inbox")!.length).toBeLessThan(2_000);
    await engine.unlock(MASTER);
    expect((await engine.activity()).some((use) => use.host === "other.ro")).toBe(true);
    expect((await engine.snapshot()).items.map((item) => item.url)).toContain("https://long.ro/session");
  });
  it("says who brought a key that went in without an answer", async () => {
    const { engine } = await setup();
    const key = (end: string, by?: "claude") => ({ type: "key", url: "https://vercel.com/account/settings/tokens?team=1", secret: `vcp_${""}aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY${end}`, issuer: "vercel", at, ...(by && { by }) }) as const;
    const at = Date.now() - 5_000;
    await engine.lock();
    await engine.seal(key("5zA7", "claude"));
    await engine.seal({ type: "login", url: "https://new.ro/login", username: "ana", secret: "Some-Pass-71", at }); // typed: that is a row of its own
    await engine.seal(key("5zB8"));
    await engine.unlock(MASTER);
    await engine.seal(key("5zC9", "claude")); // nobody answered the question about it
    const rows = await engine.activity();
    expect(rows).toMatchObject([["claude", "vercel.com"], ["you", "vercel.com"], ["claude", "vercel.com"]].map(([by, host]) => ({ by, did: "saved", what: "key", host, at })));
    expect(await Promise.all(rows.map(async ({ item }) => (await engine.item(item!)).secret!.slice(-4)))).toEqual(["5zC9", "5zB8", "5zA7"]);
  });
  it("tells of a first visit that happened while CTRL was locked", async () => {
    const { store, session, id } = await setup();
    const met: Use[] = [];
    const engine = new Engine(store, session, { kdf: FAST, met: (use) => met.push(use) });
    const visit = async () => {
      await engine.lock();
      for (const event of [{ did: "worked", signedIn: true }, { did: "typed", what: "password", user: "martin" }] as const) await engine.note({ by: "claude", url: page, ...event });
      await engine.note({ by: "claude", did: "worked", url: "https://nobody-knows.ro/" });
      await engine.unlock(MASTER);
    };
    await visit();
    expect(met).toMatchObject([{ by: "claude", did: "worked", item: id }]);
    await visit();
    expect(met).toHaveLength(1);
  });
  it("starts anew when it is damaged, without touching the vault", async () => {
    const { engine, store, id } = await setup();
    await engine.touched(id, "copied", "password");
    await store.set({ log: { iv: "AAAAAAAAAAAAAAAA", ct: "AAAA" } });
    expect(await engine.activity()).toEqual([]);
    await engine.touched(id, "shown", "password");
    expect(await engine.activity()).toMatchObject([{ did: "shown" }]);
    await store.set({ uses: [{ vague: false, box: "{}" }] });
    await engine.lock();
    await engine.unlock(MASTER);
    expect(await engine.item(id)).toMatchObject({ secret: SECRET });
    expect(await engine.activity()).toHaveLength(1);
  });
  it("lets the person correct a row, but keeps what CTRL thought", async () => {
    const { engine, id } = await setup();
    const { use, first } = await engine.note({ by: "unknown", did: "typed", what: "password", url: page, user: "martin" });
    expect(first).toBe(true);
    await engine.fill(id, page, "password", { by: "claude" });
    const [filled] = await engine.activity();
    await engine.itWasMe(use!.id, filled!.id);
    expect(await engine.activity({ who: "programs" })).toMatchObject([{ did: "filled", by: "claude" }]);
    expect(await engine.activity({ who: "you" })).toMatchObject([{ by: "unknown", mine: true }]);
  });
  it("notes every key that a command gets, and gives no other secret to one", async () => {
    const { engine, id } = await setup();
    const key = (extra: object = {}) => engine.save({ kind: "key", title: "AWS", username: "AKIA7", secret: "aws-secret-" + "Zq8Xw3Rt", tags: [], ...extra });
    const [aws, plain] = [await key(), await key({ title: "OpenAI", username: undefined, secret: "sk-" + "Zq8Xw3Rt7Yp2" })];
    const note = { by: "program", name: "Claude Code", did: "ran", command: "pnpm test" } as const;
    expect(await engine.useKeys([{ id: aws, variables: [{ name: "ID", part: "id" }, { name: "SECRET", part: "key" }] }, { id: plain, variables: [{ name: "OPENAI", part: "key" }] }], note)).toEqual({
      keys: { ID: "AKIA7", SECRET: "aws-secret-" + "Zq8Xw3Rt", OPENAI: "sk-" + "Zq8Xw3Rt7Yp2" },
      secrets: ["aws-secret-" + "Zq8Xw3Rt", "sk-" + "Zq8Xw3Rt7Yp2"],
    });
    expect(await engine.activity({ who: "programs" })).toMatchObject([{ item: plain, ...note, what: "key" }, { item: aws, ...note, what: "key" }]);
    expect((await engine.snapshot()).items.filter(({ usedAt }) => usedAt).map((item) => item.id).sort()).toEqual([aws, plain].sort());
    // One that is not for programs stops all of it, and nothing is noted.
    const closed = await key({ noAgents: true });
    const gone = await key();
    await engine.trash(gone);
    for (const no of [id, closed, gone, "nothing", "__proto__"]) await expect(engine.useKeys([aws, no].map((one) => ({ id: one, variables: [{ name: "K", part: "key" as const }] })), note)).rejects.toThrow("not for programs");
    expect(await engine.activity({ who: "programs" })).toHaveLength(2);
    await engine.lock();
    await expect(engine.useKeys([{ id: aws, variables: [{ name: "K", part: "key" }] }], note)).rejects.toThrow();
  });
  it("is cleared only with the master password, and says so", async () => {
    const { engine, store, id } = await setup();
    await engine.fill(id, page, "password", { by: "claude" });
    await expect(engine.clearActivity("not the password")).rejects.toThrow();
    expect(await engine.activity()).toHaveLength(1);
    await engine.clearActivity(MASTER);
    expect(await engine.activity()).toMatchObject([{ by: "you", did: "cleared" }]);
    await engine.erase(MASTER);
    expect([...store.data.keys()].filter((key) => key === "log" || key === "uses")).toEqual([]);
  });
  it("notes what leaves the vault as a whole", async () => {
    const { engine } = await setup();
    await engine.exportCsv(MASTER);
    await engine.backup();
    await engine.newRecoveryCode({ password: MASTER });
    await engine.changePassword({ password: MASTER }, "another-very-long-password");
    expect((await engine.activity()).map((u) => [u.did, u.what])).toEqual([["changed", "master"], ["exported", "recovery"], ["exported", "backup"], ["exported", "csv"]]);
    await expect(engine.exportCsv("wrong password")).rejects.toThrow();
    expect(await engine.activity()).toHaveLength(4);
  });
});

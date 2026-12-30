import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leakFinder, readBreaches, type Breach } from "../src/core/breaches";
import { hex } from "../src/core/bytes";
import { DAY, dateKey } from "../src/core/dates";
import { Engine } from "../src/core/engine";
import * as V from "../src/core/vault";
import { FAST, login, MASTER, MemoryStore } from "./helpers";

// As the service writes them.
const raw = (Domain: string, BreachDate: string, more: Record<string, unknown> = {}) => ({
  Name: Domain.split(".")[0], Title: Domain, Domain, BreachDate, AddedDate: `${BreachDate}T10:00:00Z`, PwnCount: 1000,
  DataClasses: ["Email addresses", "Passwords"], IsVerified: true, IsFabricated: false, IsSensitive: false, IsRetired: false,
  IsSpamList: false, IsMalware: false, IsStealerLog: false, ...more,
});
const noPasswords = { DataClasses: ["Email addresses", "Names"] };
const at = (day: string) => Date.parse(`${day}T12:00:00`);

describe("the list of hacked sites", () => {
  it("keeps what is about one site and leaves out the rest", () => {
    const list = readBreaches([
      raw("LinkedIn.com", "2012-05-05"),
      raw("trello.com", "2024-01-16", { ...noPasswords, IsVerified: false, IsSensitive: true }),
      raw("", "2019-01-07"), // a collection from many places
      ...["IsSpamList", "IsMalware", "IsStealerLog", "IsFabricated", "IsRetired"].map((flag) => raw(`${flag}.com`, "2020-01-01", { [flag]: true })),
      raw("nodate.com", "soon"),
      raw("localhost", "2020-01-01"),
      { Domain: 7, BreachDate: "2020-01-01" },
      null,
      "text",
    ]);
    expect(list).toEqual([
      { domain: "linkedin.com", date: "2012-05-05", data: ["Email addresses"], passwords: true },
      { domain: "trello.com", date: "2024-01-16", data: ["Email addresses", "Names"], unsure: true, discreet: true },
    ]);
  });
  it("does not take an error page for a list without hacked sites", () => {
    for (const answer of [null, {}, [], "<html>", { statusCode: 429 }]) expect(() => readBreaches(answer)).toThrow("Try again later");
  });
});

describe("whether a hacked site matters to an entry", () => {
  const list = readBreaches([
    raw("bazar.ro", "2020-06-15"),
    raw("bazar.ro", "2016-01-01"),
    raw("bazar.ro", "2023-01-01", noPasswords),
    raw("xbox.com", "2021-03-01"),
    raw("forum.salon.ro", "2021-03-01"),
    raw("github.io", "2021-03-01"),
    raw("names.ro", "2021-03-01", noPasswords),
  ]);
  const leakOf = leakFinder(list);
  const entry = (day: string, extra: Partial<V.Item> = {}): V.Item => ({
    id: "x", kind: "login", title: "Shop", url: "https://www.bazar.ro/login", username: "ana", secret: "Xy7!kLm2@pQr9", tags: [], createdAt: at(day), updatedAt: at(day), ...extra,
  });
  const found = (item: V.Item) => {
    const leak = leakOf(item);
    return leak && [leak.domain, leak.date, leak.password];
  };

  it("depends on whether the password was in use then", () => {
    expect(found(entry("2019-01-01"))).toEqual(["bazar.ro", "2020-06-15", "yes"]);
    expect(found(entry("2020-06-15"))).toEqual(["bazar.ro", "2020-06-15", "yes"]);
    // CTRL knows it since later, but it can be older than that.
    expect(found(entry("2026-01-01"))).toEqual(["bazar.ro", "2020-06-15", "maybe"]);
    expect(found(entry("2019-01-01", { changedAt: at("2022-01-01") }))).toEqual(["bazar.ro", "2020-06-15", "maybe"]);
    // Newer for certain: then only what else was taken is left.
    expect(found(entry("2026-01-01", { madeAfter: "2020-06-15" }))).toEqual(["bazar.ro", "2023-01-01", "no"]);
    expect(found(entry("2026-01-01", { madeAfter: "2025-12-31" }))).toBeUndefined();
    // Another manager says when the password before this one was replaced.
    const history = [{ secret: "old", at: at("2024-01-01") }];
    expect(found(entry("2019-01-01", { history }))).toEqual(["bazar.ro", "2020-06-15", "maybe"]);
    expect(found(entry("2019-01-01", { history: [{ ...history[0]!, from: "Edge import" }] }))).toEqual(["bazar.ro", "2020-06-15", "yes"]);
  });
  it("is no alarm without passwords on one of the two sides", () => {
    expect(found(entry("2019-01-01", { secret: undefined, via: ["google"] }))).toEqual(["bazar.ro", "2023-01-01", "no"]);
    expect(found(entry("2019-01-01", { url: "https://names.ro/" }))).toEqual(["names.ro", "2021-03-01", "no"]);
    for (const kind of ["key", "note"] as const) expect(found(entry("2019-01-01", { kind }))).toBeUndefined();
    expect(found(entry("2019-01-01", { kind: "service" }))).toEqual(["bazar.ro", "2020-06-15", "yes"]);
  });
  it("counts for the site, its company and its other addresses, not for its neighbours", () => {
    const old = (url: string, urls?: string[]) => found(entry("2019-01-01", { url, urls }))?.[0];
    expect(old("https://my.bazar.ro/account")).toBe("bazar.ro");
    expect(old("https://login.live.com/")).toBe("xbox.com");
    expect(old("https://else.ro/", ["https://bazar.ro/"])).toBe("bazar.ro");
    // The forum had accounts of its own.
    expect(old("https://forum.salon.ro/login")).toBe("forum.salon.ro");
    expect(old("https://salon.ro/login")).toBeUndefined();
    // Strangers share these names.
    expect(old("https://ana.github.io/")).toBeUndefined();
    expect(old("https://notbazar.ro/")).toBeUndefined();
    expect(old("http://192.168.1.1/")).toBeUndefined();
    expect(old("")).toBeUndefined();
  });
  it("shows on the entry, and only the certain ones are a problem", () => {
    const vault = V.emptyVault({});
    for (const [id, day] of [["old", "2019-01-01"], ["new", "2026-01-01"], ["bin", "2019-01-01"]] as const) vault.items[id] = { ...entry(day), id, title: id };
    vault.items.bin!.deletedAt = at("2026-02-01");
    const views = Object.fromEntries(V.viewItems(vault, at("2026-03-01"), leakOf).map((v) => [v.id, v]));
    expect([views.old!.issues, views.new!.issues, views.bin!.issues]).toEqual([["exposed"], [], []]);
    expect([views.old!.leak?.password, views.new!.leak?.password, views.bin!.leak]).toEqual(["yes", "maybe", undefined]);
    expect(V.viewItems(vault, at("2026-03-01"))[0]).not.toHaveProperty("leak");
    // On a list of passwords is worse, and one alarm is enough.
    vault.items.old!.breached = 5;
    expect(V.viewItems(vault, at("2026-03-01"), leakOf).find((v) => v.id === "old")).toMatchObject({ issues: ["breached"], leak: { password: "yes" } });
  });
});

describe("how new a password is", () => {
  const vault = () => V.emptyVault({});
  const event = (extra: Partial<V.LoginEvent> = {}): V.LoginEvent => ({ type: "login", url: "https://bazar.ro/login", username: "ana", secret: "First-Pass-81", at: at("2026-05-10"), ...extra });
  const note = (v: V.Vault, extra: Partial<V.LoginEvent> = {}) => V.applyPlan(v, V.planCapture(v, event(extra)))!;

  it("is known when a page asked for a new one or CTRL made it, not from a login", () => {
    expect(note(vault())).not.toHaveProperty("madeAfter");
    expect(note(vault(), { fresh: true }).madeAfter).toBe("2026-05-09");
    const v = vault();
    V.addMade(v, "https://bazar.ro/signup", { secret: "Made-Pass-81", username: "ana", at: at("2026-05-01") });
    expect(note(v, { secret: "Made-Pass-81" }).madeAfter).toBe("2026-04-30");
  });
  it("goes on with the next password, but not with one typed in the editor", () => {
    const v = vault();
    const { id } = note(v, { fresh: true });
    // Seen at a login: it replaced the one before, so it is newer still.
    expect(note(v, { secret: "Second-Pass-82", at: at("2026-06-10") }).madeAfter).toBe("2026-05-09");
    expect(note(v, { secret: "Third-Pass-83", at: at("2026-07-10"), fresh: true }).madeAfter).toBe("2026-07-09");
    expect(V.saveItem(v, { ...v.items[id]!, notes: "x" }, id)).toHaveProperty("madeAfter", "2026-07-09");
    expect(V.saveItem(v, { ...v.items[id]!, secret: "Maybe-Old-84" }, id)).not.toHaveProperty("madeAfter");
  });
  it("comes back when a change is undone", () => {
    const v = vault();
    const { id } = note(v, { fresh: true });
    const before = structuredClone(v.items[id]!);
    note(v, { secret: "Second-Pass-82", at: at("2026-06-10"), fresh: true });
    V.undoItem(v, id, before);
    expect(v.items[id]).toMatchObject({ secret: "First-Pass-81", madeAfter: "2026-05-09" });
  });
  it("is kept when devices merge, for the password it is about", () => {
    const a = vault();
    const { id } = note(a);
    const b = structuredClone(a);
    V.saveItem(a, { ...a.items[id]!, madeAfter: "2026-04-01" }, id);
    V.saveItem(b, { ...b.items[id]!, notes: "x", madeAfter: "2026-02-01" }, id);
    for (const [x, y] of [[a, b], [b, a]] as const) expect(V.mergeVaults(x, y).items[id]).toMatchObject({ notes: "x", madeAfter: "2026-04-01" });
    note(b, { secret: "Second-Pass-82", at: Date.now() + 1000 });
    delete b.items[id]!.madeAfter;
    for (const [x, y] of [[a, b], [b, a]] as const) expect(V.mergeVaults(x, y).items[id]).not.toHaveProperty("madeAfter");
  });
});

// Stands in for both services and remembers what it was asked.
class Pwned {
  breaches = [raw("bazar.ro", "2020-06-15"), raw("old.ro", "2015-01-01")];
  leaked = new Map<string, number>(); // by SHA-1
  asked: string[] = [];
  down = "";
  add = async (secret: string, count = 5) => this.leaked.set((await hex("SHA-1", secret)).toUpperCase(), count);
  fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    this.asked.push(url);
    expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    if (this.down && url.includes(this.down)) throw new TypeError("Failed to fetch");
    if (url === "https://haveibeenpwned.com/api/v3/latestbreach") return Response.json(this.breaches.at(-1));
    if (url === "https://haveibeenpwned.com/api/v3/breaches") return Response.json(this.breaches);
    const prefix = url.match(/^https:\/\/api\.pwnedpasswords\.com\/range\/([0-9A-F]{5})$/)?.[1];
    if (!prefix) throw new Error(`Nobody may ask ${url}`);
    const hits = [...this.leaked].filter(([hash]) => hash.startsWith(prefix)).map(([hash, n]) => `${hash.slice(5)}:${n}`);
    return new Response([`${"0".repeat(35)}:0`, ...hits].join("\r\n"));
  };
  take = () => this.asked.splice(0).map((url) => url.replace("https://", "").replace(/range\/.*/, "range"));
}

describe("looking for leaks", () => {
  let pwned: Pwned;
  beforeEach(() => vi.stubGlobal("fetch", (pwned = new Pwned()).fetch));
  afterEach(() => vi.unstubAllGlobals());
  const LATEST = "haveibeenpwned.com/api/v3/latestbreach";
  const LIST = "haveibeenpwned.com/api/v3/breaches";
  const RANGE = "api.pwnedpasswords.com/range";

  const setup = async () => {
    const told: string[][] = [];
    const store = new MemoryStore();
    // Like the extension: every change can start a look.
    const engine: Engine = new Engine(store, new MemoryStore(), { kdf: FAST, leaked: (items) => told.push(items.map((i) => i.title)), changed: () => void engine.watchLeaks() });
    await engine.create(MASTER);
    const save = (title: string, url: string, secret: string) => engine.save(login({ title, url, secret }));
    const view = async (id: string) => (await engine.snapshot()).items.find((i) => i.id === id)!;
    // Whatever a change started has to be over.
    const settle = async () => {
      for (let i = 0; i < 5; i++) await new Promise((go) => setTimeout(go));
      await (engine as unknown as { looking?: Promise<unknown> }).looking;
    };
    return { engine, store, told, save, view, settle };
  };

  it("asks nobody before the first press, nor when it is turned off", async () => {
    const { engine, save, settle } = await setup();
    await save("Shop", "https://bazar.ro/", "Leaked-Pass-81");
    await engine.watchLeaks();
    await engine.setSettings({ watchLeaks: false });
    await engine.watchLeaks();
    await settle();
    expect(pwned.asked).toEqual([]);
  });

  it("turns the watch on with the first press, and finds passwords and sites", async () => {
    const { engine, store, told, save, view, settle } = await setup();
    await pwned.add("Leaked-Pass-81");
    const [shop, fine] = [await save("Shop", "https://bazar.ro/", "Leaked-Pass-81"), await save("Fine", "https://fine.ro/", "Clean-Pass-82")];
    await engine.save(login({ title: "Shop key", kind: "key", secret: "Leaked-Pass-81" }));
    expect(await engine.checkLeaks()).toEqual({ checked: 2, leaked: 1, hacked: 0 });
    await settle();
    expect(pwned.take().sort()).toEqual([RANGE, RANGE, LATEST, LIST].sort());
    expect((await engine.settings()).watchLeaks).toBe(true);
    expect([(await view(shop)).issues, (await view(fine)).issues]).toEqual([["breached"], []]);
    expect((await view(shop)).leak).toMatchObject({ domain: "bazar.ro", password: "maybe" });
    expect((await engine.snapshot()).watched).toEqual({ passwords: expect.any(Number), sites: expect.any(Number) });
    expect(told).toEqual([]); // the person is looking at the result
    // Only five characters of a hash went out.
    expect(store.dump()).not.toContain("Leaked-Pass-81");
    // Again: the list only comes when there is something new in it.
    await engine.checkLeaks();
    expect(pwned.take().sort()).toEqual([RANGE, RANGE, LATEST].sort());
    pwned.breaches.push(raw("fine.ro", dateKey()));
    expect(await engine.checkLeaks()).toEqual({ checked: 2, leaked: 1, hacked: 1 });
    expect((await view(fine)).issues).toEqual(["exposed"]);
    // The person knows better.
    await engine.patch(shop, { madeAfter: (await view(shop)).leak!.date });
    expect((await view(shop)).leak).toBeUndefined();
  });

  it("asks about nothing more once CTRL is locked or the watch is turned off", async () => {
    const { engine, save, view, settle } = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 16; i++) ids.push(await save(`Site ${i}`, `https://site${i}.ro/`, `Own-Pass-${i}-x`));
    // Six ask at the same time, and none gets its answer before the end came.
    const slow = async (end: () => Promise<unknown>, look: () => Promise<unknown>) => {
      pwned.take();
      let answer = () => {};
      const held = new Promise<void>((go) => (answer = go));
      vi.stubGlobal("fetch", async (...args: Parameters<Pwned["fetch"]>) => {
        const said = await pwned.fetch(...args);
        if (String(args[0]).includes("/range/")) await held;
        return said;
      });
      const looked = look().then(() => "done", (error: Error) => error.message);
      await vi.waitFor(() => expect(pwned.asked.filter((url) => url.includes("/range/"))).toHaveLength(6));
      await end();
      answer();
      const said = await looked;
      await settle();
      vi.stubGlobal("fetch", pwned.fetch);
      return [said, pwned.take().filter((url) => url === RANGE).length];
    };
    expect(await slow(() => engine.lock(), () => engine.checkLeaks())).toEqual(["CTRL is locked.", 6]);
    await engine.unlock(MASTER);
    // The same when that comes while it still works out what to ask.
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const early = vi.spyOn(crypto.subtle, "digest").mockImplementation((how, data) => {
      if (how === "SHA-1") void engine.lock();
      return digest(how, data);
    });
    await expect(engine.checkLeaks()).rejects.toThrow("locked");
    early.mockRestore();
    expect(pwned.take()).not.toContain(RANGE);
    await engine.setSettings({ watchLeaks: false });
    await engine.unlock(MASTER);
    expect(await slow(() => engine.setSettings({ watchLeaks: false }), () => engine.checkLeaks())).toEqual([expect.stringContaining("turned off"), 6]);
    // What nobody was asked about is not "fine".
    expect((await view(ids[0]!)).breached).toBeUndefined();
    // Somebody who presses the button with the watch turned off still gets a whole answer.
    expect(await engine.checkLeaks()).toEqual({ checked: 16, leaked: 0, hacked: 0 });
  });

  it("then looks at new passwords at once, at all of them monthly and at sites daily", async () => {
    const { engine, told, save, settle } = await setup();
    const now = Date.now();
    await save("First", "https://first.ro/", "First-Pass-81");
    await engine.checkLeaks(now);
    pwned.take();
    await pwned.add("Leaked-Pass-82");
    await save("Second", "https://bazar.ro/", "Leaked-Pass-82");
    await settle();
    expect(pwned.take()).toEqual([RANGE]);
    expect(told.splice(0)).toEqual([["Second"]]);
    await engine.watchLeaks(now + DAY / 2);
    expect(pwned.take()).toEqual([]);
    await engine.watchLeaks(now + 2 * DAY);
    expect(pwned.take()).toEqual([LATEST]);
    // The number of finds grew, which is no news.
    const before = (await engine.snapshot()).items.map((i) => i.updatedAt);
    await pwned.add("Leaked-Pass-82", 900);
    await engine.watchLeaks(now + 32 * DAY);
    expect(pwned.take().sort()).toEqual([RANGE, RANGE, LATEST, LIST].sort());
    expect((await engine.snapshot()).items.map((i) => i.updatedAt)).toEqual(before);
    expect(told).toEqual([]);
  });

  it("tells once about a site that joins the list, but not about the old ones", async () => {
    const { engine, told, save, view, settle } = await setup();
    const now = Date.now();
    const shop = await save("Shop", "https://bazar.ro/", "Clean-Pass-81");
    const club = await save("Club", "https://salon.ro/", "Clean-Pass-82");
    await engine.setSettings({ watchLeaks: true });
    await settle();
    expect(pwned.take().sort()).toEqual([RANGE, RANGE, LATEST, LIST].sort());
    expect((await view(shop)).leak?.password).toBe("maybe");
    expect(told).toEqual([]);
    // Only its owner knows whether the password at the club is from before that.
    pwned.breaches.push(raw("salon.ro", "2025-11-01"));
    await engine.watchLeaks(now + 2 * DAY);
    expect(told.splice(0)).toEqual([["Club"]]);
    expect((await view(club)).issues).toEqual([]);
    await engine.watchLeaks(now + 4 * DAY);
    expect(told).toEqual([]);
    await engine.trash(club);
    pwned.breaches.push(raw("salon.ro", "2025-12-01"));
    await engine.watchLeaks(now + 6 * DAY);
    expect(told).toEqual([]);
  });

  it("keeps what one service said when the other is silent, and waits before it asks again", async () => {
    const { engine, told, save, view, settle } = await setup();
    const now = Date.now();
    await engine.setSettings({ watchLeaks: true });
    await settle();
    pwned.take();
    pwned.down = "haveibeenpwned.com";
    await pwned.add("Leaked-Pass-81");
    const id = await save("Shop", "https://bazar.ro/", "Leaked-Pass-81");
    await settle();
    await engine.watchLeaks(now + 2 * DAY);
    expect((await view(id)).issues).toEqual(["breached"]);
    expect(told).toEqual([["Shop"]]);
    pwned.take();
    await engine.watchLeaks(now + 2 * DAY + 60_000);
    expect(pwned.take()).toEqual([]);
    await engine.watchLeaks(now + 2 * DAY + 11 * 60_000);
    expect(pwned.take()).toEqual([LATEST]);
    // A press asks at once and says what went wrong.
    await expect(engine.checkLeaks(now + 2 * DAY + 12 * 60_000)).rejects.toThrow("The leak service did not answer");
    pwned.down = "";
    await engine.checkLeaks(now + 2 * DAY + 12 * 60_000);
    expect((await view(id)).leak?.password).toBe("maybe");
  });

  it("is not confused by a password that changes meanwhile, or by a lock", async () => {
    const { engine, save, view } = await setup();
    await pwned.add("Leaked-Pass-81");
    const id = await save("Shop", "https://bazar.ro/", "Leaked-Pass-81");
    const { fetch } = pwned;
    let meanwhile = () => engine.patch(id, { secret: "Clean-Pass-82" });
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => (await meanwhile(), fetch(...args)));
    await engine.checkLeaks();
    expect(await view(id)).toMatchObject({ issues: [] });
    meanwhile = () => engine.lock();
    await expect(engine.checkLeaks()).rejects.toThrow("locked");
    expect(await engine.snapshot()).toMatchObject({ state: "locked", items: [] });
  });

  it("forgets the list and its dates when the vault is erased", async () => {
    const { engine, store, save } = await setup();
    await save("Shop", "https://bazar.ro/", "Clean-Pass-81");
    await engine.checkLeaks();
    expect(store.data.has("breaches")).toBe(true);
    await engine.erase(MASTER);
    expect([...store.data.keys()].filter((key) => ["breaches", "watched"].includes(key))).toEqual([]);
    await engine.setSettings({ watchLeaks: false }); // else the new vault gets dates of its own
    await engine.create(MASTER);
    expect((await engine.snapshot()).watched).toBeUndefined();
  });
});

it("reads a list of the size of the real one quickly", () => {
  const list: Breach[] = readBreaches(Array.from({ length: 1100 }, (_, i) => raw(`site${i}.com`, "2020-01-01")));
  const leakOf = leakFinder(list);
  expect(leakOf({ id: "x", kind: "login", title: "x", url: "https://site700.com/", secret: "x", tags: [], createdAt: 0, updatedAt: 0 })?.domain).toBe("site700.com");
});

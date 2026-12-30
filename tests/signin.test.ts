import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Need } from "../src/core/agents";
import type { Engine } from "../src/core/engine";
import type { Glance } from "../src/extension/protocol";
import { SignIns } from "../src/extension/signin";
import { MemoryStore } from "./helpers";

const entry = (id: string, more: object = {}) => ({ id, title: id, username: `${id}@example.com`, url: "https://emag-demo.ro/login", hasSecret: true, hasTotp: false, via: [], ...more });
type Entry = ReturnType<typeof entry> & { urls?: string[]; noAgents?: true };
const glance = (url: string, more: Partial<Glance> = {}): Glance => ({ url, refused: false, tabOnly: false, signedIn: false, ...more });
const form = (url: string, need: Need = "password") => glance(url, { need });

// A browser with tabs that show what a test says.
interface Tab { id: number; url: string; active: boolean; status: string; shows: Glance[]; incognito?: boolean }
let tabs: Tab[] = [];
const browser = {
  windows: { getLastFocused: async () => ({ id: 1, incognito: false }) },
  tabs: {
    query: async ({ active }: { active?: boolean }) => tabs.filter((tab) => !active || tab.active),
    get: async (id: number) => ({ ...(tabs.find((tab) => tab.id === id) ?? (() => { throw new Error("No tab."); })()) }),
    create: async ({ url, active }: { url: string; active: boolean }) => {
      if (active) for (const tab of tabs) tab.active = false;
      const tab: Tab = { id: 100 + tabs.length, url, active, status: "complete", shows: [form(url)] };
      tabs.push(tab);
      return { ...tab };
    },
    remove: async (id: number) => void (tabs = tabs.filter((tab) => tab.id !== id)),
    update: async (id: number) => void tabs.forEach((tab) => (tab.active = tab.id === id)),
  },
  scripting: { executeScript: async ({ target }: { target: { tabId: number } }) => tabs.find((tab) => tab.id === target.tabId)!.shows.map((result) => ({ result })) },
};
const open = (id: number, url: string, ...shows: Glance[]) => {
  for (const tab of tabs) tab.active = false;
  tabs.push({ id, url, active: true, status: "complete", shows: shows.length ? shows : [glance(url)] });
};
const own = () => tabs.find(({ id }) => id >= 100)!;

let entries: Entry[] = [];
let isOpen = true;
const engine = { match: async () => entries, item: async (id: string) => entries.find((one) => one.id === id), isOpen: async () => isOpen } as unknown as Engine;
const setup = (...all: Entry[]) => {
  entries = all;
  return new SignIns(engine, new MemoryStore());
};
const claude = { who: "program:1", name: "Claude Code" };
const url = "https://emag-demo.ro/login";
const login = { item: "a", url, found: false, hasCode: false };

beforeEach(() => {
  [tabs, isOpen] = [[], true];
  vi.useFakeTimers();
  vi.stubGlobal("chrome", { ...browser, runtime: { id: "x" } });
});
afterEach(() => void vi.useRealTimers());
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

describe("the logins for a site", () => {
  it("leaves out those without a password and those closed to AIs", async () => {
    const signIns = setup(entry("a"), entry("b", { hasSecret: false }), entry("c", { noAgents: true }), entry("d", { hasTotp: true }));
    expect(await signIns.logins(url, "")).toEqual([{ ...login, item: "a" }, { ...login, item: "d", hasCode: true }]);
  });
  it("takes the username as a wish", async () => {
    const signIns = setup(entry("work", { username: "Me@Work.ro" }), entry("other", { username: "me@work.ro.example" }), entry("flat"));
    const found = async (wish: string) => (await signIns.logins(url, wish)).map(({ item }) => item);
    expect([await found("me@work.ro"), await found("me@"), await found("nobody")]).toEqual([["work"], ["work", "other"], []]);
  });
  it("takes the page from the entry, whatever is open", async () => {
    const signIns = setup(entry("a", { urls: ["https://id.emag-demo.ro/start"] }));
    open(1, "https://emag-demo.ro/users/evil", form("https://emag-demo.ro/users/evil"));
    expect(await signIns.logins("https://emag-demo.ro/users/evil", "")).toEqual([login]);
    expect(await signIns.logins("https://id.emag-demo.ro", "")).toEqual([{ ...login, url: "https://id.emag-demo.ro/start" }]);
  });
  it("takes the page with HTTPS where the entry has it with and without", async () => {
    const signIns = setup(entry("a", { url: "http://emag-demo.ro/login", urls: ["https://www.emag-demo.ro/"] }));
    expect(await signIns.logins(url, "")).toEqual([login]);
  });
  it("takes an open page where the entry knows none, and says so", async () => {
    const front = "https://emag-demo.ro/";
    const signIns = setup(entry("a", { url: front }));
    const page = async () => (await signIns.logins(url, "")).map(({ url, found }) => [url, found])[0];
    expect(await page()).toEqual([front, false]);
    open(1, "https://emag-demo.ro.evil.com/login", form("https://emag-demo.ro.evil.com/login"));
    open(2, "https://emag-demo.ro/news", glance("https://emag-demo.ro/news"), form("https://ads.com/login"));
    open(3, "https://emag-demo.ro/2fa", form("https://emag-demo.ro/2fa", "code"));
    expect(await page()).toEqual([front, false]);
    open(4, front, form(front));
    expect(await page()).toEqual([front, false]); // that is the page in the entry
    tabs.pop();
    // Another page of the same place, as every front page of a forum or a shop has them.
    for (const other of ["https://emag-demo.ro/?p=66", "https://emag-demo.ro/#/login"]) {
      open(4, other, form(other));
      expect(await page()).toEqual([other, true]);
      tabs.pop();
    }
    // The question could not show all of this one.
    const long = `https://emag-demo.ro/login?next=${"x".repeat(300)}`;
    open(5, long, form(long));
    expect(await page()).toEqual([front, false]);
    open(6, "https://auth.emag-demo.ro/user/login?next=1", form("https://auth.emag-demo.ro/user/login?next=1"));
    expect(await page()).toEqual(["https://auth.emag-demo.ro/user/login?next=1", true]);
  });
  it("leaves the address of the entry once that led to no login form", async () => {
    const signIns = setup(entry("a"));
    open(1, "https://emag-demo.ro/new-login", form("https://emag-demo.ro/new-login"));
    const ended = signIns.run(login, claude, true);
    await pass(0);
    own().shows = [glance(url)];
    await pass(7);
    expect((await ended).result).toBe("no login form");
    expect(await signIns.logins(url, "")).toEqual([{ ...login, url: "https://emag-demo.ro/new-login", found: true }]);
  });
});

describe("a sign-in for a program", () => {
  const step = (need: Need, more: object = {}) => ({ url, need, change: false, page: "page1", ...more });

  it("gives its own tab each part once, in order, for that site and that form", async () => {
    const signIns = setup(entry("a"));
    const ended = signIns.run({ ...login, hasCode: true }, claude, true);
    await pass(0);
    const { id } = own();
    expect(signIns.has(id)).toBe(true);
    const next = (need: Need, more: object = {}, tab = id) => signIns.next(tab, step(need, more));
    const take = (need: Need, more: object = {}, tab = id) => signIns.take(tab, { item: "a", ...step(need), ...more });
    for (const more of [{ url: "https://evil.ro/login" }, { to: "evil.ro" }, { change: true }]) expect([next("password", more), take("password", more)], JSON.stringify(more)).toEqual([undefined, undefined]);
    expect([next("password", {}, 1), take("password", {}, 1), take("password", { item: "b" })]).toEqual([undefined, undefined, undefined]);
    for (const need of ["name", "password", "code"] as const) {
      expect([next(need), take(need), next(need), take(need)]).toEqual(["a", { by: "program", name: "Claude Code" }, undefined, undefined]);
    }
    own().shows = [glance("https://emag-demo.ro/home", { signedIn: true })];
    await pass(2);
    expect((await ended).result).toBe("signed in");
    expect(signIns.has(id)).toBe(false);
  });
  it("asks for no code that CTRL does not have", async () => {
    const signIns = setup(entry("a"));
    void signIns.run(login, claude, true);
    await pass(0);
    expect([signIns.next(own().id, step("name")), signIns.next(own().id, step("code"))]).toEqual(["a", undefined]);
  });
  it("is over when the program is gone, when CTRL locks and when the tab closes", async () => {
    for (const [end, said] of [
      [(signIns) => signIns.forget("program:2"), undefined],
      [(signIns) => signIns.forget("program:1"), "stopped"],
      [(signIns) => signIns.forget(), "stopped"],
      [() => void (isOpen = false), "stopped"],
      [() => void (tabs = []), "tab closed"],
    ] as [(signIns: SignIns) => void, string | undefined][]) {
      [tabs, isOpen] = [[], true];
      const signIns = setup(entry("a"));
      let result: string | undefined;
      void signIns.run(login, claude, true).then((ended) => (result = ended.result));
      await pass(0);
      const { id } = own();
      end(signIns);
      await pass(1);
      expect(result).toBe(said);
      expect(Boolean(signIns.take(id, { item: "a", ...step("password") }))).toBe(!said);
      signIns.forget();
      await pass(1);
    }
  });
  it("is over also when the program goes before the tab is there", async () => {
    const signIns = setup(entry("a"));
    const first = signIns.run(login, claude, true);
    signIns.forget("program:1");
    await pass(1);
    expect([(await first).result, tabs]).toEqual(["stopped", []]);
    // The browser takes its time with this one.
    vi.stubGlobal("chrome", { ...browser, tabs: { ...browser.tabs, create: (tab: { url: string; active: boolean }) => new Promise((done) => setTimeout(() => done(browser.tabs.create(tab)), 1_000)) } });
    const second = signIns.run(login, claude, true);
    await pass(0.5);
    signIns.forget("program:1");
    await pass(1);
    const { id } = own();
    expect([(await second).result, signIns.has(id), signIns.take(id, { item: "a", ...step("password") })]).toEqual(["stopped", false, undefined]);
  });
  it("ends at some point, whatever the page does", async () => {
    const signIns = setup(entry("a"));
    let result = "";
    void signIns.run(login, claude, true).then((ended) => (result = ended.result));
    await pass(0);
    for (let i = 0; i < 70 && !result; i++) {
      own().shows = [form(`${url}?${i}`)]; // never the same for long
      await pass(1);
    }
    expect(result).toBe("still on the login page");
  });
  it("counts the tries of each account, and by whom", async () => {
    const signIns = setup(entry("a"));
    const attempt = async (who: string) => {
      const ended = signIns.run(login, { who, name: "" }, true);
      await pass(0);
      tabs = [];
      await pass(1);
      await ended;
    };
    for (const who of ["program:1", "program:2"]) await attempt(who);
    expect(await signIns.tooMuch(login)).toBeUndefined();
    await attempt("program:1");
    expect(await signIns.tooMuch(login)).toEqual(["program:1", "program:2", "program:1"]);
    expect(await signIns.tooMuch({ ...login, item: "b" })).toBeUndefined();
    await pass(10 * 60);
    expect(await signIns.tooMuch(login)).toBeUndefined();
  });
  it("tries one account once at a time, and no more often when several were allowed", async () => {
    const signIns = setup(entry("a"), entry("b"));
    let said = "";
    const run = (item: string) => signIns.run({ ...login, item }, claude, true).then(({ result, next }) => ((said = next), result));
    const all = [run("a"), run("a"), run("b")];
    await pass(0);
    expect([tabs.length, await all[1]]).toEqual([2, "already on its way"]);
    tabs = [];
    await pass(1);
    expect(await Promise.all(all)).toEqual(["tab closed", "already on its way", "tab closed"]);
    const more: string[] = [];
    for (let i = 0; i < 3; i++) {
      const next = run("a");
      await pass(0);
      tabs = [];
      await pass(1);
      more.push(await next);
    }
    expect(more).toEqual(["tab closed", "tab closed", "too often"]);
    expect(said).toContain("tried to sign in there three times in the last ten minutes");
  });

  const signsIn = async (after: Partial<Glance>, asked = true) => {
    const signIns = setup(entry("a"));
    open(1, "https://news.ro/");
    const ended = signIns.run(login, claude, asked);
    await pass(0);
    const { id } = own();
    signIns.take(id, { item: "a", ...step("password") });
    own().url = "https://emag-demo.ro/home";
    own().shows = [glance("https://emag-demo.ro/home", after)];
    const front = () => tabs.find((tab) => tab.active)?.id;
    const during = front() === id;
    await pass(4);
    return { ...(await ended), during, stays: tabs.some((tab) => tab.id === id), front: front() };
  };
  it("closes its tab only where somebody has the site open and is signed in for sure", async () => {
    expect(await signsIn({ signedIn: true })).toMatchObject({ result: "signed in", stays: true });
    tabs = [];
    open(2, "https://emag-demo.ro/cart");
    expect(await signsIn({ signedIn: true })).toMatchObject({ result: "signed in", during: true, stays: false, front: 1, next: "Reload the page of that site that is open, then go on." });
    for (const [after, said] of [[{ signedIn: false }, /does not say that somebody is signed in/], [{ signedIn: true, tabOnly: true }, /for that one tab/]] as const) {
      tabs = [];
      open(2, "https://emag-demo.ro/cart");
      expect(await signsIn(after)).toMatchObject({ result: "signed in", stays: true, next: expect.stringMatching(said) });
    }
  });
  it("does not come to the front when nobody was asked", async () => {
    expect(await signsIn({ signedIn: true }, false)).toMatchObject({ result: "signed in", during: false, front: 1 });
  });
  it("fills in nothing where the form sends it to another site", async () => {
    const signIns = setup(entry("a"));
    const ended = signIns.run(login, claude, true);
    await pass(0);
    own().shows = [{ ...form(url), to: "https://evil.ro" }];
    await pass(2);
    expect((await ended).result).toBe("form of another site");
  });
});

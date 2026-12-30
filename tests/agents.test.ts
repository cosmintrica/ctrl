import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { afterSignIn, EVERYONE, findPermit, grantsFor, isAllowed, isTired, MINUTE, nameProgram, nextStep, outcomeOf, permitFor, spend, type Choice, type Grant, type Heard, type Look, type Need, type Request, type Sight, type Wish } from "../src/core/agents";
import { WrongKeyError } from "../src/core/crypto";
import { LockedError } from "../src/core/engine";
import { mergeItem, type Item } from "../src/core/vault";
import { asQuestion, Asks, noted, programId } from "../src/extension/asks";
import type { WorkerMessage } from "../src/extension/protocol";
import { device, login, MASTER, MemoryStore } from "./helpers";

const NOW = Date.UTC(2027, 0, 5, 12);
const wish = (extra: Partial<Wish> = {}): Wish => ({ who: "tab:1", item: "a", url: "https://github.com/login", need: "password", page: "page1", ...extra });
const yes = (choice: "once" | "hour" | "unlocked") => grantsFor(choice, wish(), NOW);

describe("what a person allowed", () => {
  it("covers one sign-in: the name, the password and the code, each once", () => {
    let grants: Grant[] | null = yes("once");
    for (const need of ["name", "password", "code"] as const) {
      expect(nextStep(grants!, wish({ need }), NOW)).toBe("a");
      grants = spend(grants!, wish({ need }), NOW);
      expect(grants).not.toBeNull();
      expect(isAllowed(grants!, wish({ need }), NOW)).toBe(false);
    }
    expect(grants).toEqual([]);
  });
  it("does not go back a step", () => {
    const grants = spend(yes("once"), wish(), NOW)!;
    for (const need of ["name", "password"] as const) expect(isAllowed(grants, wish({ need }), NOW)).toBe(false);
  });
  it("waits two minutes for the password, half a minute for the code, and not at all once somebody is signed in", () => {
    const [named, left] = [spend(yes("once"), wish({ need: "name" }), NOW)!, spend(yes("once"), wish(), NOW)!];
    expect([2 * MINUTE - 1, 2 * MINUTE].map((later) => isAllowed(named, wish({ page: "page2" }), NOW + later))).toEqual([true, false]);
    const code = (later: number, grants = left) => isAllowed(grants, wish({ need: "code" }), NOW + later);
    expect([code(30_000 - 1), code(30_000)]).toEqual([true, false]);
    // A site asks for a code again before it changes something. Nobody said yes to that.
    expect(code(0, afterSignIn(left, "tab:1"))).toBe(false);
    expect(code(0, afterSignIn(left, "tab:2"))).toBe(true);
    // What was not used yet, and what lasts longer, stays.
    expect(afterSignIn(yes("hour"), "tab:1")).toEqual(yes("hour"));
    expect(afterSignIn(spend(yes("hour"), wish(), NOW)!, "tab:1")).toHaveLength(1);
  });
  it("goes on to the code only in the page of the password, or in the one that it led to", () => {
    const code = (grants: Grant[], extra: Partial<Wish> = {}) => isAllowed(grants, wish({ need: "code", ...extra }), NOW);
    for (const choice of ["once", "hour", "unlocked"] as const) {
      expect(code(yes(choice)), choice).toBe(false); // nobody has signed in yet
      const after = spend(yes(choice), wish(), NOW)!;
      const led = { page: "page2", url: "https://github.com/sessions/two-factor", came: "https://github.com/login?return_to=%2F" };
      expect([code(after), code(after, led)]).toEqual([true, true]);
      for (const other of [
        { page: "page2" },
        { ...led, came: "" },
        { ...led, came: "https://github.com/settings/security" },
        { ...led, came: "https://evil.ro/login" },
        { ...led, inside: true },
        { inside: true },
        { page: undefined },
      ]) expect(code(after, other), JSON.stringify([choice, other])).toBe(false);
    }
  });
  it("covers a code, or an old password, only where the question was about that", () => {
    for (const choice of ["once", "hour", "unlocked"] as const) {
      const code = grantsFor(choice, wish({ need: "code" }), NOW);
      expect(isAllowed(code, wish({ need: "code" }), NOW)).toBe(true);
      // Signed in or not: the person saw which it was.
      expect(isAllowed(code, wish({ need: "code", inside: true }), NOW)).toBe(true);
      for (const other of [{ need: "password" }, { need: "name" }, { need: "code", page: "page2" }, { need: "code", page: undefined }, { need: "code", page: "page2", came: "https://github.com/login" }] as const)
        expect(isAllowed(code, wish(other), NOW), JSON.stringify([choice, other])).toBe(false);
      expect(spend(code, wish({ need: "code" }), NOW)).toEqual([]); // whatever was chosen, one is one
      const change = grantsFor(choice, wish({ change: true }), NOW);
      const after = spend(change, wish({ change: true }), NOW);
      expect(after).toEqual([]);
    }
    // Without a page nobody can tell where it is.
    const nowhere = wish({ need: "code", page: undefined });
    expect(isAllowed(grantsFor("once", nowhere, NOW), nowhere, NOW)).toBe(false);
  });
  it("is not about a form that sends the login to another site, unless the question said so", () => {
    for (const choice of ["once", "hour", "unlocked"] as const) {
      expect(isAllowed(yes(choice), wish({ to: "evil.ro" }), NOW)).toBe(false);
      const both = grantsFor(choice, wish({ to: "login.partner.ro" }), NOW);
      expect([isAllowed(both, wish({ to: "login.partner.ro" }), NOW), isAllowed(both, wish({ to: "evil.ro" }), NOW), isAllowed(both, wish(), NOW)]).toEqual([true, false, true]);
    }
  });
  it("ends in time", () => {
    expect(isAllowed(yes("once"), wish(), NOW + 5 * MINUTE - 1)).toBe(true);
    expect(isAllowed(yes("once"), wish(), NOW + 5 * MINUTE)).toBe(false);
    expect(isAllowed(yes("hour"), wish(), NOW + 60 * MINUTE - 1)).toBe(true);
    expect(isAllowed(yes("hour"), wish(), NOW + 60 * MINUTE)).toBe(false);
    expect(isAllowed(yes("unlocked"), wish(), NOW + 1e10)).toBe(true);
  });
  it("lasts for more than one sign-in when it is longer, but goes on by itself only once", () => {
    let grants = yes("hour");
    for (let i = 0; i < 3; i++) grants = spend(grants, wish(), NOW)!;
    expect(isAllowed(grants, wish(), NOW)).toBe(true);
    expect(nextStep(grants, wish(), NOW)).toBeUndefined();
    expect(grants).toHaveLength(2); // the one that lasts, and the sign-in that is on its way
    // That of another tab goes on.
    const other = wish({ who: "tab:2", need: "name" });
    grants = spend(spend([...grants, ...grantsFor("once", other, NOW)], other, NOW)!, wish(), NOW)!;
    expect(nextStep(grants, { ...other, need: "password" }, NOW)).toBe("a");
  });
  it("is good for no other tab, entry or site", () => {
    for (const choice of ["once", "hour", "unlocked"] as const)
      for (const other of [
        { who: "tab:2" },
        { item: "b" },
        { url: "https://github.com.evil.ro/login" },
        { url: "http://github.com/login" },
        { url: "https://gitlab.com/login" },
        { url: "about:blank" },
        { url: "" },
      ])
        expect(spend(yes(choice), wish(other), NOW), JSON.stringify(other)).toBeNull();
  });
  it("covers a password that is changed only when it was about that", () => {
    const change = (choice: "once" | "hour" | "unlocked") => grantsFor(choice, wish({ change: true }), NOW);
    for (const choice of ["once", "hour", "unlocked"] as const) {
      expect(isAllowed(yes(choice), wish({ change: true }), NOW)).toBe(false);
      expect(isAllowed(change(choice), wish(), NOW)).toBe(false);
      expect(isAllowed(change(choice), wish({ change: true }), NOW)).toBe(true);
    }
    expect(nextStep(change("once"), wish({ need: "name" }), NOW)).toBeUndefined();
  });
  it("stops listening after two refusals, for ten minutes", () => {
    expect(isTired()).toBe(false);
    expect(isTired([NOW], NOW)).toBe(false);
    expect(isTired([NOW - 9 * MINUTE, NOW], NOW)).toBe(true);
    expect(isTired([NOW - 11 * MINUTE, NOW], NOW)).toBe(false);
    // Ten minutes from the last one, and not from the first.
    expect([isTired([NOW - 9 * MINUTE, NOW], NOW + 10 * MINUTE - 1), isTired([NOW - 9 * MINUTE, NOW], NOW + 10 * MINUTE)]).toEqual([true, false]);
    // Only the last ones count, as many as it takes.
    expect([isTired([NOW, NOW, NOW], NOW, 4), isTired([NOW - 11 * MINUTE, NOW, NOW, NOW, NOW], NOW, 4)]).toEqual([false, true]);
  });
});

describe("what a program is called", () => {
  it("is told as a name that somebody gave it, unless CTRL knows such programs", () => {
    const named = (name: string, folder = "") => nameProgram({ name, folder });
    expect([named("Claude Code"), named("Claude Code", "Shop"), named("A terminal", "Shop")]).toEqual(["Claude Code", "Claude Code in Shop", "A terminal in Shop"]);
    expect([named("You"), named("Every AI", "Shop"), named("claude code"), named("")]).toEqual(['A program called "You"', 'A program called "Every AI" in Shop', 'A program called "claude code"', "A program without a name"]);
  });
  it("tells no folder that goes on like the sentence of CTRL, and no name that ends its own quotes", () => {
    const named = (name: string, folder = "") => nameProgram({ name, folder });
    expect([named("Claude Code", "Project CTRL"), named("Claude Code", "Shop. You"), named("Claude Code", "Târgu-Jiu_2")]).toEqual(['Claude Code in "Project CTRL"', 'Claude Code in "Shop. You"', "Claude Code in Târgu-Jiu_2"]);
    for (const quote of ['"', "\u201d", "\u201c", "\u00bb"]) expect([named(`x${quote} You`), named("Claude Code", `x${quote} You`)]).toEqual([`A program called "x' You"`, `Claude Code in "x' You"`]);
  });
});

describe("how a sign-in in a tab of CTRL's own ended", () => {
  const all: Need[] = ["name", "password", "code"];
  const sight = (extra: Partial<Sight> = {}): Sight => ({ open: true, loading: false, elsewhere: false, refused: false, signedIn: false, left: all, hasCode: false, ...extra });
  const after = (seconds: number, extra: Partial<Sight> = {}) => outcomeOf(sight(extra), seconds * 1000);

  it("is not clear while something still goes on", () => {
    for (const one of [
      after(11, { need: "password" }),
      after(11, { need: "password", left: ["code"] }),
      after(9, { loading: true, left: ["code"] }),
      after(1, { left: ["code"] }),
      after(3, { left: ["code"], hasCode: true }),
      after(7, { need: "code", left: [], hasCode: true }),
      after(5),
      after(9, { left: ["password", "code"] }),
      after(14, { open: false }),
    ]) expect(one).toBeUndefined();
  });
  it("worked when the login form is gone after the password", () => {
    expect(after(3, { left: ["code"] })).toBe("signed in");
    expect(after(1, { left: ["code"], signedIn: true })).toBe("signed in");
    expect(after(5, { left: ["code"], hasCode: true })).toBe("signed in"); // this site knows the browser and wants no code
    expect(after(3, { left: [], hasCode: true })).toBe("signed in");
  });
  it("needs a person for a code that CTRL does not have, or that was not taken", () => {
    expect(after(2, { need: "code", left: ["code"] })).toBe("needs a code");
    expect(after(9, { need: "code", left: [], hasCode: true })).toBe("needs a code");
  });
  it("did not work when the site says so, or stays where it is", () => {
    expect(after(0, { need: "password", left: ["code"], refused: true })).toBe("still on the login page");
    expect(after(0, { need: "password", refused: true })).toBeUndefined(); // from before
    expect(after(13, { need: "name", left: ["password", "code"] })).toBe("still on the login page");
    expect(after(11, { left: ["password", "code"] })).toBe("still on the login page"); // it asks for something else than a password
  });
  it("did not begin where there is nothing to fill in", () => {
    expect(after(7)).toBe("no login form");
    expect(after(3, { signedIn: true })).toBe("already signed in");
    expect(after(2, { need: "password", elsewhere: true })).toBe("form of another site");
    expect(after(16, { open: false })).toBe("page did not open");
  });
  it("is clear at some point, whatever the page shows", () => {
    for (const open of [true, false])
      for (const loading of [true, false])
        for (const need of [undefined, ...all])
          for (const left of [all, ["password", "code"], ["code"], []] as Need[][])
            for (const [elsewhere, refused, signedIn, hasCode] of [[false, false, false, false], [true, true, true, true], [false, true, false, true], [false, false, true, false]] as const)
              expect(outcomeOf({ open, loading, need, left, elsewhere, refused, signedIn, hasCode }, Infinity)).toBeTruthy();
  });
});

const setup = async () => {
  const { engine, store } = device();
  await engine.create(MASTER);
  return { engine, store };
};
const PRF = btoa("x".repeat(32));

describe("proof that it is the person", () => {
  it("is the master password or the device, and nothing else", async () => {
    const { engine } = await setup();
    await engine.prove({ password: MASTER });
    await expect(engine.prove({ prf: PRF })).rejects.toThrow(WrongKeyError); // not set up yet
    await engine.enableDevice("cred", "salt", PRF, { password: MASTER });
    await engine.prove({ prf: PRF });
    for (const wrong of [undefined, null, {} as never, { password: "" }, { password: `${MASTER} ` }, { prf: btoa("y".repeat(32)) }, { prf: "" }])
      await expect(engine.prove(wrong), JSON.stringify(wrong)).rejects.toThrow(WrongKeyError);
  });
  it("counts only while the vault is open, and leaves it as it is", async () => {
    const { engine } = await setup();
    await engine.lock();
    await expect(engine.prove({ password: MASTER })).rejects.toThrow(LockedError);
    expect(await engine.isOpen()).toBe(false);
  });
});

describe("what a program outside the browser may do", () => {
  const ask = (extra: Partial<Request> = {}): Request => ({ who: "program:1", may: "names", call: "find bank", ...extra });
  const permit = (choice: "once" | "hour" | "unlocked", extra: Partial<Request> = {}, everyone = false) => permitFor(ask(extra), choice, everyone, NOW);
  const may = (given: ReturnType<typeof permit>, extra: Partial<Request> = {}, later = 0) => Boolean(findPermit([given], ask(extra), NOW + later));

  it("covers one question when the yes was for once", () => {
    const once = permit("once");
    expect([may(once), may(once, { call: "find mail" }), may(once, { who: "program:2" }), may(once, {}, 5 * MINUTE)]).toEqual([true, false, false, false]);
  });
  it("covers every question of that program for as long as the person said", () => {
    expect([may(permit("hour"), { call: "x" }), may(permit("hour"), { who: "program:2" }), may(permit("hour"), {}, 60 * MINUTE - 1), may(permit("hour"), {}, 60 * MINUTE)]).toEqual([true, false, true, false]);
    expect(may(permit("unlocked"), {}, 1e10)).toBe(true);
  });
  it("shows what is weak only after a yes about that, which covers nothing else", () => {
    expect([may(permit("unlocked"), { may: "problems" }), may(permit("unlocked", { may: "problems" }))]).toEqual([false, false]);
    expect(may(permit("unlocked", { may: "problems" }), { may: "problems" })).toBe(true);
  });
  it("holds for every program only for names, and never for once", () => {
    expect(permit("hour", {}, true).who).toBe(EVERYONE);
    expect(may(permit("hour", {}, true), { who: "program:2" })).toBe(true);
    for (const own of [permit("once", {}, true), permit("hour", { may: "problems" }, true)]) expect(own.who).toBe("program:1");
  });
  it("keeps the yes for once while a longer one is there", () => {
    const [once, hour] = [permit("once"), permit("hour")];
    expect(findPermit([once, hour], ask(), NOW)).toBe(hour);
  });
});

describe("an entry closed to AIs", () => {
  it("is not filled for them, only for a person", async () => {
    const { engine } = await setup();
    const id = await engine.save(login({ noAgents: true }));
    const page = "https://github.com/login";
    expect(await engine.match(page)).toMatchObject([{ id, noAgents: true }]);
    await expect(engine.fill(id, page, "password", { by: "claude" })).rejects.toThrow("another site");
    expect(await engine.fill(id, page, "password")).toMatchObject({ secret: "Xy7!kLm2@pQr9" });
  });
  it("stays closed when another device changed something else", async () => {
    const { engine } = await setup();
    const id = await engine.save(login());
    const item = () => engine.item(id) as Promise<Item>;
    const before = await item();
    await engine.patch(id, { noAgents: true });
    const closed = await item();
    const renamed: Item = { ...before, title: "Work", updatedAt: closed.updatedAt + 5, edited: { title: [closed.updatedAt + 5] } };
    for (const merged of [mergeItem(closed, renamed), mergeItem(renamed, closed)]) expect(merged).toMatchObject({ title: "Work", noAgents: true });
    await engine.patch(id, { noAgents: undefined });
    expect(mergeItem(closed, await item()).noAgents).toBeUndefined();
  });
});

describe("asking the person", () => {
  type Told = [number, WorkerMessage, string];
  let shown = true; // somebody can close the window
  const there = async () => (shown ? ({} as unknown) : Promise.reject(new Error("No window with that id.")));
  const windows = { get: vi.fn(there), update: vi.fn(there), create: vi.fn(async () => ({ id: (shown = true) && 7 })), getLastFocused: vi.fn(async () => ({ left: 0, top: 0, width: 1200 })) };
  const tabs = { update: vi.fn(async () => ({})) };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    vi.stubGlobal("chrome", { windows, tabs, runtime: { getURL: (path: string) => `chrome-extension://ctrl/${path}` } });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const start = async () => {
    const { engine } = await setup();
    const id = await engine.save(login());
    const told: Told[] = [];
    const session = new MemoryStore();
    const changed = vi.fn();
    const left = new Set<string>(); // programs that ended
    const asks = new Asks(engine, session, { changed, tell: (...message) => told.push(message), isHere: (who) => !left.has(who) });
    const ask = (extra: { tab?: number; need?: Need; host?: string; items?: string[]; inside?: boolean; change?: boolean; to?: string; came?: string } = {}) => {
      const { tab = 1, need = "password", host = "github.com", items = [id], inside = false, change = false, to, came } = extra;
      return asks.ask({ who: `tab:${tab}`, by: "claude", need, change, to, inside, items, tabId: tab, url: `https://${host}/login`, host, page: `page${tab}` }, came);
    };
    const take = (extra: Partial<Wish> = {}) => asks.take(wish({ item: id, ...extra }));
    return { engine, id, asks, ask, take, told, session, changed, left };
  };

  it("fills once, for the page that asked, after a proof", async () => {
    const { id, asks, ask, take, told } = await start();
    expect(await ask()).toBe("asked");
    expect(windows.create).toHaveBeenCalledTimes(1);
    const [question] = await asks.open();
    expect(question).toMatchObject({ kind: "sign-in", by: "claude", host: "github.com", items: [id] });
    for (const proof of [undefined, null, { password: "wrong password here" }]) await expect(asks.answer(question!.id, { choice: "once", item: id }, proof)).rejects.toThrow(WrongKeyError);
    expect(told).toEqual([]);
    expect(await take()).toBe(false);
    await asks.answer(question!.id, { choice: "once", item: id }, { password: MASTER });
    expect(told).toEqual([[1, { type: "fill-item", id }, "page1"]]);
    expect(await asks.open()).toEqual([]);
    expect(await take({ who: "tab:2" })).toBe(false);
    expect(await take()).toBe(true);
    expect(await take()).toBe(false);
    await expect(asks.answer(question!.id, { choice: "once", item: id }, { password: MASTER })).rejects.toThrow("over");
  });
  it("takes no answer about an entry that was not in the question", async () => {
    const { engine, asks, ask } = await start();
    const bank = await engine.save(login({ title: "Bank", url: "https://bank.ro" }));
    await ask();
    const [question] = await asks.open();
    await expect(asks.answer(question!.id, { choice: "unlocked", item: bank }, { password: MASTER })).rejects.toThrow("over");
  });
  it("takes a longer yes only for a sign-in", async () => {
    const { id, asks, ask, take } = await start();
    for (const step of [{ need: "code" }, { change: true }] as const) {
      await ask(step);
      const [question] = await asks.open();
      for (const choice of ["hour", "unlocked"] as const) await expect(asks.answer(question!.id, { choice, item: id }, { password: MASTER })).rejects.toThrow("over");
      await asks.answer(question!.id, { choice: "once", item: id }, { password: MASTER });
      expect([await take(), await take({ need: "name" }), await take({ ...step, page: "page2" }) && "need" in step, await take(step)]).toEqual([false, false, false, "need" in step]);
      await asks.forget("tab:1");
    }
  });
  it("asks anew when somebody is signed in by now", async () => {
    const { asks, ask } = await start();
    await ask({ need: "code" });
    const [first] = await asks.open();
    await ask({ need: "code", inside: true });
    const [second, ...more] = await asks.open();
    expect([second!.id === first!.id, asQuestion(second!), more]).toMatchObject([false, { inside: true, need: "code" }, []]);
  });
  it("asks anew when the form leads to another place by now", async () => {
    const { id, asks, ask } = await start();
    await ask();
    const [first] = await asks.open();
    await ask({ to: "evil.ro" });
    expect((await asks.open()).map(asQuestion)).toMatchObject([{ to: "evil.ro" }]);
    await expect(asks.answer(first!.id, { choice: "once", item: id }, { password: MASTER })).rejects.toThrow("over");
  });
  it("has one question per tab, and the same one when it asks again", async () => {
    const { asks, ask } = await start();
    await ask();
    const [first] = await asks.open();
    await ask();
    expect((await asks.open()).map((q) => q.id)).toEqual([first!.id]);
    await ask({ need: "code" });
    await ask({ tab: 2 });
    const open = await asks.open();
    expect(open.map((q) => [q.who, q.kind === "sign-in" && q.need])).toEqual([["tab:1", "code"], ["tab:2", "password"]]);
    expect(open[0]!.id).not.toBe(first!.id);
  });
  it("lets go of a question after five minutes, also while somebody types the password", async () => {
    const { engine, id, asks, ask, take, told } = await start();
    await ask();
    const [question] = await asks.open();
    const prove = engine.prove.bind(engine);
    engine.prove = async (proof) => {
      await prove(proof);
      vi.setSystemTime(NOW + 5 * MINUTE);
    };
    await expect(asks.answer(question!.id, { choice: "unlocked", item: id }, { password: MASTER })).rejects.toThrow("over");
    expect([await take(), told]).toEqual([false, []]);
  });
  it("is quiet after two refusals in a tab, or four in all of them", async () => {
    const { id, asks, ask, told } = await start();
    for (let i = 0; i < 2; i++) {
      expect(await ask()).toBe("asked");
      await asks.answer((await asks.open())[0]!.id, { choice: "no", item: id });
    }
    expect(told.map(([, message]) => message.type)).toEqual(["refused", "refused"]);
    expect(await ask()).toBe("quiet");
    // A program can open as many tabs as it likes, so four are enough for all of them.
    for (const tab of [2, 3]) {
      expect(await ask({ tab })).toBe("asked");
      await asks.answer((await asks.open())[0]!.id, { choice: "no", item: id });
    }
    expect(await ask({ tab: 4 })).toBe("quiet");
    vi.setSystemTime(NOW + 11 * MINUTE);
    expect(await ask()).toBe("asked");
  });
  it("closes an entry to AIs without a proof, because that only takes something away", async () => {
    const { engine, id, asks, ask, take, told } = await start();
    await ask();
    await asks.answer((await asks.open())[0]!.id, { choice: "never", item: id });
    expect((await engine.item(id)).noAgents).toBe(true);
    expect(told.map(([, message]) => message.type)).toEqual(["refused"]);
    expect(await take()).toBe(false);
  });
  it("notes which of several entries was closed", async () => {
    const { engine, id, asks, ask } = await start();
    const other = await engine.save(login({ title: "Work", username: "work@example.com" }));
    await ask({ items: [id, other] });
    await asks.answer((await asks.open())[0]!.id, { choice: "never", item: other });
    expect(await engine.activity({ who: "programs" })).toMatchObject([{ did: "refused", item: other }]);
  });
  it("does not ask again while a longer yes lasts", async () => {
    const { id, asks, ask, take, told } = await start();
    await ask();
    await asks.answer((await asks.open())[0]!.id, { choice: "hour", item: id }, { password: MASTER });
    expect([await take(), await take()]).toEqual([true, true]);
    expect(await ask()).toBe("given");
    expect(told.at(-1)).toEqual([1, { type: "fill-item", id }, "page1"]);
    expect(await asks.open()).toEqual([]);
    vi.setSystemTime(NOW + 61 * MINUTE);
    expect([await take(), await ask()]).toEqual([false, "asked"]);
  });
  it("forgets everything when CTRL locks, and what belongs to a tab when it closes", async () => {
    const { id, asks, ask, take } = await start();
    const allow = async (tab: number) => {
      await ask({ tab });
      await asks.answer((await asks.open())[0]!.id, { choice: "unlocked", item: id }, { password: MASTER });
    };
    await allow(1);
    await allow(2);
    await ask({ tab: 1, host: "github.com.evil.ro" });
    expect(await asks.open()).toHaveLength(1);
    await asks.forget("tab:1");
    expect([await asks.open(), await take(), await take({ who: "tab:2" })]).toEqual([[], false, true]);
    await asks.clear();
    expect(await take({ who: "tab:2" })).toBe(false);
  });
  it("tells the screens when the questions are gone, so that the window closes", async () => {
    const { asks, ask, changed } = await start();
    await ask();
    // What a screen finds when it looks after the last time it was told.
    let seen: Promise<unknown[]> | undefined;
    changed.mockImplementation(() => void (seen = asks.open()));
    await asks.clear();
    expect(await seen).toEqual([]);
  });

  // A program that came over the bridge waits for its answer.
  const wants = (asks: Asks, name: number, extra: { may?: Look; words?: string; wait?: number; stopped?: AbortSignal } = {}): Promise<Heard> => {
    const { may = "names", words = "bank", wait = 2_000, stopped } = extra;
    return asks.allows({ who: programId(String(name)), may, call: `${may} ${words}` }, { from: { name: "Claude Code", folder: "" }, tool: "find", words }, { again: `${may} ${words}`, wait, stopped });
  };
  const opened = (asks: Asks, count: number) => vi.waitFor(async () => expect(await asks.open()).toHaveLength(count));
  // It has to ask, so nothing allowed it before. The question goes when the call is called off.
  const hasToAsk = async (asks: Asks, call: (stopped: AbortSignal) => Promise<unknown>) => {
    const stop = new AbortController();
    const heard = call(stop.signal);
    await opened(asks, 1);
    stop.abort();
    await heard;
    await opened(asks, 0);
  };

  it("waits for the person, and asks one thing at a time", async () => {
    const { asks } = await start();
    const first = wants(asks, 1);
    const second = wants(asks, 1, { words: "mail" });
    const same = wants(asks, 1);
    await opened(asks, 1);
    const [question] = await asks.open();
    await expect(asks.answer(question!.id, { choice: "once" })).rejects.toThrow(WrongKeyError);
    await asks.answer(question!.id, { choice: "once" }, { password: MASTER });
    // Two asked the same. One of them has it, the other two are new questions.
    expect(await Promise.race([first, same])).toBe("yes");
    await opened(asks, 1);
    await asks.answer((await asks.open())[0]!.id, { choice: "hour" }, { password: MASTER });
    expect(await Promise.all([first, second, same])).toEqual(["yes", "yes", "yes"]);
    expect(await asks.open()).toEqual([]);
  });
  it("asks what is next in line, whatever became of the question before it", async () => {
    const { asks } = await start();
    const all = ["a", "b", "c", "d"].map((words) => wants(asks, 1, { words }));
    await opened(asks, 1);
    const next = async () => (await vi.waitFor(async () => (await asks.open())[0] ?? Promise.reject(new Error("Not yet.")))) as { id: string; words: string };
    const said: string[] = [];
    for (const choice of ["no", "once", "no"] as const) {
      const { id, words } = await next();
      said.push(words);
      await asks.answer(id, { choice }, { password: MASTER });
    }
    expect([said, await Promise.all(all)]).toEqual([["a", "b", "c"], ["no", "yes", "no", "quiet"]]);
  });
  it("is quiet after two refusals of one program, or four of all of them", async () => {
    const { asks } = await start();
    const refuse = async (name: number) => {
      const heard = wants(asks, name);
      await opened(asks, 1);
      await asks.answer((await asks.open())[0]!.id, { choice: "no" });
      return heard;
    };
    expect([await refuse(1), await refuse(1), await wants(asks, 1)]).toEqual(["no", "no", "quiet"]);
    // Each connection has a new name, so whoever starts again does not begin anew.
    expect([await refuse(2), await refuse(3), await wants(asks, 4)]).toEqual(["no", "no", "quiet"]);
    vi.setSystemTime(NOW + 11 * MINUTE);
    expect(await wants(asks, 4, { wait: 20 })).toBe("later");
  });
  it("is quiet as well after ten questions that programs took back", async () => {
    const { asks, left } = await start();
    for (let i = 0; i < 9; i++) await hasToAsk(asks, (stopped) => wants(asks, i, { stopped }));
    // One that ends while its question is open counts too, and one without a question does not.
    void wants(asks, 9);
    await opened(asks, 1);
    left.add("program:8").add("program:9");
    await asks.forget("program:8");
    expect(await wants(asks, 10, { wait: 0, words: "x" })).toBe("later");
    await asks.forget("program:10");
    expect(await asks.open()).toHaveLength(1);
    await asks.forget("program:9");
    vi.setSystemTime(NOW + 9 * MINUTE);
    expect([await wants(asks, 11), await asks.open()]).toEqual(["quiet", []]);
    vi.setSystemTime(NOW + 11 * MINUTE);
    expect(await wants(asks, 11, { wait: 20 })).toBe("later");
  });
  it("asks once for a call that comes again while its question is open", async () => {
    const { asks } = await start();
    const both = [runs(asks, 1, [["a"]]), runs(asks, 1, [["a"]])];
    await opened(asks, 1);
    await asks.answer((await asks.open())[0]!.id, { choice: "no" });
    expect((await Promise.all(both)).map(({ heard }) => heard)).toEqual(["no", "no"]);
    expect([await asks.open(), await asks.wasRefused("program:1", "pnpm test")]).toEqual([[], false]);
  });
  it("tells a no that came late to the next call that is the same, once", async () => {
    const { engine, asks } = await start();
    const key = await engine.save(login({ kind: "key", title: "OpenAI", secret: "sk-proj-" + "Zq8Xw3Rt7Yp2" }));
    for (const reply of [{ choice: "no" }, { choice: "never", item: key }] as const) {
      expect((await runs(asks, 1, [[key]], { wait: 20 })).heard).toBe("later");
      await asks.answer((await asks.open())[0]!.id, reply);
      const was = (who: string, call: string) => asks.wasRefused(who, call);
      expect([await was("program:2", "pnpm test"), await was("program:1", "pnpm lint"), await was("program:1", "pnpm test"), await was("program:1", "pnpm test")]).toEqual([false, false, true, false]);
    }
    // Also when it comes in the moment in which the call stops waiting, and not for long.
    const heard = wants(asks, 2, { words: "mail" });
    await opened(asks, 1);
    await asks.answer((await asks.open())[0]!.id, { choice: "no" });
    expect([await heard, await asks.wasRefused("program:2", "names mail")]).toEqual(["no", false]);
    expect(await wants(asks, 3, { words: "mail", wait: 20 })).toBe("later");
    await asks.answer((await asks.open())[0]!.id, { choice: "no" });
    vi.setSystemTime(NOW + 6 * MINUTE);
    expect(await asks.wasRefused("program:3", "names mail")).toBe(false);
  });
  it("takes back only the question of the call that is called off", async () => {
    const { asks } = await start();
    const [one, two] = [new AbortController(), new AbortController()];
    const words = async () => (await asks.open()).map((ask) => ask.kind === "look" && ask.words);
    const first = wants(asks, 1, { words: "a", stopped: one.signal });
    await opened(asks, 1);
    const same = wants(asks, 1, { words: "a", stopped: two.signal });
    const next = wants(asks, 1, { words: "b", stopped: two.signal });
    const last = wants(asks, 1, { words: "c" });
    // Another call waits for the same answer, and one that waits in line has no question yet.
    one.abort();
    expect([await first, await words()]).toEqual(["gone", ["a"]]);
    two.abort();
    expect(await Promise.all([same, next])).toEqual(["gone", "gone"]);
    await vi.waitFor(async () => expect(await words()).toEqual(["c"]));
    await asks.answer((await asks.open())[0]!.id, { choice: "once" }, { password: MASTER });
    expect(await last).toBe("yes");
    // One that is called off before it could ask, or that never waited for this one.
    expect([await wants(asks, 1, { stopped: AbortSignal.abort() }), await asks.open()]).toEqual(["gone", []]);
  });
  it("keeps the question about a new key when other calls are called off", async () => {
    const { asks } = await start();
    const heard = brings(asks, 1);
    await opened(asks, 1);
    const stop = new AbortController();
    const other = wants(asks, 1, { stopped: stop.signal });
    stop.abort();
    expect([await other, (await asks.open()).map(({ kind }) => kind)]).toEqual(["gone", ["save"]]);
    await says(asks, "once");
    expect(await heard).toEqual({ heard: "yes", into: undefined });
  });
  it("opens its window again when somebody closed it and a program still wants its answer", async () => {
    const { asks } = await start();
    const ask = (words = "bank") => wants(asks, 1, { words, wait: 0 });
    expect([await ask(), await ask(), windows.create.mock.calls.length]).toEqual(["later", "later", 1]);
    for (const [count, words] of [[2, "bank"], [3, "mail"]] as const) {
      shown = false;
      expect([await ask(words), windows.create.mock.calls.length]).toEqual(["later", count]);
    }
    // While it is open it does not jump to the front again.
    expect([await ask(), windows.update.mock.calls.length]).toEqual(["later", 2]);
  });
  it("opens it again as well when a program only reminds of its question", async () => {
    const { asks } = await start();
    const made = async (name: number) => (await asks.remind(programId(String(name))), windows.create.mock.calls.length);
    await wants(asks, 1, { wait: 0 });
    expect([await made(1), windows.update.mock.calls.length]).toEqual([1, 0]);
    shown = false;
    expect([await made(2), await made(1)]).toEqual([1, 2]); // the other one has none
  });
  it("goes to the question of the page that somebody comes from, and takes nobody away who reads one", async () => {
    const { asks } = await start();
    const looks = (focused: boolean) => windows.get.mockResolvedValueOnce({ focused, tabs: [{ id: 5 }] });
    await asks.show("one");
    expect([windows.create.mock.calls.length, tabs.update.mock.calls]).toEqual([1, []]);
    looks(false);
    await asks.show("two");
    looks(true); // a program pressed there meanwhile
    await asks.show("three");
    looks(false);
    await asks.show(); // from another screen of CTRL, and not for one of them
    expect(tabs.update.mock.calls).toEqual([[5, { url: "chrome-extension://ctrl/popup.html?ask=window#two" }]]);
    expect([windows.create.mock.calls.length, windows.update.mock.calls.length]).toEqual([1, 3]);
    shown = false; // somebody closed it
    await asks.show("four");
    expect(windows.create.mock.calls.at(-1)).toMatchObject([{ url: "chrome-extension://ctrl/popup.html?ask=window#four" }]);
  });
  it("lets the window close only when nothing waits any more, and then opens another one", async () => {
    const { asks } = await start();
    const leaves = () => asks.leave(async () => !(await asks.open()).length);
    const made = () => windows.create.mock.calls.length;
    await wants(asks, 1, { wait: 0 });
    expect([await leaves(), made()]).toEqual([false, 1]);
    await says(asks, "no");
    // The next one comes just as it goes. It is still there for the browser at that moment.
    const [over] = await Promise.all([leaves(), wants(asks, 1, { words: "mail", wait: 0 })]);
    expect([over, made()]).toEqual([true, 2]);
    // And the other way round.
    await says(asks, "no");
    const [, still] = await Promise.all([wants(asks, 2, { wait: 0 }), leaves()]);
    expect([still, made()]).toEqual([false, 2]);
  });
  it("goes on with a question that stands when others are refused, without opening its window for it", async () => {
    const { asks } = await start();
    expect(await wants(asks, 1, { wait: 0 })).toBe("later");
    for (const name of [2, 2, 3, 3]) {
      const heard = wants(asks, name);
      await opened(asks, 2);
      await asks.answer((await asks.open())[1]!.id, { choice: "no" });
      expect(await heard).toBe("no");
    }
    const made = windows.create.mock.calls.length;
    shown = false;
    await asks.remind(programId("1"));
    // Nothing new, also not of the same program.
    expect([await wants(asks, 1, { wait: 0 }), await wants(asks, 1, { words: "mail", wait: 0 }), await wants(asks, 4)]).toEqual(["later", "quiet", "quiet"]);
    expect([windows.create.mock.calls.length - made, (await asks.open()).length]).toEqual([0, 1]);
    await says(asks, "once");
    expect(await wants(asks, 1, { wait: 0 })).toBe("yes");
  });
  it("shows at most five programs at the same time", async () => {
    const { asks } = await start();
    const all = [1, 2, 3, 4, 5].map((name) => wants(asks, name));
    await opened(asks, 5);
    expect(await wants(asks, 6)).toBe("busy");
    // One of the five can ask something else after that.
    expect(await wants(asks, 5, { words: "mail", wait: 0 })).toBe("later");
    await asks.clear();
    expect(await Promise.all(all)).toEqual(Array(5).fill("gone"));
  });
  it("lets go of what a program may when it ends, but not of what all may", async () => {
    const { asks } = await start();
    for (const [name, everyone] of [[1, false], [2, true]] as const) {
      const heard = wants(asks, name, { may: everyone ? "names" : "problems" });
      await opened(asks, 1);
      await asks.answer((await asks.open())[0]!.id, { choice: "unlocked", everyone }, { password: MASTER });
      expect(await heard).toBe("yes");
    }
    expect(await asks.permissions()).toMatchObject([{ may: "problems", program: "program:1" }, { may: "names", program: undefined }]);
    await asks.forgetPrograms();
    expect(await wants(asks, 3)).toBe("yes");
    expect(await wants(asks, 1, { may: "problems", wait: 20 })).toBe("later");
    const [{ id } = { id: "" }] = await asks.permissions();
    await asks.end(id);
    expect(await wants(asks, 3, { wait: 20 })).toBe("later");
  });
  it("lets go of what all may too when the person turns the way in off", async () => {
    const { asks } = await start();
    const heard = wants(asks, 1);
    await opened(asks, 1);
    await asks.answer((await asks.open())[0]!.id, { choice: "unlocked", everyone: true }, { password: MASTER });
    expect([await heard, (await asks.permissions()).length]).toEqual(["yes", 1]);
    await asks.forgetPrograms(true);
    expect([await asks.permissions(), await wants(asks, 2, { wait: 20 })]).toEqual([[], "later"]);
  });
  it("ends a permission to sign in as well", async () => {
    const { id, asks, ask, take } = await start();
    await ask();
    await asks.answer((await asks.open())[0]!.id, { choice: "unlocked", item: id }, { password: MASTER });
    const [permission] = await asks.permissions();
    expect(permission).toMatchObject({ item: id, host: "github.com", until: 0 });
    await asks.end(permission!.id);
    expect(await asks.permissions()).toEqual([]);
    expect(await take()).toBe(false);
  });
  // One that wants to sign in.
  const signs = (asks: Asks, name: number, logins: { item: string; url: string; found?: boolean }[], wait = 2_000, stopped?: AbortSignal) =>
    asks.signsIn(programId(String(name)), logins, { from: { name: "Claude Code", folder: "Shop" }, host: "github.com" }, { again: JSON.stringify(logins), wait, stopped });
  const answers = async (asks: Asks, choice: "once" | "hour" | "unlocked" | "no" | "never", item: string) => {
    await opened(asks, 1);
    await asks.answer((await asks.open())[0]!.id, { choice, item }, { password: MASTER });
  };

  it("lets a program sign in once, with the login that the person chose", async () => {
    const { engine, id, asks, told } = await start();
    const work = await engine.save(login({ title: "Work", username: "work@example.com" }));
    const both = [{ item: id, url: "https://github.com/login" }, { item: work, url: "https://github.com/login/?next=1#top" }];
    const heard = signs(asks, 1, both);
    await opened(asks, 1);
    expect((await asks.open()).map(asQuestion)).toMatchObject([{ by: "program", from: { name: "Claude Code", folder: "Shop" }, items: [id, work], pages: [{ host: "github.com", name: "github.com/login", found: false }, { host: "github.com", name: "github.com/login/?next=1#top", found: false }] }]);
    await expect(asks.answer((await asks.open())[0]!.id, { choice: "once", item: work })).rejects.toThrow(WrongKeyError);
    await answers(asks, "once", work);
    expect(await heard).toEqual({ heard: "yes", given: work, asked: true });
    expect(told).toEqual([]); // no page hears of it
    // Once is once, and gives nothing to a tab.
    expect(await asks.take(wish({ who: "tab:1", item: work }))).toBe(false);
    expect((await signs(asks, 1, both, 20)).heard).toBe("later");
  });
  it("keeps a longer yes to that program, that entry and that page", async () => {
    const { engine, id, asks } = await start();
    const work = await engine.save(login({ title: "Work", username: "work@example.com" }));
    const page = { item: id, url: "https://github.com/login" };
    void signs(asks, 1, [page]);
    await answers(asks, "hour", id);
    for (let i = 0; i < 3; i++) expect(await signs(asks, 1, [page], 0)).toEqual({ heard: "yes", given: id, asked: false });
    expect(await asks.permissions()).toMatchObject([{ item: id, host: "github.com", program: "program:1" }]);
    for (const [name, login] of [[2, page], [1, { item: work, url: page.url }], [1, { item: id, url: "https://github.com/users/evil" }], [1, { item: id, url: "https://gist.github.com/login" }], [1, { item: id, url: "https://github.com/login?p=66" }], [1, { item: id, url: "https://github.com/login#/x" }]] as const)
      await hasToAsk(asks, (stopped) => signs(asks, name, [login], 2_000, stopped));
    // Ended in the settings, nothing is left of it. The one for another page stays.
    const second = { item: id, url: "https://github.com/session" };
    void signs(asks, 1, [second]);
    await answers(asks, "hour", id);
    const [one, two, ...more] = await asks.permissions();
    expect([one!.id === two!.id, more]).toEqual([false, []]);
    await asks.end(one!.id);
    expect(await asks.permissions()).toEqual([two]);
    expect([(await signs(asks, 1, [page], 20)).heard, (await signs(asks, 1, [second], 20)).heard]).toEqual(["later", "yes"]);
    await asks.end(two!.id);
    expect(await asks.permissions()).toEqual([]);
  });
  it("takes a yes for once, and no longer one, for a page that a program may have opened", async () => {
    const { id, asks } = await start();
    const page = { item: id, url: "https://github.com/?p=66", found: true };
    const heard = signs(asks, 1, [page]);
    for (const choice of ["hour", "unlocked"] as const) await expect(answers(asks, choice, id)).rejects.toThrow("over");
    expect((await asks.open()).map(asQuestion)).toMatchObject([{ pages: [{ host: "github.com", name: "github.com/?p=66", found: true }] }]);
    await answers(asks, "once", id);
    expect(await heard).toEqual({ heard: "yes", given: id, asked: true });
  });
  it("hears no when the person closes the entry to AIs, and goes quiet like any other", async () => {
    const { engine, id, asks } = await start();
    const page = { item: id, url: "https://github.com/login" };
    const heard = signs(asks, 1, [page]);
    await answers(asks, "never", id);
    expect([(await heard).heard, (await engine.item(id)).noAgents]).toEqual(["no", true]);
    for (let i = 0; i < 2; i++) {
      const next = signs(asks, 1, [page]);
      await answers(asks, "no", id);
      expect((await next).heard).toBe("no");
    }
    expect((await signs(asks, 1, [page])).heard).toBe("quiet");
    expect((await engine.activity({ who: "programs" })).map(({ by, name, did, host }) => [by, name, did, host])).toContainEqual(["program", "Claude Code in Shop", "refused", "github.com"]);
  });
  // One that wants to start a command with a key.
  const command = ["pnpm", "test"];
  const runs = (asks: Asks, name: number, items: string[][], { call = "pnpm test", wait = 2_000, number, stopped }: { call?: string; wait?: number; number?: number; stopped?: AbortSignal } = {}) => {
    const wanted = items.map((fit, i) => ({ which: "openai", variables: [{ name: `KEY_${i}`, part: "key" as const }], items: fit }));
    const from = { name: "Claude Code", folder: "Shop" };
    return asks.runs({ who: programId(String(name)), may: "run", call }, { from, terminal: number !== undefined, command, file: "C:\\pnpm.cmd", folder: "C:\\Work\\Shop", wanted, number }, { again: call, wait, stopped });
  };
  const says = async (asks: Asks, choice: Choice, extra: { picks?: string[]; item?: string; number?: number } = {}) => asks.answer((await asks.open())[0]!.id, { choice, ...extra }, { password: MASTER });
  const over = "This question is over.";

  it("lets a program start a command once, with the keys that the person chose", async () => {
    const { asks } = await start();
    const heard = runs(asks, 1, [["a", "b"], ["c"]]);
    await opened(asks, 1);
    expect((await asks.open()).map(asQuestion)).toMatchObject([{ kind: "run", terminal: false, command, folder: "C:\\Work\\Shop", file: "C:\\pnpm.cmd", wanted: [{ which: "openai", items: ["a", "b"] }, { items: ["c"] }] }]);
    // The answer has to be about the entries in the question, all of them and in their places.
    for (const picks of [undefined, [], ["a"], ["c", "a"], ["b", "x"], ["b", "c", "a"]]) await expect(says(asks, "once", { picks }), String(picks)).rejects.toThrow(over);
    await expect(asks.answer((await asks.open())[0]!.id, { choice: "once", picks: ["b", "c"] })).rejects.toThrow(WrongKeyError);
    await says(asks, "once", { picks: ["b", "c"] });
    expect(await heard).toEqual({ heard: "yes", picks: ["b", "c"] });
    expect((await runs(asks, 1, [["a", "b"], ["c"]], { wait: 20 })).heard).toBe("later");
  });
  it("keeps a longer yes to that program and to exactly that command", async () => {
    const { engine, id, asks } = await start();
    for (const choice of ["hour", "unlocked"] as const) {
      const heard = runs(asks, 1, [[id]]);
      await opened(asks, 1);
      await says(asks, choice, { picks: [id] });
      expect((await heard).heard).toBe("yes");
      for (let i = 0; i < 3; i++) expect(await runs(asks, 1, [[id]], { wait: 0 })).toEqual({ heard: "yes", picks: [id] });
      expect(await asks.permissions()).toMatchObject([{ may: "run", program: "program:1", command: "pnpm test", item: id, until: choice === "hour" ? expect.closeTo(NOW + 60 * MINUTE, -4) : 0 }]);
      for (const [name, call] of [[2, "pnpm test"], [1, "pnpm test --all"]] as const) await hasToAsk(asks, (stopped) => runs(asks, name, [[id]], { call, stopped }));
      // It says nothing about what the program may see, and the other way round.
      await hasToAsk(asks, (stopped) => wants(asks, 1, { stopped }));
      await asks.end((await asks.permissions())[0]!.id);
      await hasToAsk(asks, (stopped) => runs(asks, 1, [[id]], { stopped }));
    }
    expect((await engine.activity({ who: "programs" })).map(({ name, did, what, command, item, lasts }) => ({ name, did, what, command, item, lasts }))).toContainEqual({ name: "Claude Code in Shop", did: "allowed", what: "key", command: "pnpm test", item: id, lasts: "hour" });
  });
  it("cannot be let in for every AI, whatever the answer says", () => {
    const request: Request = { who: "program:1", may: "run", call: "x" };
    for (const choice of ["once", "hour", "unlocked"] as const) expect(permitFor(request, choice, true, NOW)).toMatchObject({ who: "program:1", call: "x" });
    for (const may of ["names", "problems"] as const) expect(findPermit([permitFor({ ...request, may }, "unlocked", true, NOW)], request, NOW)).toBeUndefined();
  });
  it("gives the key to a terminal only for the number that it shows, and only once", async () => {
    const { asks } = await start();
    const heard = runs(asks, 1, [["a"]], { number: 42 });
    await opened(asks, 1);
    expect(JSON.stringify((await asks.open()).map(asQuestion))).not.toMatch(/\b42\b|number/);
    for (const number of [undefined, 24, 0]) await expect(says(asks, "once", { picks: ["a"], number })).rejects.toThrow("another number");
    for (const choice of ["hour", "unlocked"] as const) await expect(says(asks, choice, { picks: ["a"], number: 42 })).rejects.toThrow(over);
    await expect(says(asks, "never", { item: "a" })).rejects.toThrow(over);
    await says(asks, "once", { picks: ["a"], number: 42 });
    expect(await heard).toEqual({ heard: "yes", picks: ["a"] });
  });
  it("does not hold it against anybody when there is no key to say yes to", async () => {
    const { asks } = await start();
    for (let i = 0; i < 4; i++) {
      const heard = runs(asks, 1, [[]], { number: 42 });
      await opened(asks, 1);
      await expect(says(asks, "once", { picks: [], number: 42 })).rejects.toThrow(over);
      await says(asks, "no");
      expect((await heard).heard).toBe("no");
    }
  });
  it("closes a key to programs when the person says never", async () => {
    const { engine, asks } = await start();
    const key = await engine.save(login({ kind: "key", title: "OpenAI", secret: "sk-proj-" + "Zq8Xw3Rt7Yp2" }));
    const heard = runs(asks, 1, [[key]]);
    await opened(asks, 1);
    await expect(says(asks, "never", { item: "somebody else" })).rejects.toThrow(over);
    await says(asks, "never", { item: key });
    expect([(await heard).heard, (await engine.item(key)).noAgents]).toEqual(["no", true]);
    expect((await engine.activity({ who: "programs" }))[0]).toMatchObject({ did: "refused", what: "key", command: "pnpm test", item: key });
  });
  it("puts no key into the log that stands in a command", () => {
    expect(noted(["curl", "-H", "Authorization: Bearer ghp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7", "https://api.github.com"])).toBe('curl -H "Authorization: Bearer [a key]" https://api.github.com');
    expect(noted(["node", "-e", "one\n\ttwo"])).toBe('node -e "one two"');
  });
  // One that brings a key.
  const brings = (asks: Asks, name: number, extra: object = {}) =>
    asks.saves(programId(String(name)), { from: { name: "Claude Code", folder: "Shop" }, title: "OpenAI", asks: [], tail: "wxyz", items: ["a", "b"], replace: false, ...extra });
  it("takes a new key with one yes each time, into the entry that the person chose or a new one", async () => {
    const { asks, engine } = await start();
    for (const item of ["b", undefined]) {
      const heard = brings(asks, 1);
      await opened(asks, 1);
      // Nothing longer, no entry that was not in the question, and never without a proof.
      for (const choice of ["hour", "unlocked", "never"] as const) for (const one of ["a", undefined]) await expect(says(asks, choice, { item: one })).rejects.toThrow(over);
      await expect(says(asks, "once", { item: "somebody else" })).rejects.toThrow(over);
      await expect(asks.answer((await asks.open())[0]!.id, { choice: "once", item })).rejects.toThrow(WrongKeyError);
      await says(asks, "once", { item });
      expect(await heard).toEqual({ heard: "yes", into: item });
    }
    // The same key again is a new question.
    const again = brings(asks, 1);
    await opened(asks, 1);
    expect(await asks.permissions()).toEqual([]);
    await says(asks, "no");
    expect((await again).heard).toBe("no");
    expect((await engine.activity({ who: "programs" })).map(({ name, did, what, item }) => ({ name, did, what, item }))).toEqual([{ name: "Claude Code in Shop", did: "refused", what: "added", item: undefined }]);
  });
  it("holds the question about a key until somebody answers, but not longer than five minutes", async () => {
    const { asks } = await start();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: NOW });
    let heard = "";
    void brings(asks, 1).then((one) => (heard = one.heard));
    await opened(asks, 1);
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 5_000);
    expect([heard, (await asks.open()).length]).toEqual(["", 1]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect([heard, (await asks.open()).length]).toEqual(["late", 0]);
  });
  it("tells one that ran out from one that is still open", async () => {
    const { asks } = await start();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: NOW });
    const heard: string[] = [];
    const call = (words: string, wait: number) => void wants(asks, 1, { words, wait: wait * MINUTE }).then((one) => heard.push(`${words}: ${one}`));
    call("a", 1);
    await opened(asks, 1);
    call("b", 2); // it waits in line, so nobody has seen its question yet
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(heard).toEqual(["a: later"]);
    call("a", 5);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect([heard, (await asks.open()).length]).toEqual([["a: later", "b: later"], 1]);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect([heard.slice(2), await asks.open()]).toEqual([["a: late"], []]);
  });
  it("hears a yes that came in the last moment", async () => {
    const { asks, engine } = await start();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: NOW });
    let noted = () => {};
    vi.spyOn(engine, "note").mockReturnValue(new Promise((done) => (noted = () => done({}))));
    const heard = wants(asks, 1, { wait: 4 * MINUTE });
    await opened(asks, 1);
    const said = says(asks, "hour");
    // It is allowed now, but still on its way to the program when that stops waiting.
    await vi.waitFor(async () => expect(await asks.permissions()).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(4 * MINUTE);
    expect(await heard).toBe("yes");
    noted();
    await said;
  });
  it("makes way for what is next in line when nobody answers", async () => {
    const { asks } = await start();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: NOW });
    const first = brings(asks, 1, { title: "a" });
    await opened(asks, 1);
    const second = brings(asks, 1, { title: "b" });
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect((await first).heard).toBe("late");
    expect(await asks.open()).toMatchObject([{ title: "b" }]);
    await asks.clear();
    expect((await second).heard).toBe("gone");
  });
  it("shows a secret once, and only the one that the person chose", async () => {
    const { engine, id, asks } = await start();
    const other = await engine.save(login({ title: "Work" }));
    const shows = (which: string, wait = 2_000) => asks.shows("program:1", { from: { name: "Claude Code", folder: "Shop" }, which, items: [id, other] }, { again: which, wait });
    const heard = shows("github");
    await opened(asks, 1);
    for (const choice of ["hour", "unlocked"] as const) await expect(says(asks, choice, { item: id })).rejects.toThrow(over);
    for (const item of [undefined, "somebody else"]) for (const choice of ["once", "never"] as const) await expect(says(asks, choice, { item })).rejects.toThrow(over);
    await expect(asks.answer((await asks.open())[0]!.id, { choice: "once", item: other })).rejects.toThrow(WrongKeyError);
    await says(asks, "once", { item: other });
    expect(await heard).toEqual({ heard: "yes", item: other });
    expect((await shows("github", 20)).heard).toBe("later");
    // One yes is about one question, also when the program asks for something else first.
    await says(asks, "once", { item: id });
    expect((await shows("gitlab", 20)).heard).toBe("later");
    expect(await shows("github", 0)).toEqual({ heard: "yes", item: id });
    await says(asks, "never", { item: other });
    expect((await engine.item(other)).noAgents).toBe(true);
    expect((await engine.activity({ who: "programs" }))[0]).toMatchObject({ did: "refused", what: "itself", item: other });
  });
  it("asks nothing for a program that has ended, whatever it wanted before", async () => {
    const { asks, left } = await start();
    const first = brings(asks, 1);
    await opened(asks, 1);
    const second = wants(asks, 1);
    left.add("program:1");
    await asks.forget("program:1");
    expect([(await first).heard, await second, (await brings(asks, 1)).heard]).toEqual(["gone", "gone", "gone"]);
    expect(await asks.open()).toEqual([]);
  });
  it("tells the screens no document, no whole address and no tab", async () => {
    const { id, asks, ask } = await start();
    await ask();
    void wants(asks, 1);
    await opened(asks, 2);
    const [page, look] = (await asks.open()).map(asQuestion);
    expect(Object.keys(page!).sort()).toEqual(["around", "at", "by", "change", "from", "host", "id", "inside", "items", "kind", "need", "pages", "to"]);
    expect(JSON.stringify([page, look])).not.toMatch(/https?:|page1|tab:/);
    expect(page).toMatchObject({ items: [id], host: "github.com" });
    expect(Object.keys(look!).sort()).toEqual(["at", "from", "id", "kind", "may", "tool", "words"]);
  });
  it("keeps no secret of its own", async () => {
    const { id, asks, ask, session } = await start();
    await ask();
    await asks.answer((await asks.open())[0]!.id, { choice: "unlocked", item: id }, { password: MASTER });
    await ask({ tab: 2 });
    expect(session.dump()).not.toMatch(/Xy7|martin|tavilo/);
  });
});

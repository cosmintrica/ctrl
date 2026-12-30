// A sign-in that a program on this computer asked for, once the person allowed it. It goes
// on in a tab that CTRL opens for it, so the password is never in a page where that program
// works. All that the program hears is how it ended.
import { grantsFor, MINUTE, nextStep, outcomeOf, spend, type Grant, type Outcome, type Sight, type Wish } from "../core/agents";
import type { Engine, Store, Who } from "../core/engine";
import { elsewhere, fullName, matchLevel, parseSite, safer, type Site } from "../core/sites";
import { line } from "../core/tools";
import { glanceName, type Glance } from "./protocol";

export interface Login {
  item: string;
  url: string; // the page to sign in on
  found: boolean; // that one is open in some tab, and not in the entry
  hasCode: boolean;
}
interface Going extends Login {
  who: string; // the program that asked
  name: string;
  grants: Grant[]; // what its tab may still take
}
export interface Ending {
  result: Outcome | "stopped" | "tab closed" | "too often" | "already on its way";
  next: string; // for the AI, which decides what it does now
}

const pause = (ms: number) => new Promise<undefined>((done) => setTimeout(done, ms));
const near = (saved: string, url = ""): number => {
  const page = parseSite(url);
  return page ? matchLevel(saved, page) : 0;
};
const MOST = 3; // for one account in ten minutes
type Try = { at: number; who: string };

export class SignIns {
  private readonly going = new Map<number, Going>(); // by tab
  private readonly soon = new Set<Going>(); // whose tab is not open yet
  private readonly blind = new Set<string>(); // entries whose own address showed no login form
  private readonly busy = new Set<string>(); // entries with which it signs in now

  constructor(
    private readonly engine: Engine,
    private readonly session: Store,
  ) {}

  // --- Before the question ----------------------------------------------------------------

  // The logins for a site, best first, and where each of them signs in.
  async logins(address: string, username: string): Promise<Login[]> {
    const wanted = username.toLowerCase();
    const all = (await this.engine.match(address)).filter((one) => one.hasSecret && !one.noAgents);
    const exact = all.filter((one) => line(one.username).toLowerCase() === wanted);
    const some = !wanted ? all : exact.length ? exact : all.filter((one) => one.username.toLowerCase().includes(wanted));
    const site = parseSite(address)!;
    return Promise.all(some.slice(0, 6).map(async ({ id, hasTotp }) => ({ item: id, hasCode: hasTotp, ...(await this.pageOf(id, site)) })));
  }

  // The address in the entry comes first, because no program could choose that one. An
  // open tab shows the way only where the entry knows no more than the front of a site, or
  // where its address led to no login form.
  private async pageOf(id: string, site: Site): Promise<Pick<Login, "url" | "found">> {
    const { url, urls = [] } = await this.engine.item(id);
    const all = [url, ...urls];
    const saved = all.map(safer(all)).flatMap((one) => one ?? []).sort((a, b) => matchLevel(b, site) - matchLevel(a, site))[0]!;
    const open = new URL(saved).pathname === "/" || this.blind.has(id) ? await this.openForm(saved) : undefined;
    return { url: open ?? saved, found: Boolean(open && open !== new URL(saved).href) };
  }
  private async openForm(saved: string): Promise<string | undefined> {
    const tabs = (await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }))
      // The window shows all of its address, or nobody could know what they say yes to.
      .filter((tab) => !tab.incognito && !tab.discarded && near(saved, tab.url) >= 2 && fullName(tab.url).length < 300)
      .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))
      .slice(0, 10);
    const asks = await Promise.all(tabs.map(async ({ id }) => (await this.glances(id!)).some(({ url, need }) => need && need !== "code" && near(saved, url))));
    return tabs[asks.indexOf(true)]?.url;
  }

  // A wrong password that is sent again and again can close the account. Returns who
  // tried it, when that is enough for now.
  private tries = async () => (await this.session.get<Record<string, Try[]>>("tries")) ?? {};
  async tooMuch({ item }: Pick<Login, "item">): Promise<string[] | undefined> {
    const recent = ((await this.tries())[item] ?? []).filter(({ at }) => Date.now() - at < 10 * MINUTE);
    return recent.length >= MOST ? recent.map(({ who }) => who) : undefined;
  }
  // Several that waited for an answer at the same time can all come here at once.
  private last: Promise<unknown> = Promise.resolve();
  private begin(item: string, who: string): Promise<"too often" | "already on its way" | undefined> {
    const next = this.last.then(async () => {
      if (this.busy.has(item)) return "already on its way";
      if (await this.tooMuch({ item })) return "too often";
      this.busy.add(item);
      const tries = await this.tries();
      await this.session.set({ tries: { ...tries, [item]: [...(tries[item] ?? []), { at: Date.now(), who }].slice(-MOST) } });
      return undefined;
    });
    this.last = next.catch(() => undefined);
    return next;
  }

  // --- The sign-in itself --------------------------------------------------------------------

  // `asked`: the person has just said yes, so the tab comes to the front. Else it does not
  // get in the way of what goes on there.
  async run(login: Login, program: { who: string; name: string }, asked: boolean): Promise<Ending> {
    const { item, url } = login;
    const one: Going = { ...login, ...program, grants: grantsFor("once", { who: program.who, item, url, need: "password" }) };
    this.soon.add(one); // from now on somebody can stop it
    try {
      const not = await this.begin(item, program.who);
      return not ? { result: not, next: nextFor(not) } : await this.go(one, asked).finally(() => this.busy.delete(item));
    } finally {
      this.soon.delete(one);
    }
  }
  private async go(one: Going, asked: boolean): Promise<Ending> {
    const { item, url, hasCode } = one;
    if (!this.soon.has(one)) return { result: "stopped", next: nextFor("stopped") };
    const { tabId, before } = await this.open(url, asked);
    if (this.soon.has(one)) this.going.set(tabId, one);
    const { how, sure = false, tabOnly = false } = await this.follow(tabId, one).finally(() => this.going.delete(tabId));
    if (how === "no login form") this.blind.add(item);
    const closed = sure && !tabOnly && (await this.close(tabId, before));
    return { result: how, next: nextFor(how, { hasCode, sure, tabOnly, closed }) };
  }

  // The steps of a page that belongs to such a sign-in: the name, the password and the
  // code, each once and in this order.
  has = (tabId: number) => this.going.has(tabId);
  next(tabId: number, step: Omit<Wish, "who" | "item">): string | undefined {
    const one = this.going.get(tabId);
    return one && (step.need !== "code" || one.hasCode) ? nextStep(one.grants, { ...step, who: one.who }) : undefined;
  }
  take(tabId: number, step: Omit<Wish, "who">): Who | undefined {
    const one = this.going.get(tabId);
    const grants = one && spend(one.grants, { ...step, who: one.who });
    if (!one || !grants) return undefined;
    one.grants = grants;
    return { by: "program", name: one.name };
  }
  // A page gets nothing more for a program that is gone.
  forget(who?: string) {
    for (const [tabId, one] of this.going) if (!who || one.who === who) this.going.delete(tabId);
    for (const one of this.soon) if (!who || one.who === who) this.soon.delete(one);
  }

  private async open(url: string, front: boolean): Promise<{ tabId: number; before?: number }> {
    const window = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => undefined);
    if (!window || window.incognito) return { tabId: (await chrome.windows.create({ url, focused: front }))!.tabs![0]!.id! };
    const [before] = await chrome.tabs.query({ active: true, windowId: window.id });
    const tab = await chrome.tabs.create({ url, windowId: window.id, active: front });
    return { tabId: tab.id!, before: front ? before?.id : undefined };
  }

  // The page script fills in and presses the button. This only looks at the tab.
  private async follow(tabId: number, one: Going): Promise<{ how: Ending["result"]; sure?: boolean; tabOnly?: boolean }> {
    let [last, since] = ["", Date.now()];
    for (const end = Date.now() + MINUTE; ; await pause(400)) {
      if (this.going.get(tabId) !== one || !(await this.engine.isOpen())) return { how: "stopped" };
      const tab = await chrome.tabs.get(tabId).catch(() => undefined);
      if (!tab) return { how: "tab closed" };
      const { tabOnly, ...sight } = await this.look(tab, one);
      const now = JSON.stringify([tab.url, sight]);
      if (now !== last) [last, since] = [now, Date.now()];
      const how = outcomeOf(sight, Date.now() > end ? Infinity : Date.now() - since);
      if (how) return { how, sure: sight.signedIn, tabOnly };
    }
  }
  private async look({ id, status }: chrome.tabs.Tab, one: Going): Promise<Sight & { tabOnly: boolean }> {
    const all = await this.glances(id!);
    const own = all.filter(({ url }) => near(one.url, url)); // a frame of somebody else says nothing about it
    const form = own.find(({ need }) => need);
    return {
      open: all.length > 0,
      loading: status !== "complete",
      need: form?.need,
      elsewhere: Boolean(form && elsewhere(form.url, form.to)),
      refused: own.some(({ refused }) => refused),
      signedIn: own.some(({ signedIn }) => signedIn),
      tabOnly: own.some(({ tabOnly }) => tabOnly),
      left: one.grants.flatMap(({ left = [] }) => left),
      hasCode: one.hasCode,
    };
  }
  // What the page script says of every frame in which it runs by now.
  private async glances(tabId: number): Promise<Glance[]> {
    const look = chrome.scripting
      .executeScript({ target: { tabId, allFrames: true }, injectImmediately: true, args: [glanceName()], func: (name: string) => (globalThis as unknown as Record<string, (() => Glance) | undefined>)[name]?.() })
      .catch(() => undefined); // the page is gone, or belongs to the browser
    return ((await Promise.race([look, pause(2_000)])) ?? []).flatMap(({ result }) => result ?? []);
  }

  // Where somebody has the site open anyway, one more tab of it is only in the way.
  private async close(tabId: number, before?: number): Promise<boolean> {
    const own = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!own?.url) return false;
    const others = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
    if (!others.some((tab) => tab.id !== tabId && !tab.incognito && near(tab.url!, own.url))) return false;
    await chrome.tabs.remove(tabId);
    if (own.active && before !== undefined) await chrome.tabs.update(before, { active: true }).catch(() => undefined);
    return true;
  }
}

export const TOO_OFTEN = "CTRL tried to sign in there three times in the last ten minutes, and more can close the account. Ask the person to look at it.";
function nextFor(how: Ending["result"], { hasCode = false, sure = false, tabOnly = false, closed = false } = {}): string {
  const where = closed
    ? "Reload the page of that site that is open, then go on."
    : `The page is open in a tab that CTRL opened. ${tabOnly ? "This site may keep the sign-in for that one tab, so that others stay signed out." : "Other tabs of the site need a reload."}`;
  const unsure = sure ? "" : " It does not say that somebody is signed in, so the site may still want something from the person in that tab.";
  return {
    "signed in": where + unsure,
    "already signed in": `Somebody was signed in there already, so CTRL filled in nothing. ${where} See on the page whether it is the right account.`,
    "needs a code": hasCode
      ? "The site still asks for a code. The person has to look at the tab that CTRL opened."
      : "CTRL has no codes for this account. Ask the person to enter the code in the tab that CTRL opened, and tell you when they are done.",
    "still on the login page": "The site did not let it in. Perhaps the password is no longer right, or the site wants something that only a person can do. Do not try again before the person has looked at the tab that CTRL opened.",
    "no login form": "The page that CTRL opened shows no login form. Open the login page of the site in this browser yourself, then use this tool again. If you cannot, ask the person.",
    "form of another site": "The login form there sends the password to another site, so CTRL did not send it. Tell the person. They can sign in there themselves if that is right.",
    "page did not open": "The page did not open. Check whether the site can be reached.",
    stopped: "CTRL was locked, or the person stopped it. Ask them before you try again.",
    "tab closed": "Somebody closed the tab before the sign-in was over. Ask the person before you try again.",
    "too often": TOO_OFTEN,
    "already on its way": "CTRL signs in with that account right now, for another call. Wait for that one, or try again in a minute.",
  }[how];
}

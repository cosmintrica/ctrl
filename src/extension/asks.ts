// What a program may do, and the questions about it. They are asked in a window of
// CTRL, which no page and no other extension can reach, and a yes takes Windows
// Hello or the master password: a program can move the mouse as well.
import {
  afterSignIn, canLast, EVERYONE, findPermit, grantsFor, isAllowed, isTired, lasts, MINUTE, nameProgram, nextStep, permitFor, saysYes, spend,
  type Asking, type Grant, type Heard, type LinkQuestion, type Look, type LookQuestion, type Permission, type Permit, type Program, type Question, type Reply, type Request, type RunQuestion, type SaveQuestion, type ShowQuestion, type SignInQuestion, type Wish,
} from "../core/agents";
import { sayCommand } from "../core/commands";
import type { Engine, Proof, Store } from "../core/engine";
import { withoutKeys } from "../core/issuers";
import { fitsOffers } from "../core/links";
import { fullName, parseSite } from "../core/sites";
import { line } from "../core/tools";
import { openWindow } from "../ui/window";
import type { Asked, WorkerMessage } from "./protocol";

// About a page: whatever drives its tab wants to sign in.
export interface TabAsk extends SignInQuestion {
  who: string;
  url: string;
  tabId: number;
  page: string; // the document that waits for the answer
}
// From a program that came over the bridge.
type Begin = { who: string; again: string; id: string; at: number };
type LoginAt = { item: string; url: string; found?: boolean };
interface ProgramSignIn extends SignInQuestion, Begin {
  from: Program;
  logins: LoginAt[]; // where each of the entries signs in
}
type ProgramRun = RunQuestion & Request & Begin & { number?: number }; // the one that its terminal shows
type ProgramSave = SaveQuestion & Request & Begin;
type ProgramShow = ShowQuestion & Request & Begin;
type ProgramLink = LinkQuestion & Request & Begin;
export type ProgramAsk = (LookQuestion & Request & Begin) | ProgramSignIn | ProgramRun | ProgramSave | ProgramShow | ProgramLink;
type About<T> = Omit<T, keyof Request | keyof Begin | "kind">; // what is in the question itself
export type Ask = TabAsk | ProgramAsk;
const isForTab = (ask: Ask): ask is TabAsk => "tabId" in ask;

const OPEN = 5 * MINUTE;
const PROGRAM = "program:";
export const programId = (connection: string) => PROGRAM + connection;
const isProgram = ({ who }: { who: string }) => who.startsWith(PROGRAM);
// The refusals of all of them together, because a program can come back under a new name,
// or in another tab. And what programs asked and took back, because each brings up the window.
const [PROGRAMS, TABS, BACK] = ["programs", "tabs", "back"];
const [TOGETHER, TAKEN_BACK] = [4, 10];
const MOST = 5; // questions of programs at the same time

export class Asks {
  private last: Promise<unknown> = Promise.resolve();
  // Who waits for which answer. `inLine`: only to ask something else after it.
  private readonly waiting = new Map<string, Set<{ tell: (heard: Heard) => void; inLine: boolean }>>();

  constructor(
    private readonly engine: Engine,
    private readonly session: Store, // memory: every permission ends with the browser
    private readonly hooks: {
      changed: () => void;
      tell: (tabId: number, message: WorkerMessage, page: string) => unknown;
      isHere: (who: string) => boolean; // that program is still connected
    },
  ) {}

  // One change at a time, or two quick ones would overwrite each other.
  private turn<T>(task: () => Promise<T>): Promise<T> {
    const next = this.last.then(task);
    this.last = next.catch(() => undefined);
    return next;
  }
  private lasting = async <T extends { until: number }>(key: string) => ((await this.session.get<T[]>(key)) ?? []).filter((one) => lasts(one));
  private grants = () => this.lasting<Grant>("grants");
  private permits = () => this.lasting<Permit>("permits");
  private noes = () => this.lasting<{ who: string; again: string; until: number }>("noes"); // not heard yet
  private refused = async () => (await this.session.get<Record<string, number[]>>("refused")) ?? {};
  private async count(...lists: [name: string, most: number][]) {
    const refused = await this.refused();
    return { refused: { ...refused, ...Object.fromEntries(lists.map(([name, most]) => [name, [...(refused[name] ?? []), Date.now()].slice(-most)])) } };
  }
  private async isQuiet(who: string): Promise<boolean> {
    const [refused, now] = [await this.refused(), Date.now()];
    if (!isProgram({ who })) return isTired(refused[who]) || isTired(refused[TABS], now, TOGETHER);
    return isTired(refused[who]) || isTired(refused[PROGRAMS], now, TOGETHER) || isTired(refused[BACK], now, TAKEN_BACK);
  }
  open = async () => ((await this.session.get<Ask[]>("asks")) ?? []).filter((ask) => Date.now() - ask.at < OPEN);

  // --- A program in a tab ---------------------------------------------------------

  // The page gets nothing before the answer. A program has one question at a time. `came`:
  // the page that led to this one.
  ask(question: Omit<TabAsk, "kind" | "id" | "at">, came?: string): Promise<Asked> {
    return this.turn(async () => {
      const { who, url, need, change, to, items, tabId, page, inside } = question;
      const grants = await this.grants();
      const given = items.find((item) => isAllowed(grants, { who, item, url, need, change, to, page, came, inside }));
      if (given) {
        this.hooks.tell(tabId, { type: "fill-item", id: given }, page);
        return "given";
      }
      if (await this.isQuiet(who)) return "quiet";
      const asks = await this.open();
      const last = asks.find((ask): ask is TabAsk => isForTab(ask) && ask.who === who);
      // Asked again on the same site: whoever reads the question now can go on.
      const same = last && last.host === question.host && last.need === need && last.change === change && last.to === to && last.inside === inside && String(last.items) === String(items);
      const ask: TabAsk = { ...question, kind: "sign-in", id: same ? last.id : crypto.randomUUID(), at: Date.now() };
      await this.session.set({ asks: [...asks.filter((other) => other !== last), ask] });
      this.hooks.changed();
      await this.window();
      return "asked";
    });
  }

  // Uses up what somebody allowed. False when nobody did.
  take(wish: Wish): Promise<boolean> {
    return this.turn(async () => {
      const grants = spend(await this.grants(), wish);
      if (grants) await this.session.set({ grants });
      return Boolean(grants);
    });
  }
  // The entry whose allowed sign-in goes on with this step.
  next = async (step: Omit<Wish, "item">) => nextStep(await this.grants(), step);
  // The page shows that somebody is signed in.
  signedIn = (who: string) =>
    this.turn(async () => {
      const grants = await this.grants();
      const left = afterSignIn(grants, who);
      if (left.length < grants.length) await this.session.set({ grants: left });
    });

  // --- A program that came over the bridge ----------------------------------------------

  private permit = (request: Request) => async () => {
    const permits = await this.permits();
    const found = findPermit(permits, request);
    if (found?.once) await this.session.set({ permits: permits.filter((one) => one !== found) });
    return found;
  };
  // Whether it may see something.
  allows = async (request: Request & { may: Look }, question: Pick<LookQuestion, "from" | "tool" | "words">, asking: Asking): Promise<Heard> =>
    (await this.waitFor(request.who, this.permit(request), (begin) => ({ ...question, ...request, ...begin, kind: "look" }), asking)).heard;
  // Whether it may start a command, and with which of the entries that fit.
  runs = async (request: Request, question: About<ProgramRun>, asking: Asking) => {
    const { heard, given } = await this.waitFor(request.who, this.permit(request), (begin) => ({ ...question, ...request, ...begin, kind: "run" }), asking);
    return { heard, picks: given?.items ?? [] };
  };
  // Whether the vault takes the key that it brings, and in place of which other one. That
  // is a question each time. It stands until somebody answers it or it is over, whether the
  // program waits or not.
  saves = async (who: string, question: About<ProgramSave>) => {
    const call = crypto.randomUUID();
    const request: Request = { who, may: "save", call };
    const { heard, given } = await this.waitFor(who, this.permit(request), (begin) => ({ ...question, ...request, ...begin, kind: "save" }), { again: call, wait: 60 * MINUTE });
    return { heard, into: given?.items?.[0] };
  };
  // What of it goes into the projects of the vault. It stands as long as one about a key.
  links = async (who: string, question: About<ProgramLink>) => {
    const call = crypto.randomUUID();
    const request: Request = { who, may: "link", call };
    const { heard, given } = await this.waitFor(who, this.permit(request), (begin) => ({ ...question, ...request, ...begin, kind: "link" }), { again: call, wait: 60 * MINUTE });
    return { heard, picks: given?.items ?? [] };
  };
  // Whether it may see a password or a key itself, and which. Also a question each time.
  shows = async (who: string, question: About<ProgramShow>, asking: Asking) => {
    const request: Request = { who, may: "show", call: question.which };
    const { heard, given } = await this.waitFor(who, this.permit(request), (begin) => ({ ...question, ...request, ...begin, kind: "show" }), asking);
    return { heard, item: given?.items?.[0] };
  };
  // Whether it may sign in, and with which of these logins, because the person can choose
  // another one. A yes is good for the page that was in the question, down to its last sign.
  signsIn = (who: string, logins: LoginAt[], { from, host }: Pick<ProgramSignIn, "from" | "host">, asking: Asking) => {
    const grant = async () => {
      const grants = await this.grants();
      const fits = (one: Grant) => one.who === who && logins.some(({ item, url }) => one.item === item && one.url === url);
      const found = grants.filter(fits).sort((a, b) => Number(Boolean(a.left)) - Number(Boolean(b.left)))[0];
      if (found?.left) await this.session.set({ grants: grants.filter((one) => one !== found) });
      return found?.item;
    };
    return this.waitFor(who, grant, (begin) => ({ kind: "sign-in", ...begin, by: "program", from, host, need: "password", change: false, items: logins.map(({ item }) => item), logins }), asking);
  };
  // Whether the person said no to this call, after it had stopped waiting. It hears it once.
  wasRefused = (who: string, again: string): Promise<boolean> => this.turn(() => this.refusal(who, again));
  private async refusal(who: string, again: string): Promise<boolean> {
    const noes = await this.noes();
    const left = noes.filter((no) => no.who !== who || no.again !== again);
    if (left.length < noes.length) await this.session.set({ noes: left });
    return left.length < noes.length;
  }

  // Why nobody would see a new question of this program now.
  bars = async (who: string): Promise<"quiet" | "busy" | undefined> => {
    if (await this.isQuiet(who)) return "quiet";
    return (await this.open()).filter((ask) => isProgram(ask) && ask.who !== who).length >= MOST ? "busy" : undefined;
  };

  // `given` looks for a permission, and uses it up when it was for once. Without one the
  // person is asked, and the program waits, but not for ever. What it asks meanwhile
  // waits in line behind the first question, and a no to that one says nothing about it.
  private async waitFor<T>(who: string, given: () => Promise<T | undefined>, question: (begin: Begin) => ProgramAsk, { again, wait, stopped }: Asking): Promise<{ heard: Heard; given?: T; asked: boolean }> {
    let [asked, over]: [boolean, Heard?] = [false];
    for (const end = Date.now() + wait; ; ) {
      const step = await this.turn(async (): Promise<{ given?: T; over?: Heard; id?: string; heard?: Promise<Heard>; inLine?: boolean }> => {
        if (stopped?.aborted) return { over: "gone" };
        // Also when the answer came in the last moment.
        const found = await given();
        if (found) return { given: found, over: "yes" };
        const asks = await this.open();
        const own = asks.find((ask): ask is ProgramAsk => ask.who === who);
        if (over) return { over: (await this.refusal(who, again)) ? "no" : over === "late" && own?.again === again ? "later" : over };
        if (!this.hooks.isHere(who)) return { over: "gone" };
        const ask = own ?? question({ who, again, id: crypto.randomUUID(), at: Date.now() });
        const inLine = ask.again !== again;
        // One that stands already goes on, whatever became of others since.
        const barred = await this.bars(who);
        if (barred && (!own || inLine)) return { over: barred };
        const heard = this.hear(ask.id, { ms: Math.min(end, ask.at + OPEN) - Date.now(), inLine, stopped });
        if (!own) {
          await this.session.set({ asks: [...asks, ask] });
          this.hooks.changed();
        }
        if (!own) await this.window();
        else if (!barred) await this.bringBack();
        return { id: ask.id, heard, inLine };
      });
      if (step.over) return { heard: step.over, given: step.given, asked };
      const heard = await step.heard!;
      if (stopped?.aborted) {
        if (!step.inLine) await this.takeBack(step.id!);
        return { heard: "gone", asked };
      }
      asked ||= heard === "yes" && !step.inLine;
      const goesOn = heard === "yes" || (step.inLine && (heard === "no" || (heard === "later" && Date.now() < end)));
      over = goesOn ? undefined : heard === "later" && !step.inLine ? "late" : heard;
    }
  }
  private hear(id: string, { ms, inLine, stopped }: { ms: number; inLine: boolean; stopped?: AbortSignal }): Promise<Heard> {
    return new Promise((done) => {
      const all = this.waiting.get(id) ?? new Set();
      const tell = (heard: Heard) => {
        clearTimeout(timer);
        stopped?.removeEventListener("abort", stop);
        all.delete(one);
        if (!all.size) this.waiting.delete(id);
        done(heard);
      };
      const one = { tell, inLine };
      const stop = () => tell("gone");
      const timer = setTimeout(tell, Math.max(0, ms), "later");
      this.waiting.set(id, all.add(one));
      stopped?.addEventListener("abort", stop);
      if (stopped?.aborted) stop();
    });
  }
  private tellAll(ids: Iterable<string>, heard: Heard) {
    for (const id of [...ids]) for (const { tell } of [...(this.waiting.get(id) ?? [])]) tell(heard);
  }
  // A call was called off. Its question goes with it, unless another call asked the same.
  private takeBack = (id: string) =>
    this.turn(async () => {
      const asks = await this.open();
      if (!asks.some((ask) => ask.id === id) || [...(this.waiting.get(id) ?? [])].some(({ inLine }) => !inLine)) return;
      await this.session.set({ asks: asks.filter((ask) => ask.id !== id), ...(await this.count([BACK, TAKEN_BACK])) });
      this.tellAll([id], "later"); // what waits in line comes next
      this.hooks.changed();
    });

  // --- The answer --------------------------------------------------------------------------

  async answer(id: string, reply: Reply, proof?: Proof | null): Promise<void> {
    const { choice, item = "", everyone = false } = reply;
    const find = async () => {
      const ask = (await this.open()).find((one) => one.id === id && fits(one, reply));
      if (!ask) throw new Error("This question is over.");
      return ask;
    };
    const asked = await find();
    const yes = saysYes(choice);
    if (yes && asked.kind === "run" && asked.number !== undefined && asked.number !== reply.number) throw new Error("The terminal that asks shows another number. If yours shows this one, it is not yours that asks: say no.");
    if (yes) await this.engine.prove(proof);
    if (choice === "never" && asked.kind !== "look") await this.engine.patch(item, { noAgents: true });
    const ask = await this.turn(async () => {
      const now = await find(); // it can end while somebody types the password
      const asks = (await this.open()).filter((one) => one.id !== id);
      if (!yes) {
        const could = now.kind !== "run" || now.wanted.every(({ items }) => items.length); // else there was no way to say yes
        const counted = choice === "no" && could && (await this.count([now.who, 2], [isProgram(now) ? PROGRAMS : TABS, TOGETHER]));
        const noes = isForTab(now) ? [] : [{ who: now.who, again: now.again, until: Date.now() + OPEN }];
        await this.session.set({ asks, noes: [...(await this.noes()), ...noes], ...counted });
      } else if (now.kind !== "sign-in") {
        const chosen = now.kind === "run" ? { command: sayCommand(now.command), items: reply.picks } : { items: now.kind === "link" ? reply.picks : item ? [item] : [] };
        await this.session.set({ asks, permits: [...(await this.permits()), { ...permitFor(now, choice, everyone), ...chosen }] });
      } else {
        const grants = grantsFor(choice, { who: now.who, item, url: pageFor(now, item), need: now.need, change: now.change, to: now.to, page: isForTab(now) ? now.page : undefined });
        await this.session.set({ asks, grants: [...(await this.grants()), ...grants] });
      }
      return now;
    });
    // For once, what became of it shows by itself.
    if (choice !== "once") {
      const said = { did: yes ? "allowed" : "refused", lasts: yes ? choice : undefined } as const;
      const name = ask.from && (yes && everyone ? "Every AI" : nameProgram(ask.from));
      if (ask.kind === "look") await this.engine.note({ by: "program", name, ...said, what: ask.may });
      else if (ask.kind === "save") await this.engine.note({ by: "program", name, ...said, what: "added" });
      else if (ask.kind === "link") await this.engine.note({ by: "program", name, ...said, what: "links" });
      else if (ask.kind === "show") await this.engine.note({ by: "program", name, ...said, what: "itself", item: ask.items.length === 1 ? ask.items[0] : item || undefined });
      else if (ask.kind === "run") {
        const only = ask.wanted.length === 1 && ask.wanted[0]!.items.length === 1 ? ask.wanted[0]!.items : [undefined];
        for (const one of new Set(yes ? reply.picks : choice === "never" ? [item] : only)) await this.engine.note({ by: "program", name, ...said, what: "key", command: noted(ask.command), item: one });
      } else await this.engine.note({ by: ask.by, name, ...said, item: yes || choice === "never" || ask.items.length === 1 ? item : undefined, url: pageFor(ask, item) });
    }
    this.hooks.changed();
    if (isForTab(ask)) this.hooks.tell(ask.tabId, yes ? { type: "fill-item", id: item } : { type: "refused" }, ask.page);
    else this.tellAll([id], yes ? "yes" : "no");
  }

  // --- The end of it --------------------------------------------------------------------------

  // When CTRL locks, everything ends. Again when it opens, because the browser can
  // stop this worker in between.
  clear = () =>
    this.turn(async () => {
      await this.session.remove("asks", "grants", "permits", "noes", "refused");
      this.tellAll(this.waiting.keys(), "gone");
      this.hooks.changed(); // the window can close now
    });
  forget = (who: string) => this.drop((one) => one.who === who, isProgram({ who }));
  // Every connection ends with this worker, and none gets its name again. `all`: the person
  // turned the way in off, so what every AI may ends too.
  forgetPrograms = (all = false) => this.drop((one) => isProgram(one) || (all && one.who === EVERYONE));
  private drop = (gone: (one: { who: string }) => boolean, counts = false) =>
    this.turn(async () => {
      const all = { asks: await this.open(), grants: await this.grants(), permits: await this.permits(), noes: await this.noes() };
      if (!Object.values(all).some((some) => some.some(gone))) return;
      const asks = all.asks.filter(gone);
      const left = Object.fromEntries(Object.entries(all).map(([key, some]) => [key, some.filter((one) => !gone(one))]));
      await this.session.set({ ...left, ...(counts && asks.length > 0 && (await this.count([BACK, TAKEN_BACK]))) });
      this.tellAll(asks.map((ask) => ask.id), "gone");
      this.hooks.changed();
    });

  // Those that last. One for a single time is over before anybody could end it.
  async permissions(): Promise<Permission[]> {
    const grants = (await this.grants()).filter((grant) => !grant.left);
    return [
      ...(await this.permits()).flatMap(({ id, who, may, until, once, command, items }) => (once || may === "save" || may === "show" || may === "link" ? [] : { id, may, until, program: who === EVERYONE ? undefined : who, command, item: items?.[0] })),
      ...grants.map((grant) => ({ id: grantId(grant), until: grant.until, item: grant.item, host: parseSite(grant.url)?.host, program: isProgram(grant) ? grant.who : undefined })),
    ];
  }
  end = (id: string) =>
    this.turn(async () => {
      await this.session.set({
        permits: (await this.permits()).filter((permit) => permit.id !== id),
        grants: (await this.grants()).filter((grant) => grantId(grant) !== id),
      });
      this.hooks.changed();
    });

  // --- The window ------------------------------------------------------------------------------

  // One window, however many questions wait in it. `first` is the one to begin with.
  show = (first = "") => this.turn(() => this.window(first));
  // The window has nothing left to show. True: it closes. That is decided in turn with the
  // questions. Else the next one could come just as it goes, and nobody would see it.
  leave = (isEmpty: () => Promise<boolean>): Promise<boolean> =>
    this.turn(async () => {
      if (!(await isEmpty())) return false;
      await this.session.remove("askWindow");
      return true;
    });
  // A program asks again for what it waits for already.
  remind = (who: string) =>
    this.turn(async () => {
      if ((await this.open()).some((ask) => ask.who === who) && !(await this.isQuiet(who))) await this.bringBack();
    });
  // Somebody can have closed it without an answer.
  private async bringBack() {
    const id = await this.session.get<number>("askWindow");
    if (!id || !(await chrome.windows.get(id).catch(() => undefined))) await this.window();
  }
  private async window(first = "") {
    const path = `popup.html?ask=window#${first}`;
    const id = await this.session.get<number>("askWindow");
    const open = id ? await chrome.windows.get(id, { populate: true }).catch(() => undefined) : undefined;
    // Whoever comes from a page means the question about that page, and would answer another one by
    // mistake. But nobody who reads a question here is taken away from it.
    const tab = first && !open?.focused ? open?.tabs?.[0]?.id : undefined;
    if (tab !== undefined) await chrome.tabs.update(tab, { url: chrome.runtime.getURL(path) }).catch(() => undefined);
    if (id && (await chrome.windows.update(id, { focused: true, drawAttention: true }).catch(() => undefined))) return;
    const made = await openWindow(path, 440, 800);
    await this.session.set({ askWindow: made?.id });
  }
}
const grantId = ({ who, item, to, url }: Grant) => JSON.stringify([who, item, to, url]);
// Whether an answer is one to this question.
function fits(ask: Ask, { choice, item = "", picks }: Reply): boolean {
  if (ask.kind === "look") return choice !== "never";
  // Only a sign-in can last, and on a page that nobody but a program chose not even that.
  if (ask.kind === "sign-in") return ask.items.includes(item) && (choice === "once" || !saysYes(choice) || (canLast(ask) && (isForTab(ask) || !loginFor(ask, item).found)));
  // Nothing longer than once: each key, and each look at one, is a question of its own.
  if (ask.kind === "save") return choice === "no" || (choice === "once" && (!item || ask.items.includes(item)));
  if (ask.kind === "link") return choice === "no" || (choice === "once" && fitsOffers(ask.projects, picks));
  if (ask.kind === "show") return choice === "no" || ((choice === "once" || choice === "never") && ask.items.includes(item));
  if (choice === "never") return !ask.terminal && ask.wanted.some(({ items }) => items.includes(item));
  // A terminal is gone after its command, so nothing longer has a point.
  return choice === "no" || ((choice === "once" || !ask.terminal) && picks?.length === ask.wanted.length && ask.wanted.every(({ items }, i) => items.includes(picks[i]!)));
}
// As much of it as a row of the log holds, on one line. Somebody can have put a key into it.
export const noted = (command: string[]) => line(withoutKeys(sayCommand(command)), 300);
const loginFor = ({ logins }: ProgramSignIn, item: string) => logins.find((one) => one.item === item) ?? logins[0]!;
const pageFor = (ask: TabAsk | ProgramSignIn, item: string) => (isForTab(ask) ? ask.url : loginFor(ask, item).url);

// Screens get no tab, no document and no full address.
export function asQuestion(ask: Ask): Question {
  if (ask.kind === "look") return { kind: ask.kind, id: ask.id, from: ask.from, may: ask.may, tool: ask.tool, words: ask.words, at: ask.at };
  // Without the number: whoever answers has to read it in the terminal.
  if (ask.kind === "run") return { kind: ask.kind, id: ask.id, from: ask.from, terminal: ask.terminal, command: ask.command, file: ask.file, folder: ask.folder, wanted: ask.wanted, at: ask.at };
  if (ask.kind === "save")
    return { kind: ask.kind, id: ask.id, from: ask.from, title: ask.title, issuer: ask.issuer, asks: ask.asks, tail: ask.tail, user: ask.user, expires: ask.expires, place: ask.place, items: ask.items, replace: ask.replace, twin: ask.twin, at: ask.at };
  if (ask.kind === "link") return { kind: ask.kind, id: ask.id, from: ask.from, projects: ask.projects, at: ask.at };
  if (ask.kind === "show") return { kind: ask.kind, id: ask.id, from: ask.from, which: ask.which, items: ask.items, at: ask.at };
  const pages = isForTab(ask) ? undefined : ask.logins.map(({ url, found = false }) => ({ host: parseSite(url)?.host ?? "", name: fullName(url), found }));
  return { kind: ask.kind, id: ask.id, by: ask.by, from: ask.from, pages, host: ask.host, around: ask.around, to: ask.to, inside: ask.inside, need: ask.need, change: ask.change, items: ask.items, at: ask.at };
}

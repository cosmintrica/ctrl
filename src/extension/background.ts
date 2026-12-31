// Service worker: owns the vault, answers pages and screens, and handles
// locking, reminders and background sync.
import { whoDid, type Happening, type Use } from "../core/activity";
import { MINUTE, type Driver, type KeepQuestion, type Need, type Question } from "../core/agents";
import { nameOf } from "../core/brands";
import { hex } from "../core/bytes";
import { expiryText, nextLoss } from "../core/codes";
import { addDays, DAY, daysUntil, describeDays } from "../core/dates";
import { API, Engine, type Store, type Who } from "../core/engine";
import { NEW_TOKEN } from "../core/github";
import { issuerById } from "../core/issuers";
import { MANAGE } from "../core/managers";
import { accountName } from "../core/names";
import { elsewhere, itemMatch, matchLevel, parseSite, safer, siteName } from "../core/sites";
import { line } from "../core/tools";
import { isDesk, isMakers, isNext, isPin, makerOf, SIGN_INS, usualDays, type Capture, type Item, type ItemView, type LoginEvent, type Plan, type SignIn } from "../core/vault";
import { isApp } from "../core/wire";
import { browserIcon } from "../ui/favicon";
import { openWindow } from "../ui/window";
import { asQuestion, Asks } from "./asks";
import { Bridge } from "./bridge";
import { handName, type Asked, type Comes, type Creds, type From, type HelloReply, type Match, type MatchReply, type PageMessage, type Step, type Toast, type WorkerMessage } from "./protocol";
import type { Around, Ask, Hand, Told } from "./robots";

const area = (storage: chrome.storage.StorageArea): Store => ({
  get: async <T>(key: string) => (await storage.get(key))[key] as T | undefined,
  set: (values) => storage.set(values),
  remove: (...keys) => storage.remove(keys),
});
const session = area(chrome.storage.session);

// Page scripts must not read extension storage, not even the encrypted vault.
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

const tellScreens = () => void chrome.runtime.sendMessage({ to: "screens" }).catch(() => undefined); // no screen open
// Those that somebody can see. The others ask when they come to the front.
const tellPages = async () => {
  for (const { id } of await chrome.tabs.query({ active: true })) if (id !== undefined) void tell(id, { type: "changed" });
};
const engine = new Engine(area(chrome.storage.local), session, {
  changed: () => {
    tellScreens();
    void tellPages();
    void refresh();
    void engine.watchLeaks();
    void bridge.follow();
  },
  leaked: (items) => void tellLeaked(items),
  met: (use) => void engine.settings().then(({ notify }) => (notify ? tellFirst(use) : undefined)),
  locked: () => {
    void dropPending(true).then(tellScreens);
    void dropAttempts(true);
    void asks.clear();
  },
  unlocked: () => {
    void asks.clear();
    void activeTab().then(async (tab) => {
      if (!tab?.id) return;
      await comeBack(tab.id);
      await tell(tab.id, { type: "unlocked" });
    });
    void engine.checkStaleKeys();
  },
});

const activeTab = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];

const tell = (tabId: number, message: WorkerMessage, where: { frameId?: number; documentId?: string } = {}): Promise<unknown> =>
  chrome.tabs.sendMessage(tabId, message, where).catch(() => undefined); // pages without the script, such as browser settings

const asks = new Asks(engine, session, { changed: tellScreens, tell: (tabId, message, documentId) => tell(tabId, message, { documentId }), isHere: (who) => bridge.has(who) });
const bridge = new Bridge(engine, asks, session, { changed: tellScreens, note: (event) => note(event) });
void asks.forgetPrograms().then(() => bridge.follow());

// --- What happened in each tab (memory only, gone when the browser closes) ---

interface Attempt {
  url: string;
  username: string;
  secret: string;
  kind: "login" | "signup";
  fresh: boolean; // a new password
  renews: boolean; // for an account that is there already
  old?: string; // what stood in the field for the old one
  from: From;
  by?: Driver; // the program that worked in the tab
  hand: boolean; // but a finger was seen on the keys
  frame: number;
  at: number;
}
interface TabState {
  attempt?: Attempt;
  identity?: { username: string; url: string; at: number };
  sso?: { via: SignIn; url: string; at: number; by?: Driver; hand: boolean };
  toast?: Toast;
  picked?: { id: string; at: number; secure: boolean; told?: boolean }; // the person chose this entry in CTRL itself
  driver?: { by: Driver; until: number; busy?: number }; // when it was last seen at work here
  aside?: { site: string; at: number }; // where somebody wants the list of another program
}
const tabKey = (id: number) => `tab:${id}`;
// One change at a time, or two quick messages would overwrite each other.
let lastPatch: Promise<unknown> = Promise.resolve();
const patch = <T>(key: string, change: (old?: T) => T): Promise<void> => {
  const next = lastPatch.then(async () => session.set({ [key]: change(await session.get<T>(key)) }));
  lastPatch = next.catch(() => undefined);
  return next;
};
const readTab = (id: number) => lastPatch.then(async () => (await session.get<TabState>(tabKey(id))) ?? {});
const patchTab = (id: number, change: Partial<TabState> | ((tab: TabState) => Partial<TabState>)) =>
  patch<TabState>(tabKey(id), (tab = {}) => ({ ...tab, ...(typeof change === "function" ? change(tab) : change) }));
// What a page says about itself is written down in turn, and whoever asks how a login stands
// waits for that. Else the next page can be faster than the login that brought it: a worker that
// was asleep or busy hears of both in the same moment.
let arriving: Promise<unknown> = Promise.resolve();
const arrives = (work: () => Promise<void>): Promise<void> => {
  const next = arriving.then(work);
  arriving = next.catch(() => undefined);
  return next;
};
const tabNow = (id: number) => arriving.then(() => readTab(id));
// Whether this came fewer than `most` times in that time. If so, it counts as one of them.
async function few(key: string, most: number, ms: number): Promise<boolean> {
  let may = false;
  await patch<number[]>(key, (times = []) => {
    const recent = times.filter((at) => fresh(at, ms));
    may = recent.length < most;
    return may ? [...recent, Date.now()] : recent;
  });
  return may;
}

// --- Programs that drive the browser --------------------------------------------------

// The page script says when it sees a sign of one, and when the sign is gone.
const noteDriver = (tabId: number, by: Driver | null, busy: boolean) =>
  patchTab(tabId, ({ driver }) => {
    if (by) return { driver: { by, until: Date.now() + 10 * MINUTE, busy: busy ? Date.now() : driver?.busy } };
    return driver ? { driver: { ...driver, until: Math.min(driver.until, Date.now() + 20_000) } } : {};
  });

// Who drives this tab, if anyone. The page is asked anew, because the sign may be a
// moment old.
async function driverOf(tabId: number): Promise<Driver | undefined> {
  const now = await Promise.race([tell(tabId, { type: "driver" }, { frameId: 0 }), new Promise((done) => setTimeout(done, 500))]);
  return now === "claude" || now === "automated" ? now : lastDriver(tabId);
}
// A page that has just opened shows no sign yet, so what was seen before counts too,
// also in another tab of its group: Claude keeps the tabs it works in together.
async function lastDriver(tabId: number, find = seenIn): Promise<Driver | undefined> {
  const own = await find(tabId);
  if (own) return own;
  const group = (await chrome.tabs.get(tabId).catch(() => undefined))?.groupId ?? -1;
  for (const { id } of group < 0 ? [] : await chrome.tabs.query({ groupId: group })) {
    const by = await find(id);
    if (by) return by;
  }
  return undefined;
}
async function seenIn(tabId?: number): Promise<Driver | undefined> {
  const { driver } = tabId === undefined ? ({} as TabState) : await readTab(tabId);
  return driver && driver.until > Date.now() ? driver.by : undefined;
}
// Only while it is at work. Claude also marks tabs that a person uses meanwhile.
const busyIn = async (tabId?: number) => (tabId !== undefined && fresh((await readTab(tabId)).driver?.busy, 2 * MINUTE) ? seenIn(tabId) : undefined);

// A program that shows itself. "unknown" is only that nobody saw a hand, and so it is also for
// people who work on this computer from afar or who use a slow one.
const isMarked = (by: Use["by"] | null | undefined) => Boolean(by) && by !== "unknown" && by !== "you" && by !== "ctrl";

// Who did it, for the log. A hand that was seen says more than the mark of a program
// in the tab, because people sign in themselves where an AI works.
const whose = (by: Driver | undefined, hand: boolean): Who => (!by ? { by: "you" } : hand ? { by: "you", beside: by } : { by });

async function note(event: Happening) {
  const { use, first } = await engine.note(event);
  if (use && first && (await engine.settings()).notify) await tellFirst(use);
}
// A program on some page. The log leaves it out where the person has no account.
async function noteWork(tabId: number, url: string, user?: string) {
  const by = await lastDriver(tabId, busyIn);
  if (by) await note({ by, did: "worked", url, user, signedIn: user !== undefined });
}

// CTRL has noted what it filled itself. Of a person, only what worked counts. Of a
// program, every try does.
async function noteLogin({ from, by, hand, url, username, kind, at }: Attempt, worked: boolean, item?: string) {
  const who = whose(by, hand);
  if (from === "ctrl" || (who.by === "you" && (!worked || (await engine.settings()).capture === "off"))) return;
  await note({ ...who, did: from, what: from === "typed" && kind === "signup" ? "new" : "password", url, item, user: username, failed: worked ? undefined : true, at });
}

// Edge plays its sound for a notice also in a browser that nobody sees, so tests make silent
// ones.
declare const __E2E__: boolean;
const showNotice = (id: string, notice: chrome.notifications.NotificationCreateOptions) => chrome.notifications.create(id, { ...notice, silent: __E2E__ });

// The first time that a program comes to an account, the person hears of it. What
// follows soon joins the same notice. Where only the signs of a hand were missing, the log says so.
const PROGRAMS = "programs";
let lastNotice: Promise<unknown> = Promise.resolve();
const tellFirst = (use: Use) =>
  (lastNotice = lastNotice.then(async () => {
    if (!isMarked(use.by)) return;
    const name = use.item ? (await engine.item(use.item)).title : nameOf(`https://${use.host}`);
    const last = await session.get<{ at: number; ids: string[]; names: string[] }>(PROGRAMS);
    const more = last && fresh(last.at, 10 * MINUTE) ? last : undefined;
    const names = [...new Set([...(more?.names ?? []), name])];
    await session.set({ [PROGRAMS]: { at: more?.at ?? Date.now(), ids: [...(more?.ids ?? []), use.id], names } });
    const notice = {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
      title: names.length > 1 ? `Programs work in ${names.length} of your accounts` : `${whoDid(use)} ${use.did === "worked" ? "works in" : "signed in to"} your ${name} account`,
      message: names.length > 1 ? names.slice(-6).join(", ") : `On ${use.host}, for the first time.`,
      buttons: [{ title: "It was me" }, { title: "Show activity" }],
    } as const;
    if (!more || !(await chrome.notifications.update(PROGRAMS, { ...notice, buttons: [...notice.buttons] }))) await showNotice(PROGRAMS, { ...notice, buttons: [...notice.buttons] });
  }).catch((error) => console.warn("CTRL could not show a notice:", error)));

// What a program may ask for on a page. Entries closed to AIs are left out, so
// that not even their number shows.
const offered = (matches: Match[], need: Need) =>
  matches.filter((i) => !i.noAgents && (need === "code" ? i.hasTotp : i.hasSecret || (need === "name" && i.username && !i.via.length)));

// The person decides in CTRL's own window. Until then the page gets nothing.
async function askFirst(tabId: number, sender: chrome.runtime.MessageSender, by: Driver, { need, change, to, inside, came, around }: Step, only = ""): Promise<Asked | undefined> {
  const url = sender.url!;
  const items = offered(await engine.match(url), need).map((i) => i.id).filter((id) => !only || id === only);
  if (!items.length || !sender.documentId) return undefined;
  const here = parseSite(url)!;
  const other = around.find((origin) => parseSite(origin)?.site !== here.site); // a page around it, of somebody else
  return asks.ask({
    who: `tab:${tabId}`, by, need, change, to, inside, items, tabId, url,
    host: here.host,
    around: other === undefined ? undefined : (parseSite(other)?.host ?? "one without an address"),
    page: sender.documentId,
  }, came);
}

// No page hears what somebody presses in a frame, and in a frame nothing tells that the page around moves it
// under the mouse. So a list asks all pages of its tab, time and again, because one can be gone when it matters.
type Presses = Pick<Told, "last" | "hit" | "missed">;
interface Tab {
  // Those that were there. Young: without the page script, so it can say nothing when it goes. Room: somebody could press there.
  pages: Map<string, Presses & { young?: boolean; room?: boolean }>;
  lost: Map<string, number>; // the others that went without a word, and when that was seen
  left: Map<string, boolean | undefined>; // those that have said that they go since the last answer, and whether they had room
  was: Presses; // what those had to tell that are gone
  asked: number; // when the question for that answer began
  took: number; // ms that it took
  turn: Promise<unknown>; // one question at a time
}
const tabs = new Map<number, Tab>();
const never = { hit: 0, missed: 0, out: 0 };
function tabOf(id: number): Tab {
  const tab = tabs.get(id) ?? { pages: new Map(), lost: new Map(), left: new Map(), was: never, asked: 0, took: 0, turn: Promise.resolve() };
  tabs.set(id, tab);
  return tab;
}
const newest = (a: Presses, b: Presses): Presses => ({
  last: (b.last?.at ?? 0) > (a.last?.at ?? 0) ? b.last : a.last,
  hit: Math.max(a.hit, b.hit),
  missed: Math.max(a.missed, b.missed),
});
// A page goes and says so. That can come late, and then it is known after all.
function goes({ pages, lost, left, ...tab }: Tab, page: string, told: Presses): Presses {
  left.set(page, pages.get(page)?.room);
  for (const all of [pages, lost]) all.delete(page);
  return newest(tab.was, told);
}
// `list`: the page in which the list is, and the way there. `since`: see the message. Nothing: one of them does not answer.
async function stood(tabId: number, list: string | undefined, ask: Ask): Promise<Around | undefined> {
  const tab = tabOf(tabId);
  let late = false;
  const said = tab.turn.then(() => (late ? undefined : askPages(tab, tabId, list, ask))).catch(() => undefined);
  tab.turn = said;
  return Promise.race([said, new Promise<undefined>((done) => setTimeout(() => done(void (late = true)), 1_000))]);
}
async function askPages(tab: Tab, tabId: number, list: string | undefined, ask: Ask): Promise<Around> {
  const [began, { way, since }] = [Date.now(), ask];
  // Where a page has no address of its own, the browser starts no script. It counts the presses there all the same.
  const all = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true }, injectImmediately: true, args: [handName(), ask],
    func: async (name: string, ask: Ask) => {
      const hand = (globalThis as unknown as Record<string, Hand | undefined>)[name];
      const said = hand?.tells(ask.way) ?? performance.eventCounts.get("pointerdown") ?? 0;
      const room = matchMedia("(width > 0) and (height > 0)").matches; // innerWidth rounds one to nothing that a page makes large with zoom
      return { said, room, felt: await hand?.feels(ask).catch(() => ({ at: [], says: false, mouse: Infinity })) };
    },
  });
  const missing = () => [...tab.pages.keys()].filter((page) => all.every((one) => one.documentId !== page));
  if (missing().length) await new Promise((done) => setTimeout(done, 60)); // it can have said so, and its word is still on the way
  const now = Date.now();
  const [around, bare]: [Told[], string[]] = [[], []];
  let own: Told | undefined;
  const gone = missing();
  // Frames that nobody has seen can have come and gone since the last answer: where others did, or when that was more
  // than a second ago. What changed before somebody went to the list says nothing, nor do those without any size.
  const from = Math.max(tab.asked, since);
  const come = all.filter(({ documentId }) => !tab.pages.has(documentId));
  const others = [...tab.left.values(), ...gone.map((page) => tab.pages.get(page)!.room), ...come.map(({ result }) => result?.room)].some((room) => room !== false);
  const moved = now - from > 1_000 || (from === tab.asked && others);
  for (const { documentId, result } of all) {
    const { said, room } = result ?? {};
    const young = typeof said === "number";
    if (young) bare.push(documentId);
    const told: Told = !young && said ? said : said ? { ...never, hit: now, last: { at: now } } : never;
    if (!tab.left.has(documentId)) tab.pages.set(documentId, { ...told, young, room });
    if (told.lost !== undefined) around.push(told);
    if (documentId === list) own = told;
  }
  // Those with ads do that all the time. But nobody presses in them while the mouse is in none.
  const out = own ? Math.max(own.out, ...around.map((one) => one.out)) : now;
  if (moved && out > from) tab.was = newest(tab.was, { hit: 0, missed: Math.min(out, now) });
  // One that could have said that it goes has a reason not to.
  for (const page of gone) {
    const told = tab.pages.get(page)!;
    tab.pages.delete(page);
    tab.was = newest(tab.was, told);
    if (!told.young) tab.lost.set(page, now);
  }
  for (const [page, missed] of tab.lost) if (now - missed > 5_000) tab.lost.delete(page) && (tab.was = newest(tab.was, { hit: 0, missed }));
  tab.left.clear();
  [tab.asked, tab.took] = [began, now - began];
  for (const page of bare) void chrome.scripting.executeScript({ target: { tabId, documentIds: [page] }, injectImmediately: true, files: ["hand.js"] }).catch(() => undefined);
  // In its own page the list hears of the presses, but not of what somebody did in a frame that has gone.
  const { last = { at: 0 }, hit, missed } = [...tab.pages].map(([page, told]) => (page === list ? { ...never, missed: told.missed } : told)).reduce(newest, { ...tab.was, missed: Math.max(tab.was.missed, ...tab.lost.values()) });
  const mouse = Math.max(...all.map(({ result }) => result?.felt?.mouse ?? 0)); // where it was last, it still is
  const tell = around.length === way.length && around.every((one) => one.came !== undefined);
  return {
    came: tell ? Math.max(0, ...around.map((one) => one.came!)) : undefined,
    lost: Math.max(0, ...around.map((one) => one.lost!)),
    last, hit, missed,
    felt: all.flatMap(({ result }) => result?.felt?.at ?? []),
    // The browser draws nothing for a frame that is out of sight, and then it says nothing there. That counts in the pages
    // around the list, where the mouse was since they went to the field, and wherever a finger can have been.
    dark: all.some(({ documentId, result }) => {
      const { said, felt } = result ?? {};
      return felt && !felt.says && (documentId === list || typeof said !== "object" || said.lost !== undefined || ask.finger || (felt.mouse && (felt.mouse > since || felt.mouse === mouse)));
    }),
  };
}

// Somebody on the way can answer for a page without HTTPS, and lead a tab there. So what was chosen
// for a page with it goes to no other one by itself.
const isSecure = (url: string | undefined) => Boolean(parseSite(url)?.secure);
const picks = ({ picked }: TabState, url: string) => (picked && fresh(picked.at, 60_000) && (!picked.secure || isSecure(url)) ? picked : undefined);

// Whoever closes the list wants to sign in with another program, and that can take more than one page. Whoever
// asks for CTRL after that has it back.
const isAside = ({ aside }: TabState, url: string) => aside?.site === siteName(url) && fresh(aside.at, 10 * MINUTE);
const comeBack = (tabId: number) => patchTab(tabId, { aside: undefined });
// An entry with only a code, or without anything, is no use on the way in.
const serves = ({ hasSecret, username, via }: Match) => hasSecret || username !== "" || via.length > 0;
const comes = (state: MatchReply["state"], all: Match[]): Comes =>
  state === "new" ? undefined : { any: state === "locked" || all.some((i) => !i.noAgents && serves(i)), more: all.some(serves), locked: state === "locked" };

// A login goes to a person's own hand, or to whom the person allowed it.
async function fill(tabId: number, sender: chrome.runtime.MessageSender, { id, step, hand }: Extract<PageMessage, { type: "fill" }>): Promise<Creds | Asked | "look" | undefined> {
  const [url, page] = [sender.url!, sender.documentId];
  const item = (await engine.match(url)).find((i) => i.id === id);
  if (!item || (step.need === "code" && !item.hasTotp)) return undefined; // another frame, of another site, or nothing to fill
  const program = bridge.signIns.take(tabId, { item: id, url, page, ...step });
  if (program) return { ...(await engine.fill(id, url, step.need, program)), go: true };
  const by = await driverOf(tabId);
  const chosen = picks(await readTab(tabId), url)?.id === id; // in CTRL itself
  // Only the list says that this form sends it elsewhere, so that comes up first.
  if (!by && !hand && chosen && step.out?.length) return "look";
  if (!by && (hand || chosen)) return engine.fill(id, url, step.need);
  if (item.noAgents) return by ? undefined : openPopup(); // a person can fill it from there
  if (await asks.take({ who: `tab:${tabId}`, item: id, url, page, ...step })) return { ...(await engine.fill(id, url, step.need, { by: by ?? "unknown" })), go: true };
  return askFirst(tabId, sender, by ?? "unknown", step, id);
}

// --- Notices on the page -----------------------------------------------------------

interface Pending {
  tabId: number;
  until: number;
  event?: Capture; // what the notice is about
  renewing?: string; // the entry a key would go into, when that is the question
  done?: Done; // what was saved
  waits?: KeepQuestion; // for an answer in CTRL's own window
  real?: boolean; // somebody typed it or its maker showed it, so it is not lost without an answer
  alone?: boolean; // a new password that nobody else has, so another try at a login does not end the question
  open?: boolean; // the site has not said that it took it
  path?: string; // the screen that "Open CTRL" leads to
}
type Saved = Pick<Done, "id" | "before">;
interface Done {
  id: string;
  before: Item | null; // null when it is new
  after: Item;
  title: string;
  renewed?: boolean;
  older?: { id: string; title: string }; // the entry whose place this key could take
}

const pathOf = (id: string, event?: Capture) => `app.html#/${event?.type === "key" ? "key" : "all"}/${id}`;
const show = async (tabId: number, toast: Toast) => {
  await patchTab(tabId, ({ toast: last }) => {
    // Only one notice shows at a time, so nobody can answer the last one any more.
    if (last && last.token !== toast.token && last.actions[0]?.id !== "ask") void letGo(`pending:${last.token}`);
    return { toast };
  });
  await tell(tabId, { type: "toast", toast }, { frameId: 0 });
};
// Whoever drives a tab reads what is in it, and can press it. So where a program works,
// every login and every key brings the same notice, whether CTRL knew it, saved it or has
// a question. What it is stands in CTRL's own window.
const LOOK = 15_000;
const showPlain = (tabId: number, token: string, { type }: Capture, by: Driver) => {
  const [what, marked] = [type === "key" ? "key" : "login", isMarked(by)];
  const [title, detail] = marked
    ? [`CTRL saw a ${what} here`, "A program works in this tab, so the rest is in CTRL"]
    : [`CTRL has a question about this ${what}`, "A program may have entered it, so the answer goes into CTRL itself"];
  return show(tabId, { token, tone: "note", title, detail, actions: [{ id: "ask", label: "Open CTRL" }], until: Date.now() + LOOK });
};

// `token`: of the notice that is there already, because a program works in the tab. `by`: whom to
// be careful with. Null: nobody.
async function showToast(tabId: number, toast: Omit<Toast, "token" | "until">, pending: Omit<Pending, "tabId" | "until"> = {}, by?: Driver | null, token: string = crypto.randomUUID()) {
  if (by === undefined) by = await driverOf(tabId);
  const asks = toast.tone === "ask" || Boolean(pending.done?.older);
  const waits = by && asks ? keepQuestion(token, by, toast, pending) : undefined;
  const until = Date.now() + (waits ? DAY : by ? LOOK : asks || toast.expiry || toast.actions.length > 1 ? 30_000 : 9_000);
  // Nobody can undo anything there, so nothing of the old entry has to stay.
  const kept = by && !waits ? { path: pending.done && pathOf(pending.done.id, pending.event) } : pending;
  await session.set({ [`pending:${token}`]: { ...kept, tabId, until, waits } satisfies Pending });
  if (pending.alone && !waits) void chrome.alarms.create(ASKED, { when: until + 1_000 });
  if (!by) return show(tabId, { ...toast, token, until });
  await dropPending(false);
  tellScreens();
}

function keepQuestion(id: string, by: Driver, { title, detail, actions }: Pick<Toast, "title" | "detail" | "actions">, { event, done }: Pick<Pending, "event" | "done">): KeepQuestion {
  if (done?.older) [title, actions] = [`Is this the new key for ${done.older.title}?`, [{ id: "replace", label: "Yes, renew it" }]];
  return { kind: "keep", id, by, host: parseSite(event?.url)?.host ?? "", title, detail, actions, saved: Boolean(done), at: Date.now() };
}
const allPending = async () =>
  Object.entries(await chrome.storage.session.get(null)).filter(([key]) => key.startsWith("pending:")).map(([key, value]) => ({ key, ...(value as Pending) }));

// Undo data holds old passwords, so it goes when it is no longer needed. What was typed for a program's
// question, or as a new password, is kept even if nobody ever answers: at the least it joins the history.
const ASKED = "asked"; // the time for an answer is over
async function letGo(...keys: string[]) {
  const all = await Promise.all(keys.map((key) => session.get<Pending>(key)));
  for (const { waits, alone, real, done, event } of all.flatMap((one) => one ?? []))
    if (real && (waits || alone) && !done && event)
      await seal(event, waits?.by, { unsure: true, asked: true }).catch((error) => console.warn("CTRL could not keep what was typed:", error));
  await session.remove(...keys); // last, because the browser can stop this at any time
}
const WAITING = 20;
async function dropPending(all: boolean) {
  const pending = await allPending();
  const waiting = pending.filter((one) => one.waits).sort((a, b) => b.waits!.at - a.waits!.at);
  await letGo(...pending.filter((one) => all || one.until < Date.now() || waiting.indexOf(one) >= WAITING).map(({ key }) => key));
}
// Its maker shows a key only once, so it goes into the vault also when nobody has answered.
// But a program could show thousands.
const hasRoom = async ({ type }: Capture, by?: Driver) => type !== "key" || !by || few("brought", 20, DAY);
const seal = async (event: Capture, by?: Driver, how?: Pick<LoginEvent, "unsure" | "asked">) =>
  (await hasRoom(event, by)) && engine.seal({ ...event, ...(event.type === "login" && how), ...(by && { by }) });

// A page can call an account anything, so only a line of plain text comes from it.
const whoOf = (event: Capture) => (event.type === "key" ? `Ends in ${event.secret.slice(-4)}` : line(event.username, 60));
const about = (event: Capture, plan: Plan) => {
  const site = (plan.action === "create" && plan.draft.kind === "login" && plan.draft.title) || nameOf(event.url);
  if (event.type === "key")
    return { name: makerOf(event)?.name ?? site, noun: "key" };
  return { name: site, noun: event.type === "signin" ? `sign-in with ${SIGN_INS[event.via]}` : "login" };
};

// Someone pressed "Renew it" and went to make a new key.
const beingRenewed = async () => {
  const renewing = await session.get<{ id: string; at: number }>("renewing");
  return renewing && fresh(renewing.at, 30 * 60_000) ? renewing.id : undefined;
};
const isRenewal = (plan: Plan, event: Capture) => event.type === "key" && plan.action === "update" && Boolean(plan.draft.secret);

// `real`: somebody typed it, or a key stands where its maker makes them. `clear`: the
// site showed that it worked, or its page is gone. `by`: a program worked in the tab. `ours`: CTRL
// itself had filled it in. `renews`: the page had asked an account for another password. `made`: for
// a new account as well. Only what a person entered and what worked changes the vault without a
// question. A new key is the exception: its maker shows it only once, so it is saved, but the place
// of an older one it gets from a person. Where nobody saw a hand and nobody saw a program, it can
// still be a person. What only adds something is then as good as theirs, and the log keeps the doubt.
// Returns the entry, if there is one by now.
async function commit(tabId: number, event: Capture, { real = true, clear = true, by, ours = false, renews = false, made = renews }: { real?: boolean; clear?: Worked; by?: Driver; ours?: boolean; renews?: boolean; made?: boolean } = {}): Promise<string | undefined> {
  const may = await engine.mayCapture(event);
  if (may === "no") return undefined;
  by ??= await driverOf(tabId);
  const token = crypto.randomUUID();
  const locked = !(await engine.isOpen());
  const marked = isMarked(by);
  if (marked && !ours) await showPlain(tabId, token, event, by!); // before anything else, so that not even the time tells
  if (locked) {
    const kept = real && (await seal(event, by, { unsure: !clear || !renews }));
    if (kept && !marked) await showToast(tabId, { tone: "note", title: "CTRL noted this", detail: "Sealed while locked. Unlock CTRL to see it.", actions: [] }, {}, null);
    return undefined;
  }
  const renewing = event.type === "key" ? await beingRenewed() : undefined;
  const plan = await engine.plan(event, renewing);
  if (plan.action === "none" || plan.action === "used") {
    if (plan.action === "used") await engine.apply(plan);
    if (marked && plan.id) await session.set({ [`pending:${token}`]: { tabId, until: Date.now() + LOOK, path: pathOf(plan.id, event) } satisfies Pending });
    return plan.id;
  }
  const had = plan.action === "update" ? (await engine.item(plan.id)).secret : undefined;
  const replaces = plan.action === "update" && Boolean(had && plan.draft.secret && plan.draft.secret !== had);
  const wary = marked || replaces ? by : null;
  if (wary && (!marked || ours)) await showPlain(tabId, token, event, wary);
  const who = whoOf(event);
  // No person makes more than a few keys in an hour. Those of a program count apart.
  const unasked = async () => may === "auto" && real && (event.type !== "key" || (await few(`keys:${by ? "program" : "you"}:${siteName(event.url)}`, 5, 60 * MINUTE))) && hasRoom(event, by);
  const keep = async (now: Plan, older?: Pick<Item, "id" | "title">) => {
    const saved = await applyAndTell(tabId, now, event, older, wary, token);
    if (saved && event.type === "key") await noteSaved(whose(by, false), event, saved);
    return saved?.id;
  };
  if (event.type === "key" && plan.action === "update" && isRenewal(plan, event)) {
    const old = await engine.item(plan.id);
    // It goes in by itself only where keys for this entry are made. Elsewhere it may
    // be a sample, or a trap: then it is a new key, and one press puts it in there.
    if (may === "auto" && !wary && isDesk(old, event)) return keep(plan);
    if (await unasked()) return keep(await engine.plan(event), old);
    const actions: Toast["actions"] = [{ id: "save", label: "Yes, renew it" }, { id: "apart", label: "Save it apart" }];
    await showToast(tabId, { tone: "ask", title: `Is this the new key for ${old.title}?`, detail: who, actions }, { event, renewing, real }, wary, token);
    return undefined;
  }
  // A wrong password can look like a right one: the form goes away with both, in many ways. So what
  // somebody typed at a login takes the place of the saved one only after a yes. So does a new one, when
  // nothing shows that it is the next one of this login.
  const isNew = event.type === "login" && Boolean(event.fresh);
  const pin = isNew && isPin(event.secret, had);
  const sure = clear && !pin && (!replaces || (renews && event.type === "login" && isNext(event, had)));
  if (sure && (!wary || (event.type === "key" && plan.action === "create")) && (await unasked())) return keep(plan);

  const { name, noun } = about(event, plan);
  await showToast(
    tabId,
    {
      tone: "ask",
      title: had ? `Update the ${noun} for ${name}?` : `Save the ${name} ${noun}?`,
      detail: [who, pin ? "It looks like a PIN" : replaces && isNew && "Only if this is its new password", clear !== true && "The site gave no clear answer"].filter(Boolean).join(" \u00b7 ") || name,
      actions: [
        { id: "save", label: had ? "Update" : "Save" },
        { id: "never", label: "Never for this site" },
      ],
    },
    { event, real, alone: made && !pin && (renews || !replaces), open: clear !== true },
    wary,
    token,
  );
  return plan.action === "update" ? plan.id : undefined;
}

const noteSaved = (who: Who, event: Capture, { id, before }: Saved) =>
  note({ ...who, did: before?.secret ? "changed" : "saved", what: event.type === "key" ? "key" : "password", item: id, url: event.url });

// `older` is the entry whose place a new key could take. Null when there is none.
async function applyAndTell(tabId: number, plan: Plan, event: Capture, older?: Pick<Item, "id" | "title"> | null, ...notice: [by?: Driver | null, token?: string]): Promise<Saved | undefined> {
  if (older === undefined && event.type === "key" && plan.action === "create") older = await engine.outworn(event);
  const saved = await engine.apply(plan);
  if (!saved) return undefined;
  void learnIcon(event.url, true).catch(() => undefined);
  const renewed = isRenewal(plan, event);
  if (renewed) await session.remove("renewing");
  const { name, noun } = about(event, plan);
  const title = renewed ? `Renewed ${(await engine.item(saved.id)).title}` : saved.before?.secret ? `Updated ${name}` : `Saved ${name} ${noun}`;
  await tellSaved(tabId, event, { ...saved, title, renewed, older: older ? { id: older.id, title: older.title } : undefined }, ...notice);
  return saved;
}

async function tellSaved(tabId: number, event: Capture, done: Done, ...notice: [by?: Driver | null, token?: string]) {
  const item = await engine.learnExpiry(done.id);
  // What its maker or the person said about this key goes away together with it.
  const { expires, expiresFrom, neverExpires, checkedAt, invalid } = item;
  done = { ...done, after: { ...done.after, expires, expiresFrom, neverExpires, checkedAt, invalid } };
  const { older, renewed } = done;
  const actions: Toast["actions"] = [{ id: "undo", label: "Undo" }];
  if (renewed) actions.unshift({ id: "apart", label: "Keep both" });
  if (renewed && item.usedBy) actions.unshift({ id: "open", label: "Where it is used" });
  if (older) actions.unshift({ id: "replace", label: `Replaces ${older.title.length > 28 ? `${older.title.slice(0, 26)}\u2026` : older.title}` });
  await showToast(
    tabId,
    {
      tone: "saved",
      title: done.title,
      detail: [whoOf(event), item.expires ? describeDays(daysUntil(item.expires)) : "", item.neverExpires ? "Does not expire" : ""]
        .filter(Boolean)
        .join(" \u00b7 ") || "In your vault",
      actions,
      expiry: item.kind === "key" && !item.expires && !item.neverExpires ? { usual: done.before ? usualDays(done.before) : undefined } : undefined,
    },
    { done, event },
    ...notice,
  );
}

// `sure`: a person pressed it. Nobody else may change the vault.
type Pressed = Pick<Extract<PageMessage, { type: "act" }>, "token" | "action" | "value">;
const answering = new Set<string>();
async function act(tabId: number, message: Pressed, sure: boolean) {
  const { token } = message;
  const key = `pending:${token}`;
  const pending = await session.get<Pending>(key);
  if (pending && pending.tabId !== tabId) return;
  const { toast } = await readTab(tabId);
  const over = () => patchTab(tabId, (tab) => (tab.toast?.token === token ? { toast: undefined } : {}));
  if (message.action === "ask") {
    if (toast?.token !== token) return;
    await over();
    return pending?.waits ? asks.show(token) : openBeside(pending?.path);
  }
  if (!pending) return;
  if (!sure && !pending.done) {
    if (!pending.waits && toast?.token === token)
      await session.set({ [key]: { ...pending, until: Date.now() + DAY, waits: keepQuestion(token, "unknown", toast, pending) } satisfies Pending });
    tellScreens();
    return asks.show(token);
  }
  if (!sure) message = { ...message, action: "open" }; // there the person can do the same
  if (answering.has(token)) return; // pressed twice
  answering.add(token);
  try {
    await carryOut(tabId, message, pending);
    await session.remove(key); // only now, or an answer that could not be saved would be lost
    await over();
  } catch (error) {
    if (toast?.token === token) await tell(tabId, { type: "toast", toast }, { frameId: 0 });
    throw error;
  } finally {
    answering.delete(token);
  }
}
async function carryOut(tabId: number, message: Pressed, { event, done, renewing }: Pending) {
  const keep = async (event: Capture, renewing?: string, older?: null) => {
    const plan = await engine.plan(event, renewing);
    const saved = await applyAndTell(tabId, plan, event, older);
    if (saved) await noteSaved({ by: "you" }, event, saved);
  };
  if (message.action === "undo" && done) await engine.undo(done.id, done.before, done.after);
  else if (message.action === "never" && event) await engine.never(event.url);
  else if (message.action === "expires" && done) {
    const days = Number(message.value);
    await engine.patch(done.id, days > 0 ? { expires: addDays(days), expiresFrom: "you" } : { neverExpires: true });
    if (event) await tellSaved(tabId, event, done); // the other choices are still open
    // Planned again, because the vault may have changed since the question.
  } else if (message.action === "save" && event) await keep(event, renewing);
  else if (message.action === "apart" && event) {
    if (done) await engine.undo(done.id, done.before, done.after);
    await keep(event, undefined, null);
  } else if (message.action === "replace" && event && done?.older) {
    const replaced = await engine.replaceKey(done.older.id, done.id);
    await session.remove("renewing");
    await note({ by: "you", did: "changed", what: "key", item: replaced.id });
    await tellSaved(tabId, event, { ...replaced, title: `Renewed ${done.older.title}`, renewed: true });
  } else if (message.action === "renew" && done) await SCREEN.openToChange(done.id);
  else if (message.action === "open" && done) await chrome.tabs.create({ url: chrome.runtime.getURL(pathOf(done.id, event)) });
}
// Always a window, as for a question. The page would notice a new tab.
async function openBeside(path = "app.html") {
  await openWindow((await engine.isOpen()) ? path : "popup.html?window", 440, 760);
}

// Sites without a logo show the icon that the browser fetched for this page.
const looked = new Set<string>();
async function learnIcon(url: string, again = false) {
  const host = parseSite(url)?.host;
  if (!host || (looked.has(host) && !again) || !(await engine.isOpen()) || !(await engine.wantsIcon(url))) return;
  looked.add(host);
  await new Promise((done) => setTimeout(done, again ? 0 : 3000)); // it comes after the page
  const icon = await browserIcon([url]);
  if (icon) await engine.keepIcons({ [host]: icon });
}

// --- Pages ---------------------------------------------------------------------------

const fresh = (at: number | undefined, ms: number) => at !== undefined && Date.now() - at < ms;

// Results are handled one after another. An attempt is forgotten only once it is
// saved, because the browser can stop this worker at any moment.
let lastResult: Promise<unknown> = Promise.resolve();
const inTurn = (task: () => Promise<void>): Promise<void> => {
  const next = lastResult.then(task);
  lastResult = next.catch(() => undefined);
  return next;
};
// `clear`: the site showed that it worked. A refused login is worth nothing to the
// vault. A new password may count all the same.
type Worked = boolean | "unseen"; // its page is gone, and nobody saw what it said
const finished = new Set<string>();
async function finish(tabId: number, attempt: Attempt, clear: Worked, worth = Boolean(clear) || attempt.kind === "signup") {
  const { url, username, secret, at, fresh, renews, old, from, by, frame } = attempt;
  const mark = [tabId, frame, at].join();
  if (finished.has(mark)) return;
  const event: LoginEvent = { type: "login", url, username: username || undefined, secret, at, ...(fresh && { fresh, old }) };
  const item = worth ? await commit(tabId, event, { real: from !== "other", by, clear, ours: from === "ctrl", renews, made: attempt.kind === "signup" }) : undefined;
  await noteLogin(attempt, Boolean(clear), item);
  if (finished.size > 100) finished.clear();
  finished.add(mark);
}

// Whoever tries again hears no more of the password before. The question about it would still be there
// when the right one has worked, and a yes would save the wrong one. A new password stays, because nobody
// else has it. Only the next one from the same tab takes its place, when the site had not taken this one.
const forgetAsked = (tab: number, url: string, secret: string, isNew: boolean) =>
  inTurn(async () => {
    for (const { key, tabId, event, done, waits, alone, open } of await allPending()) {
      if (done || waits || event?.type !== "login" || event.secret === secret || siteName(event.url) !== siteName(url)) continue;
      if (alone && !(isNew && open && tabId === tab)) continue;
      await session.remove(key);
      if (key !== `pending:${(await readTab(tabId)).toast?.token}`) continue; // something else stands there by now
      await patchTab(tabId, { toast: undefined });
      await tell(tabId, { type: "toast" }, { frameId: 0 });
    }
  });

const ANSWER = 90_000; // a site can take that long to show whether a login worked
const settle = (tabId: number, url: string, frame: number, failed: boolean) =>
  inTurn(async () => {
    const { attempt, sso } = await tabNow(tabId);
    // Only the frame that sent the password, or the page around it, can tell.
    if (attempt && (frame === attempt.frame || frame === 0)) {
      const clear = !failed && fresh(attempt.at, ANSWER);
      await finish(tabId, attempt, clear);
      await patchTab(tabId, (tab) => ({
        ...(tab.attempt?.at === attempt.at && { attempt: undefined }),
        ...(clear && { sso: undefined, identity: undefined }),
      }));
      if (clear) return;
    }
    const page = parseSite(url);
    if (sso && page && !failed && fresh(sso.at, 600_000) && matchLevel(sso.url, page) >= 2) {
      const picked = await session.get<{ username: string; at: number }>(`idp:${sso.via}`);
      const username = picked && (sso.via === "github" || picked.at > sso.at) ? picked.username : undefined;
      const item = await commit(tabId, { type: "signin", url: sso.url, via: sso.via, username, at: sso.at }, { by: sso.by });
      await note({ ...whose(sso.by, sso.hand), did: "provider", what: sso.via, url: sso.url, item, user: username, at: sso.at });
      await patchTab(tabId, { sso: undefined });
    }
  });

// What somebody typed does not stay readable behind the lock. A login that is on its way when the
// lock comes (`all`) is sealed, and so is the password of a new account. One that is typed later
// has the time in which its site can answer.
async function dropAttempts(all: boolean) {
  const tabs = Object.keys(await chrome.storage.session.get(null)).filter((key) => key.startsWith("tab:"));
  for (const id of tabs.map((key) => Number(key.slice(4))))
    await inTurn(async () => {
      const { attempt } = await tabNow(id);
      const going = fresh(attempt?.at, ANSWER);
      if (!attempt || (going && !all) || (await engine.isOpen())) return;
      try {
        await finish(id, attempt, false, going || undefined);
      } finally {
        await patchTab(id, (tab) => (tab.attempt?.at === attempt.at ? { attempt: undefined } : {}));
      }
    }).catch((error) => console.warn("CTRL could not keep a login:", error));
}

// A page can make its address as long as it likes, and CTRL keeps it for a while.
function short(url: string): string {
  if (url.length <= 4_000 || !URL.canParse(url)) return url;
  const { origin, pathname } = new URL(url);
  return pathname.length <= 1_000 ? origin + pathname : `${origin}/`;
}

async function page(message: PageMessage, from: chrome.runtime.MessageSender): Promise<unknown> {
  const sender = { ...from, url: short(from.url ?? "") };
  const { url } = sender;
  const tabId = sender.tab?.id;
  if (tabId !== undefined && message.type === "left") {
    const tab = tabOf(tabId);
    return void (tab.was = goes(tab, sender.documentId ?? "", { last: message.last, hit: message.hit, missed: 0 }));
  }
  // A sandboxed frame shows somebody else's content under the site's address.
  if (tabId === undefined || !parseSite(url) || sender.origin === "null") return undefined;
  // Nothing real is this long. A page must not fill up the storage CTRL needs.
  if (JSON.stringify(message).length > 50_000) return undefined;
  const frame = sender.frameId ?? 0;
  const top = frame === 0;
  // What the page script says about its form, and nothing else: the worker adds the tab, the
  // page and the address itself.
  if ("step" in message && message.step) {
    const { need, change, to, out = [], inside, came, around } = message.step;
    message = { ...message, step: { need, change, to: elsewhere(url, to), out: [...new Set(out.flatMap((one) => elsewhere(url, one) ?? []))], inside, came, around } };
  }

  switch (message.type) {
    case "hello": {
      const tab = await tabNow(tabId);
      const reply: HelloReply = {};
      // The frame that sent the password watches for the result, or the whole
      // page when it was replaced.
      if (tab.attempt && (tab.attempt.frame === sender.frameId || (top && message.first))) reply.pending = tab.attempt.kind;
      else if (top && tab.sso) reply.pending = "sso";
      if (top && tab.toast && tab.toast.until > Date.now() + 1000) reply.toast = tab.toast;
      if (top && message.first) {
        void learnIcon(url).catch(() => undefined); // only a picture
        void noteWork(tabId, url).catch(() => undefined);
      }
      const state = (message.login || message.shut) && (await engineState()).state;
      const matches = state === "open" ? await engine.match(url) : [];
      const aside = isAside(tab, url);
      if (state && !aside) reply.list = comes(state, matches);
      if (state === "open") {
        const picked = picks(tab, url);
        const waits = picked && !picked.told && matches.some((m) => m.id === picked.id);
        reply.wake = message.shut && (waits || bridge.signIns.has(tabId));
        if (top)
          await chrome.action.setBadgeText({ tabId, text: matches.length ? String(matches.length) : "" });
        const step = message.step && { url, page: sender.documentId, ...message.step };
        if (step) reply.next = bridge.signIns.next(tabId, step) ?? (await asks.next({ who: `tab:${tabId}`, ...step }));
        if (reply.next || bridge.signIns.has(tabId)) return reply; // it goes on by itself
        if (waits && message.login) {
          reply.fillItem = picked.id;
          await patchTab(tabId, { picked: { ...picked, told: true } });
        } else if (top && message.step && !message.step.out?.length && matches.length === 1 && matches[0]!.hasSecret && !matches[0]!.noAgents && !tab.attempt && !aside && (await engine.settings()).fillOnLoad) {
          // Nobody chose this, so doubt is enough to leave it. A program may have opened
          // the tab, and Claude, which works in tab groups, shows no sign yet.
          if (await seenIn(sender.tab?.openerTabId)) return reply;
          if ((sender.tab?.groupId ?? -1) > -1) await new Promise((done) => setTimeout(done, 1500));
          const item = await engine.item(matches[0]!.id);
          const here = parseSite(url)!;
          // Without HTTPS somebody on the way can answer as this page, and send a tab there too.
          if (here.secure && itemMatch(item, here) === 3 && !(await driverOf(tabId))) reply.creds = await engine.fill(item.id, url, message.step.need, { by: "ctrl" });
        }
      }
      return reply;
    }
    case "driver":
      if (!top) return;
      // Input in a hidden page comes from a program. Which one, the other tabs may tell.
      await arrives(async () => noteDriver(tabId, message.by === "unknown" ? ((await lastDriver(tabId)) ?? "unknown") : message.by, message.busy));
      return message.busy ? noteWork(tabId, url) : undefined;
    case "verdict":
      return settle(tabId, url, frame, message.failed);
    case "stood":
      if (message.after) await new Promise((done) => setTimeout(done, Math.max(message.after!, Math.min(300, 10 * tabOf(tabId).took))));
      return stood(tabId, sender.documentId, { ...message, site: parseSite(url)?.site });
    case "away": {
      await new Promise((done) => setTimeout(done, 150)); // until the other window has the focus
      const { focused, tabs = [] } = await chrome.windows.getLastFocused({ populate: true, ...WINDOWS });
      if (!focused) return true;
      // With the same page in front, that was a message of the browser, or the page stood still until they came back.
      const own = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.POPUP, chrome.runtime.ContextType.TAB] });
      return own.some((one) => one.tabId < 0 || tabs.some((tab) => tab.active && tab.id === one.tabId));
    }
    case "match": {
      if (isAside(await readTab(tabId), url)) return { state: "new", items: [] } satisfies MatchReply;
      if (message.way) void stood(tabId, sender.documentId, { way: message.way, since: message.since ?? 0 });
      const { state } = await engineState();
      const all = state === "open" ? await engine.match(url, message.hand) : [];
      const list = comes(state, all);
      if (!all.length || !(message.hidden || (await driverOf(tabId)))) {
        // One jump of the mouse can open the list. What is closed to AIs shows once a hand was seen.
        const items = message.hand ? all : all.filter((i) => !i.noAgents);
        // All of them, or else the one that everybody knows here hides the other.
        const { out = [] } = message.step;
        const to = out.length > 3 ? `${out.slice(0, 3).join(", ")} and ${out.length - 3} more` : out.join(", ");
        return { state, items, list, more: items.length < all.length, to } satisfies MatchReply;
      }
      const can = (need: Need) => offered(all, need).length > 0;
      return { state, items: [], list, agent: { name: can("name"), password: can("password"), code: can("code") } } satisfies MatchReply;
    }
    case "fill":
      return fill(tabId, sender, message);
    case "ask":
      return (await engine.isOpen()) ? askFirst(tabId, sender, (await driverOf(tabId)) ?? "unknown", message.step) : undefined;
    case "aside":
      return patchTab(tabId, { aside: { site: siteName(url), at: Date.now() } });
    case "list": {
      const { state } = await engineState();
      return isAside(await readTab(tabId), url) ? undefined : comes(state, state === "open" ? await engine.match(url) : []);
    }
    case "generate": {
      if (!(await engine.isOpen())) return openPopup();
      const by = (await driverOf(tabId)) ?? (message.hand ? undefined : "unknown");
      // Without a limit, a program could push out the passwords that somebody still needs.
      if (by && !(await few(`made:${tabId}`, 3, 10 * MINUTE))) return undefined;
      return engine.make(url, message.username, whose(by, message.hand));
    }
    case "identity":
      return patchTab(tabId, { identity: { username: message.username.slice(0, 300), url, at: Date.now() } });
    case "attempt": {
      const { kind, secret, from, keys, fresh: isNew, renews, old } = message;
      let last: Attempt | undefined;
      await arrives(async () => {
        // Without a sign and without a hand, it is a program that shows neither.
        const by = (await lastDriver(tabId)) ?? (keys < 0 ? "unknown" : undefined);
        const hand = keys > 0 || (keys === 0 && !(await lastDriver(tabId, busyIn)));
        await patchTab(tabId, ({ attempt, identity }) => {
          // A script must not push out a login somebody typed: not from another frame,
          // and not by changing the field while it is sent, as some sites do.
          if (attempt && attempt.from !== "other" && from === "other" && fresh(attempt.at, attempt.frame === frame ? 3_000 : ANSWER)) return {};
          // The name from the step before, if that was this site or its company.
          const before = identity && fresh(identity.at, 600_000) && matchLevel(identity.url, parseSite(url)!) ? identity.username : "";
          const username = message.username.slice(0, 300) || before;
          last = attempt;
          return { attempt: { url, username, secret, kind, fresh: isNew, renews, old, from, by, hand, frame, at: Date.now() } };
        });
      });
      if (from !== "other") void forgetAsked(tabId, url, secret, isNew).catch(() => undefined);
      if (!(await engine.isOpen())) await chrome.alarms.create(`${TYPED}${tabId}`, { when: Date.now() + ANSWER });
      // Nobody will hear how that one ended. Another site must not hide it.
      if (last) void inTurn(() => finish(tabId, last!, false, last!.kind === "signup" && siteName(last!.url) !== siteName(url))).catch(() => undefined);
      // A login inside a frame succeeds by making the frame disappear.
      if (!top)
        setTimeout(() => {
          void chrome.tabs.sendMessage(tabId, { type: "alive" }, { frameId: frame }).catch(() => settle(tabId, url, frame, false));
        }, 5000);
      return;
    }
    case "sso":
      return arrives(async () => patchTab(tabId, { sso: { via: message.via, url, at: Date.now(), by: (await lastDriver(tabId)) ?? (message.hand ? undefined : "unknown"), hand: message.hand } }));
    case "idp":
      return session.set({ [`idp:${message.via}`]: { username: message.username.slice(0, 300), at: Date.now() } });
    case "seen": {
      // A page can say anything. What stays is a name, for this site, and nothing of a private window.
      if (!top) return;
      const quiet = sender.tab?.incognito || (await engine.settings()).capture === "off";
      const { secure, local } = parseSite(url)!;
      const username = quiet || !secure || local ? "" : accountName(message.username);
      await asks.signedIn(`tab:${tabId}`);
      await noteWork(tabId, url, username);
      if (quiet) return;
      const event = { type: "seen", url, username: username || undefined, at: Date.now() } as const;
      if (await engine.isOpen()) return engine.seen(event);
      // Sealed captures cannot be compared, so each site is noted once a session, and once
      // more when it says who is signed in.
      const noted = (await session.get<string[]>("noted")) ?? [];
      const site = siteName(url) + (username && " by name");
      if (noted.includes(site)) return;
      await session.set({ noted: [...noted, site] });
      return engine.seal(event);
    }
    case "place":
      // The address and the title come from the browser. While CTRL is locked, nobody notes them.
      if (!top || sender.tab?.incognito || (await engine.settings()).capture === "off" || !(await engine.isOpen())) return;
      return engine.notePlace({ url, title: (sender.tab?.title ?? "").slice(0, 300), username: accountName(message.username), mine: message.mine === true });
    case "key": {
      const { secret, username, issuer, expires } = message;
      const event = { type: "key", url, secret, username, issuer, expires, at: Date.now() } as const;
      return commit(tabId, event, { real: isMakers(event) });
    }
    case "act":
      return act(tabId, message, message.hand && !(await driverOf(tabId)));
    case "unlock":
      return openPopup();
  }
}

const engineState = async () => {
  const has = Boolean((await chrome.storage.local.get("vault")).vault);
  return { state: !has ? "new" : (await engine.isOpen()) ? "open" : "locked" } as const;
};

async function openPopup(): Promise<undefined> {
  try {
    await chrome.action.openPopup();
  } catch {
    await openWindow("popup.html?window", 400, 620);
  }
}

// --- Screens -----------------------------------------------------------------------------

declare const __BUILD__: string;
// What waits for an answer.
const questions = async (): Promise<Question[]> =>
  [...(await asks.open()).map(asQuestion), ...(await allPending()).flatMap(({ waits }) => waits ?? [])].sort((a, b) => a.at - b.at);
// Many sites lead from this address to the page for a new password. The others have nothing there.
const CHANGE = "/.well-known/change-password";
// Whether somebody has to lead the tab away from there, because the site itself does not. Nobody
// does it for a tab that is gone or that the person took elsewhere.
async function leaves(tabId: number, path: string): Promise<boolean> {
  for (let i = 0, stood = 0; i < 60; i++) {
    await new Promise((done) => setTimeout(done, 250));
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!tab) return false;
    const there = new URL(tab.pendingUrl ?? tab.url ?? "about:blank").pathname === path;
    if (!there && tab.status === "complete") return false;
    stood = there && tab.status === "complete" ? stood + 1 : 0;
    if (stood > 5) return true; // a page can also lead on with a script
  }
  return false;
}

const SCREEN = {
  build: async () => __BUILD__,
  async fillTab(id: string) {
    const tab = await activeTab();
    if (tab?.id === undefined) return;
    if ((await engine.item(id)).noAgents && (await driverOf(tab.id))) throw new Error("An AI works in that tab, and this entry is closed to AIs. Open the site in another tab.");
    await patchTab(tab.id, { picked: { id, at: Date.now(), secure: isSecure(tab.url), told: true }, aside: undefined });
    await tell(tab.id, { type: "fill-item", id });
  },
  // `renew`: the next key that its issuer shows belongs in this entry.
  async openAndFill(id: string, renew = false) {
    const item = await engine.item(id);
    const url = renew && (await engine.isForSync(id)) ? NEW_TOKEN : safer(item.urls ?? [])(item.url) ?? issuerById(item.issuer)?.manage;
    if (!url) return;
    if (renew && item.kind === "key") await session.set({ renewing: { id, at: Date.now() } });
    const tab = await chrome.tabs.create({ url });
    if (tab.id !== undefined && item.kind === "login") await patchTab(tab.id, { picked: { id, at: Date.now(), secure: isSecure(url) } });
    await engine.used(id);
  },
  // To the page where the site lets people change their password. CTRL fills in the old one there,
  // offers a strong new one and keeps that when the site has taken it.
  async openToChange(id: string) {
    const item = await engine.item(id);
    const url = safer(item.urls ?? [])(item.url);
    if (!url) return;
    const tab = await chrome.tabs.create({ url: new URL(CHANGE, url).href });
    if (tab.id === undefined) return;
    await patchTab(tab.id, { picked: { id, at: Date.now(), secure: isSecure(url) } });
    await engine.used(id);
    if (!(await leaves(tab.id, CHANGE))) return;
    await chrome.tabs.update(tab.id, { url });
    await show(tab.id, { token: crypto.randomUUID(), tone: "note", title: "Find the password settings here", detail: "This site does not say where they are. CTRL fills in the old one there and offers a new one.", actions: [], until: Date.now() + 30_000 });
  },
  async copied(value: string) {
    const { clearClipboard } = await engine.settings();
    if (!clearClipboard) return;
    await session.set({ clip: await hex("SHA-256", value) });
    await chrome.alarms.create("clipboard", { delayInMinutes: Math.max(0.5, clearClipboard / 60) });
  },
  questions,
  showQuestions: () => asks.show(),
  leaveQuestions: () => asks.leave(async () => !(await questions()).length),
  answer: (...args: Parameters<Asks["answer"]>) => asks.answer(...args),
  // Any other word than one of the actions means no.
  async decide(token: string, action: "no" | Toast["actions"][number]["id"]) {
    const pending = await session.get<Pending>(`pending:${token}`);
    if (!pending?.waits) throw new Error("This question is over.");
    await act(pending.tabId, { token, action: action as "save" }, true);
    tellScreens();
  },
  bridge: () => bridge.view(),
  tryBridge: () => bridge.follow(true),
  apps: () => bridge.apps(),
  setApp: (app: string, on: boolean) => (isApp(app) ? bridge.apps({ app, on: on === true }) : Promise.reject(new Error("CTRL does not know that AI."))),
  endPermission: (id: string) => asks.end(id),
  // Every permission ends, every question goes away, and none can ask until the person
  // turns that on again.
  async stopPrograms() {
    await engine.setSettings({ bridge: 0 });
    await bridge.follow();
    await asks.clear();
    await note({ by: "you", did: "stopped" });
  },
};
export type ScreenApi = typeof SCREEN;

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !message) return;
  const own = sender.url?.startsWith(chrome.runtime.getURL("")) ?? false;
  let work: Promise<unknown>;
  if (message.to === "engine" || message.to === "worker") {
    if (!own) return; // pages never reach the vault's own methods
    const { method, args } = message as { method: string; args: unknown[] };
    const target = message.to === "engine" ? engine : SCREEN;
    const allowed = message.to === "engine" ? (API as readonly string[]).includes(method) : Object.hasOwn(SCREEN, method);
    if (!allowed) return;
    work = (target as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method]!(...args);
  } else if (typeof message.type === "string" && sender.tab) work = page(message as PageMessage, sender);
  else return;
  work.then(
    (value) => reply(own ? { ok: true, value } : value),
    (error: Error) => reply(own ? { ok: false, error: error.message } : undefined),
  );
  return true;
});

// --- Badge, reminders, locking ---------------------------------------------------------------

async function refresh() {
  const { due } = await engine.snapshot();
  await chrome.action.setBadgeBackgroundColor({ color: due ? "#d5412a" : "#3a4149" });
  await chrome.action.setBadgeTextColor({ color: "#ffffff" });
  await chrome.action.setBadgeText({ text: due ? String(due) : "" });
  const { lockAfter } = await engine.settings();
  chrome.idle.setDetectionInterval(Math.max(15, (lockAfter || 60) * 60));
}

const STAGES = [0, 1, 3, 7, 14, 30];
async function remind() {
  const local = await chrome.storage.local.get(["due", "wasting", "reminded"]);
  // Codes that nobody got are lost on their date. After it, nothing is left to do.
  const wasting = ((local.wasting as string[][] | undefined) ?? []).flatMap((dates) => nextLoss(dates) ?? []);
  const due = [...new Set([...((local.due as string[] | undefined) ?? []), ...wasting])];
  const before = (local.reminded as Record<string, number> | undefined) ?? {};
  const now: Record<string, number> = {};
  const fresh: string[] = [];
  for (const date of due) {
    const days = daysUntil(date);
    const stage = days < 0 ? -1 : STAGES.find((s) => days <= s);
    if (stage === undefined) continue;
    now[date] = stage;
    if (before[date] !== stage) fresh.push(date);
  }
  await chrome.storage.local.set({ reminded: now });
  if (!fresh.length || !(await engine.settings()).notify) return;
  // Names are encrypted, so a locked vault can only say how many.
  const { items } = await engine.snapshot();
  const names = items
    .filter((i) => i.expires && fresh.includes(i.expires) && !i.deletedAt)
    .sort((a, b) => a.days! - b.days!)
    .map(expiryText);
  const count = names.length || fresh.length;
  void showNotice("expiry", {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
    title: count === 1 ? "Something is about to expire" : `${count} things need a look`,
    message: names.slice(0, 5).join("\n") || "Unlock CTRL to see what expires soon.",
  });
}
// CTRL looked by itself and found something. What was saved a moment ago is told in the notice
// of that, so that one login does not bring two.
async function tellLeaked(items: ItemView[]) {
  const told = await Promise.all(items.map(tellThere));
  items = items.filter((_, i) => !told[i]);
  if (!items.length || !(await engine.settings()).notify) return;
  const what = (i: ItemView) => `${i.title}: ${i.issues.includes("breached") ? "it is on a list of leaked passwords" : "the site was hacked"}`;
  void showNotice(LEAKED, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
    title: items.length === 1 ? "Check one of your passwords" : `Check ${items.length} of your passwords`,
    message: items.some((i) => i.leak?.discreet) ? "Open CTRL to see where." : items.slice(0, 5).map(what).join("\n"),
  });
}
async function tellThere({ id, issues }: ItemView): Promise<boolean> {
  if (!issues.includes("breached")) return false;
  const saved = (await allPending()).find(({ done, waits, until }) => done?.id === id && !waits && until > Date.now());
  const toast = saved && (await readTab(saved.tabId)).toast;
  if (!toast || `pending:${toast.token}` !== saved.key) return false;
  const { key, ...pending } = saved;
  const until = Date.now() + 30_000;
  await session.set({ [key]: { ...pending, until } satisfies Pending });
  await show(saved.tabId, { ...toast, detail: "This password is on a list of leaked ones", actions: [{ id: "renew", label: "Change it" }, ...toast.actions], until });
  return true;
}
const LEAKED = "leaked";
const PAGES: Record<string, string> = { [PROGRAMS]: "#/activity/programs", [LEAKED]: "#/health" };
chrome.notifications.onClicked.addListener((id) => void chrome.tabs.create({ url: chrome.runtime.getURL(`app.html${PAGES[id] ?? ""}`) }));
chrome.notifications.onButtonClicked.addListener((id, button) => {
  if (id !== PROGRAMS) return;
  chrome.notifications.clear(id);
  if (button) return void chrome.tabs.create({ url: chrome.runtime.getURL("app.html#/activity/programs") });
  void session.get<{ ids: string[] }>(PROGRAMS).then((told) => engine.itWasMe(...(told?.ids ?? []))).catch(() => undefined); // locked by now
});

async function tick() {
  await dropPending(false);
  await dropAttempts(false);
  await remind();
  await refresh();
  await engine.syncNow();
  await engine.checkStaleKeys();
  await engine.watchLeaks();
  await bridge.follow(true);
}

chrome.idle.onStateChanged.addListener((state) => {
  // Whoever locks the computer locks CTRL too, whatever they chose for a quiet time.
  if (state === "locked") return void engine.lock();
  void engine.settings().then(({ lockAfter }) => (lockAfter && state === "idle" ? engine.lock() : undefined));
});

// A browser can go on without a window, for another extension or to start faster the next time.
// Whoever closed the last one has closed it.
const WINDOWS: { windowTypes: `${chrome.windows.WindowType}`[] } = { windowTypes: ["normal", "popup", "app"] };
chrome.windows.onRemoved.addListener(() => {
  void chrome.windows.getAll(WINDOWS).then((left) => (left.length ? undefined : engine.lock()));
}, WINDOWS);

async function clearClipboard() {
  const expected = await session.get<string>("clip");
  if (!expected) return;
  await session.remove("clip");
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.CLIPBOARD],
    justification: "Clears a copied password from the clipboard.",
  });
  try {
    await chrome.runtime.sendMessage({ to: "clipboard", expected });
  } finally {
    await chrome.offscreen.closeDocument();
  }
}

// Settings gives back the right to manage other extensions when somebody leaves that page. While it asks for it or has it,
// it holds a lock. Where nobody holds that, the right goes from here: as soon as it comes, because the question of the
// browser stays when CTRL locks and even without its page, and whenever this worker starts, because a page can end without
// a word. After ten minutes it goes in any case.
const giveBack = () => chrome.permissions.remove({ permissions: [MANAGE] }).catch(() => undefined);
const unlessHeld = () => void navigator.locks.request(MANAGE, { ifAvailable: true }, (nobody) => nobody && giveBack());
unlessHeld();
chrome.permissions.onAdded.addListener(({ permissions }) => {
  if (!permissions?.includes(MANAGE)) return;
  void chrome.alarms.create(MANAGE, { delayInMinutes: 10 });
  unlessHeld();
});

const TYPED = "typed:"; // and the tab in which somebody typed a login behind the lock
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "tick") void tick();
  if (alarm.name === "clipboard") void clearClipboard();
  if (alarm.name === MANAGE) void giveBack();
  if (alarm.name === ASKED) void dropPending(false);
  if (alarm.name.startsWith(TYPED)) void dropAttempts(false);
});

chrome.commands.onCommand.addListener((command) => {
  // The page with the focus comes first. Only when it has no login form, a frame in it may show its list.
  if (command === "fill")
    void activeTab().then(async (tab) => {
      if (tab?.id === undefined) return;
      await comeBack(tab.id);
      if (!(await tell(tab.id, { type: "fill-now" }))) await tell(tab.id, { type: "fill-now", anywhere: true });
    });
  if (command === "lock") void engine.lock();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabs.delete(tabId);
  void inTurn(async () => {
    const { attempt } = await tabNow(tabId);
    const next = attempt && (await activeTab());
    if (attempt && next?.id !== undefined) {
      await finish(next.id, attempt, fresh(attempt.at, 8_000) && "unseen"); // login windows close themselves right after signing in
    }
    await session.remove(tabKey(tabId), `made:${tabId}`);
    await asks.forget(`tab:${tabId}`);
  });
});

// After new files were put into its folder, the browser still starts this old worker.
// It looks for its own stamp in the file, and makes way for the new one. The
// screens do the same when they open in between (fresh.ts).
async function makeWay() {
  const file = await fetch(chrome.runtime.getURL("background.js")).then((r) => r.text());
  if (file.includes(__BUILD__)) return;
  // A page of CTRL that the browser brings back when it starts would lose the extension on its
  // way. With a little time it is there first, starts the extension anew itself and comes back.
  await new Promise((done) => setTimeout(done, 3000));
  chrome.runtime.reload();
}

// A page of CTRL that was opening in the very moment of such a change has lost the extension and
// would stay empty. It opens once more. One that is only on its way is awake at the second look.
async function asleep() {
  const tabs = await chrome.tabs.query({ url: chrome.runtime.getURL("*"), discarded: false });
  const awake = new Set((await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] })).map((page) => page.tabId));
  return tabs.flatMap(({ id }) => (id === undefined || awake.has(id) ? [] : [id]));
}
async function wakePages() {
  const before = await asleep();
  if (!before.length) return;
  await new Promise((done) => setTimeout(done, 700));
  for (const id of await asleep()) if (before.includes(id)) void chrome.tabs.reload(id).catch(() => undefined);
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  void makeWay().catch(() => undefined);
  setTimeout(() => void wakePages().catch(() => undefined), 300);
  void chrome.alarms.create("tick", { delayInMinutes: 1, periodInMinutes: 30 });
  if (reason === "install")
    void engineState().then(({ state }) => {
      if (state === "new") void chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
    });
  // Tabs that were open before the install get the page script right away.
  void chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }).then((tabs) => {
    for (const tab of tabs)
      if (tab.id !== undefined && !tab.discarded)
        void chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["hand.js", "content.js"] }).catch(() => undefined); // the web store and similar pages refuse
  });
});
// The screens started the extension anew, because it was still running old files.
void chrome.storage.local.get("reopen").then(async ({ reopen }) => {
  if (typeof reopen !== "string") return;
  await chrome.storage.local.remove("reopen");
  if (reopen.startsWith(chrome.runtime.getURL("app.html"))) await chrome.tabs.create({ url: reopen });
  else await openPopup();
});
chrome.runtime.onStartup.addListener(() => {
  void makeWay().catch(() => undefined);
  void chrome.alarms.create("tick", { delayInMinutes: 1, periodInMinutes: 30 });
  void refresh();
});

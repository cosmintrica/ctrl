// What an AI or another program may take from the vault: what a person allowed, for
// how long, and what is left of it. Nothing here needs a browser, so tests cover
// all of it.
import type { Wanted } from "./commands";
import type { Offered } from "./links";
import { matchLevel, pageName, parseSite } from "./sites";
import { CLIENTS, TERMINAL } from "./wire";

export const MINUTE = 60_000;

// How CTRL knows that a program works in a tab. "unknown": it shows no sign, but
// no hand was seen on the mouse or on the keys either.
export type Driver = "claude" | "automated" | "unknown";

// What one step of a sign-in asks for. It gets that part and no other.
export type Need = "name" | "password" | "code";

// `who` is the program, not the entry: "tab:12" is whatever works in that tab.
export interface Wish {
  who: string;
  item: string;
  url: string; // of the page, as the browser says it
  need: Need;
  change?: boolean; // for a form that changes the password: signing in does not cover that
  to?: string; // the other place to which the form sends it. The yes has to be about that too
  page?: string; // which page that is, also among others with the same address
  came?: string; // the page that led to it
  inside?: boolean; // somebody is signed in there already
}
export interface Grant extends Pick<Wish, "who" | "item" | "url" | "change" | "to"> {
  until: number; // 0: until CTRL locks
  left?: Need[]; // for one sign-in: what it may still take
  code?: { page?: string; after?: string }; // where that may be a code: in this page, or in the one right after it
}

export type Yes = "once" | "hour" | "unlocked";
export type Choice = Yes | "no" | "never";
export const saysYes = (choice: Choice): choice is Yes => choice === "once" || choice === "hour" || choice === "unlocked";
// What the person answered, and about which entry or for whom, where that is a choice.
export interface Reply {
  choice: Choice;
  item?: string; // for a new key: the entry whose key it replaces. None: it gets one of its own
  everyone?: boolean;
  picks?: string[]; // for a command: one entry for each that it wants. For projects: one for each thing they use
  number?: number; // that a terminal shows
}

// A code confirms one thing, and so does an old password. Only signing in can go on.
export const canLast = ({ need, change }: Pick<Wish, "need" | "change">) => need !== "code" && !change;

// A yes covers what the question was about. A longer one also holds one sign-in, because
// only that one goes on by itself from the name to the password and the code.
const STEPS: Need[] = ["name", "password", "code"];
export function grantsFor(choice: Yes, { who, item, url, need, change = false, to, page }: Wish, now = Date.now()): Grant[] {
  const all = { who, item, url, change, ...(to && { to }) };
  const once: Grant = { ...all, until: now + 5 * MINUTE, left: need === "code" ? ["code"] : change ? ["password"] : STEPS, ...(need === "code" && { code: { page } }) };
  return choice === "once" || !canLast({ need, change }) ? [once] : [once, { ...all, until: choice === "hour" ? now + 60 * MINUTE : 0 }];
}

export const lasts = ({ until }: { until: number }, now = Date.now()) => !until || until > now;

// A site can ask for a code again, to confirm what an AI is about to change there. So a
// yes to a sign-in is good for the code only right after the password: in the same page, or
// in the one that it led to, and not where somebody is signed in.
function isPlace({ page, after }: NonNullable<Grant["code"]>, wish: Wish): boolean {
  const here = Boolean(page && page === wish.page);
  return after ? !wish.inside && (here || after === pageName(wish.came)) : here;
}
function covers(grant: Grant, wish: Wish, now: number): boolean {
  const page = parseSite(wish.url);
  return (
    grant.who === wish.who &&
    grant.item === wish.item &&
    lasts(grant, now) &&
    (grant.left ?? ["name", "password"]).includes(wish.need) &&
    (wish.need !== "code" || Boolean(grant.code && isPlace(grant.code, wish))) &&
    Boolean(grant.change) === Boolean(wish.change) &&
    (!wish.to || wish.to === grant.to) &&
    // An entry can belong to several sites. The yes was about one of them.
    Boolean(page && matchLevel(grant.url, page))
  );
}
export const isAllowed = (grants: Grant[], wish: Wish, now = Date.now()) => grants.some((grant) => covers(grant, wish, now));

// Takes what the wish needs, and returns what is left. Null: nobody allowed it.
export function spend(grants: Grant[], wish: Wish, now = Date.now()): Grant[] | null {
  const grant = grants.find((g) => covers(g, wish, now));
  if (!grant) return null;
  // The name comes before the password, and the password before the code. The next step
  // of a sign-in comes soon. What a site asks later is about something else.
  const all = grant.left ?? STEPS;
  const left = all.slice(all.indexOf(wish.need) + 1);
  const until = Math.min(grant.until || Infinity, now + (left[0] === "code" ? MINUTE / 2 : 2 * MINUTE));
  const next: Grant = { ...grant, left, until, code: { page: wish.page, after: pageName(wish.url) } };
  // Of one that lasts, only one sign-in at a time is on its way.
  const others = grants.filter((g) => !g.left || (g !== grant && (grant.left || g.who !== grant.who || g.item !== grant.item)));
  return left.length ? [...others, next] : others;
}
// Once a page shows that somebody is signed in, nothing is left of that yes.
export const afterSignIn = (grants: Grant[], who: string) => grants.filter((grant) => grant.who !== who || !grant.left || grant.left.includes("password"));

// The entry whose allowed sign-in has come to this step.
export const nextStep = (grants: Grant[], step: Omit<Wish, "item">, now = Date.now()) =>
  grants.find((grant) => grant.left && covers(grant, { ...step, item: grant.item }, now))?.item;

// Two refusals in ten minutes are enough: then the same program is not heard for ten more.
export function isTired(refused: number[] = [], now = Date.now(), enough = 2): boolean {
  const last = refused.slice(-enough);
  const [from = 0, to = 0] = [last[0], last.at(-1)];
  return last.length === enough && to - from < 10 * MINUTE && now - to < 10 * MINUTE;
}

// --- Programs on this computer, outside the browser -------------------------------

// What a program says about itself. Nobody can check it, so it decides nothing.
export interface Program {
  name: string;
  folder: string;
}
// Such a name stands at the start of a row of the log, next to "You". So one that CTRL does
// not know is told as a name, whatever it says, and so is a folder that is more than one word.
const USUAL = new Set([...Object.values(CLIENTS), TERMINAL]);
const quote = (text: string) => `"${text.replace(/["\u201c-\u201f\u00ab\u00bb]/g, "'")}"`;
export function nameProgram({ name, folder }: Program): string {
  const said = USUAL.has(name) ? name : name ? `A program called ${quote(name)}` : "A program without a name";
  return folder ? `${said} in ${/^[\p{L}\p{M}\p{N}_-]+$/u.test(folder) ? folder : quote(folder)}` : said;
}

// Which entries there are, or also what is wrong with their passwords.
export type Look = "names" | "problems";
export type Lasting = Look | "run"; // or start a command that gets keys
export type May = Lasting | "save" | "show" | "link"; // or bring a new key, see a secret itself, or add to projects: each time a new question

// `call` is the whole question, such as the words it looks for: a yes for once is good
// for that question and no other. To start a command, a longer yes is as well.
export interface Request {
  who: string;
  may: May;
  call: string;
}
// How it asked, and how long it waits. A program stops waiting before a person has to
// answer, and comes back later: `again` tells that it is the same question.
export interface Asking {
  again: string;
  wait: number;
  stopped?: AbortSignal; // the call was called off
}
export const EVERYONE = "everyone";
export interface Permit {
  id: string;
  who: string; // one program, or EVERYONE
  may: May;
  call?: string; // good for this question only
  once?: true;
  until: number; // 0: until CTRL locks
  command?: string; // how it reads
  items?: string[]; // the entries that the person chose
}

export const permitFor = ({ who, may, call }: Request, choice: Yes, everyone = false, now = Date.now()): Permit => ({
  id: crypto.randomUUID(),
  who: everyone && may === "names" && choice !== "once" ? EVERYONE : who,
  may,
  ...((choice === "once" || may === "run") && { call }),
  ...(choice === "once" && { once: true }),
  until: { once: now + 5 * MINUTE, hour: now + 60 * MINUTE, unlocked: 0 }[choice],
});

// Longer ones first, so that a yes for once is not used up without need.
export const findPermit = (permits: Permit[], { who, may, call }: Request, now = Date.now()): Permit | undefined =>
  permits
    .filter((permit) => (permit.who === who || permit.who === EVERYONE) && permit.may === may && (permit.call === undefined || permit.call === call) && lasts(permit, now))
    .sort((a, b) => Number(a.once ?? false) - Number(b.once ?? false))[0];

// Whether a program may, or why not. "later": nobody has answered yet. "late": nobody did
// while the question stood.
export type Heard = "yes" | "no" | "later" | "late" | "quiet" | "busy" | "gone";

// A sign-in that a program asked for goes on in a tab of CTRL's own. This is what that
// tab shows. `left` is what CTRL has not filled in so far.
export interface Sight {
  open: boolean; // there is a page, and not only the browser's own about an error
  loading: boolean;
  need?: Need; // of the login form in it, if there is one
  elsewhere: boolean; // that form sends the login to another site
  refused: boolean; // the site did not take the login
  signedIn: boolean; // the page says that somebody is signed in
  left: Need[];
  hasCode: boolean; // CTRL has the codes of this account
}
export type Outcome = "signed in" | "already signed in" | "needs a code" | "still on the login page" | "no login form" | "form of another site" | "page did not open";
// How it ended, as soon as that is clear. `calm`: for how many ms nothing has changed.
export function outcomeOf({ open, loading, need, elsewhere, refused, signedIn, left, hasCode }: Sight, calm: number): Outcome | undefined {
  const sent = !left.includes("password");
  if (!open) return calm > 15_000 ? "page did not open" : undefined;
  if (need && elsewhere) return calm > 1_000 ? "form of another site" : undefined;
  if (need === "code") return calm > (hasCode ? 8_000 : 1_000) ? "needs a code" : undefined;
  if (need) return (sent && refused) || calm > 12_000 ? "still on the login page" : undefined;
  if (loading && calm < 15_000) return undefined;
  if (sent) return calm > (hasCode && left.includes("code") ? 4_000 : signedIn ? 500 : 2_000) ? "signed in" : undefined;
  if (left.includes("name")) return signedIn && calm > 2_000 ? "already signed in" : calm > 6_000 ? "no login form" : undefined;
  return calm > 10_000 ? "still on the login page" : undefined;
}

// How the bridge to them stands. "missing": the program for it is not on this computer.
export type BridgeState = "off" | "starting" | "on" | "missing" | "broken" | "old" | "moved";
export interface BridgeView {
  state: BridgeState;
  moved?: string; // the browser that has it now
  setup?: { node: string; file: string }; // where an AI finds the program
  behind?: boolean; // it is from before CTRL's last update
  programs: (Program & { id: string; since: number; runs: string[] })[]; // `runs`: the commands that have a key now
  permissions: Permission[];
}
// One that lasts, with what a person needs to know to end it.
export interface Permission {
  id: string;
  until: number;
  program?: string; // the id of a program that is connected. None: every program, or whatever works in one tab
  may?: Lasting; // none: to sign in
  item?: string;
  host?: string;
  command?: string;
}

export interface LoginPage {
  host: string;
  name: string; // all of its address
  found: boolean; // not in the entry: the page is open in some tab, and a program can have opened it
}
// What CTRL's own window asks. Everything in it comes from the browser or the
// vault, and nothing from the page.
export interface SignInQuestion {
  kind: "sign-in";
  id: string;
  by: Driver | "program";
  from?: Program; // it came over the bridge, so CTRL signs in for it in a tab of its own
  pages?: LoginPage[]; // and there it opens this page, for each of the entries
  host: string;
  around?: string; // the site whose page holds this one as a frame
  to?: string; // the other place to which the form sends what is in it
  inside?: boolean; // the page shows that somebody is signed in already
  need: Need;
  change: boolean; // the form is there to change the password
  items: string[]; // entries that fit, best first
  at: number;
}
export interface KeepQuestion {
  kind: "keep";
  id: string;
  by: Driver;
  host: string;
  title: string;
  detail: string;
  actions: { id: string; label: string }[];
  saved: boolean; // it is in the vault already, and only its place is the question
  at: number;
}
export interface LookQuestion {
  kind: "look";
  id: string;
  from: Program;
  may: Look;
  tool: "find" | "attention" | "activity" | "projects";
  words?: string; // what it looks for
  at: number;
}
// It wants to start something with keys. For each entry that it named there are those that
// fit, best first. A terminal gets the keys themselves, so that is only for a person, who
// can read a number in it.
export interface RunQuestion {
  kind: "run";
  id: string;
  from: Program;
  terminal: boolean;
  command: string[];
  file?: string; // where the program is on this computer
  folder: string;
  wanted: (Wanted & { items: string[] })[];
  at: number;
}
// It brings a key for the vault. The key itself is in no question, only how it ends.
export interface SaveQuestion {
  kind: "save";
  id: string;
  from: Program;
  title: string; // what the program calls it
  issuer?: string; // by its shape
  asks: string[]; // CTRL asks the issuer about it when it goes into these entries. "": into a new one
  tail?: string;
  user?: string; // the ID that belongs to it
  expires?: string; // as the program says
  place?: Place; // where CTRL found it. None: the program sent the key itself, so it has seen it
  items: string[]; // entries whose key it could replace, best first
  replace: boolean; // the program says that it does
  twin?: { item: string; until?: number }; // this entry has the same key, or had it until then
  at: number;
}
export interface Place {
  file: string;
  variable: string;
}
// It wants to see a password or a key itself. Only while that is turned on in Settings.
export interface ShowQuestion {
  kind: "show";
  id: string;
  from: Program;
  which: string; // what it asks for
  items: string[]; // entries that fit, best first
  at: number;
}
// It says what projects run on. That gives nobody a right to anything.
export interface LinkQuestion {
  kind: "link";
  id: string;
  from: Program;
  projects: Offered[];
  at: number;
}
export type Question = SignInQuestion | KeepQuestion | LookQuestion | RunQuestion | SaveQuestion | ShowQuestion | LinkQuestion;

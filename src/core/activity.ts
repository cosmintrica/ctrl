// What was used, when and by whom. No row holds a secret on purpose. It names an entry by
// its id, and whoever shows it looks up the title. The log stays on this device, so
// every device knows what happened on it and nothing more.
import { MINUTE, type Driver } from "./agents";
import { dateKey, DAY } from "./dates";
import { findKey, looksRandom } from "./issuers";
import { parseSite } from "./sites";
import { forPage, isNever, SIGN_INS, type SignIn, type Vault } from "./vault";

// "ctrl": by itself, because the person turned that on. "program": it asked CTRL itself
// and says its own name, which proves nothing.
export type By = "you" | "ctrl" | Driver | "program";

export type Did =
  | "filled" // by CTRL
  | "typed" // key by key, or pasted
  | "browser" // the password that the browser itself keeps
  | "other" // a page script or another password manager put it in
  | "provider" // signed in with Google and the like
  | "worked" // a program on a site where the person has an account
  | "copied"
  | "shown"
  | "made"
  | "saved"
  | "changed"
  | "exported"
  | "ran" // a command that got a key, without the program seeing it
  | "took" // it got the secret itself: a terminal for a command that it starts, or an AI that the person let see it
  | "allowed" // what the person answered about a program
  | "refused"
  | "stopped" // the person ended every permission at once
  | "cleared";

export type What = keyof typeof WHAT | SignIn;
const WHAT = {
  name: "the username",
  password: "the password",
  new: "a new password",
  code: "the two-factor code",
  totp: "the two-factor setup key",
  key: "the key",
  old: "an old one from the history",
  notes: "the notes",
  master: "the master password",
  csv: "every password as plain text",
  backup: "an encrypted backup",
  setup: "a setup code for another device",
  recovery: "a new recovery code",
  spare: "a second key on a phone",
  vault: "a new key for the whole vault",
  device: "Windows Hello, Touch ID or Face ID",
  names: "the names of your accounts",
  problems: "which passwords are weak or leaked",
  added: "a new key",
  itself: "a password or key itself",
  links: "what a project runs on",
} as const;

export interface Use {
  id: string;
  at: number; // the last time
  from?: number; // the first time, when it happened more than once
  times?: number;
  by: By;
  name?: string; // what a program calls itself
  did: Did;
  what?: What;
  lasts?: "hour" | "unlocked"; // what was allowed
  command?: string; // that it was about
  seen?: true; // the AI that brought this key has seen it
  item?: string;
  host?: string;
  user?: string; // the account, when no entry has it
  failed?: true; // the site refused it, or the command did not start
  beside?: Driver; // the person did it where this one worked
  mine?: true; // the person says that it was not a program
}

// As it is reported: where it happened, but not yet which entry that is.
export type Happening = Omit<Use, "id" | "at" | "from" | "times" | "host" | "mine"> & {
  at?: number;
  url?: string;
  signedIn?: boolean; // the page showed that somebody is signed in
};

const ON_A_PAGE = new Set<Did>(["typed", "browser", "other", "provider"]);
const same = (a?: string, b?: string) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

// People type a password into the field for the name by mistake. So only what looks like a
// name gets into a row, and no key.
const isName = (user: string) => /^[\p{L}\p{M}\p{N} ._@+\\-]{1,100}$/u.test(user) && !findKey(user) && !(looksRandom(user) && !user.includes("@"));

// Finds the entry that an event is about. Null when it is not worth a row: where a
// program went is nobody's business unless the person has an account there. And a page can
// send a form by itself, as often as it likes.
export function place(vault: Vault, { url, signedIn, at = Date.now(), ...event }: Happening): Use | null {
  const { by, did, user } = event;
  const page = parseSite(url);
  if (by === "you" && ON_A_PAGE.has(did) && isNever(vault, url)) return null;
  const fit = event.item ? [] : forPage(vault, url);
  if (did === "worked" && !event.item && !fit.length && !signedIn) return null;
  if (did === "other" && by === "you" && !event.item && !fit.length) return null;
  // Another name is another account. Only what a page shows somewhere is less sure.
  const only = fit.length === 1 && (!user || did === "worked") ? fit[0] : undefined;
  const item = event.item ?? (fit.find((one) => user && same(one.username, user)) ?? only)?.id;
  // Where CTRL notes nothing, it does not note either whose account a page shows.
  const named = !item && user && isName(user) && !(did === "worked" && isNever(vault, url));
  const use: Use = { ...event, id: crypto.randomUUID(), at, item, host: page?.host, user: named ? user : undefined };
  return JSON.parse(JSON.stringify(use)) as Use; // without what is empty
}

// --- The list ---------------------------------------------------------------

const isYours = (by: By) => by === "you" || by === "ctrl";
export const byProgram = ({ by, mine }: Pick<Use, "by" | "mine">) => !isYours(by) && !mine;

const HOUR = 60 * MINUTE;
const LIKE = ["by", "name", "did", "what", "lasts", "command", "seen", "item", "host", "user", "failed", "beside", "mine"] as const;

// A command is noted before the key leaves for it, so that none can be missing. When Windows
// could not start it, that row was too much.
function without(uses: Use[], use: Use): Use[] {
  const wrong = uses.findLast((one) => LIKE.every((key) => (key === "failed" ? !one.failed : one[key] === use[key])));
  return uses.flatMap((one) => (one !== wrong ? one : (one.times ?? 1) > 1 ? { ...one, times: one.times! - 1 } : []));
}

// The same thing again within the hour is one row with a count. In whose account a program works is
// what the page says, and a page could say another name each time: the first one stays.
export function addUse(before: Use[], use: Use): Use[] {
  const uses = use.did === "ran" && use.failed ? without(before, use) : before;
  const last = uses.findLast((one) => LIKE.every((key) => one[key] === use[key] || (key === "user" && use.did === "worked")));
  if (!last || Math.abs(use.at - last.at) >= HOUR || dateKey(use.at) !== dateKey(last.at)) return [...uses, use];
  const [from, at] = [Math.min(last.from ?? last.at, use.at), Math.max(last.at, use.at)];
  const user = last.user ?? use.user;
  return [...uses.filter((one) => one !== last), { ...last, ...(user && { user }), from, at, times: (last.times ?? 1) + 1 }];
}

// What somebody can bring about as often as they like has a small pile of its own: a page
// where the person has no account, and a program that only looks. So it cannot push out what
// was really used, or what the person answered. And one site gets no more than a tenth of a pile.
const PILES = { decided: 1000, yours: 2000, taken: 2000, visits: 300, seen: 500, looks: 300 };
const DECIDED = new Set<Did>(["allowed", "refused", "stopped", "cleared", "exported"]);
function pileOf({ by, did, item, host }: Use): keyof typeof PILES {
  if (DECIDED.has(did)) return "decided";
  if (isYours(by)) return item || !host ? "yours" : "visits";
  if (by === "program" && !item) return "looks";
  return item && did !== "worked" ? "taken" : "seen";
}

export function tidyUses(uses: Use[], now = Date.now()): Use[] {
  const kept = new Map<string, number>();
  const sites = new Map<string, string>();
  const siteOf = (host: string) => sites.get(host) ?? sites.set(host, parseSite(`https://${host}`)?.owner ?? host).get(host)!;
  const fits = (place: string, most: number) => {
    const count = (kept.get(place) ?? 0) + 1;
    kept.set(place, count);
    return count <= most;
  };
  return uses
    .toSorted((a, b) => a.at - b.at)
    .reverse()
    .filter((use) => {
      if (now - use.at >= (isYours(use.by) ? 180 : 365) * DAY) return false;
      const pile = pileOf(use);
      const most = PILES[pile];
      return (!use.host || fits(`${pile} ${siteOf(use.host)}`, most / 10)) && fits(pile, most);
    })
    .reverse();
}

// A program in an account where none was before, and nobody was asked about it.
export const isFirst = (uses: Use[], use: Use): boolean =>
  byProgram(use) &&
  (use.did === "worked" || ON_A_PAGE.has(use.did)) &&
  !uses.some((one) => one.id !== use.id && !isYours(one.by) && one.did !== "refused" && (use.item ? one.item === use.item : one.host === use.host));

// What a person can have done where CTRL thought of a program. A login that CTRL
// itself filled went through a question, and the bridge is only for programs.
export const canBeYou = ({ by, did, mine }: Use): boolean =>
  !mine && !isYours(by) && by !== "program" && did !== "filled" && did !== "allowed" && did !== "refused";

export interface Filter {
  item?: string;
  who?: "you" | "programs";
  since?: number;
  limit?: number;
}
export const pickUses = (uses: Use[], { item, who, since = 0, limit = 5000 }: Filter): Use[] =>
  uses
    .filter((use) => use.at >= since && (!item || use.item === item) && (!who || byProgram(use) === (who === "programs")))
    .reverse()
    .slice(0, limit);

// --- In words -----------------------------------------------------------------

const NAMES: Record<By, string> = { you: "You", ctrl: "CTRL", claude: "Claude", automated: "A program", unknown: "Maybe an AI", program: "A program" };
export const whoDid = ({ by, name, mine }: Pick<Use, "by" | "name" | "mine">): string => (mine ? "You" : (name ?? NAMES[by]));

// Goes after the name: "Claude" "filled in the password on github.com, 3 times".
export function sayUse({ by, did, what, lasts, command, seen, host, failed, beside, times = 1 }: Use): string {
  const thing = what && what in WHAT ? WHAT[what as keyof typeof WHAT] : "the password";
  const place = host ? ` on ${host}` : "";
  const start = !command ? "a command" : command.length > 90 ? `${command.slice(0, 87)}...` : command;
  const wanted = command ? `run ${start} with ${thing}` : what === "added" || what === "links" ? `save ${thing}` : what === "names" || what === "problems" || what === "itself" ? `see ${thing}` : `sign in${place}`;
  const said: Record<Did, string> = {
    filled: `filled in ${thing}${place}${by === "ctrl" ? " when the page opened" : ""}`,
    typed: failed ? `typed a password that ${host ?? "the site"} did not accept` : `typed ${thing}${place}`,
    browser: `used the password that the browser keeps${place}`,
    other: `signed in${place} with a password that something else filled in`,
    provider: `signed in${place} with ${SIGN_INS[what as SignIn] ?? "another account"}`,
    worked: `worked${place}`,
    copied: `copied ${thing}`,
    shown: `looked at ${thing}`,
    made: `made a new password${host ? ` for ${host}` : ""}`,
    saved: what === "key" ? `saved a new key${place}` : `saved ${thing}${place}`,
    changed: what === "key" ? "renewed the key" : what === "spare" ? "took away the second key on a phone" : what === "device" ? `turned on ${thing}` : what === "vault" ? `made ${thing}` : `changed ${thing}${what === "master" ? "" : place}`,
    exported: what === "setup" || what === "recovery" || what === "spare" ? `made ${thing}` : `exported ${thing}`,
    ran: failed ? `tried to run ${start} with ${thing}, but Windows could not start it` : `ran ${start} with ${thing}`,
    took: `got ${thing} itself${command ? `, to run ${start}` : ""}`,
    allowed: `may ${wanted} ${lasts === "hour" ? "for an hour" : "until CTRL locks"}. You said yes`,
    refused: `asked to ${wanted}. You said no`,
    stopped: "stopped all AIs",
    cleared: "cleared this list",
  };
  return [
    said[did],
    failed && did !== "typed" && did !== "ran" ? ", which did not work" : "",
    beside ? `, in a tab that ${beside === "claude" ? "Claude" : "a program"} uses` : "",
    times > 1 && did !== "worked" ? `, ${times} times` : "", // there it only counts pages
    seen ? ". The AI has seen this key" : "",
  ].join("");
}

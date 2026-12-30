// Pools of codes to give away: offer codes of the App Store and Google Play, game
// keys, vouchers. No shop tells which single code was used, so a pool remembers who
// got which one. Pure functions, like all rules about the vault.
import { dateKey, DAY, daysUntil, describeDays } from "./dates";
import type { Item, ItemView, Vault } from "./vault";

// A code as the vault keeps it. Devices give codes away at the same time without
// knowing of each other. So every gift is an event of its own, and merging collects
// events: nobody who has a code can disappear.
export interface KeptCode {
  code: string;
  link?: string; // only when it does not follow the pattern of the pool
  expires?: string; // YYYY-MM-DD. As in the App Store, it no longer works on that day
  gifts: Gift[]; // by time
  off?: number[]; // taken out of the pool, with the gifts that were known then
  edits?: { expires?: number; off?: number }; // when these changed, if they did
}
export interface Gift {
  at: number; // when. Two devices never have the same moment, so it is also a name
  to?: string;
  back?: true; // taken back
  fine?: true; // others have the code, too, and that is fine
  edit?: number; // when one of these three changed, if that was later
  used?: number; // when it was used, as far as somebody said
  told?: number; // when that was said, if not at the same time
}

// A code as the screens see it.
export interface Code {
  code: string;
  link?: string;
  expires?: string;
  state: "free" | "given" | "used" | "lost"; // lost: it expired before anybody got it
  to?: string; // who has it
  at?: number; // when it was given
  used?: number;
  also?: { to?: string; at: number }[]; // others who were given the same one
  twice?: true; // and nobody said that this is fine
}
export type NewCode = Pick<Code, "code" | "link" | "expires" | "to" | "at" | "used">;
export interface CodeChange {
  to?: string | null;
  given?: true | number; // now, if nobody has it yet, or once more at this time
  used?: boolean | number; // now, or on the day it had before
  free?: true | "others" | number; // taken back: from all, all but the first, or who got it at this time
  off?: boolean;
  expires?: string | null;
  settled?: true; // two people have it, and that is fine
}

export const MAX_CODES = 25_000; // the largest list that Apple makes at once
// The time of what a list tells without a date. It is the same on every device, so
// a list that two devices read is not two gifts.
export const UNDATED = 1;
export const isDated = (at?: number): at is number => at !== undefined && at !== UNDATED;
type Pool = Pick<Item, "codes">;

// The part behind the millisecond keeps two devices apart.
const moment = () => Date.now() + Math.random();
const name = (value: string | null | undefined) => value?.trim().slice(0, 300) || undefined;
const same = (a?: string, b?: string) => a !== undefined && a.toLowerCase() === b?.toLowerCase();
const inOrder = (codes: KeptCode[]) => codes.sort((a, b) => (a.code < b.code ? -1 : 1));
const over = (c: { expires?: string }, today: string) => Boolean(c.expires && c.expires <= today);

// Always written the same way, so that equal codes are equal text.
const gift = ({ at, to, back, fine, edit, used, told }: Gift): Gift => ({
  at, ...(to && { to }), ...(back && { back }), ...(fine && { fine }), ...(edit !== undefined && edit !== at && { edit }),
  ...(used !== undefined && { used }), ...(told !== undefined && told !== used && { told }),
});
const kept = ({ code, link, expires, gifts, off, edits }: KeptCode): KeptCode => ({
  code, ...(link && { link }), ...(expires && { expires }), gifts: gifts.map(gift).sort((a, b) => a.at - b.at), ...(off && { off }),
  ...((edits?.expires || edits?.off) && { edits: { ...(edits.expires && { expires: edits.expires }), ...(edits.off && { off: edits.off }) } }),
});

// The gifts that count, used ones first. One that was used stays with its person, even
// if another device took it back without knowing that.
const standing = (c: KeptCode) =>
  c.gifts
    .filter((g) => !g.back || g.used !== undefined)
    .sort((a, b) => Number(b.used !== undefined) - Number(a.used !== undefined) || a.at - b.at);
// Who has the code. A list that says "used" without a name means one of them, not one more.
function holders(c: KeptCode): Gift[] {
  const all = standing(c);
  const known = all.filter((g) => g.at !== UNDATED || g.to || g.used === undefined);
  return known.length ? known : all;
}
// Out of the pool, unless another device gave it to somebody meanwhile.
const isOut = ({ off, ...c }: KeptCode) => off !== undefined && standing(c).every((g) => off.includes(g.at));
const isFree = (c: KeptCode, today: string) => !c.off && !over(c, today) && !standing(c).length;

function viewCode(c: KeptCode, today: string): Code {
  const [first, ...others] = holders(c);
  const used = standing(c)[0]?.used;
  // The same person twice is one person.
  const also = others.filter((g, i) => !same(g.to, first?.to) && !others.slice(0, i).some((o) => same(o.to, g.to)));
  return {
    code: c.code, ...(c.link && { link: c.link }), ...(c.expires && { expires: c.expires }),
    state: first ? (used !== undefined ? "used" : "given") : over(c, today) ? "lost" : "free",
    ...(first && { ...(first.to && { to: first.to }), at: first.at, ...(used !== undefined && { used }) }),
    ...(also.length && { also: also.map(({ to, at }) => ({ ...(to && { to }), at })), ...([first, ...also].some((g) => !g?.fine) && { twice: true }) }),
  };
}
export function viewAll(item: Pool, now = Date.now()): Code[] {
  const today = dateKey(now);
  return (item.codes ?? []).filter((c) => !isOut(c)).map((c) => viewCode(c, today));
}

// --- Changing a pool ------------------------------------------------------------------

function poolOf(vault: Vault, id: string): Item {
  const item = vault.items[id];
  if (!item || item.kind !== "codes") throw new Error("This pool no longer exists.");
  return item;
}
function changed(item: Item, now: number) {
  item.updatedAt = Math.max(Math.floor(now), item.updatedAt + 1);
}
// A change is always later than what it changes, even when the clock went back.
const after = (before: number | undefined, now: number) => Math.max(now, (before ?? 0) + 1);
const change = (g: Gift, to: Partial<Pick<Gift, "to" | "back" | "fine">>, now: number) => Object.assign(g, to, { edit: after(g.edit ?? g.at, now) });
const tell = (g: Gift, used: number | undefined, now: number) => {
  if (g.used !== used) Object.assign(g, { used, told: after(g.told ?? g.used, now) });
};
const takeBack = (g: Gift, now: number) => {
  change(g, { back: true, fine: undefined }, now);
  tell(g, undefined, now);
};

export interface Added {
  added: string[];
  known: number; // in a pool already
  dated: number; // of those, how many got another date from this list
  told: number; // and of how many it says that they are given or used, which was news
  out: number; // new here, but somebody has them, as CTRL knows from before
}
// Adds a list to a pool. A code that is in any pool already is not added twice, and one
// that somebody has is not free because its list comes again.
export function addCodes(vault: Vault, id: string, list: NewCode[], now = moment()): Added {
  const item = poolOf(vault, id);
  const own = new Map((item.codes ?? []).map((c) => [c.code, c]));
  const known = new Set<string>();
  const past = new Map<string, KeptCode>(); // from the trash, or taken out of a pool
  for (const { codes = [], deletedAt } of Object.values(vault.items))
    for (const c of codes) {
      if (!deletedAt && !isOut(c)) known.add(c.code);
      else past.set(c.code, past.has(c.code) ? mergeCode(past.get(c.code)!, c) : c);
    }
  const result: Added = { added: [], known: 0, dated: 0, told: 0, out: 0 };
  for (const one of list) {
    const { code, link, expires } = one;
    const old = own.get(code);
    if (known.has(code)) {
      result.known++;
      if (!old || isOut(old)) continue;
      // The same list once more. With another date, the offer was made longer.
      const next = heard(old, one, now);
      if (next !== old) result.told++;
      const later = expires && old.expires !== expires;
      if (later) result.dated++;
      own.set(code, later ? kept({ ...next, expires, edits: { ...next.edits, expires: after(next.edits?.expires, now) } }) : next);
      continue;
    }
    known.add(code);
    result.added.push(code);
    const gifts = structuredClone(past.get(code)?.gifts ?? []);
    if (standing({ code, gifts }).length) result.out++;
    own.set(code, kept(heard({ code, link, expires, gifts, ...(old && { edits: { expires: after(old.edits?.expires, now), off: after(old.edits?.off, now) } }) }, one, now)));
  }
  if (own.size > MAX_CODES) throw new Error(`A pool holds ${MAX_CODES.toLocaleString("en")} codes. Split the list over two pools.`);
  if (result.added.length || result.dated || result.told) {
    item.codes = inOrder([...own.values()]);
    changed(item, now);
  }
  return result;
}

// The code with what a list from elsewhere says about it. What the pool knows already
// is worth more, and a list that says nothing takes nothing back.
function heard(old: KeptCode, { to, at, used }: NewCode, now: number): KeptCode {
  const c = structuredClone(old);
  const [first] = holders(c);
  if (first) {
    if (to && !first.to) change(first, { to: name(to) }, now);
    if (used !== undefined && standing(c)[0]!.used === undefined) tell(first, used, now);
  } else if (at !== undefined || to || used !== undefined) give(c, at ?? UNDATED, name(to), used, now);
  const next = kept(c);
  return JSON.stringify(next) === JSON.stringify(kept(old)) ? old : next;
}
// Marks what a list says about codes of this pool. Gives back which ones that changed.
export function markCodes(vault: Vault, id: string, list: NewCode[], now = moment()): string[] {
  const item = poolOf(vault, id);
  const said = new Map(list.map((one) => [one.code, one]));
  const marked: string[] = [];
  item.codes = item.codes?.map((old) => {
    const one = said.get(old.code);
    const next = one && !isOut(old) ? heard(old, one, now) : old;
    if (next !== old) marked.push(old.code);
    return next;
  });
  if (marked.length) changed(item, now);
  return marked;
}

function give(c: KeptCode, at: number, to: string | undefined, used: number | undefined, now: number) {
  const old = c.gifts.find((g) => g.at === at);
  if (!old) return void c.gifts.push({ at, to, used });
  change(old, { to, back: undefined, fine: undefined }, now);
  tell(old, used, now);
}

// One code for each of these people. An empty name is fine, too.
export function giveCodes(vault: Vault, id: string, people: string[], now = moment()): Code[] {
  const item = poolOf(vault, id);
  const until = (c: KeptCode) => c.expires ?? "9";
  const today = dateKey(now);
  const free = (item.codes ?? []).filter((c) => isFree(c, today)).sort((a, b) => (until(a) < until(b) ? -1 : until(a) > until(b) ? 1 : 0));
  if (free.length < people.length)
    throw new Error(free.length ? `Only ${free.length} ${free.length === 1 ? "code is" : "codes are"} left in this pool.` : "No code is left in this pool.");
  const given = people.map((to) => {
    // What expires first goes first. Among those any one, so that two devices that
    // have not synced yet hardly ever take the same.
    const last = free.findLastIndex((c) => c.expires === free[0]!.expires);
    const [code] = free.splice(Math.floor((crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32) * (last + 1)), 1);
    give(code!, now, name(to), undefined, now);
    return Object.assign(code!, kept(code!));
  });
  item.usedAt = Math.floor(now);
  changed(item, now);
  return given.map((c) => viewCode(c, today));
}

export function changeCodes(vault: Vault, id: string, codes: string[], what: CodeChange, now = moment()): number {
  const item = poolOf(vault, id);
  const wanted = new Set(codes);
  let count = 0;
  item.codes = item.codes?.map((old) => {
    if (!wanted.has(old.code)) return old;
    count++;
    const c = structuredClone(old);
    const [have, people] = [standing(c), holders(c)];
    const [first] = people;
    const of = (one?: Gift) => people.filter((g) => g === one || (one && same(g.to, one.to)));
    const used = what.used === true ? now : what.used || undefined;
    // Another device was quicker.
    if (what.given === true && first) throw new Error(`${first.to ?? "Somebody"} got this code a moment ago. Give another one.`);
    if (what.free) {
      const some = what.free === true ? have : what.free === "others" ? people.slice(1) : of(people.find((g) => g.at === what.free));
      // When nobody else has it, it is free again.
      for (const g of some.length === people.length ? have : some) takeBack(g, now);
    }
    if (what.settled) for (const g of have) change(g, { fine: true }, now);
    if (what.used === false) for (const g of have) tell(g, undefined, now);
    if (typeof what.given === "number") give(c, what.given, name(what.to), used, now);
    else if (first) {
      if (what.to !== undefined) for (const g of of(first)) change(g, { to: name(what.to) }, now);
      if (have[0]!.used === undefined && used !== undefined) tell(first, used, now);
    } else if (what.given || what.to || used !== undefined) give(c, what.given || what.to ? now : UNDATED, name(what.to), used, now);
    if (what.off !== undefined) Object.assign(c, { off: what.off ? c.gifts.map((g) => g.at) : undefined, edits: { ...c.edits, off: after(c.edits?.off, now) } });
    if (what.expires !== undefined) Object.assign(c, { expires: what.expires ?? undefined, edits: { ...c.edits, expires: after(c.edits?.expires, now) } });
    return kept(c);
  });
  if (count) changed(item, now);
  return count;
}

// Two people were given the same code. The first one keeps it, the others get one
// of their own.
export function settleTwice(vault: Vault, id: string, code: string, now = moment()): Code[] {
  const shared = viewAll(poolOf(vault, id), now).find((c) => c.code === code);
  const given = giveCodes(vault, id, (shared?.also ?? []).map((o) => o.to ?? ""), now);
  changeCodes(vault, id, [code], { free: "others" }, now);
  return given;
}

export interface FoundCode {
  pool: Pick<Item, "id" | "title" | "link" | "message">;
  code: Code;
}
// Somebody writes "my code does not work": whose is it, and from which pool? Takes
// the code, a part of it, or the whole link.
export function findCodes(vault: Vault, text: string, most = 5): FoundCode[] {
  const wanted = text.trim().toLowerCase();
  if (wanted.length < 5 || /\s/.test(wanted)) return [];
  // In a link, every part may be the code.
  const parts = /^https?:\/\//.test(wanted) ? new Set(wanted.split(/[/?&=#]+/).map((part) => part.replace(/%[0-9a-f]{2}/g, (c) => String.fromCharCode(parseInt(c.slice(1), 16))))) : undefined;
  const found: FoundCode[] = [];
  const today = dateKey();
  for (const { id, title, link, message, codes, deletedAt } of Object.values(vault.items)) {
    if (deletedAt || !codes) continue;
    for (const code of codes) {
      const plain = code.code.toLowerCase();
      if (!(parts ? parts.has(plain) : plain.includes(wanted)) || isOut(code)) continue;
      found.push({ pool: { id, title, link, message }, code: viewCode(code, today) });
      if (found.length === most) return found;
    }
  }
  return found;
}

// --- Merging devices ---------------------------------------------------------------

// The later one of two states of the same thing. At the same moment any rule will do
// that gives the same answer on both devices.
const later = <T,>(a: T, b: T, at: (x: T) => number, key: (x: T) => string | number): T => (at(a) !== at(b) ? (at(a) > at(b) ? a : b) : key(a) >= key(b) ? a : b);

function mergeGift(a: Gift, b: Gift): Gift {
  const who = later(a, b, (g) => g.edit ?? g.at, (g) => JSON.stringify([g.to ?? "", !g.back, Boolean(g.fine)]));
  const use = later(a, b, (g) => g.told ?? g.used ?? 0, (g) => String(g.used ?? ""));
  return gift({ ...who, used: use.used, told: use.told });
}
export function mergeCode(a: KeptCode, b: KeptCode): KeptCode {
  const gifts = new Map(a.gifts.map((g) => [g.at, g]));
  for (const g of b.gifts) gifts.set(g.at, gifts.has(g.at) ? mergeGift(gifts.get(g.at)!, g) : g);
  // Of two dates from two lists, the earlier one is the safe one.
  const date = later(a, b, (c) => c.edits?.expires ?? 0, (c) => -(c.expires?.replaceAll("-", "") ?? Infinity));
  const out = later(a, b, (c) => c.edits?.off ?? 0, (c) => JSON.stringify(c.off ?? null));
  const link = [a.link ?? "", b.link ?? ""].sort()[1];
  return kept({ code: a.code, link, expires: date.expires, gifts: [...gifts.values()], off: out.off, edits: { expires: date.edits?.expires, off: out.edits?.off } });
}

export function mergeCodes(a?: KeptCode[], b?: KeptCode[]): KeptCode[] | undefined {
  if (!a?.length || !b?.length) return a?.length ? a : b;
  const all = new Map(a.map((c) => [c.code, c]));
  for (const c of b) all.set(c.code, all.has(c.code) ? mergeCode(all.get(c.code)!, c) : c);
  return inOrder([...all.values()]);
}

// The same list came in on two devices, or a pool came back from the trash after its
// list was brought in again. Then one code would be in two pools and go out twice. The
// older pool gets what both know, and a pool that is left empty goes to the trash.
export function joinPools(vault: Vault) {
  const pools = Object.values(vault.items).filter((i) => i.codes?.length).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  if (pools.length < 2) return;
  const home = new Map<string, { item: Item; at: number }>();
  const touched = new Set<Item>();
  for (const item of pools)
    item.codes!.forEach((c, at) => {
      if (item.deletedAt || isOut(c)) return;
      const first = home.get(c.code);
      if (!first) return void home.set(c.code, { item, at });
      first.item.codes![first.at] = mergeCode(first.item.codes![first.at]!, kept({ ...c, off: undefined }));
      item.codes![at] = kept({ ...c, off: c.gifts.map((g) => g.at), edits: { ...c.edits, off: after(c.edits?.off, item.createdAt) } });
      touched.add(first.item).add(item);
    });
  for (const item of touched) if (item.codes!.every(isOut)) item.deletedAt = item.updatedAt + 1;
  // Codes that were closed to AIs stay so in the pool where they are now.
  if ([...touched].some((item) => item.noAgents))
    for (const item of touched) {
      if (item.noAgents) continue;
      item.noAgents = true;
      changed(item, 0);
    }
  // A gift belongs to the code, wherever that is now. Another device may have made it in
  // a pool that is in the trash since, and only tells so later.
  for (const item of pools)
    for (const c of item.codes!) {
      const { item: other, at } = home.get(c.code) ?? {};
      if (!other || other === item || !c.gifts.length) continue;
      const before = other.codes![at!]!;
      const next = mergeCode(before, { code: c.code, gifts: c.gifts });
      if (JSON.stringify(next) === JSON.stringify(before)) continue;
      other.codes![at!] = next;
      touched.add(other);
    }
  for (const item of touched) changed(item, 0);
}

// What was taken out stays marked long enough for every device to hear of it.
export function tidyCodes(item: Pool, now = Date.now()) {
  const old = (c: KeptCode) => isOut(c) && now - (c.edits?.off ?? 0) > 400 * DAY;
  if (item.codes?.some(old)) item.codes = item.codes.filter((c) => !old(c));
}

// --- What the screens show -----------------------------------------------------------

export interface PoolView {
  total: number;
  free: number;
  given: number; // and not known to be used
  used: number;
  lost: number; // expired before anybody got them
  twice: number; // held by two people
  month: number; // given in the last 30 days
  next: number; // free ones that are lost on the next date
  pace: number; // given in a day, 0 while it is too early to tell
  waste: number; // free ones that will be lost at that pace
}

export function viewPool(item: Pool, now = Date.now()): { pool: PoolView; people: string[]; dates: string[] } {
  const pool: PoolView = { total: 0, free: 0, given: 0, used: 0, lost: 0, twice: 0, month: 0, next: 0, pace: 0, waste: 0 };
  let first = now;
  const people = new Set<string>();
  const ends = new Map<string, number>();
  for (const c of viewAll(item, now)) {
    pool.total++;
    pool[c.state]++;
    if (c.twice) pool.twice++;
    if (isDated(c.at)) {
      first = Math.min(first, c.at);
      if (now - c.at < 30 * DAY) pool.month++;
    }
    for (const { to } of [c, ...(c.also ?? [])]) if (to) people.add(to);
    if (c.state === "free" && c.expires) ends.set(c.expires, (ends.get(c.expires) ?? 0) + 1);
  }
  // The next ones to expire are given first, so later ones have to wait for them.
  const dates = [...ends.keys()].sort();
  pool.next = ends.get(dates[0]!) ?? 0;
  // The first week says nothing: a hundred for a website are not a pace.
  const days = Math.min(30, (now - first) / DAY);
  if (days >= 7 && pool.month >= 3) pool.pace = pool.month / days;
  let gone = 0;
  for (const date of pool.pace ? dates : []) {
    const count = ends.get(date)!;
    const out = Math.min(count, Math.max(0, pool.pace * daysUntil(date, now) - gone));
    gone += out;
    pool.waste += count - out;
  }
  pool.waste = Math.round(pool.waste);
  return { pool, people: [...people], dates };
}
// Of all days on which a pool loses codes, the next one.
export const nextLoss = (dates: string[], now = Date.now()) => dates.find((date) => date > dateKey(now));

// For Today and the reminders: "GitHub deploy expires in 5 days", "Harbor: 463 codes
// expire tomorrow".
export function expiryText({ title, days, pool }: Pick<ItemView, "title" | "days" | "pool">): string {
  const when = describeDays(days!).replace(/^E/, "e");
  if (!pool) return `${title} ${when}`;
  return pool.next === 1 ? `${title}: one code ${when}` : `${title}: ${pool.next.toLocaleString("en")} codes ${when.replace(/^expires/, "expire")}`;
}

// Few left, while somebody still gives them away. A handful of codes needs no warning.
export const isLow = ({ total, free, month }: PoolView) => total >= 20 && month > 0 && free <= total / 10;

// Whether they last.
export function outlook({ free, pace, waste }: PoolView): string | undefined {
  if (!pace || !free) return undefined;
  const lasts = Math.round(free / pace);
  if (waste) return `At the current pace, about ${waste.toLocaleString("en")} will expire unused.`;
  return `At the current pace, they last about ${lasts < 14 ? `${lasts} ${lasts === 1 ? "day" : "days"}` : lasts < 70 ? `${Math.round(lasts / 7)} weeks` : `${Math.round(lasts / 30)} months`}.`;
}

// --- What a person receives ----------------------------------------------------------

export const linkFor = (item: Pick<Item, "link">, c: Pick<Code, "code" | "link">) => (c.link ?? item.link)?.replaceAll("{code}", encodeURIComponent(c.code));

export function messageFor(item: Pick<Item, "link" | "message">, c: Code): string {
  const link = linkFor(item, c);
  const plain = !link ? "{code}" : link.includes(encodeURIComponent(c.code)) ? "{link}" : "{code}\n{link}";
  const parts: Record<string, string | undefined> = {
    code: c.code,
    link: link ?? c.code,
    name: c.to,
    date: c.expires && new Date(`${c.expires}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }),
  };
  // Without a name, "Hi {name}!" becomes "Hi!".
  return (item.message || plain).replace(/[ \t]*\{(code|link|name|date)\}/g, (whole, key: string) => (parts[key] ? whole.replace(`{${key}}`, () => parts[key]!) : ""));
}

const STATES: Record<Code["state"], string> = { free: "Free", given: "Given", used: "Used", lost: "Expired" };
// A spreadsheet calculates what begins like this, and a name can come from a list that somebody sent.
// A phone number or a lone dash is none, where the cell ends after it. The ' keeps the rest a text, and
// codelist.ts takes that off again. A cell goes on in the next line of a name. But where numbers have a
// comma, Excel splits at every ; instead, and there a new line is a new row, too. In what somebody
// pastes, quotes at the start are taken away, and such a cell ends only at the next ones.
const BLANK = "[^\\S\\r\\n]";
const formula = (start: string, harmless: string) =>
  `${start}(?=${BLANK}*(?:"(?:${BLANK}|")*[=@\uff1d\uff20+\uff0b\uff0d-]|[=@\uff1d\uff20]|[+\uff0b\uff0d-](?!${harmless})))`;
const FORMULA = new RegExp(`${formula("^", "[\\d\\s()./-]*(?:;|$)")}|${formula("(?<=[;\\r\\n])", `(?:${BLANK}|[\\d()./-])*(?:[;\\r\\n]|$)`)}`, "g");
const asText = (v: string) => v.replaceAll("\0", "").replace(FORMULA, "'"); // Excel leaves out every NUL of a file
// Several at once, to paste. For different people that is a table, and a name can bring more than one
// cell for it. An @name stays as it is, because without a function it calculates nothing, unless
// another line comes after it. For one person each code has to be exactly what it is, because that
// goes into a message.
export function codesToPaste({ link }: { link?: string }, list: Code[]): string {
  const what = (c: Code) => linkFor({ link }, c) ?? c.code;
  if (new Set(list.map(({ to = "" }) => to)).size === 1) return list.map(what).join("\n");
  const cell = (v: string) => (/^\s*[@\uff20][^(|\r\n]*$/.test(v) ? v : asText(v));
  return list.map((c) => `${c.to ?? ""}\t${what(c)}`.split("\t").map(cell).join("\t")).join("\n");
}
export function codesToCsv({ codes = [], link }: { codes?: Code[]; link?: string }): string {
  const cell = (v = "") => {
    const text = asText(v);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const on = (at?: number) => (isDated(at) ? dateKey(at) : "");
  const rows = codes.map((c) => [c.code, linkFor({ link }, c), STATES[c.state], [c, ...(c.also ?? [])].flatMap(({ to }) => to ?? []).join("; "), on(c.at), on(c.used), c.expires]);
  return [["Code", "Link", "Status", "Given to", "Given on", "Used on", "Expires"], ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

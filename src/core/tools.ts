// What AIs get to know about the vault. Every field is copied by name, so one that is
// added to an entry later stays inside until somebody decides otherwise. An entry that
// is closed to AIs does not exist here, and neither do notes.
import { byProgram, sayUse, whoDid, type Did, type Use } from "./activity";
import type { Wanted } from "./commands";
import { DAY } from "./dates";
import { issuerById } from "./issuers";
import { projectsOf } from "./projects";
import { searchItems } from "./search";
import { companySites, parseSite } from "./sites";
import { SIGN_INS, type Issue, type ItemView } from "./vault";

// A name can come from a page or from another program. On one line, cut short and without
// what nobody can see, it cannot pretend to be more than a name.
export const line = (text: unknown, max = 100): string =>
  typeof text === "string" ? text.replace(/[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]+/gu, " ").trim().slice(0, max) : "";

export const isShown = (item: ItemView) => !item.deletedAt && !item.noAgents && !item.forSync && item.kind !== "note";
const KINDS = { login: "account", key: "key", service: "service", codes: "codes to give away", note: "note", project: "project" } as const;

export function show(item: ItemView) {
  const site = parseSite(item.url)?.host.replace(/^www\./, "");
  const has = [item.hasSecret && (item.kind === "key" ? "key" : "password"), item.hasTotp && "two-factor code"].filter(Boolean);
  return clean({
    id: item.id,
    title: line(item.title),
    kind: KINDS[item.kind],
    site,
    issuer: issuerById(item.issuer)?.name,
    username: line(item.username),
    signsInWith: (item.via ?? []).map((via) => SIGN_INS[via]),
    has,
    left: item.pool?.free, // never the codes, nor who has one
    expires: item.expires,
    days: item.days,
  });
}
export const clean = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined && one !== "" && !(Array.isArray(one) && !one.length))) as Partial<T>;

// Only what it may see is searched. Else a program could guess the end of a key, or
// find out what is weak, by looking for it.
const searched = (items: ItemView[]): ItemView[] => {
  const known = new Set(items.map(({ id }) => id));
  return items.map((item) => ({ ...plain(item), uses: item.uses?.filter((used) => !used.item || known.has(used.item)) }));
};
const plain = (item: ItemView): ItemView => ({
  id: item.id,
  kind: item.kind,
  title: item.title,
  url: item.url,
  username: item.username,
  issuer: item.issuer,
  via: item.via,
  hasSecret: item.hasSecret,
  hasTotp: item.hasTotp,
  days: item.days,
  hasNotes: false,
  tags: [],
  issues: [],
  createdAt: 0,
  updatedAt: 0,
});

const MOST = 20;
export function findFor(items: ItemView[], words: string) {
  const seen = items.filter(isShown);
  const found = searchItems(searched(seen), words).map(({ id }) => clean({ ...show(seen.find((item) => item.id === id)!), projects: projectsOf(seen, id).map(({ title }) => line(title)) }));
  return clean({
    found: found.slice(0, MOST),
    more: found.length > MOST ? `${found.length - MOST} more. Look for something more exact.` : undefined,
    nothing: found.length ? undefined : "Nothing in CTRL matches.",
  });
}

// What a program can mean by a name: the entries with that id or title, or else what a
// search finds.
export function called(items: ItemView[], which: string): string[] {
  const name = line(which).toLowerCase();
  const exact = items.filter((item) => item.id === which || line(item.title).toLowerCase() === name).sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0));
  return (exact.length ? exact : searchItems(searched(items), which)).slice(0, MOST).map(({ id }) => id);
}
const isKey = (item: ItemView) => isShown(item) && item.kind === "key";

// The keys for a command, those of these projects first. A password is for its site and never
// for one of those.
export function keysFor(items: ItemView[], { which, variables }: Wanted, projects: ItemView[] = []): string[] {
  const mine = new Set(projects.flatMap(({ uses = [] }) => uses.map(({ item }) => item)));
  return called(items.filter((item) => isKey(item) && item.hasSecret && (item.username || variables.every(({ part }) => part === "key"))), which)
    .sort((a, b) => Number(mine.has(b)) - Number(mine.has(a)));
}

// Where a new key can go in place of an old one: what the program named, and what else is
// from the same maker, because the person may know better.
export function placesFor(items: ItemView[], which: string, issuer?: string): { named: string[]; others: string[] } {
  const keys = items.filter(isKey);
  const named = called(keys, which);
  const others = keys.filter((item) => issuer && item.issuer === issuer && !named.includes(item.id)).map(({ id }) => id);
  return { named, others };
}

// The one of these entries that it may know of.
export const keyAmong = (items: ItemView[], ids: string[]): ItemView | undefined => items.find((item) => isKey(item) && ids.includes(item.id));

// What it can ask to see itself. Never a two-factor code, a note or a code to give away.
export const secretsFor = (items: ItemView[], which: string): string[] => called(items.filter((item) => isShown(item) && item.hasSecret && item.kind !== "codes"), which);

const WRONG: Partial<Record<Issue, string>> = {
  breached: "leaked",
  exposed: "in use while its site was hacked",
  weak: "easy to guess",
  reused: "used on more than one site",
  insecure: "sent without HTTPS",
  invalid: "rejected by its issuer",
};
const LONGEST = 50;
export function attentionFor(items: ItemView[], { days = 30, passwords = false }: { days?: number; passwords?: boolean }) {
  const seen = items.filter(isShown);
  const due = seen.filter((item) => item.days !== undefined && item.days <= days).sort((a, b) => a.days! - b.days!);
  // That a password is used twice would tell of an entry closed to AIs, if that is the
  // only other place.
  const known = new Set(seen.map(({ id }) => id));
  const wrong = seen.flatMap((item) => {
    const problems = item.issues.flatMap((issue) => (issue === "reused" && !item.twins?.some((id) => known.has(id)) ? [] : (WRONG[issue] ?? [])));
    return problems.length ? { ...show(item), problems } : [];
  });
  return clean({
    expiring: due.slice(0, LONGEST).map(show),
    passwords: passwords ? wrong.slice(0, LONGEST) : undefined,
    more: due.length > LONGEST || (passwords && wrong.length > LONGEST) ? "There are more. The person sees all of them in CTRL." : undefined,
    nothing: !due.length && !(passwords && wrong.length) ? "Nothing needs attention." : undefined,
  });
}

// What programs did with CTRL. What the person did stays out, and so does where a
// program was only seen. A command can hold more than another AI should read, and a row
// without an entry can be about one that is closed to AIs.
const TOLD = new Set<Did>(["filled", "copied", "shown", "made", "saved", "changed", "ran", "took", "allowed", "refused"]);
export function activityFor(uses: Use[], items: ItemView[], days = 7, now = Date.now()) {
  const known = new Map(items.map((item) => [item.id, item]));
  const ownerOf = (url: string | undefined) => parseSite(url)?.owner ?? "";
  const hidden = new Set(items.filter((item) => !isShown(item) && !item.forSync).flatMap((item) => companySites(ownerOf(item.url))));
  const rows = uses.flatMap((use) => {
    const item = known.get(use.item ?? "");
    if (!byProgram(use) || use.by === "unknown" || !TOLD.has(use.did) || now - use.at > days * DAY) return [];
    if (use.item ? !(item && isShown(item)) : use.host && hidden.has(ownerOf(`https://${use.host}`))) return [];
    return clean({ at: new Date(use.at).toISOString(), what: line(`${whoDid(use)} ${sayUse({ ...use, command: use.command && "a command" })}`, 300), entry: line(item?.title) });
  });
  return clean({ rows: rows.slice(0, LONGEST), nothing: rows.length ? undefined : "No AI used anything in CTRL in that time." });
}

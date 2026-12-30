// The vault's contents and every rule about how they change. Pure functions,
// so all of it is covered by tests without a browser.
import type { Driver } from "./agents";
import type { Leak } from "./breaches";
import { nameOf } from "./brands";
import { textOf } from "./bytes";
import { isLow, joinPools, mergeCodes, tidyCodes, viewPool, type Code, type KeptCode, type PoolView } from "./codes";
import { addDays, DAY, daysUntil, isDate } from "./dates";
import { mergeIcons, tidyIcons, type Icons } from "./icons";
import { isHome, issuerById, issuerOf, readJwt } from "./issuers";
import { strength, type Strength } from "./passwords";
import { placeOf } from "./places";
import { cleanFolders, cleanUses, likelyAccount, usedKey, type Noticed, type NoticedView, type ProjectDraft, type Used } from "./projects";
import { cleanUrl, itemMatch, matchLevel, parseSite, siteName } from "./sites";
import { parseTotp } from "./totp";

export type Kind = "login" | "key" | "service" | "codes" | "note" | "project";
export const KINDS: Kind[] = ["login", "key", "service", "codes", "note", "project"];

export type SignIn =
  | "google"
  | "apple"
  | "github"
  | "microsoft"
  | "facebook"
  | "x"
  | "linkedin"
  | "discord"
  | "passkey"
  | "email"
  | "sso";
export const SIGN_INS: Record<SignIn, string> = {
  google: "Google",
  apple: "Apple",
  github: "GitHub",
  microsoft: "Microsoft",
  facebook: "Facebook",
  x: "X",
  linkedin: "LinkedIn",
  discord: "Discord",
  passkey: "Passkey",
  email: "Email link",
  sso: "Company SSO",
};

export interface OldSecret {
  secret: string;
  at: number; // when it was replaced
  since?: number; // when it came into use
  from?: string; // set while nobody has said which password works
}

export interface Item {
  id: string;
  kind: Kind;
  title: string;
  url?: string;
  urls?: string[];
  username?: string;
  usedBy?: string; // where a key is used, so a new one can be put there
  secret?: string; // the password, or the API key itself
  totp?: string;
  codes?: KeptCode[]; // to give away, sorted
  link?: string; // where such a code is used, with {code} in its place
  message?: string; // what goes out with a code: {code}, {link}, {name}, {date}
  notes?: string;
  tags: string[];
  favorite?: boolean;
  via?: SignIn[]; // "Sign in with Google" and friends
  doors?: string[]; // the entries behind those, where somebody said which
  uses?: Used[]; // what a project runs on
  folders?: string[]; // where a project is on somebody's computer
  issuer?: string;
  expires?: string; // YYYY-MM-DD
  expiresFrom?: "you" | "page" | "issuer";
  neverExpires?: boolean;
  checkedAt?: number;
  invalid?: boolean; // the issuer rejected the key
  breached?: number; // times seen in known leaks, 0 when checked and clean
  madeAfter?: string; // the password is newer than this day: CTRL saw it being made, or the person said so
  history?: OldSecret[];
  source?: string;
  createdAt: number;
  updatedAt: number;
  changedAt?: number; // when the secret last changed
  usedAt?: number;
  deletedAt?: number;
  noAgents?: boolean; // AIs do not even learn that this entry exists
  edited?: Partial<Record<Part, number[]>>; // when each part changed, for merging
}

// An account noticed while browsing, waiting for a decision.
export interface Found {
  origin: string;
  title: string;
  username?: string;
  at: number;
  dismissed?: boolean;
}

export interface SyncConfig {
  repo: string;
  token: string;
  expires?: string;
  at: number;
  off?: boolean;
  before?: string[]; // where it was before this one. An old token may still get there
}

// A password CTRL made and put into a page. Nobody else knows it, so it stays
// here until an entry holds it. So does one that a program typed, when nobody said
// whether to save it.
export interface Made {
  secret: string;
  origin: string;
  username?: string;
  at: number;
  by?: Driver; // the program that had it made, or that typed it
  typed?: true;
}
export type MadeView = Omit<Made, "secret"> & { id: string };

export interface Vault {
  v: 1;
  items: Record<string, Item>;
  gone: Record<string, number>; // permanently deleted ids
  found: Record<string, Found>;
  never: Record<string, { on: boolean; at: number }>;
  made?: Record<string, Made>;
  places?: Record<string, Noticed>; // on platforms, by address
  icons?: Icons;
  inboxPrivate: JsonWebKey;
  secretKey?: string; // kept in step across devices when sync is on
  sync?: SyncConfig;
  former?: string[]; // the keys that this vault had before, to know an old copy and to open a device that stayed behind
}

export const emptyVault = (inboxPrivate: JsonWebKey): Vault => ({
  v: 1,
  items: {},
  gone: {},
  found: {},
  never: {},
  inboxPrivate,
});

const TRASH_DAYS = 30;
const MADE_DAYS = 60;
const MADE_MAX = { yours: 50, programs: 20 }; // apart, so that programs push out none of yours

const str = (value: unknown, max: number): string | undefined => {
  const out = typeof value === "string" ? value.trim().slice(0, max) : "";
  return out || undefined;
};
// Notes and secrets are refused when too long, never cut. Merging the notes of two
// devices can go over the limit, so an entry may keep what it already has.
const MAX_TEXT = 20_000;
function whole(name: string, value: unknown, old?: string): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  if (value.length > MAX_TEXT && value !== old)
    throw new Error(`${name} can hold 20,000 characters. Split the text over two entries.`);
  return value;
}

const cleanTags = (tags: string[] | undefined) => [...new Set((tags ?? []).flatMap((t) => str(t, 60) ?? []))].slice(0, 100);

export type Draft = Partial<Omit<Item, "codes">> & { kind: Kind };
// An entry as the screens get it when somebody opens it.
export type OpenItem = Omit<Item, "codes"> & { codes?: Code[] };

// The only way a new or edited item enters the vault.
export function cleanDraft(draft: Draft, old?: Item): Draft {
  const url = draft.url ? cleanUrl(draft.url) : undefined;
  if (draft.url?.trim() && !url) throw new Error("That web address is not valid.");
  const secret = whole("A password or key", draft.secret, old?.secret); // exact, spaces included
  const totp = str(draft.totp, 2000);
  if (totp && !parseTotp(totp))
    throw new Error("The two-factor secret is not valid. Paste the setup key.");
  const kind = KINDS.includes(draft.kind) ? draft.kind : "login";
  if (kind === "codes") return cleanPool(draft, url, old);
  if (kind === "project") return cleanProject(draft, url, old);
  const issuer = kind === "key" ? issuerOf(secret, url, draft.issuer) : undefined;
  const title =
    str(draft.title, 200) ??
    issuerById(issuer)?.name ??
    (nameOf(url) || undefined);
  if (!title) throw new Error("Give it a name.");
  let expires = isDate(draft.expires) ? draft.expires : undefined;
  let expiresFrom = expires ? (draft.expiresFrom ?? "you") : undefined;
  // A JWT carries its own expiry date.
  const exp = !expires && secret && issuer === "jwt" ? readJwt(secret)?.exp : 0;
  if (exp) {
    expires = addDays(0, exp * 1000);
    expiresFrom = "issuer";
  }
  return {
    kind,
    title,
    url,
    urls: (draft.urls ?? [])
      .flatMap((u) => cleanUrl(u) ?? [])
      .filter((u) => u !== url)
      .slice(0, 200),
    username: str(draft.username, 300),
    usedBy: str(draft.usedBy, 1000),
    secret,
    totp,
    notes: whole("Notes", str(draft.notes, Infinity), old?.notes),
    tags: cleanTags(draft.tags),
    favorite: draft.favorite || undefined,
    via: draft.via?.filter((v) => v in SIGN_INS),
    doors: kind === "login" && draft.via?.length ? [...new Set(draft.doors)].slice(0, 20) : undefined,
    issuer,
    expires,
    expiresFrom,
    neverExpires: (!expires && draft.neverExpires) || undefined,
    noAgents: draft.noAgents || undefined,
    source: str(draft.source, 80),
    usedAt: draft.usedAt,
    changedAt: draft.changedAt,
    madeAfter: isDate(draft.madeAfter) ? draft.madeAfter : undefined,
  };
}

// A project has no secret of its own. Those stay in the entries that it uses.
function cleanProject(draft: Draft, url: string | undefined, old?: Item): Draft {
  const title = str(draft.title, 200) ?? (nameOf(url) || undefined);
  if (!title) throw new Error("Give it a name.");
  return {
    kind: "project",
    title,
    url,
    uses: cleanUses(draft.uses),
    folders: cleanFolders(draft.folders),
    notes: whole("Notes", str(draft.notes, Infinity), old?.notes),
    tags: cleanTags(draft.tags),
    favorite: draft.favorite || undefined,
    noAgents: draft.noAgents || undefined,
    source: str(draft.source, 80),
    usedAt: draft.usedAt,
  };
}

// The codes themselves go in and out through codes.ts.
function cleanPool(draft: Draft, url: string | undefined, old?: Item): Draft {
  const title = str(draft.title, 200);
  if (!title) throw new Error("Give it a name.");
  const place = "c0de-goes-here"; // an address with braces in it is not a clean one
  const link = str(draft.link, 1000) && cleanUrl(draft.link!.replaceAll("{code}", place))?.replaceAll(place, "{code}");
  if (draft.link?.trim() && !link) throw new Error("That link is not valid.");
  return {
    kind: "codes",
    title,
    url,
    link,
    message: str(draft.message, 2000),
    notes: whole("Notes", str(draft.notes, Infinity), old?.notes),
    tags: cleanTags(draft.tags),
    favorite: draft.favorite || undefined,
    noAgents: draft.noAgents || undefined,
    source: str(draft.source, 80),
    usedAt: draft.usedAt,
  };
}

export function saveItem(
  vault: Vault,
  draft: Draft,
  id?: string,
  now = Date.now(),
): Item {
  const old = id ? vault.items[id] : undefined;
  if (id && !old) throw new Error("This entry no longer exists.");
  const clean = cleanDraft(draft, old);
  const changed = old && old.secret !== clean.secret;
  const since = old ? inUseSince(old) : 0;
  const item: Item = {
    ...old,
    ...clean,
    title: clean.title!,
    tags: clean.tags!,
    id: old?.id ?? crypto.randomUUID(),
    source: old?.source ?? clean.source,
    usedAt: clean.usedAt ?? old?.usedAt,
    createdAt: old?.createdAt ?? now,
    updatedAt: Math.max(now, (old?.updatedAt ?? 0) + 1),
    changedAt: changed ? Math.max(now, since + 1) : (old ?? clean).changedAt,
  };
  if (changed) {
    // Only a later date is about the new password. An editor hands back the old one.
    if (clean.changedAt && clean.changedAt > since) item.changedAt = clean.changedAt;
    else delete item.madeAfter;
    if (old.secret) remember(item, { secret: old.secret, at: item.changedAt!, since });
    delete item.checkedAt;
    delete item.invalid;
    delete item.breached;
    item.history = item.history?.filter((h) => h.secret !== item.secret);
  }
  vault.items[item.id] = strip(item);
  if (old)
    for (const part of PART_NAMES) if (partOf(item, part) !== partOf(old, part)) touch(item, part);
  delete vault.gone[item.id];
  return item;
}

function strip(item: Item): Item {
  for (const key of Object.keys(item) as (keyof Item)[]) {
    const value = item[key];
    if (
      value === undefined ||
      (Array.isArray(value) && !value.length && key !== "tags")
    )
      delete item[key];
  }
  return item;
}

export const inUseSince = (item: Pick<Item, "changedAt" | "createdAt">) => item.changedAt ?? item.createdAt;

// One password known twice. The later one tells whether there is a question. At
// the same time, the copy without it means that somebody already answered.
const sameOld = (a: OldSecret, b: OldSecret): OldSecret => {
  const rank = (old: OldSecret) => [old.at, Number(!old.from), old.from ?? ""];
  const { from, ...last } = ahead(rank(a), rank(b)) ? a : b;
  delete last.since;
  return {
    ...last,
    ...(a.since !== undefined && b.since !== undefined && { since: Math.min(a.since, b.since) }),
    ...(from && { from }),
  };
};

// Keeps the ten newest passwords and the ten that were in use the longest, so a
// burst of changes never pushes out the one that worked for years. Those of the
// first version and of imports do not say since when, and all stay.
function trim(history: OldSecret[]): OldSecret[] {
  const known = new Map<string, OldSecret>();
  for (const old of history) {
    const twin = known.get(old.secret);
    known.set(old.secret, twin ? sameOld(twin, old) : old);
  }
  const minutes = (h: OldSecret) => Math.floor((h.at - h.since!) / 60_000);
  // A fixed order for equal times, so devices always agree.
  const byName = (a: OldSecret, b: OldSecret) => (a.secret < b.secret ? -1 : 1);
  const newest = [...known.values()].sort((a, b) => b.at - a.at || byName(a, b));
  const longest = newest
    .filter((h) => h.since !== undefined)
    .sort((a, b) => minutes(b) - minutes(a) || a.since! - b.since! || byName(a, b))
    .slice(0, 10);
  return newest.filter((h, i) => i < 10 || h.since === undefined || longest.includes(h));
}

export function remember(item: Item, old: OldSecret) {
  if (old.secret !== item.secret) item.history = trim([...(item.history ?? []), old]);
}

export const live = (vault: Vault): Item[] =>
  Object.values(vault.items).filter((item) => !item.deletedAt);

export function trashItem(vault: Vault, id: string, now = Date.now()) {
  const item = vault.items[id];
  if (!item) return;
  item.deletedAt = now;
  item.updatedAt = Math.max(now, item.updatedAt + 1);
  // Or CTRL would propose the same project again at once.
  for (const { place } of item.uses ?? []) dismissPlace(vault, place, now);
}

export function restoreItem(vault: Vault, id: string, now = Date.now()) {
  const item = vault.items[id];
  if (!item) return;
  delete item.deletedAt;
  item.updatedAt = Math.max(now, item.updatedAt + 1);
}

// Taking a capture back is a change of its own: the old version alone would lose
// against the copy on another device. A new entry only goes to the trash. What somebody
// changed since the capture stays as it is: `after` is how it left the entry.
export function undoItem(vault: Vault, id: string, before: Item | null, after?: Item, now = Date.now()) {
  if (!before) return trashItem(vault, id, now);
  const item = vault.items[id];
  if (!item) throw new Error("This entry no longer exists.");
  const same = (key: keyof Item) => textOf(item[key]) === textOf(after?.[key]);
  const back = Object.fromEntries((Object.keys({ ...item, ...before }) as (keyof Item)[]).map((key) => [key, !after || same(key) ? before[key] : item[key]])) as unknown as Item;
  const { checkedAt, invalid, breached, madeAfter } = back;
  strip(Object.assign(saveItem(vault, back, id, now), { checkedAt, invalid, breached, madeAfter }));
}

export function purgeItem(vault: Vault, id: string, now = Date.now()) {
  const item = vault.items[id];
  vault.gone[id] = Math.max(now, (item?.updatedAt ?? 0) + 1);
  delete vault.items[id];
}

export function addMade(vault: Vault, url: string, { secret, username, at, by, typed }: Omit<Made, "origin">) {
  const origin = parseSite(url)?.origin;
  if (!origin) throw new Error("That web address is not valid.");
  vault.made = {
    ...vault.made,
    [crypto.randomUUID()]: { secret, origin, ...(username && { username: username.slice(0, 300) }), at, ...(by && { by }), ...(typed && { typed }) },
  };
}

export function dropMade(vault: Vault, id: string, now = Date.now()) {
  if (!vault.made?.[id]) return;
  delete vault.made[id];
  vault.gone[id] = now; // or another device would bring it back
}

const madeHere = (vault: Vault, secret: string) => Object.values(vault.made ?? {}).find((made) => made.secret === secret && !made.typed);
export const isMade = (vault: Vault, secret: string) => Boolean(madeHere(vault, secret));

const madeByAge = (vault: Vault) =>
  Object.entries(vault.made ?? {}).sort(([x, a], [y, b]) => b.at - a.at || (x < y ? -1 : 1));
export const viewMade = (vault: Vault): MadeView[] =>
  madeByAge(vault).map(([id, { secret: _, ...made }]) => ({ id, ...made }));

const overdue = (vault: Vault, now: number) => Object.values(vault.items).filter(({ deletedAt }) => deletedAt && now - deletedAt > TRASH_DAYS * DAY);
export const hasOverdue = (vault: Vault, now = Date.now()) => overdue(vault, now).length > 0;

export function tidy(vault: Vault, now = Date.now()) {
  // Dated when the person deleted it, so a later change on another device still wins.
  for (const { id, deletedAt } of overdue(vault, now)) purgeItem(vault, id, deletedAt);
  for (const [id, at] of Object.entries(vault.gone))
    if (now - at > 400 * DAY) delete vault.gone[id];
  const held = new Set(
    Object.values(vault.items).flatMap((i) => [i.secret, ...(i.history ?? []).map((h) => h.secret)]),
  );
  const count = { yours: 0, programs: 0 };
  for (const [id, made] of madeByAge(vault)) {
    const pile = made.by ? "programs" : "yours";
    if (now - made.at > MADE_DAYS * DAY || held.has(made.secret) || ++count[pile] > MADE_MAX[pile]) dropMade(vault, id, now);
  }
  if (vault.made && !Object.keys(vault.made).length) delete vault.made;
  for (const item of Object.values(vault.items)) {
    // CTRL 2.1 knows no codes, so a pool that is edited there turns into a login.
    if (item.codes && item.kind !== "codes") {
      item.kind = "codes";
      item.updatedAt = Math.max(now, item.updatedAt + 1);
      touch(item, "kind");
    }
    if (item.uses && item.kind !== "project") {
      item.kind = "project"; // the same, with CTRL 2.3
      item.updatedAt = Math.max(now, item.updatedAt + 1);
      touch(item, "kind");
    }
    tidyCodes(item, now);
  }
  tidyPlaces(vault, now);
  joinPools(vault);
  tidyIcons(vault);
}

// --- What AIs never get ----------------------------------------------------

// Whoever has the key to the file that all devices share can take that file away. So it is
// closed to AIs, whatever its entry says.
export const isForSync = (vault: Vault, item: Pick<Item, "secret">) => Boolean(vault.sync?.token && item.secret === vault.sync.token);
export const isClosed = (vault: Vault, item: Item) => Boolean(item.noAgents) || isForSync(vault, item);

// CTRL 2.2 does not know that an entry can be closed, and would drop it from that file. CTRL 2.3
// does not know projects, and would lose one side when two devices change one. CTRL 2.4 does not
// know keys on phones, and would drop one or bring back one that was taken away. CTRL 2.8 does not
// know that a vault can get another key, and would drop the former ones. So a vault with such a
// thing says in its header that it needs a newer CTRL.
export function formatOf(vault: Vault, phones?: object): 1 | 2 | 3 | 4 | 5 {
  if (vault.former) return 5;
  if (phones) return 4;
  const items = Object.values(vault.items);
  if (vault.places || items.some(({ kind, doors, edited }) => kind === "project" || doors || edited?.doors)) return 3;
  return items.some((item) => item.noAgents || item.edited?.noAgents) ? 2 : 1;
}

// --- Projects --------------------------------------------------------------

const PLACES = 200;
const hasPlace = (vault: Vault, place: string) => live(vault).some((item) => item.kind === "project" && item.uses?.some((used) => used.place === place));

function dismissPlace(vault: Vault, place: string | undefined, now = Date.now()) {
  if (place && vault.places?.[place]) vault.places[place] = { at: now, dismissed: true };
}

// Those that somebody waved away stay, or they would come back with the next visit.
function tidyPlaces(vault: Vault, now: number) {
  const all = Object.entries(vault.places ?? {}).sort(([x, a], [y, b]) => b.at - a.at || (x < y ? -1 : 1));
  if (!all.length) return void delete vault.places;
  const open = all.filter(([, place]) => !place.dismissed).slice(0, PLACES);
  const closed = all.filter(([, place]) => place.dismissed && now - place.at < 800 * DAY).slice(0, 5 * PLACES);
  vault.places = Object.fromEntries([...open, ...closed]);
}

export interface Sighting {
  url: string;
  title: string;
  username?: string;
  mine: boolean; // the page says that it is theirs, which matters where anybody can look at it
  at: number;
}
// Somebody has a page of their project open on a platform. Tells whether that is news.
export function notePlace(vault: Vault, { url, title, username, mine, at }: Sighting): boolean {
  const place = placeOf(url, title, nameOf(url));
  if (!place || (place.open && !mine) || isNever(vault, url)) return false;
  // A project that was made from a folder knows only an address. Here is what it is called.
  if (hasPlace(vault, place.url)) {
    const unnamed = place.name ? live(vault).filter((item) => item.kind === "project" && item.uses?.some((used) => used.place === place.url && !used.name)) : [];
    for (const item of unnamed) saveItem(vault, { ...item, uses: item.uses!.map((used) => (used.place === place.url ? { name: place.name, ...used } : used)) }, item.id, at);
    return unnamed.length > 0;
  }
  const old = vault.places?.[place.url];
  const account = likelyAccount(live(vault), place.url, username)?.id;
  if (old && (old.dismissed || ((!place.name || old.name === place.name) && (!account || old.item === account)))) return false;
  vault.places = { ...vault.places, [place.url]: { ...old, ...(place.name && { name: place.name }), ...(account && { item: account }), at: old?.at ?? at } };
  return true;
}

export const openPlaces = (vault: Vault): NoticedView[] =>
  Object.entries(vault.places ?? {})
    .filter(([place, { dismissed }]) => !dismissed && !hasPlace(vault, place))
    .map(([place, { dismissed: _, ...noticed }]) => ({ ...noticed, place, what: placeOf(place)?.what ?? "Project" }))
    .sort((a, b) => b.at - a.at);

export function dismissPlaces(vault: Vault, places: string[]) {
  for (const place of places) dismissPlace(vault, place);
}

function projectOf(vault: Vault, id: string): Item {
  const project = vault.items[id];
  if (project?.kind !== "project" || project.deletedAt) throw new Error("This project no longer exists.");
  return project;
}

// A new project, or more for one that is there. Nothing in it goes away.
export function keepProject(vault: Vault, { id, title, url, uses, folders }: ProjectDraft, now = Date.now()): string {
  const old = id ? projectOf(vault, id) : undefined;
  const all = { url: old?.url ?? url, uses: [...(old?.uses ?? []), ...(uses ?? [])], folders: [...(old?.folders ?? []), ...(folders ?? [])] };
  return saveItem(vault, { ...(old ?? { kind: "project", title, tags: [] }), ...all }, id, now).id;
}

export function dropUse(vault: Vault, id: string, used: Pick<Used, "item" | "place">, now = Date.now()) {
  const project = projectOf(vault, id);
  saveItem(vault, { ...project, uses: project.uses?.filter((one) => usedKey(one) !== usedKey(used)) }, id, now);
  dismissPlace(vault, used.place, now);
}

// --- Finding items for a page ---------------------------------------------

export function forPage(vault: Vault, url: string | undefined): Item[] {
  const page = parseSite(url);
  if (!page) return [];
  return live(vault)
    .filter((item) => item.kind === "login")
    .map((item) => ({ item, level: itemMatch(item, page) }))
    .filter(({ level }) => level > 0)
    .sort(
      (a, b) =>
        b.level - a.level || (b.item.usedAt ?? 0) - (a.item.usedAt ?? 0),
    )
    .map(({ item }) => item);
}

export function isNever(vault: Vault, url: string | undefined): boolean {
  const page = parseSite(url);
  // Answers from before some names counted as shared are kept under their owner.
  return Boolean(page && (vault.never[page.site] ?? vault.never[page.owner])?.on);
}

// The last answer counts, also when the clock of the device that gave the one before is ahead.
const answerNever = (vault: Vault, site: string, on: boolean) =>
  void (vault.never[site] = { on, at: Math.max(Date.now(), (vault.never[site]?.at ?? 0) + 1) });
export function setNever(vault: Vault, url: string) {
  const page = parseSite(url);
  if (page) answerNever(vault, page.site, true);
}
export const neverSites = (vault: Vault): string[] => Object.keys(vault.never).filter((site) => vault.never[site]!.on).sort();
export function askAgain(vault: Vault, site: string) {
  if (Object.hasOwn(vault.never, site)) answerNever(vault, site, false);
}

// --- Automatic capture -----------------------------------------------------

const sameName = (a?: string, b?: string) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export interface LoginEvent {
  type: "login";
  url: string;
  username?: string;
  secret: string;
  at: number;
  unsure?: boolean; // sealed before the site said whether it accepts the password
  asked?: boolean; // CTRL asked about it, and nobody answered
  fresh?: boolean; // the page asked for a new password, twice or next to the old one
  old?: string; // what stood in the field for the old one
  by?: Driver; // a program entered it, and the person has not said whether to save it
}
export interface SignInEvent {
  type: "signin";
  url: string;
  via: SignIn;
  username?: string;
  at: number;
  by?: Driver; // as with a login
}
export interface SeenEvent {
  type: "seen";
  url: string;
  username?: string;
  at: number;
}
export interface KeyEvent {
  type: "key";
  url: string;
  secret: string;
  username?: string; // the other half of an AWS key
  issuer?: string;
  expires?: string;
  at: number;
  by?: Driver; // a program worked there. It is saved all the same, because its maker shows it once
}
export type Capture = LoginEvent | SignInEvent | SeenEvent | KeyEvent;

export type Plan =
  | { action: "none" | "used"; id?: string; draft?: Draft } // `draft`: its page has HTTPS by now
  | { action: "create"; draft: Draft }
  | { action: "update"; id: string; draft: Draft }; // only what changes

// Who made a key. Some servers hand out keys of the same shape as a public
// service, so for those the page decides.
export function makerOf(event: KeyEvent) {
  const issuer = issuerById(event.issuer);
  const unknown = issuer?.id === "jwt" || (issuer?.shared && !isHome(issuer, event.url));
  return unknown ? undefined : issuer;
}

// What CTRL saves by itself, or takes from a file, is closed to AIs where another entry is,
// in the trash too: nobody has said anything else about this account or this maker's keys.
export function staysClosed(vault: Vault, url: string | undefined, issuer?: string): true | undefined {
  const page = parseSite(url);
  // Without HTTPS it is still the same site.
  return Object.values(vault.items).some((item) => item.noAgents && ((issuer && item.issuer === issuer) || (page && itemMatch(item, { ...page, secure: true }) > 0))) || undefined;
}

const loginPage = (url: string) => {
  const u = new URL(url);
  return u.origin + (u.pathname === "/" ? "/" : u.pathname);
};

// Decides what a captured event means. Nothing is written here, so the same
// plan serves both "save automatically" and "ask me first".
export function planCapture(vault: Vault, event: Capture): Plan {
  const page = parseSite(event.url);
  // Nobody else knows a password CTRL made, so "never" does not stop that one.
  const made = event.type === "login" ? madeHere(vault, event.secret) : undefined;
  if (!page || (isNever(vault, event.url) && !made)) return { action: "none" };

  if (event.type === "key") {
    const known = live(vault).find((i) => i.secret === event.secret);
    if (known) {
      if (event.expires && !known.expires)
        return {
          action: "update",
          id: known.id,
          draft: { kind: "key", expires: event.expires, expiresFrom: "page" },
        };
      return { action: "none", id: known.id };
    }
    const maker = makerOf(event);
    return {
      action: "create",
      draft: {
        kind: "key",
        title: `${maker?.name ?? nameOf(event.url)} key`,
        url: maker?.manage ?? loginPage(event.url),
        username: event.username,
        secret: event.secret,
        issuer: maker?.id,
        expires: event.expires,
        expiresFrom: event.expires ? "page" : undefined,
        noAgents: staysClosed(vault, event.url, maker?.id),
        source: "Detected",
        tags: [],
      },
    };
  }

  // Only the very same host changes a saved entry. On another host of the site the
  // same name often belongs to another system, such as mail and VPN of a company.
  const mine = forPage(vault, event.url);
  const here = mine.filter((item) => itemMatch(item, page) === 3);
  const close = mine.filter((item) => itemMatch(item, page) >= 2);
  // Named after the address, because a page can call itself anything.
  const title = close.length && !here.length ? page.host : nameOf(event.url);
  const named = (item: Item) => sameName(item.username, event.username);
  // Somebody signs in with HTTPS on a host that the entry knows only without it. This page takes
  // the place of that address, or the password of today would go there as well.
  const moved = ({ url, urls = [] }: Item) => {
    const all = [url, ...urls].flatMap((one) => one ?? []);
    const same = all.filter((one) => parseSite(one)?.host === page.host);
    if (!page.secure || page.local || same.some((one) => parseSite(one)?.secure)) return undefined;
    const [first, ...more] = new Set(all.map((one) => (same.includes(one) ? loginPage(event.url) : one)));
    return { url: first, urls: more };
  };

  if (event.type === "login") {
    // A login says since when CTRL knows a password, but not how old it is.
    const madeAfter = made || event.fresh ? addDays(-1, made?.at ?? event.at) : undefined;
    const age = madeAfter && { madeAfter };
    const holds = (item: Item) =>
      item.secret === event.secret && (!event.username || named(item));
    const known = here.find(holds);
    const pages = known && moved(known);
    if (known) return { action: "used", id: known.id, ...(pages && { draft: { kind: "login", ...pages } }) };
    // Without a visible username, only a single candidate is safe to update. The old password can tell
    // which one that is.
    const fit = here.length > 1 && event.old ? here.filter((item) => item.secret === event.old) : here;
    const account =
      here.find((item) => event.username && named(item)) ??
      (!event.username && fit.length === 1 ? fit[0] : undefined);
    if (account)
      return {
        action: "update",
        id: account.id,
        draft: { kind: "login", secret: event.secret, changedAt: event.at, ...age, ...moved(account) },
      };
    const elsewhere = mine.find(holds);
    if (elsewhere) return { action: "used", id: elsewhere.id };
    // Same password, saved before without a name: complete it.
    const unnamed = here.find(
      (item) => !item.username && (!item.secret || item.secret === event.secret),
    );
    if (unnamed)
      return {
        action: "update",
        id: unnamed.id,
        draft: { kind: "login", username: event.username, secret: event.secret, ...age, ...moved(unnamed) },
      };
    return {
      action: "create",
      draft: {
        kind: "login",
        title,
        url: loginPage(event.url),
        username: event.username,
        secret: event.secret,
        changedAt: event.at,
        ...age,
        noAgents: staysClosed(vault, event.url),
        source: "Detected",
        tags: [],
      },
    };
  }

  if (event.type === "signin") {
    const fits = (item: Item) => !event.username || named(item) || !item.username;
    const known = [...here, ...close].find((item) => fits(item) && item.via?.includes(event.via));
    if (known) return { action: "used", id: known.id };
    const account = here.find(fits);
    if (account)
      return {
        action: "update",
        id: account.id,
        draft: {
          kind: "login",
          via: [...(account.via ?? []), event.via],
          username: account.username ?? event.username,
        },
      };
    return {
      action: "create",
      draft: {
        kind: "login",
        title,
        url: loginPage(event.url),
        username: event.username,
        via: [event.via],
        noAgents: staysClosed(vault, event.url),
        source: "Detected",
        tags: [],
      },
    };
  }

  return { action: close.length ? "used" : "none" };
}

// --- Renewing a key ------------------------------------------------------------

// Any company can hand out a JWT, so for those only the address counts.
const sameMaker = (item: Item, event: KeyEvent): boolean => {
  const maker = issuerOf(event.secret, event.url, event.issuer);
  const page = parseSite(event.url);
  return item.issuer && maker && maker !== "jwt" ? item.issuer === maker : Boolean(page && itemMatch(item, page) >= 2);
};

// Whether this is where keys are made: the maker's console, or the part of its site
// that has the page for keys. On other parts strangers write too, as on GitHub. For an
// entry it can also be that part of its own site.
const CONSOLE = /^https:\/\/(?:admin|aistudio|console|dash|dashboard|platform)\./;
const areaOf = (url: string) => new URL(url).pathname.match(/^\/(?:-\/)?[^/]*/)?.[0];
const sameArea = (url: string | undefined, event: KeyEvent) => Boolean(url && areaOf(url) === areaOf(event.url));
export function isMakers(event: KeyEvent): boolean {
  const maker = makerOf(event);
  return Boolean(maker && isHome(maker, event.url) && (CONSOLE.test(event.url) || sameArea(maker.manage, event)));
}
export function isDesk(item: Omit<Item, "codes">, event: KeyEvent): boolean {
  const page = parseSite(event.url);
  return Boolean(page && (isMakers(event) || (matchLevel(item.url, page) >= 2 && sameArea(item.url, event))));
}

// A new key was made for the entry somebody is renewing: it goes in there, with
// its own date. The old one stays in the history.
export function planRenewal(vault: Vault, event: KeyEvent, id: string): Plan | null {
  const old = vault.items[id];
  if (!old?.secret || old.deletedAt || old.kind !== "key" || !sameMaker(old, event)) return null;
  if (live(vault).some((i) => i.secret === event.secret)) return null;
  return {
    action: "update",
    id,
    draft: {
      kind: "key",
      secret: event.secret,
      username: event.username ?? old.username,
      expires: event.expires,
      expiresFrom: event.expires ? "page" : undefined,
      neverExpires: undefined,
    },
  };
}

// The key that a new one most likely replaces: refused, over or soon over.
export function outworn(vault: Vault, event: KeyEvent, now = Date.now()): Item | undefined {
  const left = (item: Item) => (item.invalid ? -Infinity : item.expires ? daysUntil(item.expires, now) : Infinity);
  return live(vault)
    .filter((i) => i.kind === "key" && i.secret && i.secret !== event.secret && left(i) <= 30 && sameMaker(i, event))
    .sort((a, b) => (left(a) === left(b) ? (a.id < b.id ? -1 : 1) : left(a) < left(b) ? -1 : 1))[0];
}

// A key that was saved on its own takes the place of an older one. What somebody wrote
// about the new one meanwhile stays, and so does that it is closed to AIs.
export function replaceKey(vault: Vault, id: string, by: string, now = Date.now()): Item {
  const [old, fresh] = [vault.items[id], vault.items[by]];
  if (!old || !fresh?.secret || id === by) throw new Error("This entry no longer exists.");
  const { secret, expires, expiresFrom, neverExpires, checkedAt, invalid } = fresh;
  const join = (a: string | undefined, b: string | undefined, between: string) => (b && !a?.includes(b) ? [a, b].filter(Boolean).join(between) : a);
  const places = join(old.usedBy, fresh.usedBy, "\n");
  const room = !places || places.length <= 1000;
  const rest = [fresh.notes, fresh.totp && old.totp && fresh.totp !== old.totp && `Another two-factor code: ${fresh.totp}`, !room && `Used by: ${fresh.usedBy}`];
  const more = {
    notes: rest.reduce<string | undefined>((notes, text) => join(notes, text || undefined, "\n\n"), old.notes),
    usedBy: room ? places : old.usedBy,
    totp: old.totp ?? fresh.totp,
    tags: union(old.tags, fresh.tags),
    favorite: old.favorite || fresh.favorite,
    noAgents: old.noAgents || fresh.noAgents,
  };
  const item = saveItem(vault, { ...old, ...more, secret, username: fresh.username ?? old.username, expires, expiresFrom, neverExpires }, id, now);
  Object.assign(item, checkedAt && { checkedAt }, invalid && { invalid });
  for (const project of live(vault))
    if (project.uses?.some((used) => used.item === by))
      saveItem(vault, { ...project, uses: project.uses.map((used) => (used.item === by ? { ...used, item: id } : used)) }, project.id, now);
  purgeItem(vault, by, now);
  return item;
}

// How many days it was good for, so the next date can be suggested.
export function usualDays(item: Pick<Item, "expires" | "changedAt" | "createdAt">): number | undefined {
  if (!item.expires) return undefined;
  const days = daysUntil(item.expires, inUseSince(item));
  return [30, 60, 90, 180, 365, 730].find((usual) => Math.abs(usual - days) <= 3);
}

export function applyPlan(vault: Vault, plan: Plan, at = Date.now()) {
  const saved =
    plan.action === "create"
      ? saveItem(vault, plan.draft)
      : plan.draft
        ? saveItem(vault, { ...vault.items[plan.id!], ...plan.draft }, plan.id)
        : null;
  const item = saved ?? (plan.action === "used" ? vault.items[plan.id ?? ""] : undefined);
  if (item) item.usedAt = Math.max(item.usedAt ?? 0, at);
  return plan.action === "used" ? null : saved; // nothing that anybody has to hear of
}

// No page says whose new password it is. It can be a PIN, or the one for a database or for a link. It is
// the next one of a login when the form asked for the old one and got what is saved there.
const PIN = /^\d{1,8}$/;
export const isPin = (secret: string, saved = "") => PIN.test(secret) && !PIN.test(saved);
export const isNext = ({ secret, old }: LoginEvent, saved?: string) => old !== undefined && old === saved && !isPin(secret, saved);

// A capture that waited while CTRL was locked, or for an answer that never came. Nobody can be asked
// about it any more, so in doubt the password joins the history as a question. Returns the entry that
// it made or changed.
export function applySealed(vault: Vault, event: Exclude<Capture, SeenEvent>, ask: boolean): { id: string; isNew: boolean } | undefined {
  if (isNever(vault, event.url)) return undefined;
  const plan = planCapture(vault, event);
  const item = plan.action === "update" ? vault.items[plan.id] : undefined;
  const other = event.type === "login" && item?.secret && item.secret !== event.secret;
  const asked = event.type === "login" && event.asked;
  if (!other && event.type !== "key" && (event.by || asked) && plan.action !== "used") return void keepAsked(vault, event);
  if (!other || event.type !== "login" || (!ask && !event.unsure && !event.by && event.at > inUseSince(item!) && isNext(event, item!.secret))) {
    const saved = applyPlan(vault, plan, event.at);
    return saved ? { id: saved.id, isNew: plan.action === "create" } : undefined;
  }
  const known = item!.history?.find((h) => h.secret === event.secret);
  if (known && (known.from || event.unsure || event.by || event.at <= inUseSince(item!))) return undefined;
  // Whoever keeps it later answers without this page, so the entry moves there now.
  const { url, urls } = plan.draft!;
  const kept = url ? saveItem(vault, { ...item!, url, urls }, item!.id) : item!;
  remember(kept, { secret: event.secret, at: event.at, since: event.at, from: asked ? "Typed on the site" : "Noticed while locked" });
  kept.updatedAt++;
  return undefined;
}

// What a program entered makes no entry and completes none until the person says so, and neither does
// a new password about which nobody answered. A password waits with those that CTRL made, and a site
// with the others that were noticed.
function keepAsked(vault: Vault, event: LoginEvent | SignInEvent) {
  if (event.type === "signin") return void noteSeen(vault, { type: "seen", url: event.url, username: event.username, at: event.at });
  const known = live(vault).some((item) => item.secret === event.secret) || Object.values(vault.made ?? {}).some((made) => made.secret === event.secret);
  if (!known) addMade(vault, event.url, { ...event, typed: true });
}

// --- Accounts that were noticed ---------------------------------------------
//
// What stands here is a proposal. A page can say anything, so it makes no entry and changes none
// until the person says so.

// An account that somebody kept while the site had not yet said whose it is.
export const FOUND = "Found while browsing";
export const isNameless = (item: Pick<Item, "source" | "username" | "secret" | "totp">) => item.source === FOUND && !item.username && !item.secret && !item.totp;
export interface FoundView extends Found {
  kept?: string; // the entry that waits for this name
}

// Only what the vault does not have: another site, or the name of an account that was kept
// without one. The very same host has to say that name.
function asNews(vault: Vault, found: Found): FoundView | undefined {
  const page = parseSite(found.origin);
  // Without encryption anybody on the way can write such a page. An entry for its address would
  // offer there what is meant for the real one.
  if (!page?.secure || page.local || isNever(vault, found.origin)) return undefined;
  const mine = forPage(vault, found.origin);
  if (!mine.length) return found;
  const kept = mine.find((item) => isNameless(item) && itemMatch(item, page) === 3);
  return kept && found.username && !mine.some((item) => sameName(item.username, found.username)) ? { ...found, kept: kept.id } : undefined;
}

// A site changes its name at most once a day, so that no page can make CTRL write on and on.
export function noteSeen(vault: Vault, event: SeenEvent): boolean {
  const page = parseSite(event.url);
  if (!page) return false;
  const found = { origin: page.origin, title: page.site, username: str(event.username, 300), at: event.at };
  const old = vault.found[page.site];
  if (!asNews(vault, found) || (old && (old.dismissed || !found.username || sameName(old.username, found.username)))) return false;
  if (old?.username && event.at - old.at < DAY) return false;
  vault.found[page.site] = found;
  return true;
}

export const openFound = (vault: Vault): FoundView[] =>
  Object.values(vault.found)
    .flatMap((found) => (found.dismissed ? [] : (asNews(vault, found) ?? [])))
    .map((found) => ({ ...found, title: nameOf(found.origin) }))
    .sort((a, b) => b.at - a.at);

// --- Merging devices -------------------------------------------------------

const newer = <T extends object>(a: T, b: T, at: (x: T) => number) => {
  const d = at(a) - at(b);
  if (d) return d > 0 ? a : b;
  // Same moment: any fixed rule works as long as both devices use it.
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
};

// An entry is merged part by part. Each part keeps the times of its edits, those
// of earlier edits included. So when one side has seen the other's last edit, its
// version wins, even if it removed something. When neither has, both changed the
// part on their own, and as much as possible of both stays.
const PARTS = {
  title: ["title"],
  kind: ["kind", "issuer"],
  url: ["url", "urls"],
  username: ["username"],
  usedBy: ["usedBy"],
  totp: ["totp"],
  notes: ["notes"],
  tags: ["tags"],
  favorite: ["favorite"],
  via: ["via"],
  doors: ["doors"],
  uses: ["uses"],
  folders: ["folders"],
  link: ["link"],
  message: ["message"],
  expires: ["expires", "expiresFrom", "neverExpires"],
  noAgents: ["noAgents"],
} as const satisfies Record<string, readonly (keyof Item)[]>;
export type Part = keyof typeof PARTS;
// A field that is in neither list would be lost in a merge. Then this does not compile.
type Apart = "id" | "codes" | "secret" | "history" | "source" | "edited" | "checkedAt" | "invalid" | "breached" | "madeAfter" | "createdAt" | "updatedAt" | "changedAt" | "usedAt" | "deletedAt";
true satisfies [Exclude<keyof Item, (typeof PARTS)[Part][number] | Apart>] extends [never] ? true : never;
const PART_NAMES = Object.keys(PARTS) as Part[];
const EDITS = 20; // times kept per part

const partOf = (item: Item, part: Part) =>
  JSON.stringify(PARTS[part].map((key) => item[key as keyof Item] ?? null));

export function touch(item: Item, part: Part) {
  item.edited = { ...item.edited, [part]: [...(item.edited?.[part] ?? []), item.updatedAt].slice(-EDITS) };
}

const ahead = (a: (number | string)[], b: (number | string)[]): boolean => {
  const i = a.findIndex((value, n) => value !== b[n]);
  return i < 0 || a[i]! > b[i]!;
};
const union = <T>(a: T[] = [], b: T[] = []): T[] => [...new Set([...a, ...b])];

const take = (item: Item, part: Part): Partial<Item> => Object.fromEntries(PARTS[part].map((key) => [key, item[key as keyof Item]]));

// Whose version of a part counts first. There is a second one when neither side has seen the last
// edit of the other, or when both have seen the same.
function sides(a: Item, b: Item, part: Part): { first: Item; second?: Item; alone?: boolean } {
  const edits = (item: Item) => item.edited?.[part] ?? [];
  const saw = (one: number[], other: number[]) =>
    other.every((t) => one.includes(t) || (one.length === EDITS && t < one[0]!));
  const full = (item: Item) => PARTS[part].some((key: keyof Item) => (Array.isArray(item[key]) ? item[key].length : item[key]));

  const [seen, seenBack] = [saw(edits(a), edits(b)), saw(edits(b), edits(a))];
  if (seen !== seenBack) return { first: seen ? a : b };
  const rank = (item: Item) => [Number(Boolean(full(item))), edits(item).at(-1) ?? 0, item.updatedAt, partOf(item, part)];
  const [first, second] = ahead(rank(a), rank(b)) ? [a, b] : [b, a];
  return { first, second, alone: !seen };
}

// Two devices can put a name into the same entry before they hear of each other, and those are two
// accounts. The first one stays in the entry, and the other one gets its own.
function twoAccounts(a: Item, b: Item): [Item, Item] | undefined {
  const { first, second, alone } = sides(a, b, "username");
  return alone && first.username && second?.username && !sameName(first.username, second.username) ? [first, second] : undefined;
}
// The same one on every device, whoever hears of the other first.
function ownEntry(item: Item): Item {
  let hash = 0x811c9dc5;
  for (const char of item.username!.trim().toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
  return { ...item, id: item.id.slice(0, -8) + (hash >>> 0).toString(16).padStart(8, "0") };
}
// A device that has not heard of that goes on with the name it gave, so what it changed belongs to
// the entry of that name.
function movedEntry(vault: Vault, other: Vault, id: string): Item | undefined {
  const own = vault.items[id]?.username ? ownEntry(vault.items[id]) : undefined;
  const knows = ({ items, gone }: Vault) => Boolean(own && (items[own.id] || gone[own.id]));
  return knows(other) && !knows(vault) ? own : undefined;
}

function mergePart(a: Item, b: Item, part: Part): Partial<Item> {
  const { first, second } = sides(a, b, part);
  if (!second) return take(first, part);
  if (part === "tags") return { tags: union(first.tags, second.tags) };
  if (part === "via") return { via: union(first.via, second.via) };
  if (part === "doors") return { doors: union(first.doors, second.doors) };
  if (part === "uses") return { uses: cleanUses([...(first.uses ?? []), ...(second.uses ?? [])]) };
  if (part === "folders") return { folders: union(first.folders, second.folders) };
  if (part === "url") {
    const every = ({ url, urls = [] }: Item) => (url ? [url, ...urls] : urls);
    const [url, ...urls] = union(every(first), every(second));
    return { url, urls };
  }
  if (part === "notes" && first.notes) {
    const more = (second.notes ?? "").split(/\n{2,}/).filter((text) => !first.notes!.includes(text));
    return { notes: [first.notes, ...more].join("\n\n") };
  }
  return take(first, part);
}

export function mergeItem(a: Item, b: Item): Item {
  const most = (x?: number, y?: number) => (x === undefined ? y : y === undefined ? x : Math.max(x, y));
  const same = a.secret === b.secret;
  const two = twoAccounts(a, b);
  // The password goes by its own date, and the other one stays in history. That of another account
  // never comes to this name.
  const age = (item: Item) => [inUseSince(item), item.updatedAt, item.secret ?? "", item.changedAt ?? 0];
  const [win, lose] = two ?? (ahead(age(a), age(b)) ? [a, b] : [b, a]);
  // After one check the later edit counts: it may have taken the answer back.
  const checked = (item: Item) => [item.checkedAt ?? 0, item.updatedAt, Number(item.invalid ?? false)];
  const facts = same && ahead(checked(lose), checked(win)) ? lose : win;
  const history = [...(a.history ?? []), ...(b.history ?? [])];
  if (lose.secret && !history.some((h) => h.secret === lose.secret))
    history.push({ secret: lose.secret, at: inUseSince(win), since: inUseSince(lose) });

  const out: Item = {
    ...newer({ ...a, usedAt: 0 }, { ...b, usedAt: 0 }, (i) => i.updatedAt),
    source: [a.source ?? "", b.source ?? ""].sort().at(-1) || undefined,
    codes: mergeCodes(a.codes, b.codes),
    secret: win.secret,
    changedAt: two ? Math.max(inUseSince(a), inUseSince(b)) : win.changedAt,
    checkedAt: facts.checkedAt,
    invalid: facts.invalid,
    breached: same ? most(a.breached, b.breached) : win.breached,
    madeAfter: same ? [a.madeAfter ?? "", b.madeAfter ?? ""].sort().at(-1) || undefined : win.madeAfter,
    history: trim(history.filter((h) => h.secret !== win.secret)),
    createdAt: Math.min(a.createdAt, b.createdAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt) + Number(Boolean(two)), // the device of the other one has to take this
    usedAt: most(a.usedAt, b.usedAt),
    // A later change brings an entry back from the trash.
    deletedAt:
      two ? win.deletedAt
      : a.updatedAt === b.updatedAt
        ? most(a.deletedAt, b.deletedAt)
        : (a.updatedAt > b.updatedAt ? a : b).deletedAt,
    edited: {},
  };
  for (const part of PART_NAMES) {
    Object.assign(out, two ? take(win, part) : mergePart(a, b, part));
    const edits = union(a.edited?.[part], b.edited?.[part]).sort((x, y) => x - y).slice(-EDITS);
    if (edits.length) out.edited![part] = edits;
    if (two && partOf(a, part) !== partOf(b, part)) touch(out, part);
  }
  if (!Object.keys(out.edited!).length) delete out.edited;
  return strip(out);
}

function mergeMap<T extends object>(
  a: Record<string, T>,
  b: Record<string, T>,
  join: (a: T, b: T) => T,
): Record<string, T> {
  const out: Record<string, T> = { ...a };
  for (const [id, value] of Object.entries(b))
    out[id] = out[id] ? join(out[id], value) : value;
  return out;
}

// Whoever has an old copy can write any time next to a sync. One that is none, or that nobody could get
// past any more, counts for nothing. Else a new token would not end what they did.
export const syncAt = (sync?: SyncConfig) => (typeof sync?.at === "number" && sync.at < Date.now() + 36_500 * 86_400_000 ? sync.at : 0);

// Where the sync was before `repo`. An old token may still get there. The shared file can say anything,
// so only what can be a name counts.
export const formerRepos = (repo: string, ...names: unknown[]): string[] =>
  union(names.flat()).filter((one): one is string => typeof one === "string" && /^[\w.-]+\/[\w.-]+$/.test(one) && one.toLowerCase() !== repo.toLowerCase());

// The keys of before, in the same order on every device. What is none would stop whoever tries them
// one by one.
export const formerKeys = (...keys: unknown[]): string[] =>
  [...new Set(keys.flat())].filter((one): one is string => typeof one === "string" && /^[A-Za-z0-9+/]{43}=$/.test(one)).sort();

export function mergeVaults(a: Vault, b: Vault): Vault {
  const gone: Record<string, number> = { ...a.gone };
  for (const [id, at] of Object.entries(b.gone))
    gone[id] = Math.max(gone[id] ?? 0, at);
  const [mine, theirs] = [{ ...a.items }, { ...b.items }];
  const apart: Item[] = []; // what goes to an entry of its own
  for (const id of Object.keys({ ...a.items, ...b.items })) {
    const [own, others] = [movedEntry(a, b, id), movedEntry(b, a, id)];
    if (own && !others) (delete mine[id], apart.push(own));
    else if (others && !own) (delete theirs[id], apart.push(others));
    else if (a.items[id] && b.items[id]) {
      const [, second] = twoAccounts(a.items[id], b.items[id]) ?? [];
      if (second) apart.push(ownEntry(second));
    }
  }
  const items = mergeMap(mine, theirs, mergeItem);
  for (const own of apart) items[own.id] = items[own.id] ? mergeItem(items[own.id]!, own) : own;
  for (const [id, at] of Object.entries(gone)) {
    if (!items[id]) continue;
    if (items[id].updatedAt <= at) delete items[id];
    else delete gone[id];
  }
  const made = mergeMap(a.made ?? {}, b.made ?? {}, (x, y) => newer(x, y, (m) => m.at));
  for (const id of Object.keys(gone)) delete made[id];
  const icons = mergeIcons(a.icons, b.icons);
  const waved = <T extends { dismissed?: boolean; at: number }>(x: T, y: T) => (x.dismissed !== y.dismissed ? (x.dismissed ? x : y) : newer(x, y, (one) => one.at));
  const places = mergeMap(a.places ?? {}, b.places ?? {}, waved);
  const sync =
    a.sync && b.sync ? newer(a.sync, b.sync, syncAt) : (a.sync ?? b.sync);
  // Nobody takes one out: whoever has an old copy could do that in the shared file, and then a token that
  // still works there would go unnoticed.
  const before = sync ? formerRepos(sync.repo, a.sync?.before, b.sync?.before).sort() : [];
  const former = formerKeys(a.former, b.former);
  return structuredClone({
    v: 1,
    items,
    gone,
    found: mergeMap(a.found, b.found, waved),
    never: mergeMap(a.never, b.never, (x, y) => newer(x, y, (n) => n.at)),
    ...(Object.keys(made).length ? { made } : {}),
    ...(Object.keys(places).length ? { places } : {}),
    ...(Object.keys(icons).length ? { icons } : {}),
    inboxPrivate: a.inboxPrivate,
    ...(a.secretKey ? { secretKey: a.secretKey } : {}),
    ...(sync ? { sync: { ...sync, ...(before.length && { before }) } } : {}),
    ...(former.length ? { former } : {}),
  } satisfies Vault);
}

// Two vaults with the same fingerprint need no upload. Time of last use is left
// out, so opening a site does not cause sync traffic. Icons travel with the next
// real change, because every upload stays in the repository's history. CTRL 2.2 may
// take another `madeAfter`, and then two devices would upload in turns for ever. Who
// changes it changes `updatedAt` as well, so it is left out too.
export const fingerprint = (vault: Vault): string => textOf(vault, ["usedAt", "icons", "madeAfter"]);

// --- What needs attention --------------------------------------------------

export type Issue =
  | "expired"
  | "expiring"
  | "invalid"
  | "breached"
  | "exposed"
  | "weak"
  | "reused"
  | "conflict"
  | "noexpiry"
  | "insecure"
  | "twice" // the rest is about pools of codes
  | "wasting"
  | "low";

// What the screens receive. Secrets stay behind until asked for one by one.
export interface ItemView
  extends Omit<Item, "secret" | "totp" | "history" | "notes" | "edited" | "codes"> {
  hasSecret: boolean;
  hasTotp: boolean;
  hasNotes: boolean;
  tail?: string;
  strength?: Strength;
  issues: Issue[];
  days?: number;
  twins?: string[]; // entries of other sites with the same password
  leak?: Leak; // the site was hacked
  forSync?: true; // its key opens the file that all devices share
  pool?: PoolView;
  people?: string[]; // who has a code of this pool
}

// The date of a pool is the next one on which free codes go to waste.
function viewCodes(item: Item, rest: Omit<ItemView, "hasSecret" | "hasTotp" | "hasNotes" | "issues">, now: number): ItemView {
  const { pool, people, dates: [expires] } = viewPool(item, now);
  const days = expires ? daysUntil(expires, now) : undefined;
  const issues: Issue[] = [];
  if (pool.twice) issues.push("twice");
  if (days !== undefined && days <= 30) issues.push("wasting");
  if (isLow(pool)) issues.push("low");
  return { ...rest, hasSecret: false, hasTotp: false, hasNotes: Boolean(item.notes), issues, pool, people, ...(expires && { expires, days }) };
}

export function viewItems(vault: Vault, now = Date.now(), leakOf?: (item: Item) => Leak | undefined): ItemView[] {
  const items = Object.values(vault.items);
  const place = (item: Item) => siteName(item.url) || item.title;
  const uses = new Map<string, Item[]>();
  for (const item of live(vault))
    if (item.kind === "login" && item.secret) uses.set(item.secret, [...(uses.get(item.secret) ?? []), item]);
  return items
    .map((item) => {
      const { secret, totp, history, notes, edited: _, codes: __, ...rest } = item;
      if (item.kind === "codes") return viewCodes(item, rest, now);
      const days = item.expires ? daysUntil(item.expires, now) : undefined;
      const issues: Issue[] = [];
      const grade =
        item.kind === "login" && secret ? strength(secret) : undefined;
      const twins = (grade && !item.deletedAt && uses.get(secret!)?.filter((other) => place(other) !== place(item)).map((other) => other.id)) || [];
      if (days !== undefined && days < 0) issues.push("expired");
      else if (days !== undefined && days <= 30) issues.push("expiring");
      if (item.invalid) issues.push("invalid");
      if (item.breached) issues.push("breached");
      const leak = item.deletedAt ? undefined : leakOf?.(item);
      if (leak?.password === "yes" && !item.breached) issues.push("exposed"); // on a list is worse
      if (history?.some((h) => h.from)) issues.push("conflict");
      if (item.kind === "login" && secret) {
        if (grade === "weak") issues.push("weak");
        if (twins.length) issues.push("reused");
        const open = [item.url, ...(item.urls ?? [])].flatMap((url) => (url?.startsWith("http:") && parseSite(url)) || []);
        if (open.some((site) => !site.local && itemMatch(item, site))) issues.push("insecure");
      }
      if (item.kind === "key" && !item.expires && !item.neverExpires)
        issues.push("noexpiry");
      return {
        ...rest,
        hasSecret: Boolean(secret),
        hasTotp: Boolean(totp),
        hasNotes: Boolean(notes),
        tail: item.kind === "key" && secret && secret.length > 12 ? secret.slice(-4) : undefined,
        strength: grade,
        issues,
        days,
        ...(twins.length && { twins }),
        ...(leak && { leak }),
        ...(isForSync(vault, item) && { forSync: true as const }),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
}

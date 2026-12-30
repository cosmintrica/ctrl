// What belongs to a project: the accounts it runs on, its place in each of them, its keys, and
// which account opens which. Links stand on the project, so an account says nothing about them
// itself. Nothing here writes to the vault; it works on entries as the screens have them too.
import { placeOf, shortPlace } from "./places";
import { cleanUrl, companySites, itemMatch, parseSite, siteName } from "./sites";
import type { Item, SignIn } from "./vault";

// An account or a key of the vault, a place on a platform, or both.
export interface Used {
  item?: string;
  place?: string; // the address of its page there
  name?: string; // what that place is called
  at: number;
}
// A place that was open in the browser and is in no project yet.
export interface Noticed {
  name?: string;
  item?: string; // the account it was open with, as far as one can tell
  at: number;
  dismissed?: boolean;
}
export type NoticedView = Omit<Noticed, "dismissed"> & { place: string; what: string };

// A project as somebody wants it, or what comes to one that is there.
export interface ProjectDraft {
  id?: string;
  title?: string;
  url?: string;
  uses: Used[];
  folders?: string[];
}

export type Entry = Pick<Item, "id" | "kind" | "title" | "url" | "urls" | "username" | "via" | "doors" | "uses" | "usedBy" | "usedAt" | "deletedAt"> & { tags: string[] };

const MAX_USES = 300;
export const usedKey = ({ item = "", place = "" }: Pick<Used, "item" | "place">) => `${item} ${place}`;

// Once each. An account with its place there says more than either of the two alone.
export function cleanUses(list?: Used[] | null, now = Date.now()): Used[] {
  const known = new Map<string, Used>();
  for (const { item, place, name, at } of list ?? []) {
    const url = typeof place === "string" ? cleanUrl(place) : undefined;
    const used: Used = {
      ...(typeof item === "string" && item && { item: item.slice(0, 60) }),
      ...(url?.startsWith("https:") && url.length <= 600 && { place: placeOf(url)?.url ?? url }),
      ...(typeof name === "string" && name.trim() && { name: name.trim().slice(0, 100) }),
      at: Number.isFinite(at) ? at : now,
    };
    if (!used.item && !used.place) continue;
    if (!used.place) delete used.name;
    const twin = known.get(usedKey(used));
    known.set(usedKey(used), twin ? { ...used, ...twin } : used);
  }
  const all = [...known.values()];
  const names = new Map(all.flatMap(({ place, name }) => (place && name ? [[place, name]] : [])));
  return all
    .filter((one) => (one.item && one.place) || !all.some((two) => two.item && two.place && (one.item ? two.item === one.item : two.place === one.place)))
    .map((one) => (one.place && !one.name && names.has(one.place) ? { ...one, name: names.get(one.place) } : one))
    .slice(0, MAX_USES);
}

export const cleanFolders = (list?: string[] | null): string[] =>
  [...new Set((list ?? []).flatMap((folder) => (typeof folder === "string" && folder.trim().replace(/[\\/]+$/, "").slice(0, 300)) || []))].slice(0, 50);

const isLive = (entry: Entry) => !entry.deletedAt;
const isProject = (entry: Entry) => entry.kind === "project" && isLive(entry);
export const projectsOf = <T extends Entry>(entries: T[], id: string): T[] => entries.filter((entry) => isProject(entry) && entry.uses?.some((used) => used.item === id));

// --- Names ---------------------------------------------------------------------

const wordsIn = (name: string): string[] =>
  name.normalize("NFD").replace(/\p{M}/gu, "").replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// These say nothing about which project it is.
const COMMON = new Set(
  "app api admin backend blog client cloud dashboard database default demo dev development docs example frontend home local main mobile my myapp myproject new postgres prod production project public sandbox server site staging starter supabase template test testing untitled web website worker www".split(" "),
);

// Whether a name says at all which project it is.
export const tells = (name: string): boolean => wordsIn(name).some((word) => word.length > 2 && !COMMON.has(word));

// "corner-bakery-orders", "CornerBakery" and "cornerbakery.ro" are about the same thing: one is the
// other, or begins with all of it.
export function alike(a: string | undefined, b: string | undefined): boolean {
  const [one, two] = [wordsIn(a ?? ""), wordsIn(b ?? "")];
  const [whole, other] = [one.join(""), two.join("")];
  if (whole === other) return whole.length > 2 && !COMMON.has(whole);
  const begins = (long: string[], short: string) => short.length > 4 && !COMMON.has(short) && long.some((_, i) => long.slice(0, i + 1).join("") === short);
  return begins(one, other) || begins(two, whole);
}

// "Corner Bakery App" and "Corner Bakery Orders" begin with the same words, and those are enough.
export function beginAlike(a: string, b: string): boolean {
  const [one, two] = [wordsIn(a), wordsIn(b)];
  const same = one.findIndex((word, i) => word !== two[i]);
  const start = same < 0 ? one : one.slice(0, same);
  return start.length > 1 && start.join("").length > 7;
}

const DOMAIN = /^(?:[\w-]+\.)+[a-z]{2,}$/i;
const cap = (word: string) => word[0]!.toUpperCase() + word.slice(1);
// What most of them begin with, or else the shortest one, as a person would write it.
export function nameFor(names: string[]): string {
  const known = names.flatMap((name) => {
    const own = DOMAIN.test(name) ? siteName(`https://${name}`).split(".")[0]! : name.trim();
    const words = own.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return words.length ? { words, own: /\s|\p{Lu}/u.test(own) ? own : "" } : [];
  });
  const keyOf = (words: string[]) => words.join("").toLowerCase();
  const starts = known.flatMap(({ words, own }) =>
    words.map((_, i) => {
      const start = words.slice(0, i + 1);
      const whole = start.length === words.length;
      return { key: keyOf(start), whole, words: i + 1, text: whole && own && !own.includes("_") ? own : start.map(cap).join(" "), own: Boolean(whole && own) };
    }),
  );
  const many = starts
    .filter(({ key }) => key.length > 4 && !COMMON.has(key))
    .map((start) => ({ ...start, times: known.filter(({ words }) => words.some((_, i) => keyOf(words.slice(0, i + 1)) === start.key)).length }))
    .filter(({ times }) => times > 1);
  const [best] = many.length
    ? many.sort((a, b) => b.times - a.times || b.key.length - a.key.length || Number(b.own) - Number(a.own) || b.words - a.words || (a.text < b.text ? -1 : 1))
    : starts.filter(({ whole }) => whole).sort((a, b) => a.key.length - b.key.length || Number(b.own) - Number(a.own) || b.words - a.words || (a.text < b.text ? -1 : 1));
  return best?.text.slice(0, 100) ?? "";
}

// --- Which account opens which ------------------------------------------------------

const DOORS: Partial<Record<SignIn, string[]>> = {
  google: ["https://accounts.google.com"],
  apple: ["https://account.apple.com"],
  github: ["https://github.com"],
  microsoft: ["https://login.microsoftonline.com"],
  facebook: ["https://facebook.com"],
  x: ["https://x.com", "https://twitter.com"],
  linkedin: ["https://linkedin.com"],
  discord: ["https://discord.com"],
};
export interface Door<T> {
  via: SignIn;
  door?: T; // the account behind it, when there can be no doubt
  choices: T[];
}

const sameName = (a?: string, b?: string) => Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();
const opensAt = (entry: Entry, address: string): number => {
  const page = parseSite(address);
  return page && isLive(entry) && entry.kind === "login" ? itemMatch(entry, page) : 0;
};

// "Sign in with GitHub" as a link to the GitHub account that is meant. Somebody said which one,
// or there is only one, or only one has that name.
export function doorFinder<T extends Entry>(entries: T[]): (entry: Entry) => Door<T>[] {
  const known = new Map<SignIn, T[]>();
  const accounts = (via: SignIn) => {
    if (!known.has(via)) known.set(via, entries.filter((entry) => DOORS[via]?.some((address) => opensAt(entry, address))));
    return known.get(via)!;
  };
  return (entry) =>
    (entry.via ?? []).filter((via) => via in DOORS).map((via) => {
      const choices = accounts(via).filter((one) => one.id !== entry.id);
      const named = choices.filter((one) => sameName(one.username, entry.username));
      const door = choices.find((one) => entry.doors?.includes(one.id)) ?? (choices.length === 1 ? choices[0] : named.length === 1 ? named[0] : undefined);
      return { via, ...(door && { door }), choices };
    });
}

// The accounts that one signs in to with this one.
export function openedBy<T extends Entry>(entries: T[], id: string): T[] {
  const doors = doorFinder(entries);
  return entries.filter((entry) => isLive(entry) && entry.via?.length && doors(entry).some(({ door }) => door?.id === id));
}

// --- Accounts on a platform -----------------------------------------------------------

// Some platforms are opened with the account of another site.
const OPENED_AT: Record<string, string> = { "dev.azure.com": "https://login.microsoftonline.com" };
export function accountsAt<T extends Entry>(entries: T[], place: string): T[] {
  const address = OPENED_AT[parseSite(place)?.host ?? ""];
  return entries
    .filter((entry) => opensAt(entry, place) || (address && opensAt(entry, address)))
    .sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0));
}
// The one that is signed in there, if somebody has to guess: it has that name, it is the only
// one, or it was used last.
export function likelyAccount<T extends Entry>(entries: T[], place: string, username?: string): T | undefined {
  const accounts = accountsAt(entries, place);
  return accounts.find((one) => sameName(one.username, username)) ?? accounts[0];
}
// Where nobody is signed in to anything, only one account leaves no doubt.
export function onlyAccount<T extends Entry>(entries: T[], place: string): T | undefined {
  const accounts = accountsAt(entries, place);
  return accounts.length === 1 ? accounts[0] : undefined;
}

// Two addresses of one platform: supabase.com and supabase.co are written the same way by now.
export const platformOf = (address: string | undefined): string => companySites(siteName(address))[0] ?? "";

// --- A project as a tree ----------------------------------------------------------------

export interface Branch<T> {
  item?: T; // the account. None: CTRL does not have it, or cannot tell which one
  url: string; // of its platform, or of the account
  places: Used[]; // what the project has there
  opens: Branch<T>[]; // what one signs in to with it
  isUsed: boolean; // else it is only there because it opens something
  doors: Door<T>[]; // how one signs in to it, where that is not above it
  choices: T[]; // whose place it could be
}

// The accounts under those that open them, then the platforms without an account, and apart
// from that what is no account: keys, codes and notes.
export function treeOf<T extends Entry>(entries: T[], { uses = [] }: Pick<Entry, "uses">): { tree: Branch<T>[]; rest: T[] } {
  const known = new Map(entries.filter((entry) => isLive(entry) && entry.kind !== "project").map((entry) => [entry.id, entry]));
  const branches = new Map<string, Branch<T>>();
  const rest: T[] = [];
  const branch = (key: string, more: Partial<Branch<T>> & { url: string }) => {
    if (!branches.has(key)) branches.set(key, { places: [], opens: [], isUsed: true, doors: [], choices: [], ...more });
    return branches.get(key)!;
  };
  for (const used of uses) {
    const item = known.get(used.item ?? "");
    if (item && item.kind !== "login" && item.kind !== "service") {
      if (!rest.includes(item)) rest.push(item);
    } else if (item) {
      const own = branch(item.id, { item, url: item.url ?? used.place ?? "" });
      if (used.place) own.places.push(used);
    } else if (used.place) {
      const own = branch(platformOf(used.place) || used.place, { url: used.place, choices: accountsAt(entries, used.place) });
      if (placeOf(used.place)) own.places.push(used);
    }
  }
  const doors = doorFinder(entries);
  const above = new Map<string, string>(); // which account opens this one
  // A door can have one of its own, such as GitHub behind Google.
  for (const queue = [...branches.values()]; queue.length; ) {
    const { item } = queue.shift()!;
    if (!item) continue;
    const own = branches.get(item.id)!;
    for (const door of doors(item)) {
      const opener = door.door;
      let up = opener?.id;
      while (up && up !== item.id) up = above.get(up);
      if (!opener || up || above.has(item.id)) {
        own.doors.push(door);
        continue;
      }
      if (!branches.has(opener.id)) queue.push(branch(opener.id, { item: opener, url: opener.url ?? "", isUsed: false }));
      above.set(item.id, opener.id);
      branches.get(opener.id)!.opens.push(own);
    }
  }
  const order = (a: Branch<T>, b: Branch<T>) =>
    Number(Boolean(b.item)) - Number(Boolean(a.item)) || b.opens.length - a.opens.length || ((a.item?.title ?? a.url).toLowerCase() < (b.item?.title ?? b.url).toLowerCase() ? -1 : 1);
  for (const one of branches.values()) one.opens.sort(order);
  return { tree: [...branches.values()].filter(({ item }) => !item || !above.has(item.id)).sort(order), rest };
}

// --- What probably belongs together ----------------------------------------------------

export interface Idea {
  name: string;
  project?: string; // one that is there already
  url?: string; // its own website, when a domain is among the places
  places: NoticedView[];
}

const placeName = ({ name, place }: { name?: string; place?: string }) => name ?? (place ? placeOf(place)?.name : undefined);

export function ideasFrom(entries: Entry[], noticed: NoticedView[]): Idea[] {
  const projects = entries.filter(isProject);
  const mine = new Map<string, NoticedView[]>();
  let groups: NoticedView[][] = [];
  for (const place of noticed) {
    const project = projects.find(({ title, url, uses }) => [title, siteName(url), ...(uses ?? []).map(placeName)].some((name) => alike(name, place.name)));
    if (project) {
      mine.set(project.id, [...(mine.get(project.id) ?? []), place]);
      continue;
    }
    // One place can be what holds two groups together.
    const near = groups.filter((group) => group.some(({ name }) => alike(name, place.name)));
    groups = [...groups.filter((group) => !near.includes(group)), [...near.flat(), place]];
  }
  const latest = (places: NoticedView[]) => Math.max(...places.map(({ at }) => at));
  const domain = (places: NoticedView[]) => places.find(({ what }) => what === "Domain")?.name;
  return [
    ...[...mine].map(([project, places]) => ({ name: projects.find(({ id }) => id === project)!.title, project, places })),
    ...groups.sort((a, b) => Number(Boolean(b[0]!.name)) - Number(Boolean(a[0]!.name)) || b.length - a.length || latest(b) - latest(a)).map((places) => {
      const own = domain(places);
      return { name: nameFor(places.flatMap(({ name }) => name ?? [])), ...(own && { url: `https://${own}/` }), places };
    }),
  ];
}

// Entries that say themselves that they are about this project: they are on its website, they
// carry its name, or it stands where the key is used.
export function guessesFor<T extends Entry>(entries: T[], { id, title, url, uses = [] }: Pick<Entry, "title" | "url" | "uses"> & { id?: string }): T[] {
  const has = new Set(uses.map(({ item }) => item));
  const sites = new Set([url, ...uses.flatMap(({ place }) => (place && placeOf(place)?.what === "Domain" ? `https://${placeOf(place)!.name}` : []))].map(siteName).filter(Boolean));
  const about = (text: string | undefined) => {
    const [name, words] = [wordsIn(title).join(""), wordsIn(text ?? "")];
    return name.length > 3 && !COMMON.has(name) && words.some((_, i) => words.slice(i).reduce<[string, boolean]>(([sum, done], word) => (done || sum.length > name.length ? [sum, done] : [sum + word, sum + word === name]), ["", false])[1]);
  };
  return entries.filter(
    (entry) =>
      isLive(entry) && entry.kind !== "project" && entry.id !== id && !has.has(entry.id) &&
      (sites.has(siteName(entry.url)) || alike(entry.title, title) || about(entry.usedBy) || entry.tags.some((tag) => wordsIn(tag).join("") === wordsIn(title).join(""))),
  );
}

export const sayPlace = ({ name, place }: { name?: string; place: string }): string => name ?? placeOf(place)?.name ?? shortPlace(place);

// What AIs learn about projects, and what they may add to them. As in tools.ts every field is
// named, and what is closed to AIs does not exist here, together with its place on a platform.
import { nameOf } from "./brands";
import { findKey } from "./issuers";
import { placeOf } from "./places";
import { accountsAt, alike, platformOf, sayPlace, treeOf, type Branch, type ProjectDraft } from "./projects";
import { cleanUrl, parseSite } from "./sites";
import { called, clean, isShown, line, show } from "./tools";
import type { ItemView } from "./vault";

const isProject = ({ kind, deletedAt }: ItemView) => kind === "project" && !deletedAt;
// Of a path the last folder first: `client` in "Corner Bakery" is Corner Bakery as well.
const foldersOf = (path = "") => path.split(/[\\/]/).filter(Boolean).map((name) => line(name, 60).toLowerCase()).reverse();
const isAt = (item: ItemView, folder?: string) => Boolean(folder) && isProject(item) && Boolean(item.folders?.some((path) => foldersOf(path)[0] === folder));
// The first place counts in which CTRL knows a project. Of its own folder a program says only the name.
export function projectsIn(items: ItemView[], ...places: (string | undefined)[]): ItemView[] {
  const folder = places.flatMap(foldersOf).find((name) => items.some((item) => isAt(item, name)));
  return items.filter((item) => isAt(item, folder));
}

// --- What it runs on -----------------------------------------------------------------

function describe(items: ItemView[], project: ItemView) {
  const known = new Set(items.map(({ id }) => id));
  const { tree, rest } = treeOf(items, { uses: project.uses?.filter(({ item }) => !item || known.has(item)) });
  const say = ({ item, url, places, opens, doors }: Branch<ItemView>, above?: ItemView): object[] => [
    clean({
      platform: nameOf(places[0]?.place ?? url),
      account: item && clean({ id: item.id, title: line(item.title), username: line(item.username) }),
      signsInWith: above ? line([above.title, above.username].filter(Boolean).join(", "), 200) : doors.map(({ via }) => via).join(" or "),
      has: places.map(({ name, place = "" }) => clean({ what: placeOf(place)?.what, name: line(sayPlace({ name, place })), address: place })),
    }),
    ...opens.flatMap((one) => say(one, item)),
  ];
  return clean({ id: project.id, name: line(project.title), website: project.url, runsOn: tree.flatMap((one) => say(one)), keysAndMore: rest.map(show) });
}

const MOST = 80;
export function projectsFor(all: ItemView[], name: string, folder: string) {
  const items = all.filter(isShown);
  const projects = items.filter(isProject);
  const meant = name ? called(projects, name).slice(0, 3).map((id) => projects.find((one) => one.id === id)!) : projectsIn(projects, folder);
  const others = projects.filter((one) => !meant.includes(one)).map(({ title }) => line(title));
  return clean({
    projects: meant.map((one) => describe(items, one)),
    others: others.slice(0, MOST),
    nothing: meant.length ? undefined : `${!projects.length ? "CTRL knows no projects yet." : name ? "CTRL has no project with that name." : "CTRL does not know which project is in this folder."} link_projects tells it what one runs on.`,
  });
}

// --- What a program wants to add ---------------------------------------------------------

export interface Linked {
  name: string;
  website?: string;
  folder?: string;
  uses: { address?: string; entry?: string }[];
}
const [PROJECTS, USES] = [40, 100];
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((one) => one && typeof one === "object") : []);

// Or what is wrong with it, for the program.
export function readLinks({ projects }: Record<string, unknown>): Linked[] | string {
  const all: Linked[] = [];
  for (const one of list(projects).slice(0, PROJECTS)) {
    const name = line(one.name);
    if (!name) return "Say the name of each project.";
    const uses: Linked["uses"] = [];
    for (const { address: where, entry: which } of list(one.uses).slice(0, USES)) {
      const [said, entry] = [line(where, 600), line(which, 200)];
      if (findKey(`${said} ${entry}`)) return "Never give a password or a key itself, only its name in CTRL.";
      const address = said ? cleanUrl(said) : undefined;
      if (said && !address?.startsWith("https:")) return `"${line(said)}" is not the address of a page on a platform.`;
      if (!address && !entry) return "Say of each thing that a project uses its address, its name in CTRL, or both.";
      uses.push({ ...(address && { address }), ...(entry && { entry }) });
    }
    const [website, folder] = [cleanUrl(line(one.website, 300)), line(one.folder, 300)];
    all.push({ name, uses, ...(website && { website }), ...(folder && { folder }) });
  }
  return all.length ? all : "Say at least one project.";
}

// One thing that a project uses. The person chooses which of the entries it is.
export interface Offer {
  place?: string;
  name?: string;
  items: string[]; // that it can be, the likeliest first
  guess?: string; // one of them, when there is reason to think so
}
export interface Offered {
  id?: string; // the project is in CTRL already
  title: string;
  url?: string;
  folder?: string;
  uses: Offer[];
  unknown: string[]; // names that CTRL does not have
}

function offerFor(items: ItemView[], { address, entry }: Linked["uses"][number]): Offer | undefined {
  const named = entry ? called(items, entry) : [];
  if (!address) return named.length ? { items: named, guess: named[0] } : undefined;
  const place = placeOf(address);
  const there = accountsAt(items, place?.url ?? address);
  const own = there.find(({ id }) => named.includes(id)) ?? there.find(({ username = "" }) => place?.owner && username.toLowerCase() === place.owner.toLowerCase()) ?? (there.length === 1 ? there[0] : undefined);
  const accounts = own ? [own, ...there.filter((one) => one !== own)] : there;
  return {
    // Only a page about one project says more than the account.
    ...(place ? { place: place.url, ...(place.name && { name: line(place.name) }) } : !own && { place: `https://${parseSite(address)?.host ?? ""}/` }),
    items: accounts.map(({ id }) => id),
    ...(own && { guess: own.id }),
  };
}

// With what CTRL knows about each, and without what the project has already.
export function offersFor(all: ItemView[], asked: Linked[]): Offered[] {
  const items = all.filter(isShown);
  const projects = items.filter(isProject);
  const others = items.filter((item) => !isProject(item));
  return asked.flatMap(({ name, website, folder, uses }) => {
    const project =
      projects.find(({ id, title }) => id === name || line(title).toLowerCase() === name.toLowerCase()) ??
      projects.find((one) => isAt(one, foldersOf(folder)[0])) ??
      projects.find(({ title }) => alike(title, name));
    const has = project?.uses?.filter(({ item }) => !item || items.some(({ id }) => id === item)) ?? [];
    const unknown: string[] = [];
    const seen = new Set<string>();
    const fresh = uses.flatMap((use) => {
      const offer = offerFor(others, use);
      if (use.entry && !offer?.items.length) unknown.push(use.entry);
      if (!offer || seen.has(JSON.stringify(offer))) return [];
      seen.add(JSON.stringify(offer));
      const { place, guess } = offer;
      const known = !place ? has.some(({ item }) => item === guess) : placeOf(place) ? has.some((one) => one.place === place && (one.item || !guess)) : has.some((one) => one.place && platformOf(one.place) === platformOf(place));
      return known ? [] : offer;
    });
    const url = website && !project?.url ? website : undefined;
    const isNew = folder && !(project && isAt(project, foldersOf(folder)[0]));
    if (project && !fresh.length && !url && !isNew) return [];
    return { ...(project && { id: project.id }), title: project?.title ?? name, ...(url && { url }), ...(isNew && { folder }), uses: fresh, unknown };
  });
}

// The answer of the person, one for each use in turn: an entry, none, or not at all.
export const LEFT_OUT = "-";
export const fitsOffers = (offered: Offered[], picks: string[] = []): boolean => {
  const uses = offered.flatMap((one) => one.uses);
  return picks.length === uses.length && picks.every((pick, i) => pick === LEFT_OUT || (pick ? uses[i]!.items.includes(pick) : Boolean(uses[i]!.place)));
};
export function draftsOf(offered: Offered[], picks: string[], now = Date.now()): ProjectDraft[] {
  let at = 0;
  return offered.flatMap(({ id, title, url, folder, uses }) => {
    const kept = uses.flatMap(({ place, name }) => {
      const item = picks[at++]!;
      return item === LEFT_OUT ? [] : { ...(item && { item }), ...(place && { place, ...(name && { name }) }), at: now };
    });
    return kept.length || !uses.length ? { ...(id && { id }), title, url, ...(folder && { folders: [folder] }), uses: kept } : [];
  });
}

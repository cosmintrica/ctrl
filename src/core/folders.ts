// What a folder on somebody's computer says about a project: where its code is kept, which
// platforms its settings name, and which keys it holds. Only files with settings are read, and
// a key is only compared with those in the vault. Nothing here knows how to open a file.
import { brandFor, brandOfVariable, nameOf } from "./brands";
import { issuerById, issuerOf, readJwt } from "./issuers";
import { alike, beginAlike, likelyAccount, nameFor, onlyAccount, platformOf, tells, type Entry, type ProjectDraft } from "./projects";
import { placeOf } from "./places";
import { cleanUrl } from "./sites";
import type { Draft } from "./vault";

export interface Dir {
  name: string;
  list(): Promise<{ name: string; dir?: Dir; read?: () => Promise<string> }[]>;
}
export interface Folder {
  path: string;
  name: string;
  url?: string; // of its website
  places: Seen[];
  keys: { name: string; value: string }[]; // these stay in the page that looks
}
// A place on a platform, or only the platform.
interface Seen {
  place: string;
  name?: string;
  owner?: string;
}
type Told = { places?: (Seen | undefined | false | null | "")[]; keys?: Folder["keys"]; url?: string | null };

const seen = (url: string | undefined, name?: string): Seen | undefined => {
  const place = placeOf(url);
  return place && { place: place.url, name: name ?? place.name, ...(place.owner && { owner: place.owner }) };
};
const only = (host: string): Seen => ({ place: `https://${host}/` });
const json = (text: string): Record<string, never> | undefined => {
  try {
    // As people write it: with comments and with commas at the end.
    return JSON.parse(text.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")) as Record<string, never>;
  } catch {
    return undefined;
  }
};
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);
// name = "value" of a TOML file, or name=value of a properties file.
const value = (from: string, name: string) => new RegExp(`^\\s*${name.replace(".", "\\.")}\\s*=\\s*["']?([^"'\\s#]+)`, "m").exec(from)?.[1];

// Addresses in settings that are about one project. A repository can be anybody's there.
function addresses(from: string): (Seen | undefined)[] {
  const pages = from.match(/https:\/\/[^\s"'`<>()\\,;]+/g) ?? [];
  const refs = [...from.matchAll(/\bpostgres\.([a-z0-9]{20}):|\bdb\.([a-z0-9]{20})\.supabase\.co\b/g)].map(([, a, b]) => `https://${a ?? b}.supabase.co`);
  return [...pages, ...refs].map((page) => seen(page)).filter((place) => !place?.place.startsWith("https://github.com/"));
}

const SECRET = /key|token|secret|passw|pwd|auth|credential|dsn|private/i;
const PUBLIC = /public|publishable|anon|vite_|_id$|_url$|_uri$|region|host|port|oidc_token$/i;
// Without one of these it can be a program on their own computer, such as a database.
const ACCOUNT = /key|token|secret|dsn|_id$|_sid$/i;
function fromEnv(from: string): Told {
  const told: Required<Pick<Told, "places" | "keys">> = { places: addresses(from), keys: [] };
  for (const [, name = "", raw = ""] of from.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w.]*)[ \t]*=[ \t]*(.*?)[ \t]*$/gm)) {
    const set = /^(["'`])(.*)\1$/.exec(raw)?.[2] ?? raw.replace(/\s+#.*$/, "");
    const brand = set && ACCOUNT.test(name) ? brandOfVariable(name) : undefined;
    if (brand?.site) told.places.push(only(brand.site));
    const isOver = (readJwt(set)?.exp ?? Infinity) * 1000 < Date.now();
    if (set.length >= 12 && SECRET.test(name) && !PUBLIC.test(name) && !isOver) told.keys.push({ name, value: set });
  }
  return told;
}

// The end of the path of each file, and what it tells.
const READERS: [RegExp, (from: string) => Told][] = [
  [/\/\.git\/config$/, (from) => {
    const at = /\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/.exec(from)?.[1] ?? "";
    const github = /\bgithub\.com[\w.-]*[:/]([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(at);
    return { places: [seen(github ? `https://github.com/${github[1]}/${github[2]}` : at.replace(/^https:\/\/[^@/]*@/, "https://").replace(/\/_git\/.*$/, ""))] };
  }],
  [/\/\.env(?:\.(?!example|sample|template|dist|test|defaults?$)[\w-]+)*$|\/\.dev\.vars$/, fromEnv],
  [/\/supabase\/\.temp\/project-ref$/, (from) => ({ places: [seen(`https://${from.trim()}.supabase.co`)] })],
  [/\/supabase\/config\.toml$/, (from) => ({ places: [seen(`https://${value(from, "project_id")}.supabase.co`) ?? only("supabase.com")] })],
  [/\/\.vercel\/project\.json$|\/vercel\.json$/, () => ({ places: [only("vercel.com")] })],
  [/\/\.netlify\/state\.json$|\/netlify\.toml$/, () => ({ places: [only("netlify.com")] })],
  [/\/wrangler\.(?:toml|jsonc?)$/, (from) => {
    const all = json(from);
    const [name, account] = [text(all?.name) ?? value(from, "name"), text(all?.account_id) ?? value(from, "account_id")];
    return { places: [(name && account && seen(`https://dash.cloudflare.com/${account}/workers/services/view/${name}`)) || only("cloudflare.com")] };
  }],
  [/\/\.firebaserc$/, (from) => ({ places: Object.values(json(from)?.projects ?? {}).map((id) => seen(`https://console.firebase.google.com/project/${id}`)) })],
  [/\/firebase\.json$/, () => ({ places: [only("firebase.google.com")] })],
  [/\/google-services\.json$/, (from) => ({ places: [seen(`https://console.firebase.google.com/project/${text((json(from)?.project_info as { project_id?: string } | undefined)?.project_id)}`)] })],
  [/\/GoogleService-Info\.plist$/, (from) => ({ places: [seen(`https://console.firebase.google.com/project/${/<key>PROJECT_ID<\/key>\s*<string>([^<]+)</.exec(from)?.[1]}`)] })],
  [/\/app\.json$/, (from) => {
    const expo = json(from)?.expo as { slug?: string; owner?: string } | undefined;
    return { places: [expo && (seen(expo.owner && `https://expo.dev/accounts/${expo.owner}/projects/${expo.slug}`) ?? only("expo.dev"))] };
  }],
  [/\/eas\.json$/, (from) => ({ places: [only("expo.dev"), seen(`https://appstoreconnect.apple.com/apps/${/"ascAppId"\s*:\s*"(\d+)"/.exec(from)?.[1]}`)] })],
  [/\/fly\.toml$/, (from) => ({ places: [seen(`https://fly.io/apps/${value(from, "app")}`)] })],
  [/\/render\.ya?ml$/, () => ({ places: [only("render.com")] })],
  [/\/railway\.(?:json|toml)$/, () => ({ places: [only("railway.com")] })],
  [/\/sentry\.properties$/, (from) => ({ places: [seen(`https://${value(from, "defaults.org")}.sentry.io/projects/${value(from, "defaults.project")}/`)] })],
  [/^[^/]*\/package\.json$/, (from) => ({ url: text(json(from)?.homepage) })],
  [/^[^/]*\/(?:public\/)?CNAME$/, (from) => ({ url: /^[\w.-]+$/.test(from.trim()) ? from.trim() : null })],
];
export const tellingFile = (path: string): boolean => READERS.some(([file]) => file.test(path));

// --- Going through a folder -----------------------------------------------------------

const CODE = /^(?:package\.json|pyproject\.toml|requirements\.txt|composer\.json|cargo\.toml|go\.mod|gemfile|pubspec\.yaml|index\.html|.+\.(?:sln|csproj|xcodeproj))$/i;
const SKIP = /^(?:node_modules|bower_components|dist|build|outputs?|out|target|coverage|vendor|venv|env|pods|deriveddata|__pycache__|worktrees|\.(?!git$|vercel$|netlify$|temp$).*)$/i;
const DEEP = 4; // folders below the one of the project
const MOST = 6_000; // folders in all

// Calls back for each folder that it comes to, and stops when that says so.
export async function readFolders(root: Dir, onFolder: (path: string) => boolean | void = () => undefined): Promise<Folder[]> {
  const found: Folder[] = [];
  let count = 0;
  async function inside(dir: Dir, path: string, own: string, deep: number, into: Told[], kept: boolean): Promise<void> {
    if (++count > MOST || onFolder(path) === false) return;
    const entries = await dir.list();
    // A repository in another one is something else, which only lies there.
    if (kept && deep && entries.some(({ name }) => name === ".git")) return projects(dir, path, DEEP);
    for (const entry of entries) {
      const at = `${own}/${entry.name}`;
      if (entry.dir) {
        if (deep < DEEP && !SKIP.test(entry.name) && !own.endsWith("/.git")) await inside(entry.dir, `${path}/${entry.name}`, at, deep + 1, into, kept);
      } else if (tellingFile(at)) {
        const from = (await entry.read!().catch(() => "")).replaceAll("\r\n", "\n");
        for (const [file, read] of READERS) if (file.test(at)) into.push(read(from));
      }
    }
  }
  async function projects(dir: Dir, path: string, deep: number): Promise<void> {
    if (++count > MOST || onFolder(path) === false) return;
    const entries = await dir.list();
    const below = entries.filter(({ name, dir }) => dir && !SKIP.test(name) && name !== ".git");
    // Some file of code can lie next to all the projects too. Those have a repository each.
    let repositories = 0;
    for (const { dir } of deep < 2 ? below : []) if ((await dir!.list()).some(({ name }) => name === ".git") && ++repositories > 1) break;
    if (repositories < 2 && entries.some(({ name, dir }) => (dir ? /^(?:\.git|\.vercel|\.netlify|supabase)$/ : CODE).test(name) || tellingFile(`/${name}`))) {
      const told: Told[] = [];
      await inside(dir, path, dir.name, 0, told, entries.some(({ name }) => name === ".git"));
      found.push(put(path, told));
    } else if (deep < 3) for (const { name, dir } of below) await projects(dir!, `${path}/${name}`, deep + 1);
  }
  await projects(root, root.name, 0);
  return found;
}

// "app", "server" or "firebase" says nothing. The folder around it does.
const isBrand = (name: string) => brandFor({ title: name })?.name.toLowerCase() === name.toLowerCase();
const folderName = (path: string) => path.split("/").reverse().find((name) => tells(name) && !isBrand(name)) ?? path.split("/").at(-1)!;
function put(path: string, told: Told[]): Folder {
  const places = new Map<string, Seen>();
  for (const { places: all = [] } of told) for (const one of all) if (one) places.set(one.place, { ...one, ...places.get(one.place) });
  // Which project it is there says more than the platform alone.
  const whole = new Set([...places.keys()].filter((place) => placeOf(place)).map(platformOf));
  const url = cleanUrl(told.map(({ url }) => url).find(Boolean) ?? "");
  const own = url && !/^https:\/\/(?:github\.com|localhost)\b/.test(url) ? url.replace(/^http:/, "https:") : undefined;
  return {
    path,
    name: folderName(path),
    ...(own && { url: own }),
    places: [...places.values()].filter(({ place }) => placeOf(place) || !whole.has(platformOf(place))),
    keys: [...new Map(told.flatMap(({ keys = [] }) => keys).map((key) => [key.value, key])).values()],
  };
}

// --- What becomes of them -----------------------------------------------------------------

export interface FolderIdea extends ProjectDraft {
  title: string;
  folders: string[];
  sure: boolean; // something in it is certainly theirs
  loose: { name: string; value: string }[]; // keys that CTRL does not have
}

// Several folders can be one project: its app, its site, and a copy from last year.
export function ideasFromFolders(entries: Entry[], found: Folder[], holders: ReadonlyMap<string, string>, now = Date.now()): FolderIdea[] {
  const shared = (a: Folder, b: Folder) => a.places.some(({ place }) => placeOf(place) && b.places.some((other) => other.place === place));
  let groups: Folder[][] = [];
  for (const folder of found) {
    if (!folder.places.length && !folder.keys.length) continue;
    const near = groups.filter((group) => group.some((other) => shared(folder, other) || alike(folder.name, other.name) || beginAlike(folder.name, other.name)));
    groups = [...groups.filter((group) => !near.includes(group)), [...near.flat(), folder]];
  }
  const projects = entries.filter(({ kind, deletedAt }) => kind === "project" && !deletedAt);
  // Groups that are about one project of the vault become one.
  const joined = new Map<unknown, { folders: Folder[]; project?: Entry }>();
  for (const folders of groups) {
    const places = new Set(folders.flatMap(({ places }) => places.map(({ place }) => place)));
    const names = folders.flatMap(({ name, places }) => [name, ...places.map(({ name }) => name)]);
    const project = projects.find(({ title, uses = [] }) => uses.some(({ place }) => place && places.has(place) && placeOf(place)) || names.some((name) => alike(title, name)));
    joined.set(project ?? folders, { folders: [...(joined.get(project)?.folders ?? []), ...folders], project });
  }
  const names = new Set(entries.flatMap(({ kind, url, username, deletedAt }) => (kind === "login" && !deletedAt && username && platformOf(url) === "github.com" ? username.toLowerCase() : [])));
  return [...joined.values()]
    .map(({ folders, project }) => {
      const places = new Map(folders.flatMap(({ places }) => places).map((one) => [one.place, one]));
      const whole = new Set([...places.keys()].filter((place) => placeOf(place)).map(platformOf));
      const seen = [...places.values()].filter(({ place }) => placeOf(place) || !whole.has(platformOf(place)));
      const keys = [...new Map(folders.flatMap(({ keys }) => keys).map((key) => [key.value, key])).values()];
      const url = folders.map(({ url }) => url).find(Boolean);
      const mine = ({ place, owner }: Seen) => (place.startsWith("https://github.com/") ? !names.size || names.has(owner!.toLowerCase()) : true);
      return {
        ...(project && { id: project.id }),
        title: project?.title ?? nameFor(folders.map(({ name }) => name)),
        ...(url && !project?.url && { url }),
        folders: folders.map(({ path }) => path),
        uses: [
          ...seen.map(({ place, name, owner }) => {
            const item = (owner ? likelyAccount(entries, place, owner) : undefined) ?? onlyAccount(entries, place);
            // An account of the platform says more than the address of its first page.
            const whole = placeOf(place) || !item || nameOf(item.url) !== nameOf(place);
            return { ...(item && { item: item.id }), ...(whole && { place, ...(name && { name }) }), at: now };
          }),
          ...[...new Set(keys.flatMap(({ value }) => holders.get(value) ?? []))].map((item) => ({ item, at: now })),
        ],
        sure: seen.some(mine) || keys.some(({ value }) => holders.has(value)),
        loose: keys.filter(({ value }) => !holders.has(value)),
      };
    })
    .sort((a, b) => Number(b.sure) - Number(a.sure) || b.uses.length - a.uses.length || (a.title < b.title ? -1 : 1));
}

// Such a key as an entry. What it is called there says whose it is and what it is for.
const SHORT = /^(?:ai|api|aws|db|id|jwt|r2|s3|sms|smtp)$/;
export function keyDraft({ name, value }: { name: string; value: string }, project: string): Draft {
  const words = name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
  const brand = brandOfVariable(name);
  const named = brand ? [1, 2, 3].find((n) => [" ", ""].some((gap) => words.slice(0, n).join(gap) === brand.name.toLowerCase())) : undefined;
  const rest = words.slice(named ?? 0).map((word) => (SHORT.test(word) ? word.toUpperCase() : word)).join(" ");
  const url = issuerById(issuerOf(value, undefined))?.manage ?? (brand?.site && `https://${brand.site}/`);
  return { kind: "key", title: named ? `${brand!.name} ${rest}`.trim() : rest[0]!.toUpperCase() + rest.slice(1), secret: value, ...(url && { url }), usedBy: project, tags: [], source: "Settings file" };
}

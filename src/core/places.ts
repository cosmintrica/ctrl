// Which part of a platform a page is about: one project in Supabase, one repository, one
// site on Netlify. Only the address tells, so nothing on the page has to be read, and every
// page of the same project leads to the same place.

export interface Place {
  url: string; // the page of this project on the platform, always written the same way
  what: string; // what the platform calls it
  name?: string; // when a person gave it one
  owner?: string; // in whose account it is, when the address says so
  open?: true; // anybody can look at it, so being there does not make it theirs
}

type Rule = {
  host: RegExp;
  path?: RegExp;
  query?: string; // the name of a parameter that holds what is looked for
  to: string; // {1} is the first match in the host, the path or the query
  what?: string;
  name?: number; // which match is a name that a person chose
  owner?: number;
  open?: true;
  titled?: true; // other pages have such an address too, so the title has to hold the name
};

const END = "(?=/|$)";
const path = (text: string) => new RegExp(`^/${text}${END}`);
const HEX32 = "[0-9a-f]{32}";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
// First parts of an address that are never somebody's name.
const not = (...names: string[]) => `(?!(?:${names.join("|")})${END})`;
const GITHUB = not(
  "about", "account", "apps", "codespaces", "collections", "contact", "copilot", "customer-stories", "dashboard", "discussions", "enterprise", "enterprises", "events", "explore",
  "features", "github-copilot", "integrations", "issues", "join", "login", "logout", "marketplace", "mobile", "models", "new", "notifications", "organizations", "orgs", "pricing",
  "pulls", "readme", "resources", "search", "security", "sessions", "settings", "signup", "site", "solutions", "spark", "sponsors", "stars", "team", "topics", "trending", "users", "watching", "why-github",
);
const VERCEL = not(
  "abuse", "academy", "account", "ai", "ai-gateway", "analytics", "api", "blog", "changelog", "contact", "customers", "dashboard", "design", "docs", "enterprise", "features", "font",
  "frameworks", "geist", "guides", "help", "home", "import", "integrations", "kb", "legal", "login", "logout", "marketplace", "new", "oauth", "partners", "pricing", "products", "resources",
  "security", "signup", "solutions", "sso", "storage", "support", "teams", "templates",
);

const RULES: Rule[] = [
  { host: /^supabase\.com$/, path: path("dashboard/project/([a-z0-9]{20})"), to: "https://supabase.com/dashboard/project/{1}" },
  { host: /^app\.supabase\.(?:com|io)$/, path: path("project/([a-z0-9]{20})"), to: "https://supabase.com/dashboard/project/{1}" },
  { host: /^(?:db\.)?([a-z0-9]{20})\.supabase\.(?:co|in)$/, to: "https://supabase.com/dashboard/project/{1}" },
  { host: /^github\.com$/, path: path(`${GITHUB}([\\w-]+)/([\\w.-]+?)(?:\\.git)?`), to: "https://github.com/{1}/{2}", what: "Repository", name: 2, owner: 1, open: true },
  { host: /^app\.netlify\.com$/, path: path("(?:projects|sites)/([\\w-]+)"), to: "https://app.netlify.com/projects/{1}", what: "Site", name: 1 },
  { host: /^(?:[\w-]+--)?([\w-]+?)\.netlify\.app$/, to: "https://app.netlify.com/projects/{1}", what: "Site", name: 1, open: true },
  { host: /^vercel\.com$/, path: path(`${VERCEL}([\\w-]+)/([\\w.-]+)`), to: "https://vercel.com/{1}/{2}", name: 2, owner: 1, titled: true },
  { host: /^dash\.cloudflare\.com$/, path: path(`(${HEX32})/workers/services/view/([\\w-]+)`), to: "https://dash.cloudflare.com/{1}/workers/services/view/{2}", what: "Worker", name: 2 },
  { host: /^dash\.cloudflare\.com$/, path: path(`(${HEX32})/pages/view/([\\w-]+)`), to: "https://dash.cloudflare.com/{1}/pages/view/{2}", what: "Pages project", name: 2 },
  { host: /^dash\.cloudflare\.com$/, path: path(`(${HEX32})/r2/(?:default|eu|fedramp)/buckets/([\\w-]+)`), to: "https://dash.cloudflare.com/{1}/r2/default/buckets/{2}", what: "R2 bucket", name: 2 },
  { host: /^dash\.cloudflare\.com$/, path: path(`(${HEX32})/((?:[a-z0-9-]+\\.)+[a-z0-9-]+)`), to: "https://dash.cloudflare.com/{1}/{2}", what: "Domain", name: 2 },
  { host: /^console\.firebase\.google\.com$/, path: path("(?:u/\\d+/)?project/([a-z0-9-]+)"), to: "https://console.firebase.google.com/project/{1}", name: 1 },
  { host: /^([a-z0-9-]+)\.firebaseapp\.com$/, to: "https://console.firebase.google.com/project/{1}", name: 1, open: true },
  { host: /^console\.cloud\.google\.com$/, query: "project", to: "https://console.cloud.google.com/home/dashboard?project={1}", name: 1 },
  { host: /^expo\.dev$/, path: path("accounts/([\\w-]+)/projects/([\\w.-]+)"), to: "https://expo.dev/accounts/{1}/projects/{2}", name: 2, owner: 1 },
  { host: /^app\.revenuecat\.com$/, path: path("projects/([0-9a-z]+)"), to: "https://app.revenuecat.com/projects/{1}" },
  { host: /^railway\.(?:com|app)$/, path: path(`project/(${UUID})`), to: "https://railway.com/project/{1}" },
  { host: /^console\.neon\.tech$/, path: path("app/projects/([a-z0-9-]+)"), to: "https://console.neon.tech/app/projects/{1}" },
  { host: /^([\w-]+)\.sentry\.io$/, path: path("(?:insights/|settings/[\\w-]+/)?projects/([\\w-]+)"), to: "https://{1}.sentry.io/projects/{2}/", name: 2, owner: 1 },
  { host: /^dashboard\.render\.com$/, path: path("(web|static|worker|cron|pserv|d|r)/([\\w-]+)"), to: "https://dashboard.render.com/{1}/{2}", what: "Service" },
  { host: /^fly\.io$/, path: path("apps/([\\w-]+)"), to: "https://fly.io/apps/{1}", what: "App", name: 1 },
  { host: /^dashboard\.heroku\.com$/, path: path("apps/([\\w-]+)"), to: "https://dashboard.heroku.com/apps/{1}", what: "App", name: 1 },
  { host: /^dashboard\.convex\.dev$/, path: path("t/([\\w-]+)/([\\w-]+)"), to: "https://dashboard.convex.dev/t/{1}/{2}", name: 2, owner: 1 },
  { host: /^app\.planetscale\.com$/, path: path(`${not("login", "settings", "sign-up", "~")}([\\w-]+)/${not("settings", "new")}([\\w-]+)`), to: "https://app.planetscale.com/{1}/{2}", what: "Database", name: 2, owner: 1 },
  { host: /^app\.turso\.tech$/, path: path("([\\w-]+)/databases/([\\w-]+)"), to: "https://app.turso.tech/{1}/databases/{2}", what: "Database", name: 2, owner: 1 },
  { host: /^cloud\.mongodb\.com$/, path: path("v2/([0-9a-f]{24})"), to: "https://cloud.mongodb.com/v2/{1}" },
  { host: /^dev\.azure\.com$/, path: path("([\\w-]+)/([^/_][^/]*)"), to: "https://dev.azure.com/{1}/{2}", name: 2, owner: 1 },
  { host: /^cloud\.digitalocean\.com$/, path: path(`projects/(${UUID})`), to: "https://cloud.digitalocean.com/projects/{1}" },
  { host: /^(eu|us|app)\.posthog\.com$/, path: path("project/(\\d+)"), to: "https://{1}.posthog.com/project/{2}" },
  { host: /^dashboard\.clerk\.com$/, path: path("apps/(app_\\w+)"), to: "https://dashboard.clerk.com/apps/{1}", what: "App" },
  { host: /^dashboard\.onesignal\.com$/, path: path(`apps/(${UUID})`), to: "https://dashboard.onesignal.com/apps/{1}", what: "App" },
  { host: /^dashboard\.stripe\.com$/, path: path("(acct_\\w+)"), to: "https://dashboard.stripe.com/{1}", what: "Account" },
  { host: /^appstoreconnect\.apple\.com$/, path: path("apps/(\\d+)"), to: "https://appstoreconnect.apple.com/apps/{1}", what: "App" },
  { host: /^play\.google\.com$/, path: path("console/(?:u/\\d+/)?developers/(\\d+)/app/(\\d+)"), to: "https://play.google.com/console/developers/{1}/app/{2}", what: "App" },
  { host: /^lovable\.dev$/, path: path(`projects/(${UUID})`), to: "https://lovable.dev/projects/{1}" },
];

// Most pages say what they are about and then whose they are: "Tables | Shop | My company |
// Supabase", "Overview - shop - RevenueCat". What is left without the platform and the names of
// its own pages is the best guess, and only a label that anybody can change.
const PAGES =
  /^(?:(?:my )?(?:account|activity|analytics|api|apps?|auth(?:entication)?|billing|branch(?:es)?|build(?:s)?|charts?|clusters?|configuration|customers?|dashboard|data|database|deploy(?:ment)?s?|details|domains?|editor|events?|functions?|general|home|insights?|integrations?|issues?|keys?|logs?|metrics|monitoring|new|observability|offerings?|overview|products?|projects?|reports?|resources?|security|services?|settings|sql(?: editor)?|storage|table(?:s| editor)?|team|usage|users|variables|welcome)|app store connect|google play console|loading.*|sign in.*|log in.*)$/i;
export function nameInTitle(title: string, platform: string): string | undefined {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const parts = title.split(/\s+[|\u00b7\u2013\u2014\u2022/-]\s+/).map((part) => part.trim()).filter(Boolean);
  if (plain(parts.at(-1) ?? "") === "supabase") return parts.length > 2 ? parts.at(-3)!.slice(0, 100) : undefined;
  const own = parts.filter((part) => plain(part) !== plain(platform) && !plain(platform).startsWith(plain(part)) && !PAGES.test(part) && part.length < 80);
  return own.length === 1 ? own[0]!.slice(0, 100) : undefined; // two could be anything
}

// With the title of the page when somebody only passes by. An address that was kept or typed
// needs none.
export function placeOf(address: string | undefined, title?: string, platform = ""): Place | undefined {
  let url: URL;
  try {
    url = new URL(address ?? "");
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.port) return undefined;
  for (const rule of RULES) {
    const inHost = rule.host.exec(url.hostname);
    if (!inHost) continue;
    const inPath = rule.path ? rule.path.exec(url.pathname) : null;
    const inQuery = rule.query ? /^[a-z0-9:._-]{3,100}$/.exec(url.searchParams.get(rule.query) ?? "") : null;
    if ((rule.path && !inPath) || (rule.query && !inQuery)) continue;
    const found = [...inHost.slice(1), ...(inPath?.slice(1) ?? []), ...(inQuery ?? [])];
    const at = (n?: number) => (n ? readable(found[n - 1]) : undefined);
    const name = at(rule.name);
    if (rule.titled && title !== undefined && !title.toLowerCase().includes(name!.toLowerCase())) continue;
    const owner = at(rule.owner);
    const known = name ?? nameInTitle(title ?? "", platform);
    return {
      url: rule.to.replace(/\{(\d)\}/g, (_, n: string) => found[Number(n) - 1]!),
      what: rule.what ?? "Project",
      ...(known && { name: known }),
      ...(owner && { owner }),
      ...(rule.open && { open: true as const }),
    };
  }
  return undefined;
}

function readable(text = ""): string {
  try {
    return decodeURIComponent(text).slice(0, 100);
  } catch {
    return text.slice(0, 100);
  }
}

// What an address of a place is called where there is no name: the end of it, cut short.
export const shortPlace = (url: string): string => {
  const { pathname, search } = new URL(url);
  const last = (search ? search.replace(/^.*=/, "") : pathname.split("/").filter(Boolean).at(-1)) ?? "";
  return readable(last.length > 14 ? `${last.slice(0, 12)}\u2026` : last);
};

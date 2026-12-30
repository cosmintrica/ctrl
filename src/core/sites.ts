// Which saved item belongs to which page.
import { getDomain } from "tldts";

export interface Site {
  host: string; // hostname, plus port for local addresses
  site: string; // registrable domain, or the host for IPs, local and shared names
  owner: string; // registrable domain also where strangers share it
  secure: boolean;
  local: boolean;
  origin: string;
}

// Companies that sign in through several domains with one account. Never list a
// domain under which other people can get a host, such as azure.com.
const SAME_COMPANY = [
  ["google.com", "youtube.com", "gmail.com", "google.ro"],
  [
    "microsoft.com",
    "live.com",
    "microsoftonline.com",
    "office.com",
    "outlook.com",
    "windowsazure.com",
    "xbox.com",
    "skype.com",
    "bing.com",
    "msn.com",
  ],
  ["apple.com", "icloud.com"],
  ["amazon.com", "amazon.de", "amazon.co.uk", "amazon.fr", "amazon.it", "amazon.es", "amazon.nl", "amazon.pl"],
  ["facebook.com", "messenger.com", "meta.com"],
  ["atlassian.com", "bitbucket.org", "trello.com"],
  ["openai.com", "chatgpt.com"],
  ["anthropic.com", "claude.ai", "claude.com"],
  ["ebay.com", "ebay.de", "ebay.co.uk"],
  ["steampowered.com", "steamcommunity.com"],
];

// Anyone can get a host under these names, and the public suffix list misses
// them. There only the exact host counts, like on github.io.
const SHARED = new Set([
  // Virtual machines and hosted apps
  "cloudapp.azure.com", "azurecontainerapps.io", "web.core.windows.net", "googleusercontent.com", "cloudshell.dev",
  "cloudworkstations.dev", "linodeusercontent.com", "vultrusercontent.com", "contaboserver.net", "your-server.de",
  "vps.ovh.net", "vps.ovh.ca", "secureserver.net", "stratoserver.net", "poneytelecom.eu", "upcloud.host",
  "instances.scw.cloud", "runpod.net", "modal.run", "koyeb.app", "github.dev", "gitpod.io", "gitpod.dev",
  "codesandbox.io", "stackblitz.io", "webcontainer.io", "gradio.live", "glitch.me", "claude.site",
  // Tunnels to somebody's own computer
  "devtunnels.ms", "loca.lt", "localtunnel.me", "localhost.run", "lhr.life", "lhr.rocks", "serveo.net",
  "serveousercontent.com", "pinggy.link", "pinggy.io", "pinggy.online", "zrok.io", "loclx.io", "tunnelto.dev",
  "sharedwithexpose.com", "packetriot.net", "pagekite.me", "zeroconf.io", "instatunnel.my", "playit.gg",
  // Dynamic DNS and names made from an address
  "nip.io", "sslip.io", "traefik.me", "plex.direct", "go.ro", "myddns.me", "quickconnect.to", "asuscomm.com",
  "tplinkdns.com", "fortiddns.com", "selfhost.eu", "mooo.com", "us.to", "chickenkiller.com", "strangled.net",
  "ignorelist.com", "crabdance.com", "jumpingcrab.com", "twilightparadox.com", "nabu.casa",
  // Web space, and portals where each company writes its own pages
  "000webhostapp.com", "infinityfreeapp.com", "epizy.com", "rf.gd", "atwebpages.com", "neocities.org", "wordpress.com",
  "tumblr.com", "weebly.com", "weeblysite.com", "squarespace.com", "hostingersite.com", "odoo.com", "sharepoint.com",
  "dynamics.com", "powerappsportals.com", "visualstudio.com", "b2clogin.com", "ciamlogin.com", "auth0.com", "okta.com",
  "onelogin.com", "my.salesforce.com", "my.site.com", "force.com", "service-now.com", "zendesk.com", "freshdesk.com",
  "freshservice.com", "atlassian.net",
]);
export const companySites = (site: string): string[] => SAME_COMPANY.find((group) => group.includes(site)) ?? [site];
const isShared = (name: string) =>
  name.split(".").some((_, i, labels) => i > 0 && SHARED.has(labels.slice(i).join(".")));

// Whole addresses only: 10.evil.ro is an ordinary name.
const PRIVATE_IP =
  /^((127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\.[\d.]+$|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i;

export function parseSite(value: string | undefined): Site | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const name = url.hostname.toLowerCase().replace(/\.$/, "");
  const domain = getDomain(name, { allowPrivateDomains: true });
  const local =
    PRIVATE_IP.test(name) ||
    !name.includes(".") ||
    /\.(local|lan|home|internal|corp|test|localhost)$/.test(name);
  // Devices on one address differ by port, so an IP or local name keeps it.
  const host = domain && !local ? name.replace(/^www\./, "") : url.host;
  return {
    host,
    site: domain && !local && !isShared(name) ? domain : host,
    owner: (!local && getDomain(name)) || host,
    secure: url.protocol === "https:",
    local,
    origin: url.origin,
  };
}

// 3 same host, 2 same domain, 1 same company, 0 no match. A page without HTTPS
// never gets a login saved for HTTPS.
export function matchLevel(saved: string | undefined, page: Site): number {
  const own = parseSite(saved);
  if (!own) return 0;
  if (own.secure && !page.secure) return 0;
  if (own.host === page.host) return 3;
  if (own.local || page.local) return 0;
  if (own.site === page.site) return 2;
  return companySites(own.site).includes(page.site) ? 1 : 0;
}

// Browsers keep a login from before a site had HTTPS next to the one from after it, and both come
// with a file. Whoever is between you and the site can answer for the one without it. So where one
// of these addresses has HTTPS, the same page without it counts as that one. A device of your own
// network keeps both.
export const pageAt = ({ host, origin }: Site) => host + (/:\d+$/.exec(origin)?.[0] ?? "");
export function safer(known: (string | undefined)[]) {
  const safe = new Set(known.flatMap((url) => {
    const page = parseSite(url);
    return page?.secure && !page.local ? pageAt(page) : [];
  }));
  return (url: string | undefined) => {
    const page = parseSite(url);
    return page && !page.secure && safe.has(pageAt(page)) ? url!.replace(/^http:/i, "https:") : url;
  };
}
// They can answer for every name under it, too. So once an account has HTTPS on that site, an
// address without it counts for exactly its own page and for no neighbour.
export function itemMatch({ url, urls = [] }: { url?: string; urls?: string[] }, page: Site): number {
  const all = [url, ...urls];
  const has = (one: string | undefined, fits: (own: Site) => boolean) => {
    const own = parseSite(one);
    return own !== null && fits(own);
  };
  const safe = !page.secure && all.some((one) => has(one, (own) => own.secure && !own.local && companySites(own.site).includes(page.site)));
  const count = safe ? all.map(safer(all)).filter((one) => has(one, (own) => pageAt(own) === pageAt(page))) : all;
  return Math.max(0, ...count.map((one) => matchLevel(one, page)));
}

// Where a form on this page sends what is in it, if that is not the same site. `to` can
// also be the address of a mail, or of any other program.
export function elsewhere(page: string, to: string | undefined): string | undefined {
  if (!to) return undefined;
  const other = parseSite(to);
  if (!other) return "another program";
  return matchLevel(page, other) ? undefined : `${other.host}${other.secure ? "" : " without encryption"}`;
}

export function siteName(value: string | undefined): string {
  const site = parseSite(value);
  if (!site) return "";
  return site.local ? site.host : site.site;
}

// A page without what comes after the question mark, which can be long and private.
export function pageName(value: string | undefined): string {
  const site = parseSite(value);
  return site ? (site.host + new URL(value!).pathname.replace(/\/+$/, "")).slice(0, 200) : "";
}
// With all of it, for somebody who has to say whether they know the page. Also that it has no HTTPS.
export function fullName(value: string | undefined): string {
  const site = parseSite(value);
  if (!site) return "";
  const { pathname, search, hash } = new URL(value!);
  const all = (site.secure ? "" : "http://") + site.host + (search || hash ? pathname : pathname.replace(/\/+$/, "")) + search + hash;
  return all.length > 300 ? `${all.slice(0, 299)}\u2026` : all;
}

// Accepts what people type: "github.com" or a full address.
export function cleanUrl(value: string): string | undefined {
  const raw = value.trim();
  if (!raw) return undefined;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[\w.-]+:\d+/.test(raw)
    ? raw
    : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(full);
  } catch {
    return undefined;
  }
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname)
    return undefined;
  url.username = "";
  url.password = "";
  return url.href.length > 2000 ? url.origin : url.href;
}

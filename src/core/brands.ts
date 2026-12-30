// Well-known sites and services, with their proper names. Their logos are one
// picture, src/ui/logos.avif, in the order of brands.txt. To add some, add lines
// there and run "pnpm logos". In the list a name with "?" is also an ordinary
// word, and a line with "*" is a program that companies run at own addresses.
import LIST from "./brands.txt?raw";
import { parseSite, siteName } from "./sites";

export interface Brand {
  name: string;
  at: number; // place in the picture
  site?: string; // its main address
  hosted?: boolean; // companies run it at addresses of their own
}

const byHost = new Map<string, Brand>();
const byName = new Map<string, Brand>();
const words = new Set<string>(); // count only as the whole title
const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const lines = LIST.trim().split("\n");
export const BRANDS = lines.length;
for (const [at, line] of lines.entries()) {
  const [names = "", hosts = ""] = line.split("|");
  const all = names.split("/");
  const site = hosts.split(" ").find(Boolean);
  const brand: Brand = { name: all[0]!.replace(/^\*|\?$/g, ""), at, hosted: line.startsWith("*"), ...(site && { site }) };
  for (const host of hosts.split(" ")) if (host) byHost.set(host, brand);
  for (const name of all) {
    const key = plain(name); // drops the marks
    if (!byName.has(key)) byName.set(key, brand);
    if (name.endsWith("?")) words.add(key);
  }
}

// Only the company's own addresses count, so a look-alike never gets its logo.
function byAddress(host: string): Brand | undefined {
  for (let name = host; name.includes("."); name = name.slice(name.indexOf(".") + 1)) {
    const brand = byHost.get(name);
    if (brand) return brand;
  }
  return undefined;
}

// "Router MikroTik birou" is about MikroTik, wherever the name stands.
function byTitle(title: string): Brand | undefined {
  const parts = plain(title).split(" ");
  for (let count = Math.min(parts.length, 4); count > 0; count--)
    for (let from = 0; from + count <= parts.length; from++) {
      const name = parts.slice(from, from + count).join(" ");
      if (count === parts.length || (name.length > 2 && !words.has(name))) {
        const brand = byName.get(name);
        if (brand) return brand;
      }
    }
  return undefined;
}

// Who a variable is about: OPENAI_API_KEY, EXPO_PUBLIC_SUPABASE_URL. The name of the company
// comes first, and with an ordinary word more has to follow that tells of a key.
export function brandOfVariable(variable: string): Brand | undefined {
  if (/^(?:R2|CF)_/i.test(variable)) return byName.get("cloudflare");
  const parts = plain(variable.replace(/^(?:NEXT_PUBLIC|EXPO_PUBLIC|REACT_APP|NUXT_PUBLIC|NUXT|PUBLIC|VITE)_/i, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ")).split(" ");
  for (let count = Math.min(parts.length, 3); count > 0; count--) {
    const name = [parts.slice(0, count).join(" "), parts.slice(0, count).join("")].find((name) => byName.has(name) && (!words.has(name) || /key|token|secret|dsn/i.test(parts.slice(count).join(" "))));
    if (name && name.length > 2) return byName.get(name);
  }
  return undefined;
}

// The proper name of a site, such as eMAG for emag.ro. Where strangers share an
// address, such as the Atlassian of one company, the address says more.
export function brandName(url: string | undefined): string | undefined {
  const page = parseSite(url);
  if (!page || page.local) return undefined;
  for (let name = page.host; name.length >= page.site.length; name = name.slice(name.indexOf(".") + 1)) {
    const brand = byHost.get(name);
    if (brand) return brand.name;
  }
  return undefined;
}
export const nameOf = (url: string | undefined): string => brandName(url) ?? siteName(url);

export function brandOf(url: string | undefined): Brand | undefined {
  const page = parseSite(url);
  return page && !page.local ? byAddress(page.host) : undefined;
}

// An entry without a public address can only be known by its name. At an unknown
// address the name counts just for programs like Grafana or Zabbix, which are at
// grafana.company.com; a site that calls itself PayPal has to be at PayPal's.
export function brandFor(entry: { url?: string; title: string }): Brand | undefined {
  const page = parseSite(entry.url);
  if (!page || page.local) return byTitle(entry.title);
  const known = byAddress(page.host);
  if (known) return known;
  const guess = byName.get(plain(page.host.split(".")[0]!)) ?? byTitle(entry.title);
  return guess?.hosted ? guess : undefined;
}

// Icons of the sites CTRL has no logo for. The browser gives one only for a
// page that was opened, so it is learned then and kept in the vault. That way it
// also shows on the phone, and no server is asked for it.
import { brandOf } from "./brands";
import { parseSite } from "./sites";

export interface KeptIcon {
  data: string; // a small WebP as a data address
  at: number;
}
export type Icons = Record<string, KeptIcon>; // by host
interface Holder {
  items: Record<string, { url?: string; urls?: string[]; deletedAt?: number }>;
  icons?: Icons;
}

export const MAX_ICONS = 400;
const REFRESH = 30 * 86_400_000;
const isIcon = (data: string) => data.length < 4000 && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(data);

// The hosts whose icon is of use: those of entries, and the site around them.
function hostsOf({ items }: Holder): Set<string> {
  const hosts = new Set<string>();
  for (const item of Object.values(items))
    for (const url of [item.url, ...(item.urls ?? [])]) {
      const page = brandOf(url) ? null : parseSite(url);
      if (page) hosts.add(page.host).add(page.site);
    }
  return hosts;
}

// Whether a visit to this page can teach something new. Asked at every page, so
// only addresses that look alike are read in full.
export function wantsIcon(vault: Holder, url: string, now = Date.now()): boolean {
  const page = brandOf(url) ? null : parseSite(url);
  if (!page || now - (vault.icons?.[page.host]?.at ?? 0) < REFRESH) return false;
  return Object.values(vault.items).some((item) =>
    [item.url, ...(item.urls ?? [])].some((own) => {
      const place = own?.includes(page.site) ? parseSite(own) : null;
      return place?.host === page.host || place?.site === page.host;
    }),
  );
}

export function keepIcons(vault: Holder, found: Record<string, string>, now = Date.now()): boolean {
  const hosts = hostsOf(vault);
  const news = Object.entries(found).filter(([host, data]) => hosts.has(host) && isIcon(data) && !(now - (vault.icons?.[host]?.at ?? 0) < REFRESH));
  if (!news.length) return false;
  vault.icons = { ...vault.icons, ...Object.fromEntries(news.map(([host, data]) => [host, { data, at: now }])) };
  return true;
}

// Every device must come to the same result, so this depends on nothing else.
export function tidyIcons(vault: Holder): void {
  if (!vault.icons) return;
  const hosts = hostsOf(vault);
  const kept = Object.entries(vault.icons).filter(([host, icon]) => hosts.has(host) && isIcon(icon.data)).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, MAX_ICONS);
  if (kept.length) vault.icons = Object.fromEntries(kept);
  else delete vault.icons;
}

export function mergeIcons(a: Icons = {}, b: Icons = {}): Icons {
  const all = { ...a };
  for (const [host, icon] of Object.entries(b)) {
    const mine = all[host];
    if (!mine || icon.at > mine.at || (icon.at === mine.at && icon.data > mine.data)) all[host] = icon;
  }
  return all;
}

export const viewIcons = (icons: Icons = {}): Record<string, string> => Object.fromEntries(Object.entries(icons).map(([host, icon]) => [host, icon.data]));

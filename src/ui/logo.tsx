// The picture beside an entry: a logo that comes with CTRL, else the site's icon
// from the vault or from the browser, else the first letter in a colour of its
// own. No server is asked for icons, because that would tell it where the
// accounts are.
import { Ticket } from "lucide-react";
import { use, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { BRANDS, brandFor, brandOf } from "../core/brands";
import { issuerById } from "../core/issuers";
import { parseSite } from "../core/sites";
import type { Kind } from "../core/vault";
import { LiveContext, type Client } from "./client";

const [SIZE, GAP] = [96, 2]; // of one tile in logos.avif, as in scripts/logos.mjs
const ACROSS = Math.ceil(Math.sqrt(BRANDS));

const placeOf = (at: number, size: number): CSSProperties => {
  const scale = size / SIZE;
  const cell = (n: number) => -(n * (SIZE + 2 * GAP) + GAP) * scale;
  return { backgroundSize: ACROSS * (SIZE + 2 * GAP) * scale, backgroundPosition: `${cell(at % ACROSS)}px ${cell(Math.floor(at / ACROSS))}px` };
};

const known = new Map<string, string | null>(); // by address, null when the browser has none
let news: Record<string, string> = {};
let later: ReturnType<typeof setTimeout> | undefined;

// What the browser has goes into the vault too, many at once, so that the phone
// shows it and clearing the browser does not lose it.
function useIcon({ engine, icon: ask }: Client, kept: Record<string, string> | undefined, url: string | undefined): string | undefined {
  const [, redraw] = useState(0);
  const page = parseSite(url);
  const own = page && (kept?.[page.host] ?? kept?.[page.site]);
  const wanted = page && !own && ask ? url : undefined;
  useEffect(() => {
    if (!wanted || !ask || known.has(wanted)) return;
    let gone = false;
    const { host, site, origin } = parseSite(wanted)!;
    void ask([wanted, `${origin}/`, `https://www.${site}/`, `https://${site}/`]).catch(() => null).then((icon) => {
      known.set(wanted, icon);
      if (!icon) return;
      if (!gone) redraw((n) => n + 1);
      news[host] = icon;
      clearTimeout(later);
      later = setTimeout(() => {
        void engine.keepIcons(news).catch(() => undefined); // locked meanwhile: next time
        news = {};
      }, 1500);
    });
    return () => { gone = true; };
  }, [wanted, ask, engine]);
  return own ?? ((wanted && known.get(wanted)) || undefined);
}

const hueOf = (title: string) => {
  let hash = 2166136261;
  for (const char of title.toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619) >>> 0;
  return Math.round(((hash >>> 8) % 997) * 137.508) % 360;
};

export interface Pictured {
  title: string;
  url?: string;
  kind?: Kind;
  issuer?: string;
  link?: string; // of codes: the shop they are for
}

// A letter in a color of its own, or a small picture.
export const Letter = ({ of, size = 40, children }: { of: string; size?: number; children?: ReactNode }) => (
  <span className="logo" style={{ width: size, height: size, fontSize: size * 0.44, "--hue": hueOf(of) } as CSSProperties} aria-hidden="true">
    {children ?? (of.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase()}
  </span>
);

export function Logo({ item, size = 40 }: { item: Pictured; size?: number }) {
  const live = use(LiveContext)!;
  // A key belongs to whoever made it, wherever it is used.
  const maker = item.kind === "key" ? issuerById(item.issuer) : undefined;
  // A project is not the company that its name happens to mention.
  const brand = item.kind === "project" ? undefined : (brandOf(maker?.manage ?? (maker?.home && `https://${maker.home[0]}`)) ?? brandFor(item) ?? brandOf(item.link));
  const icon = useIcon(live.client, live.get()?.icons, brand ? undefined : item.url);
  const box: CSSProperties = { width: size, height: size };
  if (brand) return <span className="logo art" style={{ ...box, ...placeOf(brand.at, size) }} aria-hidden="true" />;
  if (icon) return <span className="logo art" style={{ ...box, backgroundImage: `url(${icon})`, backgroundSize: "cover" }} aria-hidden="true" />;
  return <Letter of={item.title} size={size}>{item.kind === "codes" ? <Ticket size={size * 0.52} strokeWidth={2.2} /> : undefined}</Letter>;
}

// Four logos in one tile, for "any of these".
export function LogoGroup({ names, size = 40 }: { names: readonly string[]; size?: number }) {
  return (
    <span className="logo group" style={{ width: size, height: size }} aria-hidden="true">
      {names.slice(0, 4).map((title) => <Logo key={title} item={{ title }} size={size * 0.37} />)}
    </span>
  );
}

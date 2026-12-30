// Hacked sites, from the public list of Have I Been Pwned. The whole list comes to
// this device and is compared here, so nobody learns where somebody has accounts.
import { dateKey, isDate } from "./dates";
import { companySites, parseSite, type Site } from "./sites";
import { inUseSince, type Item } from "./vault";

export interface Breach {
  domain: string;
  date: string; // of the break-in, often only about right
  data: string[]; // what was taken besides passwords
  passwords?: true;
  unsure?: true; // nobody has confirmed it
  discreet?: true; // its name belongs on no notice that others can see
}

// Collections of stolen data and lists for spam say nothing about one site.
const NO_SITE = ["IsSpamList", "IsMalware", "IsStealerLog", "IsFabricated", "IsRetired"];

export function readBreaches(raw: unknown): Breach[] {
  const found = (Array.isArray(raw) ? raw : []).flatMap((one: Record<string, unknown> | null): Breach[] => {
    if (!one || NO_SITE.some((flag) => one[flag] === true)) return [];
    const page = typeof one.Domain === "string" && one.Domain ? parseSite(`https://${one.Domain}`) : null;
    if (!page || page.local || !isDate(one.BreachDate)) return [];
    const data = (Array.isArray(one.DataClasses) ? one.DataClasses : []).filter((c): c is string => typeof c === "string");
    return [{
      domain: page.host,
      date: one.BreachDate,
      data: data.filter((c) => c !== "Passwords").slice(0, 8).map((c) => c.slice(0, 60)),
      ...(data.includes("Passwords") && { passwords: true }),
      ...(one.IsVerified === false && { unsure: true }),
      ...(one.IsSensitive === true && { discreet: true }),
    }];
  });
  if (!found.length) throw new Error("The list of hacked sites did not arrive. Try again later.");
  return found;
}

export interface Leak extends Breach {
  // "yes": passwords were taken while this one was in use. "maybe": this one may be
  // newer, only the person knows. "no": none were taken, or the entry has none.
  password: "yes" | "maybe" | "no";
}

// Finds what is known about the site of an entry: the newest break-in that can
// still matter, one with passwords first.
export function leakFinder(list: Breach[]): (item: Item) => Leak | undefined {
  const bySite = new Map<string, { breach: Breach; page: Site }[]>();
  for (const breach of list) {
    const page = parseSite(`https://${breach.domain}`);
    if (page) bySite.set(page.site, [...(bySite.get(page.site) ?? []), { breach, page }]);
  }
  return (item) => {
    if (item.kind !== "login" && item.kind !== "service") return undefined;
    const hits = new Set<Breach>();
    for (const url of [item.url, ...(item.urls ?? [])]) {
      const own = parseSite(url);
      if (!own || own.local) continue;
      for (const site of companySites(own.site))
        for (const { breach, page } of bySite.get(site) ?? [])
          // A part of a site, such as its forum, often has accounts of its own.
          if (breach.date > (item.madeAfter ?? "") && (page.host === page.site || page.host === own.host)) hits.add(breach);
    }
    const newest = [...hits].sort((a, b) => b.date.localeCompare(a.date));
    const breach = (item.secret && newest.find((one) => one.passwords)) || newest[0];
    if (!breach) return undefined;
    // A manager that knows older passwords says with them since when this one is in use.
    const since = dateKey(Math.max(inUseSince(item), ...(item.history ?? []).map((old) => (old.from ? 0 : old.at))));
    return { ...breach, password: !breach.passwords || !item.secret ? "no" : breach.date >= since ? "yes" : "maybe" };
  };
}

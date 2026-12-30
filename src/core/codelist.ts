// Reads a list of codes in whatever shape a shop hands it out: a code or a link on
// each line, a table with or without headers, an Excel sheet, a ZIP around any of
// these. Shops do not document their files, so this looks at what is in them.
import { gunzipSync, unzipSync } from "fflate";
import { UNDATED, type NewCode } from "./codes";
import { dateKey, DAY, parseDate } from "./dates";
import { norm, parseCsv, textOf, type ImportFile } from "./formats";
import { isWorkbook, readSheets, refuseOldExcel } from "./sheet";

export interface CodeList {
  codes: NewCode[];
  link?: string; // what the links have in common, with {code} in it
  title?: string;
  // Whether the list itself says which codes are given or used, in a column of its own.
  tells?: { given?: true; used?: true };
  notes?: string[]; // what the person should know about this list
  spoiled: number; // codes that Excel turned into numbers like 4.8E+11
  doubles: number; // the same code once more
  skipped: string[]; // lines without a code
}
type Found = Omit<CodeList, "doubles" | "spoiled"> & { spoiled?: number };

const HEADERS = {
  code: ["code", "codes", "offercode", "offercodes", "promocode", "promocodes", "promotioncode", "promotionalcode", "redemptioncode", "redeemcode", "onetimecode", "onetimeusecode", "uniquecode", "couponcode", "vouchercode", "coupon", "voucher", "giftcode", "licensekey", "productkey", "activationcode", "activationkey", "gamekey", "key", "pin", "cod", "coduri", "codpromotional", "kod", "codice", "codigo", "gutschein"],
  // Often a number of the card next to its code.
  serial: ["serial", "serialnumber", "serialno", "value", "number", "cardnumber", "serie", "numar"],
  link: ["link", "url", "redemptionurl", "redeemurl", "redemptionlink", "redeemlink", "offercodeurl", "codeurl", "adresa"],
  to: ["givento", "to", "for", "who", "assignedto", "sentto", "recipient", "email", "emailaddress", "customeremail", "datlui", "pentru", "cui", "cine"],
  name: ["customer", "user", "username", "name", "fullname", "firstname", "lastname", "client", "person", "nume", "prenume", "numeleclientului", "persoana"],
  by: ["usedby", "redeemedby", "claimedby", "folositde"],
  status: ["status", "state", "stare"],
  alive: ["active", "isactive", "enabled", "valid", "isvalid", "available", "isavailable", "activ", "valabil", "disponibil"],
  used: ["used", "redeemed", "isused", "claimed", "uses", "usage", "usagecount", "usedon", "usedat", "useddate", "redeemedon", "redeemedat", "redemptiondate", "dateused", "folosit", "folositla"],
  given: ["givenon", "given", "senton", "sent", "sentat", "assigned", "assignedon", "assignedat", "dategiven", "datesent", "dat", "trimis", "datla", "trimisla"],
  expires: ["expires", "expireson", "expiresat", "expiry", "expirydate", "expiration", "expirationdate", "enddate", "validuntil", "validto", "expira", "expirala", "valabilpana", "valabilpanala"],
  title: ["appname", "subscriptionname", "productname", "product", "offerreferencename", "offername", "offercodename", "codename", "referencename", "campaign", "campaignname", "oferta", "campanie"],
} as const;
type Column = keyof typeof HEADERS;
const COLUMN = new Map(Object.entries(HEADERS).flatMap(([key, names]) => names.map((name) => [name as string, key as Column] as const)));
// Headings nobody has listed: "Winter promo codes", "Was it used?", "Cod voucher".
const WORDS: [Column, RegExp][] = [
  ["title", /\b(offer|code|app|product|campaign) name\b/],
  ["expires", /expir|\bvalid (until|to|till|through)\b|\bvalabil|\bgultig|\bend date\b/],
  ["by", /\b(used|redeemed|claimed) by\b|\b(folosit|utilizat) de\b/],
  ["used", /^(?!.*\b(max|maximum|limit|left|remaining|allowed|per)\b).*\b(used|uses|usage|redeemed|redemptions|claimed|folosit|folosiri|utilizat|utilizari|eingelost|utilise|usado|canjeado|usato|riscattato)\b/],
  ["to", /\b(given|sent|assigned|shared|issued) to\b|\b(dat|trimis|alocat) (lui|catre)\b|\b(recipient|destinatar|beneficiar|castigator|participant|membr|abonat|telefon)|\b((e ?)?mail|holder|owner|winner|influencer|creator|tester|reviewer|judge|member|contact|attendee|subscriber|handle|twitter|telegram|discord|instagram|phone)\b/],
  ["given", /\b(given|sent|assigned|shared|issued|distributed|trimis|alocat)\b/],
  ["status", /\b(status|state|stare)\b/],
  ["link", /(link|url)s?\b/],
  ["code", /(codes?|coupons?|vouchers?|keys?)\b|\b(cod|coduri|codurile|cupon|cupoane|vouchere|pins?|gutscheine?|licente?)\b/],
  ["name", /\b(name|nume|customer|client|user|person|persoana)\b/],
  ["serial", /\b(serial|serie|number|numar)\b/],
];
const plain = (cell: string) => cell.normalize("NFD").replace(/\p{M}/gu, "");
const listed = (cell: string) => COLUMN.get(norm(plain(cell)));
function headerOf(cell: string): Column | undefined {
  if (!cell || cell.length > 60 || /[@/]/.test(cell)) return undefined;
  const words = plain(cell).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return listed(cell) ?? WORDS.find(([, rule]) => rule.test(words))?.[0];
}

const LINK = /^https?:\/\/\S+$/i;
// What people write into a cell when there is nothing to say.
const EMPTY = /^([-\u2013\u2014?]+|n\/?a|none|null|nil|undefined|nobody|nimeni|niciunul|unassigned|unknown)$/i;
const FALSE = /^(0|n|f|no|false|nu|nein|non|nie|nem)$/i;
const NO = /^(0|n|f|no|false|nu|nein|non|nie|nem|never|free|available|unused|unredeemed|unclaimed|active|valid|new|open|ready|ok|live|left|created|generated|(not|never|nu) .*|liber|disponibil|valabil|activ|ne(folosit|utilizat|trimis|dat))[ăa]?$/i;
const USED = /\b(used|redeemed|claimed|consumed|activated|burned|folosit|utilizat|activat|consumat)(ă|a)?(?!\p{L})/iu;
const GIVEN = /\b(given|sent|assigned|allocated|shared|issued|reserved|distributed|delivered|taken|pending|in use|dat|trimis|alocat|rezervat|livrat|luat|ocupat)(ă|a)?(?!\p{L})/iu;
const DEAD = /\b(expired|invalid|revoked|disabled|deactivated|void|voided|cancell?ed|blocked|inactive|expirat|anulat|invalidat|dezactivat)(ă|a)?(?!\p{L})/iu;
const isState = (v: string) => /^\p{L}[\p{L}\s]{0,23}$/u.test(v) && (NO.test(v) || USED.test(v) || GIVEN.test(v) || DEAD.test(v));
// Excel shows a long number like this, and what it leaves out is gone for good.
const SPOILED = /^\d([.,]\d+)?E\+\d+$/i;

// A word that nobody would write in a sentence.
const isCode = (v: string) =>
  /^[\p{L}\p{N}][\p{L}\p{N}_-]{2,98}[\p{L}\p{N}]$/u.test(v) &&
  !(/^\d{1,4}-\d{1,2}-\d{1,4}$/.test(v) && parseDate(v)) &&
  (/^\d+$/.test(v) ? v.length > 7 : /\d/.test(v) || (v === v.toUpperCase() && v.length > 5));

const share = <T>(list: T[], test: (one: T) => boolean) => (list.length ? list.filter(test).length / list.length : 0);
const distinct = (list: string[]) => new Set(list).size / (list.length || 1);
const even = (list: string[]) => list.length > 3 && list[0]!.length > 5 && list.every((v) => v.length === list[0]!.length && !/\s/.test(v)) && distinct(list) > 0.95;

// Codes are made at random. The numbers of orders and cards go up one by one, names are
// words, and the long names of rows in a database are not for people.
function chance(list: string[]): number {
  const some = list.slice(0, 200);
  if (some.some((v) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v))) return 0;
  const places = Array.from({ length: Math.min(40, Math.max(...some.map((v) => v.length))) }, (_, at) => new Set(some.map((v) => v[at])).size);
  return places.reduce((sum, n) => sum + Math.log2(n), 0) / (share(some, (v) => v !== v.toUpperCase()) > 0.5 ? 2 : 1);
}

// A heading is not like what stands below it.
function standsOut(cell: string, below: string[]): boolean {
  if (!cell || below.length < 2 || LINK.test(cell)) return false;
  const usual = (test: (v: string) => boolean) => share(below, test) > 0.9 && !test(cell);
  return usual((v) => /\d/.test(v)) || usual((v) => LINK.test(v)) || (below.length > 4 && (usual((v) => !/\s/.test(v)) || usual((v) => v === v.toUpperCase()) || usual((v) => v.length === below[0]!.length)));
}

const isDay = (v: string) => /\d{4}|\d[/.-]\d/.test(v) && Boolean(parseDate(v)); // "1 month" is none
// How many lines at the top are not codes: the headings, and what some files say
// about the offer before them.
function countTop(cells: string[][]): number {
  const isData = (v: string) => LINK.test(v) || v.includes("@") || isDay(v) || (isCode(v) && /\d/.test(v) && !headerOf(v));
  const known = (at: number) => {
    const row = cells[at];
    if (!row || row.some(isData)) return 0;
    const types = row.map(headerOf);
    const real = types.filter((type, i) => {
      if (!type || !["code", "serial", "link"].includes(type)) return type;
      const others = cells.flatMap((r, n) => (n !== at && r[i]) || []);
      // A code can hold such a word, too, as in KEY-ABCD. Then the other ones do as well.
      if (others.length > 1 && share(others, (v) => headerOf(v) === type) > 0.5) return false;
      // "Your codes for the winter offer" above a letter is no heading.
      return listed(row[i]!) || share(others, (v) => !/\s/.test(v)) > 0.6;
    });
    return real.some((type) => type === "code" || type === "link") || real.length > 1 ? real.length : 0;
  };
  let top = cells.slice(0, 12).findIndex((_, at) => known(at) > 0);
  if (top >= 0) {
    while (top < 12 && known(top + 1) >= known(top)) top++;
    return top + 1;
  }
  top = 0;
  const below = (i: number) => cells.slice(top + 1).map((row) => row[i] ?? "").filter(Boolean);
  while (top < 5 && cells[top]!.some((v, i) => standsOut(v, below(i)) && share(below(i), isCode) > 0.6) && !cells[top]!.some(isData)) top++;
  return top;
}

// The part of a link that is different every time.
function insideLinks(links: string[]): string[] {
  const parts = links.map((link) => {
    try {
      const url = new URL(link);
      return { ...Object.fromEntries(url.searchParams), "/": decodeURIComponent(url.pathname.split("/").filter(Boolean).at(-1) ?? "") } as Record<string, string>;
    } catch {
      return {};
    }
  });
  const names = Object.keys(parts[0] ?? {}).filter((name) => parts[0]![name]);
  const named = (name: string) => Number(/code|coupon|voucher|promo|key|token/i.test(name));
  const best = names.map((name) => ({ name, score: distinct(parts.map((p) => p[name] ?? "")) + named(name) / 2 })).sort((a, b) => b.score - a.score)[0];
  return parts.map((p) => (best && p[best.name]) || "");
}

const noon = (date: string) => Date.parse(`${date}T12:00:00`);
// "1/2/2027" can mean two days. The other dates of the same column often tell which.
function datesOf(list: string[]): (string | undefined)[] {
  // 6/30/27 and 30-Jun-27 are short for this century, and 46568 is how Excel counts.
  const cells = list.map((v) => v.replace(/^(\d{1,2}([/.-])(?:\d{1,2}|\p{L}{3,})\2)(\d\d)(?!\d)/u, (_, start: string, _by, year: string) => `${start}20${year}`).replace(/^[345]\d{4}(\.\d+)?$/, (days) => new Date(Math.floor(+days - 25569) * DAY).toISOString().slice(0, 10)));
  const slashes = cells.map((v) => v.match(/^(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/));
  const monthFirst = slashes.some((m) => m && +m[2]! > 12);
  const dayFirst = slashes.some((m) => m && +m[1]! > 12);
  return cells.map((v, i) => {
    const m = slashes[i];
    if (m && monthFirst !== dayFirst) return parseDate(monthFirst ? `${m[3]}-${m[1]}-${m[2]}` : `${m[3]}-${m[2]}-${m[1]}`) ?? undefined;
    if (/^\d{10}(\d{3})?$/.test(v)) return dateKey(+v * (v.length === 10 ? 1000 : 1));
    return (/\d/.test(v) && parseDate(v)) || undefined;
  });
}

function fromRows(all: string[][]): Found {
  const today = dateKey();
  // ="0042" and '0042 are how a table keeps Excel from making a number of a code. CTRL writes a '
  // before all that Excel would calculate, also after a ; or in a new line.
  const cells = all.map((row) => row.map((v) => v.trim().replace(/^=?"(.*)"$/s, "$1").replace(/^'|(?<=[;\r\n])'(?=(?:[^\S\r\n]|")*[=@\uff1d\uff20+\uff0b\uff0d-])/g, "").trim())).filter((row) => row.some(Boolean));
  const top = cells.length > 1 ? countTop(cells) : 0;
  const names = cells[top - 1] ?? [];
  const heads = names.map(headerOf);
  let rows = cells.slice(top);
  const loose = rows.flat().filter(Boolean);
  // Several codes on each line and nothing else.
  if (!top && loose.length > rows.length && share(loose, isCode) > 0.9 && (rows.length === 1 || even(loose))) rows = loose.map((v) => [v]);
  const width = rows.reduce((n, row) => Math.max(n, row.length), 0);
  const column = (i: number) => rows.map((row) => row[i] ?? "").filter(Boolean);
  // A few values that come again and again, such as the plans of an app.
  const sorts = (list: string[]) => list.length > 3 && list.length === rows.length && distinct(list) < 0.5;
  // Without a heading that says it, the cells do. A date that is still to come can
  // only be the end, and words next to codes are the people who have them.
  for (let i = 0; i < width; i++) {
    const list = heads[i] ? [] : column(i);
    if (share(list, (v) => /^[^\s@]+@[^\s@]+\.\p{L}+$/u.test(v)) > 0.9) heads[i] = "to";
    else if (share(list, isState) > 0.9) heads[i] = "status";
    else if (share(list, (v) => isDay(v) && parseDate(v)! > today) > 0.9) heads[i] = "expires";
    else if (!names[i] && share(list, (v) => /\p{L}{2}/u.test(v) && !isCode(v) && !LINK.test(v)) > 0.8) heads[i] = sorts(list) ? "title" : "to";
  }
  const named = (...keys: Column[]) => heads.flatMap((head, i) => (head && keys.includes(head) ? [i] : []));
  const every = Array.from({ length: width }, (_, i) => i);
  const most = (list: number[]) => [...list].sort((a, b) => distinct(column(b)) - distinct(column(a)))[0];

  const linkAt = most(every.filter((i) => share(column(i), (v) => LINK.test(v)) > 0.6));
  const looks = (i: number) => {
    const list = column(i);
    return (share(list, (v) => isCode(v) || SPOILED.test(v)) > 0.7 && distinct(list) > 0.7) || (even(list) && (width === 1 || !list.every((v) => /^\d+$/.test(v) && v.length < 8)));
  };
  const guess = every.filter((i) => i !== linkAt && (width === 1 || !heads[i] || heads[i] === "code" || heads[i] === "serial") && looks(i)).map((i) => ({ i, by: chance(column(i)) })).sort((a, b) => b.by - a.by || a.i - b.i).map(({ i }) => i);
  const different = (i?: number) => i !== undefined && (rows.length < 2 || distinct(column(i)) >= 0.5);
  const [strong, weak] = [most(named("code").filter((i) => i !== linkAt)), most(named("serial").filter((i) => i !== linkAt))];
  const codeAt = different(strong) ? strong : (guess[0] ?? (different(weak) ? weak : linkAt === undefined ? strong : undefined));

  if (codeAt === undefined && linkAt === undefined) {
    // Codes with words around them, as in an email.
    rows = all.flatMap((row) => {
      const line = row.join(" ").trim();
      const words = line.split(/[\s,;|]+/).map((w) => w.replace(/^[^\p{L}\p{N}]+(?!\/)|(?<=[\p{L}\p{N}])[^\p{L}\p{N}]+$/gu, ""));
      const hits = words.filter((w) => LINK.test(w) || (isCode(w) && (/\d/.test(w) || w.length > 7)));
      if (hits.length !== 1) return hits.length ? hits.map((v) => [v]) : [[line]];
      const [before = "", after = ""] = line.split(hits[0]!);
      const mark = before.trim() ? undefined : /^\s*(?:[-:=>\u2013\u2014\u2192|,;]+|to |for |pentru )/u.exec(after)?.[0];
      const said = mark ? after.slice(mark.length).trim() : "";
      const sure = /\p{L}/u.test(said) && !said.includes("\n") ? said : "";
      return [[hits[0]!, sure, before.trim() && after.trim() ? "" : `${before}${after}`.replace(/^[^\p{L}]+|(?<=[\p{L}.])[^\p{L}.]+$/gu, "")]];
    });
    // "Ana: AB12CD34" is a name when the other lines have other ones there. "Your code:"
    // is none, and neither is what headings are made of.
    const around = rows.flatMap(([, , words]) => words || []);
    const isName = (v: string) => /^\p{Lu}[\p{L}\p{M}'.-]*( \p{L}[\p{L}\p{M}'.-]*){0,3}$/u.test(v) && !headerOf(v);
    const named = around.length > 1 && distinct(around) > 0.9 && share(around, isName) > 0.8;
    return withPeople(rows.map(([v = "", sure, words]) => (sure ? [v, sure] : named && words && isName(words) ? [v, words] : [v])), rows.some((row) => LINK.test(row[0]!)));
  }

  const links = linkAt === undefined ? [] : rows.map((row) => row[linkAt] ?? "");
  const inside = links.length && codeAt === undefined ? insideLinks(links.filter((v) => LINK.test(v))) : [];
  const text = (...keys: Column[]) => named(...keys).filter((i) => i !== codeAt).map((i) => rows.map((row) => (EMPTY.test(row[i] ?? "") ? "" : (row[i] ?? ""))));
  // The same name on every line is not a person. It says what the codes are for.
  const isPerson = (list: string[]) => !(rows.length > 3 && share(list, Boolean) > 0.9 && new Set(list.filter(Boolean)).size === 1);
  const [people, things] = [text("name").filter(isPerson), text("name").filter((list) => !isPerson(list))];
  const by = text("by");
  const receivers = [...text("to"), ...by];
  const expires = datesOf(text("expires")[0] ?? []);
  const given = text("given")[0] ?? [];
  const givenOn = datesOf(given);
  const used = text("used")[0] ?? [];
  const usedOn = datesOf(used);
  const status = text("status")[0] ?? [];
  const alive = text("alive")[0] ?? [];
  const skipped: string[] = [];
  let spoiled = 0;
  const sure = codeAt !== undefined && heads[codeAt] === "code";
  const must = codeAt !== undefined && !sure && !even(column(codeAt)); // without a header, a heading is no code
  // Excel keeps 15 digits of a number and writes zeros for the rest.
  const cutOff = codeAt !== undefined && column(codeAt).length > 4 && column(codeAt).every((v) => /^\d{15,}0$/.test(v));
  let seen = 0;
  const codes = rows.flatMap((row, i): NewCode[] => {
    const link = LINK.test(links[i] ?? "") ? links[i] : undefined;
    const code = codeAt !== undefined ? row[codeAt] : link && inside[seen++];
    if (code && (cutOff || SPOILED.test(code))) {
      spoiled++;
      return [];
    }
    if (!code || code.length > 200 || (must && !isCode(code))) {
      if (row.some(Boolean)) skipped.push(row.filter(Boolean).join(", ").slice(0, 120));
      return [];
    }
    const who = [...new Set([people.map((p) => p[i]).filter(Boolean).join(" "), ...receivers.map((p) => p[i])].filter(Boolean))].join(", ") || undefined;
    const says = (cell = "") => Boolean(cell) && !NO.test(cell);
    const state = says(status[i]) ? status[i]! : "";
    const gone = says(used[i]) || by.some((p) => p[i]) || USED.test(state);
    const out = gone || who || says(given[i]) || GIVEN.test(state);
    const dead = DEAD.test(state) || FALSE.test(alive[i] ?? "");
    const until = dead && !(expires[i] && expires[i]! < today) ? today : expires[i];
    return [{
      code,
      ...(link && { link }),
      ...(until && { expires: until }),
      ...(who && { to: who }),
      ...(out && { at: givenOn[i] ? noon(givenOn[i]!) : UNDATED }),
      ...(gone && { used: usedOn[i] ? noon(usedOn[i]!) : UNDATED }),
    }];
  });
  const title = [...new Set([...text("title"), ...things].flatMap((list) => (new Set(list.filter(Boolean)).size === 1 ? [list.find(Boolean)!] : [])))].slice(0, 2).join(", ") || undefined;
  const tells = { ...((given.length || receivers.length || people.length || used.length || status.length) && { given: true as const }), ...((used.length || by.length || status.length) && { used: true as const }) };
  // Nothing of the list is left out in silence.
  const quoted = (list: string[]) => `${list.slice(0, 3).map((v) => `"${v.slice(0, 40)}"`).join(", ")}${list.length > 3 ? " and more" : ""}`;
  const called = (list: number[]) => quoted(list.map((i) => names[i] || `Column ${i + 1}`));
  const taken = [codeAt, linkAt];
  const other = guess.filter((i) => codeAt !== undefined && !taken.includes(i) && (!sure || heads[i] === "code"));
  const rest = every.filter((i) => ![...taken, ...other].includes(i) && (!heads[i] || heads[i] === "title" || heads[i] === "code" || heads[i] === "serial"));
  const plans = rest.filter((i) => sorts(column(i)) && new Set(column(i)).size > 1 && column(i).some((v) => /\p{L}/u.test(v)));
  const lost = rest.filter((i) => !plans.includes(i) && heads[i] !== "title" && (heads[i] ? column(i).length : column(i).some((v) => /\p{L}/u.test(v))));
  const strange = [...new Set(status)].filter((v) => v && ![NO, USED, GIVEN, DEAD].some((rule) => rule.test(v)));
  const notes = [
    other.length && `${called(other)} could hold codes, too. These are from ${called([codeAt!])}.`,
    plans.length && `${called(plans)} ${plans.length === 1 ? "is" : "are"} not the same for all of them. A pool gives any of its codes, so bring a list for each if that matters.`,
    strange.length && `CTRL does not know the status ${quoted(strange)}. Such codes come in as free.`,
    lost.length && `Not kept: ${called(lost)}.`,
  ].filter((note) => typeof note === "string");
  return { ...sharedLink(codes), title, skipped, spoiled, ...(tells.given && { tells }), ...(notes.length && { notes }) };
}

function withPeople(rows: string[][], linked: boolean): Found {
  const good = rows.filter(([v]) => (linked ? LINK.test(v!) : isCode(v!)));
  const inside = linked ? insideLinks(good.map(([v]) => v!)) : [];
  const codes = good.map(([v = "", to], i): NewCode => ({ code: linked ? (inside[i] ?? "") : v, ...(linked && { link: v }), ...(to && { to, at: UNDATED }) })).filter((c) => c.code);
  return { ...sharedLink(codes), skipped: rows.filter((row) => !good.includes(row)).map(([v]) => v!.slice(0, 120)) };
}

// Thousands of links that differ only in the code are kept once.
function sharedLink(codes: NewCode[]): Pick<CodeList, "codes" | "link"> {
  const pattern = ({ link, code }: NewCode) => {
    const at = link?.lastIndexOf(encodeURIComponent(code)) ?? -1;
    return at < 0 ? undefined : `${link!.slice(0, at)}{code}${link!.slice(at + encodeURIComponent(code).length)}`;
  };
  const all = new Set(codes.filter((c) => c.link).map(pattern));
  const [link] = all;
  if (all.size !== 1 || !link) return { codes };
  return { link, codes: codes.map(({ link: _, ...rest }) => rest) };
}

function once(list: Found): CodeList {
  const known = new Map<string, NewCode>();
  for (const code of list.codes) {
    const before = known.get(code.code);
    if (!before) {
      known.set(code.code, code);
      continue;
    }
    // Two lines about the same code: what both say, and everybody who has it.
    const people = [...new Set([before.to, code.to].flatMap((to) => to?.split(", ") ?? []))].join(", ");
    const [at, used] = (["at", "used"] as const).map((key) => Math.max(before[key] ?? 0, code[key] ?? 0));
    known.set(code.code, { ...before, ...code, ...(people && { to: people }), ...(at && { at }), ...(used && { used }) });
  }
  return { ...list, codes: [...known.values()], doubles: list.codes.length - known.size, spoiled: list.spoiled ?? 0 };
}

// The files of a ZIP or the sheets of a workbook as one list.
function together(lists: CodeList[]): CodeList {
  const some = lists.filter((l) => l.codes.length || l.spoiled);
  // A page of instructions may hold an example. That is no code to give away.
  const real = some.filter((l) => l.codes.length + l.spoiled >= l.skipped.length);
  const full = real.length ? real : some;
  if (full.length < 2) return full[0] ?? lists[0] ?? { codes: [], doubles: 0, spoiled: 0, skipped: [] };
  const codes = full.flatMap((l) => l.codes.map((c) => ({ ...c, link: c.link ?? l.link?.replaceAll("{code}", encodeURIComponent(c.code)) })));
  for (const code of codes) if (!code.link) delete code.link;
  const all = once({ ...sharedLink(codes), skipped: full.flatMap((l) => l.skipped) });
  const sum = (of: (l: CodeList) => number) => full.reduce((n, l) => n + of(l), 0);
  const notes = [...new Set(full.flatMap((l) => l.notes ?? []))];
  const tells = { ...(full.some((l) => l.tells?.given) && { given: true as const }), ...(full.some((l) => l.tells?.used) && { used: true as const }) };
  return { ...all, doubles: all.doubles + sum((l) => l.doubles), spoiled: sum((l) => l.spoiled), ...(tells.given && { tells }), ...(notes.length && { notes }) };
}

export function readCodeText(text: string): CodeList {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 60);
  const used = (c: string) => lines.filter((l) => l.includes(c)).length;
  const between = ["\t", ";", ",", "|"].sort((a, b) => used(b) - used(a))[0]!;
  return once(fromRows(parseCsv(text, false, between)));
}

// Whether a text is such a list and nothing else.
export function isCodeList(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).length;
  const { codes, skipped } = lines > 2 ? readCodeText(text) : { codes: [], skipped: [] };
  return codes.length > 2 && skipped.length < lines * 0.4;
}

// "MyApp_1-month-free_codes (2).csv" says what the codes are for.
export function titleFrom(file: string): string | undefined {
  const name = file
    .replace(/^.*[\\/]/, "")
    .replace(/(\.(csv|txt|xlsx|zip|gz|tsv))+$/i, "")
    .replace(/[_-]+|%20/g, " ")
    .replace(/\(\d+\)|\b\d{4} ?\d{2} ?\d{2}\b|\b\d{6,}\b/g, " ")
    .replace(/\b(one ?time ?use|one ?time|offer|promo|promotion|subscription|redemption)?\s*codes?\b|\b(export|download|list|file|coduri)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /\p{L}{2}/u.test(name) && !/^(book|sheet|untitled|new text document|document)\s*\d*$/i.test(name) ? name.charAt(0).toUpperCase() + name.slice(1) : undefined;
}

// Many people keep the used codes in a sheet or a file of their own, and its name is
// all that says so.
const OF_USED = /^((already|deja) )?(used|redeemed|claimed|folosite?|utilizate?)$/i;
const OF_GIVEN = /^((already|deja) )?(given|sent|assigned|shared|issued|trimise?|alocate?)( out)?$/i;
const OF_FREE = /^(unused|not used|free|available|left|new|libere?|disponibile?|nefolosite?)$/i;
function named(list: CodeList, name: string): CodeList {
  const word = titleFrom(name) ?? "";
  const used = OF_USED.test(word);
  if ((!used && !OF_GIVEN.test(word)) || (used ? list.tells?.used : list.tells?.given)) return list;
  const codes = list.codes.map((c) => ({ ...c, at: c.at ?? UNDATED, ...(used && { used: c.used ?? UNDATED }) }));
  return { ...list, codes, tells: { given: true, ...(used && { used: true }) } };
}

const MAX = 60_000_000;
const SPOILED_TEXT = "Excel turned these codes into numbers like 4.8E+11, so parts of them are gone. Bring the file as you downloaded it, without opening and saving it in Excel.";
export function readCodes({ name, data }: ImportFile): CodeList {
  const list = read({ name, data });
  if (!list.codes.length) throw new Error(list.spoiled ? SPOILED_TEXT : "No codes were found in this file. Use a list with one code or link on each line, a CSV or an Excel file.");
  const title = titleFrom(name);
  return { ...list, title: list.title ?? (title && [OF_USED, OF_GIVEN, OF_FREE].some((rule) => rule.test(title)) ? undefined : title) };
}

// How many codes a file brings that nobody called a list of codes. Many files hold a
// word here and there that could be one.
export const countCodes = (file: ImportFile): number => {
  try {
    const { codes, skipped } = readCodes(file);
    return codes.length > skipped.length ? codes.length : 0;
  } catch {
    return 0;
  }
};

function read({ name, data }: ImportFile): CodeList {
  if (data.length > MAX) throw new Error("This file is too large to be a list of codes.");
  if (data[0] === 0x1f && data[1] === 0x8b) return read({ name: name.replace(/\.gz$/i, ""), data: gunzipSync(data) });
  refuseOldExcel(data);
  const wide = data[0]! >= 0xfe && data[1]! >= 0xfe; // UTF-16, where every other byte is a zero
  if (data[0] !== 0x50 || data[1] !== 0x4b) return !wide && data.subarray(0, 20_000).includes(0) ? once({ codes: [], skipped: [] }) : named(readCodeText(textOf(data)), name);
  const names: string[] = [];
  const files = unzipSync(data, {
    filter: (f) => {
      names.push(f.name);
      return /\.(csv|txt|tsv|xlsx)$/i.test(f.name) && !/(^|\/)(\.|__MACOSX)/.test(f.name) && f.originalSize < MAX;
    },
  });
  if (isWorkbook(names)) return named(together(readSheets(data).map((sheet) => named(once(fromRows(sheet.rows)), sheet.name))), name);
  const lists = Object.entries(files).map(([path, inside]) => ({ ...read({ name: path, data: inside }), file: titleFrom(path) }));
  return { ...together(lists), title: lists.length === 1 ? (lists[0]!.title ?? lists[0]!.file) : undefined };
}

// Puts imported entries into the vault. Exports of several browsers overlap a
// lot, so the same account is recognized and completed, never added twice, and
// no password, code or note is lost on the way.
import { brandName, nameOf } from "./brands";
import { dateKey } from "./dates";
import { doorOf, fromOtpLink } from "./formats";
import { awsKey, findKey, issuerById, issuerOf, looksRandom } from "./issuers";
import { cleanUrl, matchLevel, pageAt, parseSite, safer, type Site } from "./sites";
import { parseTotp } from "./totp";
import { cleanDraft, FOUND, isNameless, live, remember, saveItem, staysClosed, type Draft, type Item, type OldSecret, type Vault } from "./vault";

export interface ImportPlan {
  add: Draft[];
  fill: { id: string; draft: Draft }[]; // known, but the import knows more
  conflict: { id: string; draft: Draft }[]; // same account, other password
  same: number;
  joined: number; // entries of this import that were one and the same account
  skipped: string[];
}

// --- Which entries are one and the same account -------------------------------

interface Card {
  user: string;
  secret?: string;
  sites: string[];
  safe: string[]; // its pages with HTTPS
  open: string[]; // and those that are only there without it
  doors: string[];
  names: string[]; // everything it could be looked up by
  label: string; // a name somebody chose, empty when it only repeats the address
  own: boolean; // the person typed its addresses. They come from no file and no page that was found
  goes?: string; // what goes to every one of them
  knows: (string | undefined)[]; // that, and the passwords before it
  bare: boolean; // no password and no address, as the codes from the file of an authenticator
  nameless: boolean; // CTRL noticed the account, and the person kept it before anybody knew its name
}

function describe(d: Draft | Item): Card {
  const title = (d.title ?? "").trim().toLowerCase();
  const pages = [d.url, ...(d.urls ?? [])].flatMap((url) => parseSite(url) ?? []);
  const siteOf = (p: Site) => (p.local ? p.host : p.site);
  const sites = pages.map(siteOf);
  const safe = pages.flatMap((p) => (p.secure && !p.local ? pageAt(p) : []));
  const short = pages.flatMap((p) => (p.local ? [] : [p.site.split(".")[0]!]));
  const plain = title.replace(/^www\./, "");
  const own = "id" in d && !d.source?.endsWith(" import") && d.source !== FOUND;
  return {
    user: (d.username ?? "").trim().toLowerCase(),
    secret: d.secret,
    sites,
    safe,
    open: pages.flatMap((p) => (p.secure || safe.includes(pageAt(p)) ? [] : pageAt(p))),
    doors: pages.map(doorOf),
    names: [...new Set([...sites, ...short, title])],
    label: [...sites, ...short, ...pages.map((p) => p.host), brandName(d.url)?.toLowerCase()].includes(plain) ? "" : title,
    own,
    goes: d.secret || d.totp,
    knows: [d.secret, d.totp, ...(d.history ?? []).map((h) => h.secret)].filter(Boolean),
    bare: !own && !d.secret && !d.history?.length && !sites.length,
    nameless: "id" in d && isNameless(d),
  };
}

// Browsers name an entry after its address. A well-known site gets its own name,
// unless the address says more, such as company.slack.com.
function properName({ title = "", url }: Draft): string {
  const page = parseSite(url);
  const plain = title.trim().toLowerCase().replace(/^www\./, "");
  const bare = page && ([page.site, page.site.split(".")[0]].includes(plain) || (plain === page.host && doorOf(page) === page.site));
  return (bare && brandName(url)) || title;
}

const share = (a: string[], b: string[]) => a.some((x) => b.includes(x));

function sameAccount(a: Card, b: Card): boolean {
  const equal = Boolean(a.secret) && a.secret === b.secret;
  const differ = Boolean(a.secret && b.secret) && !equal;
  const nameless = a.nameless !== b.nameless;
  // One browser may have saved the password without the user name.
  if (a.user !== b.user && !nameless && !(equal && !(a.user && b.user))) return false;
  // A password goes to every address of its account. So a file may bring the address of another
  // site, or one without HTTPS, only where it knows the password. Else they stay two entries,
  // whichever was read first.
  // When the person has the one without HTTPS, that is so for a page with it that is new there. For
  // one that they have in the same entry, the file only knows another password.
  // One that a file brought without either takes it by the name: all that it can give away is the
  // code of an authenticator.
  const opens = (one: Card, to: Card) => one.open.some((at) => !to.safe.includes(at) && !to.open.includes(at)) && (!one.own || to.safe.some((at) => !one.safe.includes(at)));
  const brings = (one: Card, to: Card) => !one.knows.includes(to.goes) && !to.bare && ((!one.own && one.sites.some((site) => !to.sites.includes(site))) || opens(one, to));
  if (brings(a, b) || brings(b, a)) return false;
  // Without an address only the name is left, too little to join two passwords.
  if (!a.sites.length || !b.sites.length) return !differ && share(a.names, b.names);
  if (!share(a.sites, b.sites)) return false;
  if (nameless) return share(a.doors, b.doors);
  if (equal) return true;
  if (a.label && b.label && a.label !== b.label) return false; // two names somebody chose
  return a.user.includes("@") || share(a.doors, b.doors);
}

// Everything but logins is the same only when its content is.
const contentKey = (d: Draft | Item) =>
  d.kind === "key" && d.secret
    ? `key|${d.secret}`
    : d.kind === "service"
      ? `service|${d.url ?? d.title}`
      : [d.kind, d.title, d.secret, d.notes].join("|");

const NOTES = 20_000; // as many characters as one entry holds
const fits = (a: Draft | Item, b: Draft) => {
  const { notes = "" } = combine(structuredClone(a), b);
  return notes.length <= NOTES || notes === a.notes;
};

class Index<T extends Draft | Item> {
  #by = new Map<string, Set<T>>();
  #cards = new Map<T, Card>();
  // `now`: what the entry will be by then.
  add(entry: T, now: Draft | Item = entry) {
    const card = entry.kind === "login" ? describe(now) : undefined;
    if (card) this.#cards.set(entry, card);
    for (const name of card?.names ?? [contentKey(entry)]) {
      const list = this.#by.get(name) ?? new Set();
      this.#by.set(name, list.add(entry));
    }
  }
  find(draft: Draft): T | undefined {
    if (draft.kind !== "login") return [...(this.#by.get(contentKey(draft)) ?? [])].find((entry) => fits(entry, draft));
    const card = describe(draft);
    const found = new Set(card.names.flatMap((name) => [...(this.#by.get(name) ?? [])]));
    const same = [...found].filter((entry) => {
      const other = this.#cards.get(entry);
      return other && sameAccount(other, card) && fits(entry, draft);
    });
    return same.find((entry) => entry.secret === draft.secret) ?? same[0];
  }
}

// --- Completing one entry with another ------------------------------------------

const wasOld = (d: Draft | Item, secret: string) => d.history?.some((h) => h.secret === secret && !h.from);

const sameCode = (a: string, b: string) => {
  const [x, y] = [parseTotp(a), parseTotp(b)];
  return x && y ? `${x.secret}|${x.digits}|${x.period}|${x.algorithm}` === `${y.secret}|${y.digits}|${y.period}|${y.algorithm}` : a === b;
};

function combine(into: Draft, from: Draft): Draft {
  if (from.secret && from.secret !== into.secret && (!into.secret || wasOld(from, into.secret))) {
    into.secret = from.secret;
    into.changedAt = from.changedAt;
  }
  const note = (text: string | undefined) => {
    if (text && !into.notes?.includes(text)) into.notes = [into.notes, text].filter(Boolean).join("\n");
  };
  note(from.notes);
  if (from.totp && into.totp && !sameCode(from.totp, into.totp)) note(`Another two-factor code: ${from.totp}`);
  into.totp ??= from.totp;
  const both = [into, from].flatMap(({ url, urls = [] }) => [url, ...urls]);
  const best = safer(both);
  into.url = best(into.url ?? from.url);
  if (into.urls) into.urls = [...new Set(into.urls.map((url) => best(url)!))];
  into.username ??= from.username;
  if (into.usedBy && from.usedBy && !into.usedBy.includes(from.usedBy)) note(`Used by: ${from.usedBy}`);
  into.usedBy ??= from.usedBy;
  if (!into.expires && from.expires) Object.assign(into, { expires: from.expires, expiresFrom: from.expiresFrom, neverExpires: undefined });
  into.favorite ||= from.favorite;
  into.noAgents ||= from.noAgents;
  into.usedAt = Math.max(into.usedAt ?? 0, from.usedAt ?? 0) || undefined;
  into.tags = [...new Set([...(into.tags ?? []), ...(from.tags ?? [])])];
  if (from.via?.length) into.via = [...new Set([...(into.via ?? []), ...from.via])];
  for (const url of [from.url, ...(from.urls ?? [])].map(best)) {
    const page = parseSite(url);
    // One with HTTPS is news next to the same host without it, as at another port.
    const isKnown = (own: string | undefined) => matchLevel(own, page!) === 3 && (!page!.secure || parseSite(own)!.secure);
    if (page && ![into.url, ...(into.urls ?? [])].some(isKnown)) into.urls = [...(into.urls ?? []), url!];
  }
  return into;
}

const withHistory = (own: OldSecret[] | undefined, more: OldSecret[], secret: string | undefined) =>
  [...(own ?? []), ...more]
    .filter((h, i, all) => h.secret !== secret && all.findIndex((o) => o.secret === h.secret) === i)
    .sort((a, b) => b.at - a.at);

// What an import could add to an entry that is already here.
const FIELDS = ["secret", "totp", "expires", "username", "usedBy", "url", "urls", "via", "notes", "noAgents"] as const;
const completes = (old: Item, draft: Draft) => {
  const next = combine(structuredClone(old), draft);
  const known = [old.secret, ...(old.history ?? []).map((h) => h.secret)];
  return FIELDS.some((key) => String(next[key] ?? "") !== String(old[key] ?? "")) || Boolean(draft.history?.some((h) => !known.includes(h.secret)));
};

// --- The plan, shown before anything changes ---------------------------------------

// Notes longer than one entry holds continue in entries of their own.
function split(draft: Draft): Draft[] {
  const notes = draft.notes?.trim() ?? "";
  if (notes.length <= NOTES) return [draft];
  const out: Draft[] = [{ ...draft, notes: notes.slice(0, NOTES).trim() }];
  for (let at = NOTES; at < notes.length; at += NOTES)
    out.push({ kind: "note", title: `${draft.title || "Notes"}, part ${out.length + 1}`, notes: notes.slice(at, at + NOTES), tags: draft.tags, source: draft.source });
  return out;
}

export function planImport(vault: Vault, drafts: Draft[], skipped: string[] = []): ImportPlan {
  const plan: ImportPlan = { add: [], fill: [], conflict: [], same: 0, joined: 0, skipped: [...skipped] };
  const known = new Index<Item>();
  for (const item of live(vault)) known.add(item);
  const fresh = new Index<Draft>();
  for (const draft of drafts.flatMap(split)) {
    let clean: Draft;
    try {
      clean = { ...cleanDraft(draft), createdAt: draft.createdAt, history: draft.history };
    } catch (error) {
      const empty = !draft.title?.trim() && !draft.url;
      plan.skipped.push(empty ? "An entry with no name, address or password" : `${draft.title || draft.url}: ${error instanceof Error ? error.message : "not valid"}`);
      continue;
    }
    if (clean.kind === "login" && !clean.secret && !clean.username && !clean.totp && !clean.via?.length) clean.kind = "service";

    const old = known.find(clean);
    if (old) {
      const open = clean.secret && old.secret && clean.secret !== old.secret && !old.history?.some((h) => h.secret === clean.secret) && !wasOld(clean, old.secret);
      if (open) plan.conflict.push({ id: old.id, draft: clean });
      else if (completes(old, clean)) {
        plan.fill.push({ id: old.id, draft: clean });
        if (isNameless(old)) known.add(old, combine(structuredClone(old), clean)); // the next one there is another account
      } else plan.same++;
      continue;
    }
    const earlier = fresh.find(clean);
    if (!earlier) {
      fresh.add(clean);
      plan.add.push(clean);
      continue;
    }
    plan.joined++;
    join(earlier, clean);
    fresh.add(earlier); // it may answer to more names now
  }
  return plan;
}

// Two entries of one import. With two passwords, the most recently changed one
// wins and the other waits in the history, unless one manager already knows
// that it is an old one.
function join(earlier: Draft, clean: Draft) {
  const before = earlier.secret;
  const old: OldSecret[] = [...(clean.history ?? [])];
  const label = describe(earlier).label;
  if (before && clean.secret && clean.secret !== before && !wasOld(earlier, clean.secret) && !wasOld(clean, before)) {
    const swap = (clean.changedAt ?? 0) > (earlier.changedAt ?? 0);
    old.unshift({ secret: swap ? before : clean.secret, at: Date.now(), from: (swap ? earlier.source : clean.source) ?? "Import" });
    if (swap) Object.assign(earlier, { secret: clean.secret, changedAt: clean.changedAt, source: clean.source });
  } else if (before && wasOld(clean, before)) earlier.source = clean.source;
  combine(earlier, clean);
  if (!label && describe(clean).label) earlier.title = clean.title;
  earlier.history = withHistory(earlier.history, old, earlier.secret);
}

const makerOf = ({ kind, secret, url, issuer }: Draft) => (kind === "key" ? issuerOf(secret, url, issuer) : undefined);

export function applyImport(vault: Vault, plan: ImportPlan): number {
  const now = Date.now();
  const add = (draft: Draft) => {
    const item = saveItem(vault, { ...draft, title: properName(draft), noAgents: draft.noAgents || staysClosed(vault, draft.url, makerOf(draft)) });
    item.createdAt = Math.min(now, draft.createdAt ?? now);
    for (const old of draft.history ?? []) remember(item, old);
  };
  plan.add.forEach(add);
  for (const { id, draft } of [...plan.fill, ...plan.conflict]) {
    const old = vault.items[id];
    if (!old) continue;
    // Several can complete one entry, and after the first ones another may not fit any more.
    if (!fits(old, draft) || (draft.kind === "login" && !sameAccount(describe(old), describe(draft)))) {
      add(draft);
      continue;
    }
    const item = saveItem(vault, combine(structuredClone(old), draft), id);
    const other: OldSecret[] = draft.secret && draft.secret !== item.secret && !item.history?.some((h) => h.secret === draft.secret) ? [{ secret: draft.secret, at: now, from: draft.source ?? "Import" }] : [];
    for (const known of [...other, ...(draft.history ?? [])]) remember(item, known);
  }
  return plan.add.length;
}

// --- Leaving -------------------------------------------------------------------

// Projects and pools of codes stay out, because no other password manager knows them. A pool is
// saved as a table from its own page.
export function toCsv(vault: Vault): string {
  const cell = (v: string | undefined) => (/[",\r\n]/.test(v ?? "") ? `"${v!.replace(/"/g, '""')}"` : (v ?? ""));
  const rows = live(vault).filter((i) => i.kind !== "codes" && i.kind !== "project").map((i) =>
    [i.title, i.url, i.username, i.secret, i.notes, i.totp, i.tags.join(";"), i.expires, i.kind, i.urls?.join("\n"), i.via?.join(";"), i.usedBy, i.noAgents && "yes"].map((value) => cell(value || undefined)).join(","),
  );
  return ["Title,URL,Username,Password,Notes,OTPAuth,Tags,Expires,Type,Other addresses,Sign in with,Used by,Never for AIs", ...rows].join("\r\n") + "\r\n";
}

// Smart paste: one text box that understands keys, setup codes and logins.
export function readPaste(text: string): Draft | null {
  const value = text.trim();
  if (!value) return null;
  const aws = awsKey(value);
  if (aws) return { kind: "key", title: "AWS key", username: aws.id, secret: aws.secret, issuer: "aws", url: issuerById("aws")!.manage, tags: [] };
  const key = findKey(value);
  if (key)
    return {
      kind: "key",
      title: key.issuer.id === "jwt" ? "Access token" : `${key.issuer.name} key`,
      secret: key.key,
      issuer: key.issuer.id,
      url: issuerById(key.issuer.id)?.manage,
      tags: [],
    };
  const code = fromOtpLink(value);
  if (code) return { ...code, source: undefined };
  const lines = value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const draft: Draft = { kind: "login", tags: [] };
  const rest: string[] = [];
  for (const line of lines) {
    const m = line.match(/^([\p{L} -]{2,24})\s*[:=]\s*(.+)$/u);
    const label = (m?.[1] ?? "").toLowerCase().replace(/[^a-z]/g, "");
    if (m && /^(url|site|link|website|adresa)$/.test(label)) draft.url = m[2];
    else if (/^https?:\/\/\S+$/i.test(line)) draft.url = line;
    else if (m && /(user|email|login|utilizator|cont)/.test(label)) draft.username = m[2];
    else if (m && /(pass|parola|pwd)/.test(label)) draft.secret = m[2];
    else rest.push(line);
  }
  if (draft.url || draft.secret || draft.username) {
    draft.username ??= rest.find((l) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l));
    draft.title = nameOf(cleanUrl(draft.url ?? ""));
    return draft;
  }
  if (lines.length === 1 && looksRandom(value)) return { kind: "key", title: "", secret: value, tags: [] };
  return null;
}

export const backupName = (extension: string) => `ctrl-${dateKey()}.${extension}`;

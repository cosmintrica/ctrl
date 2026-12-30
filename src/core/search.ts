// Search over everything at once. It understands words about an entry, such as
// "weak" or "expired", in English and Romanian, and forgives one wrong letter.
import { sayPlace } from "./projects";
import { siteName } from "./sites";
import { SIGN_INS, type ItemView } from "./vault";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const has = (issue: ItemView["issues"][number]) => (i: ItemView) => i.issues.includes(issue);
const MEANINGS: [words: string, test: (item: ItemView) => boolean][] = [
  ["expired expirat expirate", (i) => i.days !== undefined && i.days < 0],
  ["expiring expires expira soon due curand", (i) => i.days !== undefined && i.days >= 0 && i.days <= 30],
  ["weak slab slabe slaba", has("weak")],
  ["reused repeated duplicate refolosit refolosite", has("reused")],
  ["leaked breached hacked compromis compromise spart", (i) => i.issues.includes("breached") || i.issues.includes("exposed")],
  ["rejected invalid respins", has("invalid")],
  ["undated nodate", has("noexpiry")],
  ["conflict conflicts", has("conflict")],
  ["key keys api token tokens cheie chei", (i) => i.kind === "key"],
  ["account accounts login logins cont conturi", (i) => i.kind === "login"],
  ["service services license serviciu servicii licenta licente", (i) => i.kind === "service"],
  ["code codes voucher vouchers coupon coupons promo offer offers cod coduri oferta oferte", (i) => i.kind === "codes"],
  ["note notes nota notite", (i) => i.kind === "note"],
  ["project projects proiect proiecte", (i) => i.kind === "project"],
  ["2fa totp two-factor", (i) => i.hasTotp],
  ["favorite favourite starred favorit favorite", (i) => Boolean(i.favorite)],
];
const about = (item: ItemView, word: string, begun = false) =>
  MEANINGS.some(([words, test]) => words.split(" ").some((w) => w === word || (begun && word.length > 2 && w.startsWith(word))) && test(item));

// True when one typing slip (a wrong, missing, extra or swapped letter) turns
// the beginning of `text` into `word`.
export function nearly(word: string, text: string): boolean {
  if (word.length < 4) return false;
  let i = 0;
  while (i < word.length && word[i] === text[i]) i++;
  if (i === word.length) return true;
  const a = word.slice(i);
  const b = text.slice(i);
  return (
    b.startsWith(a.slice(1)) || // extra letter typed
    b.slice(1).startsWith(a) || // letter missing
    b.slice(1).startsWith(a.slice(1)) || // wrong letter
    (a.length > 1 && a[0] === b[1] && a[1] === b[0] && b.slice(2).startsWith(a.slice(2))) // swapped
  );
}

export function searchItems(items: ItemView[], query: string): ItemView[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  // The name of a project finds what it uses, and what it has on a platform finds the project.
  const used = new Map<string, string[]>();
  for (const { kind, title, uses = [] } of items) if (kind === "project") for (const { item = "" } of uses) used.set(item, [...(used.get(item) ?? []), title]);
  const texts = items.map((item) => ({
    item,
    title: fold(item.title),
    all: fold([...(used.get(item.id) ?? []), ...(item.uses ?? []).flatMap(({ name, place }) => (place ? sayPlace({ name, place }) : [])), item.title, item.username, item.usedBy, siteName(item.url), item.issuer, item.tail, ...item.tags, ...(item.via ?? []).map((v) => SIGN_INS[v]), ...(item.people ?? [])].join(" ")),
  }));
  const rank = (hit: (all: string, word: string, item: ItemView) => boolean) =>
    texts
      .filter(({ item, all }) => words.every((word) => hit(all, word, item)))
      .map(({ item, title }) => ({ item, score: (title.startsWith(words[0]!) ? 4 : 0) + (title.includes(words[0]!) ? 2 : 0) + (item.favorite ? 1 : 0) }))
      .sort((a, b) => b.score - a.score || (b.item.usedAt ?? 0) - (a.item.usedAt ?? 0))
      .map((x) => x.item);
  const exact = rank((all, word, item) => all.includes(word) || about(item, word));
  if (exact.length) return exact;
  // Nothing by that name: a word still being typed, or a slip.
  return rank((all, word, item) => all.includes(word) || about(item, word, true) || all.split(/[^\p{L}\p{N}]+/u).some((token) => nearly(word, token)));
}

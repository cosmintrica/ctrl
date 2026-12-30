// A key that a program brings to the vault: what has to be right about it before a person
// is asked, and how it gets in once they said yes.
import type { Place } from "./agents";
import { isClear, isLocal, unseenIn } from "./commands";
import { daysUntil, isDate } from "./dates";
import { asksItself, issuerById, issuerOf, looksFake } from "./issuers";
import { line } from "./tools";
import { isClosed, saveItem, type Item, type Vault } from "./vault";
import { sayNotFound } from "./wire";

export interface NewKey {
  name: string; // what the program calls it
  key: string;
  id?: string; // that belongs to it, as with AWS
  expires?: string;
  replace: boolean; // the program says that it is the new one for a key that CTRL has
  place?: Place; // the file where CTRL's own program found it. None: the AI sent it
  missing?: string; // it found no clear one there. That is what to say, and there is no key
}

// It only stands for a key: ${OPENAI_API_KEY}, <your key>, process.env.KEY, or a locked one
// that only another program can open.
const STANDS_FOR = /\$\{|^(?:\$\(|\$\w+$|\{\{|<.*>$|%\w+%$|op:\/\/|process\.env\b|import\.meta\b|os\.(?:environ|getenv)|(?:get)?env\(|change[-_]?me|encrypted:|enc[[(]|\{cipher\}|!?vault\b|@microsoft\.keyvault|arn:aws)/i;
const LONGEST = 20_000; // as much as an entry holds

export function readNewKey(given: Record<string, unknown>): NewKey | string {
  const name = line(given.name);
  if (!name) return "Say what to call the key, such as OpenAI.";
  const { file, variable, id_variable, expires } = given;
  const sent = typeof given.key === "string" ? given.key : "";
  if (file === undefined && !sent.trim()) return "Say in which file the key is, and what it is called there.";
  if (file !== undefined && (typeof file !== "string" || !isLocal(file) || !isClear(file) || !line(variable))) return "Say which file has the key, as a whole path on a drive of this computer.";
  if (expires !== undefined && !isDate(expires)) return "Say the day on which it expires as in 2027-03-31, or leave it out.";
  if (isDate(expires) && daysUntil(expires) < 0) return "The day on which it expires is over. Look at it again, or leave it out.";
  const text = sent.replaceAll("\r\n", "\n");
  const key = text.trim().includes("\n") ? text : text.trim(); // one of many lines ends with a line of its own
  const id = typeof given.id === "string" ? given.id.trim() : "";
  const wrong = wrongWith(key, id);
  const replace = given.replace === true;
  if (typeof file === "string") {
    const place = { file, variable: line(variable) };
    if (wrong) return { name, key: "", replace, place, missing: sayNotFound([variable, id_variable].map((name) => line(name)).filter(Boolean).join(" and "), file) };
    return { name, key, replace, place, ...(id && { id }), ...(isDate(expires) && { expires }) };
  }
  return wrong ?? { name, key, replace, ...(id && { id }), ...(isDate(expires) && { expires }) };
}

function wrongWith(key: string, id: string): string | undefined {
  if (key.length > LONGEST || id.length > 300) return "This is too long for a key.";
  const unseen = unseenIn(`${key} ${id}`);
  if (unseen) return `${unseen} With that in it, the key does not work. Ask the person to look at it.`;
  if (key.length < 8 || STANDS_FOR.test(key) || looksFake(key)) return "This looks like a sample, or like something that stands for a key. If it is a real one, ask the person to save it in CTRL by hand.";
  if (issuerById("aws")!.pattern.exec(key)?.[0] === key) return "This is only the ID of an AWS key. The key is its secret, and this belongs to it as the ID.";
  return undefined;
}

// Who made it, as far as its shape tells. The secret half of an AWS key has none.
export const makerOfKey = ({ key, id }: Pick<NewKey, "key" | "id">) => issuerById(issuerOf(key, undefined, issuerOf(id, undefined)));

// Other servers hand out keys of a shared shape too, and an entry's address decides who is
// asked about its key. So only the person can say that such a key is from there.
const homeOf = (fresh: NewKey) => {
  const maker = makerOfKey(fresh);
  return maker?.shared ? undefined : maker?.manage;
};

// Whether CTRL asks its maker about it once it is in that entry, or in one of its own.
export const isAskedAbout = (fresh: NewKey, into?: Pick<Item, "url" | "issuer">): boolean => {
  const url = into ? into.url : homeOf(fresh);
  const issuer = issuerOf(fresh.key, url, makerOfKey(fresh)?.id ?? into?.issuer);
  return !fresh.expires && issuer !== "jwt" && asksItself({ secret: fresh.key, url, issuer });
};

// `into`: the entry whose key it replaces. The old one stays in its history.
export function keepNewKey(vault: Vault, fresh: NewKey, { into, by }: { into?: string; by: string }, now = Date.now()): Item {
  const { name, key, id, expires, place } = fresh;
  const old = into ? vault.items[into] : undefined;
  if (into && (old?.kind !== "key" || old.deletedAt || isClosed(vault, old))) throw new Error("This key is not for programs.");
  const maker = makerOfKey(fresh);
  // Whoever renews it next has to know where it is used.
  const where = place && `${place.file} (${place.variable})`;
  const places = where && !old?.usedBy?.includes(where) ? [old?.usedBy, where].filter(Boolean).join("\n") : old?.usedBy;
  return saveItem(
    vault,
    {
      ...(old ?? { title: name, url: homeOf(fresh), source: `Brought by ${by}`, tags: [] }),
      kind: "key",
      secret: key,
      username: id ?? old?.username,
      usedBy: places && places.length > 1000 ? old?.usedBy : places,
      issuer: maker?.id ?? old?.issuer,
      expires,
      expiresFrom: expires ? "you" : undefined,
      neverExpires: undefined,
    },
    into,
    now,
  );
}

// Entries that have this key now, or had it until some day.
export const holdersOf = (vault: Vault, key: string): { id: string; until?: number }[] =>
  Object.values(vault.items).flatMap(({ id, secret, deletedAt, history = [] }) => {
    const before = history.find((old) => old.secret === key && !old.from);
    return deletedAt ? [] : secret === key ? [{ id }] : before ? [{ id, until: before.at }] : [];
  });

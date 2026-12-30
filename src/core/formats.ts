// Reads the exports of browsers and password managers. The format is recognized
// from the content, never from the file's name alone. Nothing is dropped in
// silence: a value without a field of its own goes to the notes, and an entry
// that cannot be used is listed with the reason.
import { unzipSync } from "fflate";
import { dateKey, isDate } from "./dates";
import { findKey, issuerById } from "./issuers";
import { isWorkbook, readSheets, refuseOldExcel } from "./sheet";
import { cleanUrl, parseSite, type Site } from "./sites";
import { parseTotp } from "./totp";
import { SIGN_INS, type Draft, type Kind, type OldSecret, type SignIn } from "./vault";
import { parseXml, type Node } from "./xml";

export interface ImportFile {
  name: string;
  data: Uint8Array;
}
export interface ImportResult {
  source: string;
  drafts: Draft[];
  skipped: string[]; // what could not be used, with the reason
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const s = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
const human = (key: string) => cap(key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase()); // "cardNumber" is "Card number"

// "login.site.com" and "accounts.site.com" are still the door of site.com.
// "server2.site.com" is a place of its own.
const DOOR = /^(www\d?|m|mobile|web|app|my|login|logon|signin|auth|oauth|sso|idp?|identity|accounts?|secure|passport|members?|profile|users?)\./;
export const doorOf = (page: Site): string => (page.host === page.site ? page.host : page.host.replace(DOOR, ""));

// --- One entry, whatever it came from ---------------------------------------

type Pair = [label: string, value: string];
interface Raw {
  kind?: Kind;
  title?: string;
  addresses?: string[];
  username?: string;
  usedBy?: string;
  secret?: string;
  totp?: string[];
  notes?: string;
  more?: Pair[]; // everything without a field of its own
  tags?: string[];
  favorite?: boolean;
  noAgents?: boolean;
  via?: SignIn[];
  issuer?: string;
  expires?: string;
  createdAt?: number;
  changedAt?: number;
  usedAt?: number;
  history?: OldSecret[];
}

function draftOf(source: string, raw: Raw): Draft {
  const web: string[] = [];
  const lines: Pair[] = [];
  let app = "";
  for (const address of raw.addresses ?? []) {
    const url = cleanUrl(address);
    if (url) web.push(url);
    else if (address.trim()) {
      // Logins of phone apps name the app instead of a site.
      const id = address.match(/^(?:android|androidapp|iosapp):\/\/(?:[^@/]*@)?([\w.-]+)/i)?.[1];
      app ||= id ?? "";
      lines.push(id ? ["App", id] : ["Address", address.trim()]);
    }
  }
  for (const url of web.splice(21)) lines.push(["Address", url]);
  const codes = (raw.totp ?? []).filter((t) => t.trim());
  const totp = codes.find((t) => parseTotp(t));
  for (const code of codes) if (code !== totp) lines.push(["Two-factor", code]);
  const notes = [raw.notes?.trim() ?? "", ...[...(raw.more ?? []), ...lines].filter(([, v]) => v.trim()).map(([label, v]) => (v.includes("\n") ? `${label}:\n${v}` : `${label}: ${v}`))]
    .filter(Boolean)
    .join("\n");
  const secret = raw.secret || undefined;
  const key = secret && findKey(secret);
  const page = parseSite(web[0]);
  const kind = raw.kind ?? (key && key.key === secret ? "key" : !secret && !raw.username && !totp && !web.length && notes ? "note" : "login");
  return {
    kind,
    title: raw.title?.trim() || (page && doorOf(page)) || app || raw.username || (secret || notes ? `Entry from ${source}` : ""),
    url: web[0],
    urls: web.slice(1),
    username: raw.username,
    usedBy: raw.usedBy,
    secret,
    totp,
    notes,
    tags: (raw.tags ?? []).map((t) => t.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")).filter((t) => t && !/^(no folder|personal|\(none\))$/i.test(t)),
    favorite: raw.favorite,
    noAgents: raw.noAgents,
    via: raw.via,
    issuer: raw.issuer,
    expires: raw.expires,
    createdAt: raw.createdAt,
    changedAt: raw.changedAt,
    usedAt: raw.usedAt,
    history: raw.history?.filter((h) => h.secret && h.secret !== secret),
    source: `${source} import`,
  };
}

// Seconds, milliseconds, microseconds or a written date.
const time = (value: unknown): number | undefined => {
  const n = Number(value);
  if (n > 0) return n > 1e14 ? Math.round(n / 1000) : n > 1e11 ? n : n * 1000;
  return (typeof value === "string" && Date.parse(value)) || undefined;
};
// Cards name only a month, and are good until its end.
const monthEnd = (year: number, month: number) => (month >= 1 && month <= 12 ? dateKey(new Date(year < 100 ? 2000 + year : year, month, 0)) : undefined);
function expiryOf(value: string): string | undefined {
  const v = value.trim();
  let m = v.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
  if (m) return isDate(m[1]) ? m[1] : undefined;
  if ((m = v.match(/^(\d{1,2})\s*\/\s*(\d{4}|\d{2})$/))) return monthEnd(+m[2]!, +m[1]!);
  if ((m = v.match(/^(20\d\d)[-/]?(\d{2})$/))) return monthEnd(+m[1]!, +m[2]!);
  if (/^\d{9,13}$/.test(v)) return dateKey(time(v)!);
  return undefined;
}

// One field can hold several addresses: a JSON list, or joined with commas or
// lines. A comma inside an address stays where it is.
function addressesIn(value: string): string[] {
  const v = value.trim();
  if (v.startsWith("["))
    try {
      return (JSON.parse(v) as unknown[]).map((x) => s(x) || s(obj(x).url));
    } catch {
      return [v];
    }
  // Piece by piece, because one pattern for all of it takes minutes on a field full of empty lines.
  const parts: string[] = [];
  let gap = "";
  for (const piece of v.split(/(?=[\n,])/)) {
    const text = piece.replace(/^[\n,]\s*/, "");
    if (!text) gap += piece;
    else {
      if (!parts.length || /^\^?[a-z][\w+.-]*:\/\//i.test(text)) parts.push(text);
      else parts.push(parts.pop() + gap + piece);
      gap = "";
    }
  }
  const hosts = v.split(/[\n,]/).map((one) => one.trim()).filter(Boolean);
  return parts.length === 1 && hosts.length > 1 && hosts.every((h) => /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(h)) ? hosts : parts.map((one) => one.trim());
}

const inTrash = (title: string) => `${title || "An entry"}: it was in the trash`;
const noPasskey = (title: string) => `${title}: its passkey cannot be moved. The site can make a new one`;

// --- CSV --------------------------------------------------------------------

// Quotes are doubled, except in KeePass 1.x files, which use a backslash.
export function parseCsv(input: string, backslash = false, between?: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const first = text.slice(0, text.search(/\r?\n|$/));
  const count = (c: string) => first.split(c).length;
  const separator = between ?? [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (backslash && c === "\\") field += text[++i] ?? "";
      else if (!backslash && c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === separator) {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field.replace(/(?<!\r)\r+$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((v) => v.trim()));
}

export const norm = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, "");

// One table covers every manager, because they differ mostly in naming.
const COLUMNS = {
  // The last ones are what people write over a table of their own.
  title: ["title", "name", "account", "accountname", "itemname", "sitename", "nume", "cont", "serviciu"],
  url: ["url", "website", "loginuri", "loginurl", "websiteurl", "web", "site", "hostname", "additionalurls", "otheraddresses", "autofillurls", "adresa", "link"],
  username: ["username", "loginusername", "login", "loginname", "user", "userid", "email", "emailaddress", "username2", "username3", "utilizator", "numeutilizator"],
  secret: ["password", "loginpassword", "pwd", "pass", "pw", "parola", "parol"],
  totp: ["otpauth", "totp", "logintotp", "otpurl", "otpsecret", "otp", "2fa", "authenticator", "onetimepassword", "otpauthurl"],
  notes: ["notes", "note", "extra", "comments", "comment"],
  folder: ["folder", "group", "grouping", "category", "vault", "collections"],
  tags: ["tags", "tag"],
  favorite: ["favorite", "fav", "favourite"],
  type: ["type"],
  via: ["signinwith"],
  usedBy: ["usedby"],
  noAgents: ["neverforais"],
  expires: ["expires", "expirydate", "expirationdate"],
  used: ["timelastused", "lastused"],
  changed: ["timepasswordchanged", "modifytime", "lastmodified", "modified"],
  created: ["timecreated", "createtime", "created"],
} as const;
type Column = keyof typeof COLUMNS;
const COLUMN = new Map(Object.entries(COLUMNS).flatMap(([key, names]) => names.map((name, rank) => [name as string, { key: key as Column, rank }] as const)));
const SEVERAL = new Set<Column>(["url", "totp", "folder", "tags"]);
// Bookkeeping of the other program, of no use to a person.
const QUIET = new Set(["guid", "matchurl", "formactionorigin", "reprompt", "icon", "id", "uuid", "archiveddate"]);

function nameSource(headers: string[]): string {
  const has = (...names: string[]) => names.every((n) => headers.includes(n));
  if (has("httprealm", "formactionorigin")) return "Firefox";
  if (has("loginuri", "loginpassword")) return "Bitwarden";
  if (has("title", "url", "username", "password", "notes", "otpauth", "tags", "expires", "type")) return "CTRL";
  if (has("title", "password", "otpauth", "archived")) return "1Password";
  if (has("title", "url", "username", "password", "notes", "otpauth")) return "iCloud Passwords";
  if (has("grouping", "extra")) return "LastPass";
  if (has("username2", "password", "category")) return "Dashlane";
  if (has("matchurl", "pwd")) return "RoboForm";
  if (has("vault", "modifytime")) return "Proton Pass";
  if (has("group", "title", "password") || has("account", "loginname", "password", "website")) return "KeePass";
  if (has("cardholdername", "folder")) return "NordPass";
  if (has("name", "url", "username", "password")) return "Browser";
  return "CSV";
}
// Files that travel next to the passwords and have no password column.
const isSideTable = (headers: string[]) =>
  ["title,note", "type,ccnumber", "type,number,issuedate", "type,firstname,lastname"].some((names) => names.split(",").every((n) => headers.includes(n)));

const kindOf = (type: string): Kind | "folder" | undefined => {
  if (/^folder$/i.test(type)) return "folder";
  if (/^(key|service|note)$/i.test(type)) return type.toLowerCase() as Kind;
  return !type || /^(login|password|wifi|custom)$/i.test(type) ? undefined : "note"; // cards, identities, aliases, papers
};

// AWS splits a key in two. The part that can be shown is its user name.
const awsKey = (name: string, username: string | undefined, secret: string | undefined, source: string) =>
  draftOf(source, { kind: "key", title: name ? `AWS (${name})` : "AWS", addresses: [issuerById("aws")!.manage!], username, secret, issuer: "aws" });

const fromCsv = (text: string, fileName: string) => fromTable(parseCsv(text, /^\uFEFF?"?Account"?,"?Login Name"?,"?Password"?,"?Web Site"?/i.test(text)), fileName);
function fromTable(rows: string[][], fileName: string): ImportResult | null {
  const names = rows[0] ?? [];
  const headers = names.map(norm);
  const at = (name: string) => headers.indexOf(name);
  if (at("secretaccesskey") >= 0)
    // The file that AWS hands out once, when a key is made.
    return { source: "AWS", skipped: [], drafts: rows.slice(1).map((row) => awsKey(row[at("username")] ?? "", row[at("accesskeyid")], row[at("secretaccesskey")], "AWS")) };
  const has = (key: Column) => headers.some((h) => COLUMN.get(h)?.key === key);
  const side = !has("secret") && isSideTable(headers);
  const paper = side && headers.includes("type"); // cards and papers: only their type and note have a place of their own
  const columnOf = (header: string) => (paper && !/^(type|note|accountname)$/.test(header) ? undefined : COLUMN.get(header));
  // "username" comes before "email", whatever the order in the file.
  const order = headers.map((_, i) => i).sort((a, b) => (columnOf(headers[a]!)?.rank ?? 99) - (columnOf(headers[b]!)?.rank ?? 99));
  if (!side && !(has("secret") && (has("url") || has("title")))) return null;
  let source = side ? "Dashlane" : nameSource(headers);
  if (source === "Browser") {
    const known = fileName.match(/edge|chrome|brave|opera|vivaldi/i)?.[0];
    source = known ? cap(known.toLowerCase()) : "Chrome or Edge";
  }
  const drafts: Draft[] = [];
  const skipped: string[] = [];
  for (const row of rows.slice(1)) {
    const found: Partial<Record<Column, string[]>> = {};
    const more: Pair[] = [];
    for (const i of [...order, ...[...row.keys()].slice(headers.length)]) {
      const value = row[i] ?? "";
      const header = headers[i] ?? "";
      const column = columnOf(header)?.key;
      if (!value.trim() || QUIET.has(header)) continue;
      if (header === "customfields") more.push(...jsonFields(value));
      else if (source === "RoboForm" && (header === "rffieldsv2" || !header)) more.push(...roboField(value));
      else if (header === "fields") more.push(...value.split("\n").map((l): Pair => [l.split(":")[0]!, l.slice(l.indexOf(":") + 1).trim()]));
      else {
        const seen = column && (found[column] ??= []);
        if (seen?.includes(value)) continue;
        // A second user name or password must not vanish behind the first.
        if (!seen || (seen.length && !SEVERAL.has(column!))) more.push([human((names[i] ?? "").trim()) || "More", value]);
        else seen.push(value);
      }
    }
    const get = (key: Column) => found[key]?.[0] ?? "";
    const type = get("type");
    const kind = side ? "note" : source === "CTRL" ? (type as Kind) : kindOf(type);
    if (kind === "folder") continue;
    const title = get("title");
    // The first folder of KeePass is the database itself.
    const folders = (found.folder ?? []).map((name) => (source === "KeePass" ? name.replace(/^\/?[^/]+\/?/, "") : name));
    if (/(^|\/)(recycle bin|trash|co\u0219 de gunoi)$/i.test(get("folder"))) {
      skipped.push(inTrash(title));
      continue;
    }
    if (/^chrome:/i.test(get("url"))) {
      skipped.push("Firefox Sync: its internal key is not a login");
      continue;
    }
    const secureNote = /^https?:\/\/sn\/?$/i.test(get("url")); // LastPass
    const totp = found.totp ?? [];
    for (let i = more.length; i--; )
      if (/^(totp|totp key|otp|2fa)$/i.test(more[i]![0]) && parseTotp(more[i]![1])) totp.unshift(...more.splice(i, 1).map(([, v]) => v));
    let secret = get("secret");
    if (/^\{REF:/i.test(secret)) {
      skipped.push(`${title}: its password points to another KeePass entry. Export as KeePass XML to bring it`);
      secret = "";
    }
    const username = get("username");
    let expires = get("expires") && expiryOf(get("expires"));
    const part = (name: string) => row[at(name)] ?? "";
    if (!expires && part("expirationyear")) expires = monthEnd(+part("expirationyear"), +part("expirationmonth"));
    if (get("expires") && !expires) more.push(["Expires", get("expires")]);
    if (kind === "note" && !secureNote && type && !/note/i.test(type)) more.unshift(["Type", type.replace(/_/g, " ")]);
    drafts.push(
      draftOf(source, {
        kind: secureNote ? "note" : kind,
        // Apple adds the user name to the title.
        title: (source === "iCloud Passwords" && username && title.endsWith(` (${username})`) ? title.slice(0, -username.length - 3) : title) || (kind === "note" ? cap(type.replace(/_/g, " ")) : ""),
        addresses: secureNote ? [] : [...new Set((found.url ?? []).flatMap(addressesIn))],
        username: kind === "note" ? undefined : username,
        usedBy: get("usedBy"),
        secret,
        totp,
        notes: get("notes"),
        more: [...(kind === "note" && username ? ([["Username", username]] as Pair[]) : []), ...more],
        tags: [...folders, ...(found.tags ?? []).flatMap((t) => t.split(/[;,]/)), /^(1|true|yes)$/i.test(part("archived")) || part("archiveddate") ? "archived" : ""],
        favorite: /^(1|true|yes)$/i.test(get("favorite")),
        noAgents: /^(1|true|yes)$/i.test(get("noAgents")) || undefined,
        via: get("via").split(";").filter((v): v is SignIn => v in SIGN_INS),
        expires: expires || undefined,
        createdAt: time(get("created")),
        changedAt: time(get("changed")),
        usedAt: time(get("used")),
      }),
    );
  }
  return { source, drafts, skipped };
}

// NordPass: [{"label":"PIN","type":"hidden","value":"4821"}]
function jsonFields(value: string): Pair[] {
  try {
    return list(JSON.parse(value)).map((f) => [s(f.label) || s(f.name) || "Field", s(f.value)]);
  } catch {
    return [["Fields", value]];
  }
}
// RoboForm: "PIN$,,,pwd,4821". The user name and the password are there again.
function roboField(value: string): Pair[] {
  const m = value.match(/^([^,]*?)\$*,[^,]*,[^,]*,([^,]*),([\s\S]*)$/);
  if (!m) return [["More", value]];
  return /^(user id|username|login|password|email)$/i.test(m[1]!) ? [] : [[m[1]!, m[3]!]];
}

// --- Bitwarden --------------------------------------------------------------

// Every value inside, as labelled lines.
const flatten = (value: Json, except: string[] = []): Pair[] =>
  Object.entries(value).flatMap(([key, v]): Pair[] => (except.includes(key) ? [] : v && typeof v === "object" ? flatten(v as Json) : s(v) ? [[human(key), s(v)]] : []));

function fromBitwarden(root: Json): ImportResult {
  const folders = new Map([...list(root.folders), ...list(root.collections)].map((f) => [f.id, s(f.name)]));
  const drafts: Draft[] = [];
  const skipped: string[] = [];
  for (const item of list(root.items)) {
    const title = s(item.name);
    if (item.deletedDate) {
      skipped.push(inTrash(title));
      continue;
    }
    const login = obj(item.login);
    const card = obj(item.card);
    const ssh = obj(item.sshKey);
    const passkey = list(login.fido2Credentials).length > 0;
    if (passkey) skipped.push(noPasskey(title));
    drafts.push(
      draftOf("Bitwarden", {
        kind: item.type === 1 || item.type === undefined ? undefined : item.type === 5 ? "key" : "note",
        title,
        addresses: list(login.uris).map((u) => s(u.uri)),
        username: s(login.username),
        secret: s(login.password) || s(ssh.privateKey),
        totp: [s(login.totp)],
        notes: s(item.notes),
        more: [
          ...list(item.fields).map((f): Pair => [s(f.name) || "Field", s(f.value)]),
          ...flatten(card),
          ...flatten(obj(item.identity)),
          ...flatten(ssh, ["privateKey"]),
        ],
        tags: [folders.get(item.folderId) ?? "", ...(Array.isArray(item.collectionIds) ? item.collectionIds.map((id) => folders.get(id) ?? "") : []), item.archivedDate ? "archived" : ""],
        favorite: item.favorite === true,
        via: passkey ? ["passkey"] : undefined,
        expires: card.expYear ? monthEnd(Number(card.expYear), Number(card.expMonth)) : undefined,
        createdAt: time(item.creationDate),
        changedAt: time(login.passwordRevisionDate),
        history: list(item.passwordHistory).map((h) => ({ secret: s(h.password), at: time(h.lastUsedDate) ?? 0 })),
      }),
    );
  }
  return { source: "Bitwarden", drafts, skipped };
}

// --- 1Password --------------------------------------------------------------

function from1Password(root: Json): ImportResult {
  const drafts: Draft[] = [];
  const skipped: string[] = [];
  for (const vault of list(root.accounts).flatMap((account) => list(account.vaults)))
    for (const item of list(vault.items)) {
      const over = obj(item.overview);
      const details = obj(item.details);
      const title = s(over.title);
      if (item.state === "deleted" || item.trashed) {
        skipped.push(inTrash(title));
        continue;
      }
      const category = s(item.categoryUuid);
      const login = list(details.loginFields);
      const field = (what: string) => s(login.find((f) => f.designation === what)?.value);
      const raw: Raw = {
        title,
        addresses: [s(over.url), ...list(over.urls).map((u) => s(u.url))],
        username: field("username"),
        secret: field("password") || s(details.password),
        totp: [],
        notes: s(details.notesPlain),
        more: login.filter((f) => !f.designation && /^[TEPNU]$/.test(s(f.fieldType)) && s(f.name)).map((f) => [s(f.name), s(f.value)]),
        tags: [...(Array.isArray(over.tags) ? over.tags.map(s) : []), item.state === "archived" ? "archived" : "", s(obj(vault.attrs).name)],
        favorite: Boolean(item.favIndex),
        via: [],
        createdAt: time(item.createdAt),
        history: list(details.passwordHistory).map((h) => ({ secret: s(h.value), at: time(h.time) ?? 0 })),
      };
      for (const f of list(details.sections).flatMap((x) => list(x.fields))) {
        const name = s(f.title) || s(f.id) || "Field";
        const [type, value] = Object.entries(obj(f.value))[0] ?? ["", ""];
        const inner = obj(value);
        const is = (what: RegExp) => what.test(name) || what.test(s(f.id));
        if (type === "totp") raw.totp!.push(s(value));
        else if (type === "date" || type === "monthYear") {
          const date = expiryOf(s(value));
          if (!raw.expires && date && is(/expir|valid ?(to|until)/i)) raw.expires = date;
          else raw.more!.push([name, date ?? s(value)]);
        } else if (type === "ssoLogin") {
          const provider = s(inner.provider).toLowerCase() as SignIn;
          if (provider in SIGN_INS) raw.via!.push(provider);
          else raw.more!.push([name, s(inner.provider)]);
        } else if (type === "sshKey") {
          raw.secret ||= s(inner.privateKey);
          raw.more!.push(...flatten(obj(inner.metadata)));
        } else if (type === "file") skipped.push(`${title}: the file ${s(inner.fileName)} stays in the export`);
        else if (type === "concealed" && !raw.secret && (category !== "001" || is(/^password$/i)) && is(/pass|credential|key|secret|token/i)) raw.secret = s(value);
        else if (type === "string" && !raw.username && is(/^user ?name$/i)) raw.username = s(value);
        else if (/^(string|url)$/.test(type) && is(/^(url|hostname|website|server)$/i)) raw.addresses!.push(s(value));
        else if (value && typeof value === "object") raw.more!.push(...flatten(inner).map(([k, v]): Pair => [`${name}, ${k.toLowerCase()}`, v]));
        else raw.more!.push([name, s(value)]);
      }
      if (obj(details.documentAttributes).fileName) skipped.push(`${title}: the file ${s(obj(details.documentAttributes).fileName)} stays in the export`);
      if (list(details.passkeys).length || details.passkey) skipped.push(noPasskey(title));
      // 112 API credential, 114 SSH key. Without a password, papers and cards read best as a note.
      raw.kind = category === "112" || category === "114" ? "key" : category === "003" || (!raw.secret && !["001", "005"].includes(category)) ? "note" : undefined;
      drafts.push(draftOf("1Password", raw));
    }
  return { source: "1Password", drafts, skipped };
}

// --- Proton Pass ------------------------------------------------------------

function fromProton(root: Json): ImportResult {
  const drafts: Draft[] = [];
  const skipped: string[] = [];
  for (const vault of Object.values(obj(root.vaults)).map(obj)) {
    const folders = new Map(list(vault.folders).map((f) => [f.folderId, s(f.name)]));
    for (const entry of list(vault.items)) {
      const data = obj(entry.data);
      const meta = obj(data.metadata);
      const content = obj(data.content);
      const type = s(data.type);
      const title = s(meta.name);
      if (entry.state === 2) {
        skipped.push(inTrash(title));
        continue;
      }
      const login = type === "login";
      const user = s(content.itemUsername) || s(content.username);
      const email = s(content.itemEmail);
      const passkey = list(content.passkeys).length > 0;
      if (passkey) skipped.push(noPasskey(title));
      const extra = [...list(data.extraFields), ...list(content.sections).flatMap((x) => list(x.sectionFields))];
      const codes = extra.filter((f) => f.type === "totp");
      drafts.push(
        draftOf("Proton Pass", {
          kind: login || type === "wifi" || type === "custom" ? undefined : type === "sshKey" ? "key" : "note",
          title,
          addresses: [...(Array.isArray(content.urls) ? content.urls.map(s) : []), ...list(content.autofillUrls).map((u) => s(u.url))],
          username: user || email,
          secret: s(content.password) || s(content.privateKey),
          totp: [s(content.totpUri), ...codes.map((f) => s(obj(f.data).totpUri))],
          notes: s(meta.note),
          more: [
            ...(user && email && user !== email ? ([["Email", email]] as Pair[]) : []),
            ...(entry.aliasEmail ? ([["Alias", s(entry.aliasEmail)]] as Pair[]) : []),
            ...(login ? [] : flatten(content, ["itemUsername", "itemEmail", "username", "password", "privateKey", "urls", "autofillUrls", "totpUri", "passkeys", "sections"])),
            ...extra.filter((f) => f.type !== "totp").map((f): Pair => [s(f.fieldName) || "Field", s(obj(f.data).content) || s(obj(f.data).timestamp)]),
          ],
          tags: [s(vault.name), folders.get(entry.folderId) ?? ""],
          favorite: entry.pinned === true,
          via: passkey ? ["passkey"] : undefined,
          expires: s(content.expirationDate) ? expiryOf(s(content.expirationDate)) : undefined,
          createdAt: time(entry.createTime),
          changedAt: time(entry.modifyTime),
        }),
      );
    }
  }
  return { source: "Proton Pass", drafts, skipped };
}

// --- KeePass 2 XML ----------------------------------------------------------

function fromKeePass(text: string): ImportResult | null {
  const root = parseXml(text);
  if (root?.name !== "KeePassFile") return null;
  const all = (node: Node | undefined, name: string) => node?.children.filter((c) => c.name === name) ?? [];
  const one = (node: Node | undefined, ...path: string[]) => path.reduce<Node | undefined>((n, name) => all(n, name)[0], node);
  const value = (node: Node | undefined, ...path: string[]) => one(node, ...path)?.text ?? "";
  const strings = (entry: Node) => new Map(all(entry, "String").map((x) => [value(x, "Key"), value(x, "Value")]));
  const bin = value(root, "Meta", "RecycleBinEnabled") === "False" ? "" : value(root, "Meta", "RecycleBinUUID");
  const groups = (node: Node): Node[] => all(node, "Group").flatMap((g) => [g, ...groups(g)]);
  const hex = (id: string) => {
    try {
      return Array.from(atob(id), (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").toUpperCase();
    } catch {
      return "";
    }
  };
  const byId = new Map(groups(one(root, "Root") ?? root).flatMap((g) => all(g, "Entry")).map((e) => [hex(value(e, "UUID")), strings(e)]));
  // {REF:P@I:46C9...}: the password (or the user name) of another entry.
  const follow = (v: string) => v.replace(/\{REF:([PUA])@I:([0-9A-F]{32})\}/gi, (whole, what: string, id: string) => byId.get(id.toUpperCase())?.get({ P: "Password", U: "UserName", A: "URL" }[what.toUpperCase()]!) ?? whole);

  const drafts: Draft[] = [];
  const skipped: string[] = [];
  const walk = (group: Node, path: string[]) => {
    const trash = bin && value(group, "UUID") === bin;
    for (const entry of all(group, "Entry")) {
      const own = strings(entry);
      const take = (key: string) => {
        const v = own.get(key) ?? "";
        own.delete(key);
        return follow(v);
      };
      const title = take("Title");
      if (trash) {
        skipped.push(inTrash(title));
        continue;
      }
      const [username, secret, url, notes] = [take("UserName"), take("Password"), take("URL"), take("Notes")];
      const totp = [take("otp"), take("TimeOtp-Secret-Base32"), take("TOTP Seed")];
      const steps = take("TOTP Settings"); // "30;6", needed only when unusual
      for (const attachment of all(entry, "Binary")) skipped.push(`${title}: the file ${value(attachment, "Key")} stays in the export`);
      drafts.push(
        draftOf("KeePass", {
          title,
          addresses: [url],
          username,
          secret,
          totp,
          notes,
          more: [...own].map(([k, v]): Pair => [k, follow(v)]).concat(steps && !/^30;6$/.test(steps) ? [["TOTP settings", steps]] : []),
          tags: [path.join("/"), ...value(entry, "Tags").split(/[;,]/)],
          expires: value(entry, "Times", "Expires") === "True" ? expiryOf(value(entry, "Times", "ExpiryTime")) : undefined,
          createdAt: time(value(entry, "Times", "CreationTime")),
          changedAt: time(value(entry, "Times", "LastModificationTime")),
          history: all(one(entry, "History"), "Entry").map((old) => ({ secret: strings(old).get("Password") ?? "", at: time(value(old, "Times", "LastModificationTime")) ?? 0 })),
        }),
      );
    }
    for (const inner of all(group, "Group")) walk(inner, trash ? path : [...path, value(inner, "Name")]);
  };
  for (const top of all(one(root, "Root"), "Group")) walk(top, []);
  return { source: "KeePass", drafts, skipped };
}

// --- The previous version of this project -------------------------------------

function fromCockpit(root: Json): ImportResult {
  const areas = new Map(list(root.categories).map((c) => [c.id, s(c.name)]));
  const accounts = new Map(list(root.accounts).map((a) => [a.id, a]));
  const used = new Set<unknown>();
  const drafts = list(root.bookmarks).map((b) => {
    const account = obj(accounts.get(b.accountId));
    used.add(b.accountId);
    return draftOf("NOC Cockpit", {
      kind: account.username ? "login" : "service",
      title: s(b.title),
      addresses: [s(b.url)],
      username: s(account.username),
      notes: s(b.description),
      more: [["Stored in", s(b.credentialRef)], ...flatten(account, ["id", "username", "createdAt", "updatedAt"]).map(([k, v]): Pair => [`Account, ${k.toLowerCase()}`, v])],
      tags: [areas.get(b.categoryId) ?? "", ...(Array.isArray(b.tags) ? b.tags.map(s) : [])],
      favorite: b.favorite === true,
      expires: isDate(b.expiresOn) ? b.expiresOn : undefined,
      createdAt: time(b.createdAt),
      usedAt: time(b.lastOpenedAt),
    });
  });
  // Accounts that no bookmark pointed to.
  for (const [id, a] of accounts)
    if (!used.has(id)) drafts.push(draftOf("NOC Cockpit", { title: s(a.label) || s(a.name) || s(a.username), username: s(a.username), more: flatten(a, ["id", "username", "createdAt", "updatedAt"]) }));
  return { source: "NOC Cockpit", drafts, skipped: [] };
}

// --- Safari's cards, next to the passwords in an iPhone export -------------------

const fromSafariCards = (root: Json): ImportResult => ({
  source: "iCloud Passwords",
  skipped: [],
  drafts: list(root.payment_cards).map((c) =>
    draftOf("iCloud Passwords", {
      kind: "note",
      title: s(c.card_name) || `Card ending in ${s(c.card_number).slice(-4)}`,
      more: flatten(c, ["card_name"]),
      expires: c.card_expiration_year ? monthEnd(Number(c.card_expiration_year), Number(c.card_expiration_month)) : undefined,
    }),
  ),
});

function fromJson(text: string): ImportResult | null {
  let root: Json;
  try {
    root = obj(JSON.parse(text));
  } catch {
    return null;
  }
  if (root.app === "noc-cockpit") return fromCockpit(root);
  if (root.encrypted === true) throw new Encrypted();
  if (Array.isArray(root.items) && list(root.items).every((i) => typeof i.type === "number")) return fromBitwarden(root);
  if (Array.isArray(root.accounts) && list(root.accounts)[0]?.vaults) return from1Password(root);
  if (root.vaults) return fromProton(root);
  if (Array.isArray(root.payment_cards)) return fromSafariCards(root);
  return null;
}

// --- .env files, two-factor links and bookmarks -----------------------------------

const SECRET_NAME = /(key|token|secret|passw|pwd|auth|credential|dsn|private)/i;
const PUBLIC_NAME = /(public|publishable|next_public|vite_|_id$|_url$|region|host|port)/i;

function fromEnv(text: string, fileName = ".env"): ImportResult | null {
  const lines = text.split(/\r?\n/);
  const pairs = lines.flatMap((line) => {
    const m = line.trim().match(/^(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(\S.*)?$/);
    if (!m) return [];
    const said = m[2] ?? "";
    const value = /^(["'`])(.*)\1$/.exec(said)?.[2] ?? said.replace(/(?<!\s)\s+#.*$/, "");
    return value ? [{ name: m[1]!, value }] : [];
  });
  const meaningful = lines.filter((l) => l.trim() && !/^\s*#/.test(l)).length;
  if (!pairs.length || pairs.length < meaningful * 0.6) return null;
  const drafts: Draft[] = [];
  const skipped: string[] = [];
  const twin = (name: string, from: RegExp, to: string) => (from.test(name) ? pairs.find((p) => p.name.toLowerCase() === name.toLowerCase().replace(from, to)) : undefined);
  for (const { name, value } of pairs) {
    if (twin(name, /access_key_id$/i, "secret_access_key")) continue; // goes with the other half
    const id = twin(name, /secret_access_key$/i, "access_key_id");
    if (id) {
      drafts.push({ ...awsKey(name, id.value, value, ".env"), notes: `From ${fileName}` });
      continue;
    }
    const known = findKey(value);
    const named = SECRET_NAME.test(name) && !PUBLIC_NAME.test(name) && value.length >= 8;
    if (!known && !named) {
      skipped.push(`${name}: does not look like a secret`);
      continue;
    }
    drafts.push({
      kind: "key",
      title: known && known.issuer.id !== "jwt" ? `${known.issuer.name} (${name})` : name,
      url: known?.issuer.manage,
      secret: value,
      issuer: known?.issuer.id,
      notes: `From ${fileName}`,
      tags: [],
      source: ".env import",
    });
  }
  return { source: ".env file", drafts, skipped };
}

// "otpauth://totp/ACME:me@acme.com?secret=..." as authenticator apps write it.
export function fromOtpLink(link: string): Draft | null {
  if (!/^otpauth:/i.test(link) || !parseTotp(link)) return null;
  const url = new URL(link);
  const label = decodeURIComponent(url.pathname.replace(/^\/+(totp\/)?/, ""));
  const [before, after] = label.includes(":") ? label.split(/:\s*/, 2) : ["", label];
  const issuer = url.searchParams.get("issuer") || before;
  return { kind: "login", title: issuer || after || "Two-factor", username: after || undefined, totp: link, tags: [], source: "Two-factor import" };
}
function fromOtpList(text: string): ImportResult | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length || !lines.every((l) => /^otpauth:/i.test(l.trim()))) return null;
  const drafts = lines.flatMap((l) => fromOtpLink(l.trim()) ?? []);
  return { source: "Two-factor codes", drafts, skipped: lines.length > drafts.length ? [`${lines.length - drafts.length} codes of a kind CTRL cannot make`] : [] };
}

function fromBookmarks(html: string): ImportResult | null {
  if (!/NETSCAPE-Bookmark-file/i.test(html)) return null;
  const drafts: Draft[] = [];
  const folders: string[] = [];
  const decode = (v: string) =>
    v
      .replace(/<[^<>]+>/g, "")
      .replace(/&(amp|lt|gt|quot|#39);/g, (_, n: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[n]!)
      .trim();
  // A name ends soon, or else each beginning would look through the whole file for its end.
  const token = /<h3[^<>]*>([\s\S]{0,2000}?)<\/h3>|<\/dl>|<a\s[^<>]*?href="([^"]*)"[^<>]*>([\s\S]{0,2000}?)<\/a>/gi;
  for (const m of html.matchAll(token)) {
    if (m[1] !== undefined) folders.push(decode(m[1]));
    else if (m[2] === undefined) folders.pop();
    else if (/^https?:/i.test(m[2]))
      drafts.push({
        kind: "service",
        title: decode(m[3] ?? ""),
        url: decode(m[2]),
        tags: folders.slice(-1).filter((f) => !/^(bookmarks? (bar|toolbar|menu)|favorites bar|other)/i.test(f)),
        source: "Bookmarks import",
      });
  }
  return { source: "Bookmarks", drafts, skipped: [] };
}

// --- Entry points --------------------------------------------------------------

const MAX = 60_000_000;
class Encrypted extends Error {
  constructor() {
    super("This export is encrypted. Export it again without a password.");
  }
}

// Accounts in a table that somebody made in Excel. The headings are not always in the
// first line.
function fromWorkbook(data: Uint8Array, name: string): ImportResult | null {
  let book = false;
  unzipSync(data, { filter: (f) => { book ||= isWorkbook([f.name]); return false; } });
  if (!book) return null;
  const found = readSheets(data).flatMap(({ rows }) => {
    for (let at = 0; at < 5; at++) {
      const table = fromTable(rows.slice(at), name);
      if (table) return table;
    }
    return [];
  });
  if (!found.length) throw new Error("No accounts were found in this Excel file. The first line has to say what each column is: title, website, username, password.");
  return { source: "Excel", drafts: found.flatMap((t) => t.drafts), skipped: found.flatMap((t) => t.skipped) };
}

function readArchive(data: Uint8Array): ImportResult {
  // 1Password, Proton Pass, Dashlane and iPhone exports are ZIP archives.
  const skipped: string[] = [];
  const inside = unzipSync(data, {
    filter: (f) => {
      if (/\.pgp$/i.test(f.name)) throw new Encrypted();
      if (/(^|\/)(attachments|files)\/./i.test(f.name) && !f.name.endsWith("/")) {
        skipped.push(`${f.name.split("/").pop()}: files stay in the export`);
        return false;
      }
      return /\.(csv|json|data|xml)$/i.test(f.name) && f.originalSize < MAX;
    },
  });
  const results = Object.entries(inside).flatMap(([path, bytes]) => {
    try {
      return [readImport({ name: path, data: bytes })];
    } catch (error) {
      if (error instanceof Encrypted) throw error;
      return []; // other files in the archive, such as browsing history
    }
  });
  if (!results.length) throw new Error("No passwords were found in this archive.");
  return {
    source: [...new Set(results.map((r) => r.source))].join(", "),
    drafts: results.flatMap((r) => r.drafts),
    skipped: [...results.flatMap((r) => r.skipped), ...skipped],
  };
}

// Excel still writes CSV files in the code page of the country. Between Poland and
// Romania that is 1250, elsewhere mostly 1252. Letters like the \u015f in Bra\u015fov tell which,
// or else the place where this computer is.
const CENTRAL = /[a-z]{2}[\xba\xfe]|[\xaa\xba\xde\xfe][a-z]|[a-z][\xb3\xb9][a-z]/i;
const THERE = /Bucharest|Chisinau|Warsaw|Prague|Bratislava|Budapest|Zagreb|Ljubljana|Belgrade|Sarajevo|Podgorica|Tirane/;
export function textOf(data: Uint8Array): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data);
  const text = new TextDecoder().decode(data);
  const count = (of: RegExp) => text.match(of)?.length ?? 0;
  const broken = count(/\uFFFD/g);
  if (!broken || count(/[\u0080-\uFFFC]/g) > broken) return text;
  const western = new TextDecoder("windows-1252").decode(data);
  return CENTRAL.test(western) || THERE.test(Intl.DateTimeFormat().resolvedOptions().timeZone) ? new TextDecoder("windows-1250").decode(data) : western;
}

export function readImport({ name, data }: ImportFile): ImportResult {
  if (data.length > MAX) throw new Error("This file is too large to be an export.");
  refuseOldExcel(data);
  if (data[0] === 0x50 && data[1] === 0x4b) return fromWorkbook(data, name) ?? readArchive(data);
  const text = textOf(data);
  const found =
    (/^\s*[{[]/.test(text) ? fromJson(text) : null) ??
    (/^\s*</.test(text) ? (fromBookmarks(text) ?? fromKeePass(text)) : null) ??
    fromOtpList(text) ??
    fromCsv(text, name) ??
    fromEnv(text, name);
  if (!found) throw new Error("This file is not a known export. Use a CSV, Excel, JSON, XML or ZIP file, a .env file or bookmarks HTML.");
  return found;
}

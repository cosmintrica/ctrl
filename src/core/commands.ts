// Commands that a program starts with keys of the person: what it can ask for, how a
// person reads it, and how the keys stay out of what the program gets back. The
// extension and its program on the computer both use this.
import { concat, toBase64, utf8 } from "./bytes";

export interface Command {
  command: string[]; // the program, then each argument by itself
  folder: string;
  keys: Record<string, string>; // a variable, and what the program calls the entry for it
  seconds: number; // how long it may run
}

// A whole path on a drive of this computer. Even to look for a file on another computer
// tells that one who this Windows user is.
export const isLocal = (path: string) => /^[a-z]:[\\/][^:*?"<>|]*$/i.test(path);

// What a person reads before they say yes must not hold something that they cannot see, or
// that looks like a space and is another sign.
const UNSEEN = /[^\P{C}\n\t]|[^\P{Z} ]|\p{Default_Ignorable_Code_Point}|[\u2800\u{1d159}]/u;
export function unseenIn(text: string): string | undefined {
  const char = UNSEEN.exec(text)?.[0];
  return char && `There is a character in it that a person cannot see, U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}.`;
}
// A Latin word can hold a letter of these that looks the same.
const TWINS = /[\p{Script=Cyrillic}\p{Script=Greek}]/u;
const ANY_OTHER = /[^\P{L}\p{Script=Latin}\p{Script=Common}]/u;
const mixed = (text: string, others: RegExp) => text.split(/[^\p{L}\p{M}]+/u).some((word) => /\p{Script=Latin}/u.test(word) && others.test(word));
// Whether somebody who reads a path knows which one it is. Two spaces look like one, and
// nobody sees a space at the end of a name.
export const isClear = (path: string) => path.length <= 300 && !unseenIn(path) && !/ {2}|[\n\t]| [\\/]|[\\/] | \.[^\\/ ]*$|^ | $/.test(path) && !mixed(path, ANY_OTHER);
// A site decides who gets the key, so a person has to see in an address where programs go. They go to
// what follows the last @ in front of the path. And a name can be in letters that only look like a to
// z, or go on after a sign that only looks like a slash. So an address has the form that browsers show.
// Behind the site stands its path, the next address, or an end, which can also be that of a sentence.
const BEHIND = String.raw`[/?#]|,[a-z]+://|[^\w\s/\\?#@-]{0,3}(?:$| (?![^/\\?#]*@))`;
const SHOWN = new RegExp(String.raw`^[a-z]+://(?:(?!localhost\b)[^\s.@/\\?#]*@)?(?:[\da-z_.-]+|\[[\da-f:.]+\])(?::\d*)?(?=${BEHIND})`);
const LIKE_A_SITE = /\S\.[a-z\d-]{1,14}(?![a-z\d-])|(?<![\w.-])localhost\b/i;
const asRead = (name: string) => name.normalize("NFKC").replaceAll("\u3002", "."); // by programs, for which some signs that only look like .com are that
function misleading(part: string): string | undefined {
  const whole = part.trim().replace(/^[-\w]+=\s*/, "");
  if (/^(?:https?|wss?|ftp):[\t\n/\\]*[^\s/\\]/i.test(whole) && !SHOWN.test(whole)) return whole;
  if (LIKE_A_SITE.test(/^[a-z][\w+.-]+:\/{2,}([^\s/?#]*)@/i.exec(whole)?.[1] ?? "")) return whole;
  // In a text or a script an address can stand anywhere, also as https:\/\/, and a quote can follow it.
  const all = (pattern: RegExp) => Array.from(part.matchAll(pattern), ([, one]) => one!);
  return (
    all(/(?:\/\/|[a-z]{2}:[/\\]+)([^\s/\\?#]+)/gi).find((site) => /[^!-~]/.test(site.replace(/[^\p{L}\p{N}]+$/u, "")) && /\.|%2e/i.test(asRead(site))) ??
    all(/[a-z]{2}:[/\\]+(?:[^\s/\\?#@]*@)?([\w-]+\.[\w.-]+)/gi).find((site) => /[A-Z]/.test(site)) ??
    all(/(?:\/\/|[a-z]{2}:[/\\]+)([^\s/?#"'`<>]*)@/gi).find((user) => LIKE_A_SITE.test(user)) ??
    part.split(/[\s!"$&'()*+,;<=>[\]^`{|}~]+|%(?![2-7][\da-f])|:(?![/\\])/i).find((word) => /[^!-~]/.test(bareSite(word))) ??
    [part, ...part.split(/[\s"'`()<>]+/)].find(misleadsBare)
  );
}
// Without https:// it can also be a file, a version, an e-mail address, or two sentences. So there a site
// has to end as they do (.com), and a letter with a sign above or below it is fine. In a script it stands
// between any signs that no site has, such as $x, which can be nothing. A quote or an arrow in front of
// it is fine too, but not what only looks like a slash or a colon.
function bareSite(word: string): string {
  const [, site = ""] = /^\\*(?:[^/\\?#]*@)?[!"$-,;<=>^_`{|}~\p{Pi}\p{Ps}\u2026\u2190-\u21ff]*([^/\\?#:]*)/u.exec(word)!;
  const read = asRead(site).replace(/%([2-7][\da-f])/gi, (_, code) => String.fromCharCode(parseInt(code, 16))); // %2E is a dot for some programs
  return /\.(?:[a-z]{2,}|xn--[a-z\d-]+)\.?$/i.test(read) ? site.normalize("NFD").replace(/\p{M}/gu, "") : "";
}
const A_SITE = /^(?:localhost|(?:[\w-]+\.)+[a-z][\w-]*):|^(?:[^@]+\.(?:com|net|org)|[^@]+\.[^@.]+\.(?:ai|io|co|dev|app)|\d+(?:\.\d+){3}|localhost)(?![a-z\d])/i;
function misleadsBare(text: string): boolean {
  const word = text.replace(/^[-\w]+=/, "").replace(/[\t\n]/g, "").replace(/^mailto:([^/?]*)(?:\?.*)?$/i, "$1");
  if (word.includes(" ")) return false;
  if (/%[2-7][\da-f]/i.test(bareSite(word))) return true;
  const [, before = "", port = "", path = ""] = /^(?:([^/?#]*)@)?[^/\\?#@:]*(:[^/\\?#@]*)?(.*)/s.exec(word)!;
  const isAddress = /^:\d+$/.test(port) || (!port && /^(?:\/|[?#].)/.test(path));
  // A quote or a bracket there can be a part of the username, or of the code around it. Where one stands
  // right before the @, it is most often code: import('@me/x'), or a folder: C:\registry.example.org\@me.
  const name = asRead(before);
  const last = (text: string) => text.split(/["'`(){}<>[\]\\@,;]/).at(-1)!;
  const misleads = (user: string) => (isAddress || A_SITE.test(user)) && (LIKE_A_SITE.test(user) || /[^!-~]/.test(user));
  return misleads(name.split(/["'`(){}<>[\]\\]/)[0]!) || misleads(last(name)) || A_SITE.test(last(name.replace(/\b[a-z]:\\[^"'`(){}<>[\]]*\\$|["'`(){}<>[\]\\]+$/i, "")));
}
export const sayUnclear = (path: string) => `A person could take ${path} for another path, so CTRL starts nothing there.`;

const LONGEST = 2_000; // more than that nobody reads before they say yes
const VARIABLE = /^(?!__proto__$)[A-Z_][A-Z0-9_]{0,99}$/i;
// From these a program learns what to load, what to start, whom to trust or where to send
// things. With something that an AI put into the vault itself, a harmless command would do
// what no window shows. No list can have all of them, so these are the usual ones.
const ORDERS = [
  /^(?:pathext|comspec|systemroot|windir|temp|tmp|userprofile|appdata|localappdata|programdata|prompt|env|ifs|visual|kubeconfig|makefiles|g?viminit|exinit|cc|cxx|rustc|rustdoc)$/i,
  /^(?:ld|dyld|git|pip|uv|cor|coreclr|complus|dotnet|aspnetcore|msbuild|node|npm_config|yarn|corepack|bun_config|bash|openssl|ssl|tf_cli|docker|aws_endpoint|r_(?:profile|environ|libs)|lua_init|go(?:bin|env|sumdb|toolchain|vcs))(?:_|$)|^(?:i?python|perl|ruby|less)/i,
  /(?:path|dir|root|home|file|rc|proxy|shell|browser|editor|pager|host)$/i,
  /(?:^|_)(?:options?|opts?|args|\w*flags|command|cmd|[rs]sh|askpass|preload|init|hooks?|wrapper|runner|compiler|linker|libs?|plugins?|ca_bundle|ca_certs?|registry|mirror|hostname|server|endpoint|api_base|(?:base|api|server|proxy|endpoint|index|registry)_?ur[li])$/i,
];
const OF_A_SECRET = /^(?!r_)(?:.*_)?(?:token|key|secret|password|pass|pat|auth(?:token)?|user(?:name)?)$/i; // GIT_TOKEN, but not R_PROFILE_USER
const givesOrders = (name: string) => ORDERS.some((orders) => orders.test(name)) && !OF_A_SECRET.test(name);

// All of it in the right form, or what is wrong with it.
export function readCommand(given: unknown): Command | string {
  const { command, folder, keys, seconds } = (given ?? {}) as Partial<Record<keyof Command, unknown>>;
  if (!Array.isArray(command) || !command.every((part) => typeof part === "string") || !command[0]?.trim()) return "Say which program to start, and each of its arguments by itself.";
  if (command.length > 100 || command.join(" ").length > LONGEST) return `This command is too long for a person to check. Say it in less than ${LONGEST.toLocaleString("en")} characters, or put it into a file and start that.`;
  if (typeof folder !== "string" || folder.length > 300 || !isLocal(folder)) return "Say in which folder to start it, as a whole path on a drive of this computer.";
  const unseen = unseenIn(`${command.join(" ")} ${folder}`);
  if (unseen) return `${unseen} Write it in another way.`;
  if (mixed(command.join(" "), TWINS)) return "There is a word in it with letters of two alphabets that look the same. Write it with those of one.";
  const address = command.map(misleading).find(Boolean);
  if (address) return `A person could take ${address.slice(0, 100)} for an address of another site. Write it as browsers do: https://, the site in small letters or with xn--, and no dot in front of an @ (that is %2E). If it is a file, write its folder in front of it.`;
  if (!isClear(folder)) return sayUnclear(folder);
  const wanted = Object.entries(keys && typeof keys === "object" ? (keys as Record<string, unknown>) : {});
  if (!wanted.length || wanted.length > 5) return "Say which key goes into which variable, for one to five variables.";
  for (const [name, which] of wanted) {
    if (!VARIABLE.test(name)) return "The name of a variable can have only letters, digits and _.";
    if (givesOrders(name)) return `Programs take orders from ${name}, such as what to load, so no key goes into it. Name the variable that is there for the key.`;
    if (typeof which !== "string" || !withoutPart(which) || which.length > 200) return `Say which key goes into ${name}.`;
  }
  // For Windows two names are the same when only large and small letters differ.
  if (new Set(wanted.map(([name]) => name.toLowerCase())).size < wanted.length) return "Two of the variables have the same name.";
  return {
    command: [...(command as string[])],
    folder,
    keys: Object.fromEntries(wanted) as Record<string, string>,
    seconds: typeof seconds === "number" && seconds >= 1 ? Math.min(Math.round(seconds), 600) : 120,
  };
}

// As somebody would type it. What has a space in it stands in quotes.
export const sayPart = (part: string) => (/^[^\s"]+$/.test(part) ? part : `"${part.replaceAll('"', '\\"')}"`);
export const sayCommand = (command: string[]) => command.map(sayPart).join(" ");

// One entry, and where its parts go. "id" is the username or the ID that is saved with
// a key, for services that want both.
export interface Wanted {
  which: string;
  variables: { name: string; part: "key" | "id" }[];
}
const withoutPart = (text: string) => text.trim().replace(/\s*#id$/i, "");
export function wantedOf(keys: Record<string, string>): Wanted[] {
  const all = new Map<string, Wanted>();
  for (const [name, text] of Object.entries(keys)) {
    const which = withoutPart(text);
    const one = all.get(which.toLowerCase()) ?? { which, variables: [] };
    one.variables.push({ name, part: which === text.trim() ? "key" : "id" });
    all.set(which.toLowerCase(), one);
  }
  return [...all.values()];
}

// --- What comes back -------------------------------------------------------------------

// What a terminal would show of it, without colors and other orders to the terminal.
export const plain = (text: string) =>
  text
    .replace(/\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\^_])/g, "")
    .replace(/[^\n\b]\u0008/g, "") // a sign that the next one was written over
    .split("\n")
    .map(lastWritten)
    .join("\n")
    .replace(/[^\P{C}\n\t]/gu, "");
// Of a line that was written over again and again, the last one. Without a pattern, because
// one line can be very long.
function lastWritten(line: string): string {
  let end = line.length;
  while (line[end - 1] === "\r") end--;
  return line.slice(line.lastIndexOf("\r", end - 1) + 1, end);
}

const PIECE = 8;
export const HIDDEN = "[hidden by CTRL]";
const piecesOf = (texts: string[], length: number) => new Set(texts.flatMap((text) => Array.from({ length: Math.max(0, text.length - length + 1) }, (_, i) => text.slice(i, i + length))));
const small = (text: string) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase()); // of the same length

// As bytes, in the two ways in which programs on Windows keep a text.
const wide = (text: string) => new Uint8Array(Uint16Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)).buffer);
const inBytes = (secret: string) => [utf8(secret), wide(secret)];

// The ways in which programs write down a key.
function forms(secret: string): string[] {
  // Base64 takes three bytes at a time, so a key looks different after one or two others.
  // What depends on those, or on what follows, is left out.
  const asBase64 = (bytes: Uint8Array) => [0, 1, 2].map((before) => toBase64(concat(new Uint8Array(before), bytes)).slice(before && before + 1, Math.floor(((before + bytes.length) * 8) / 6)));
  const once = inBytes(secret).flatMap(asBase64);
  // And in a text that is base64 as a whole, as Kubernetes keeps the login of a registry.
  const inBase64 = [...once, ...once.map(utf8).flatMap(asBase64)];
  return [
    secret,
    encodeURIComponent(secret.replace(/\p{Cs}/gu, "")),
    ...inBase64,
    ...inBase64.map((text) => text.replaceAll("+", "-").replaceAll("/", "_")),
    Array.from(utf8(secret), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  ];
}

// What a program puts between two parts of a key it puts between all, so they stand at equal distances:
// next to each other, or with one or more things between them.
const inSteps = <T>(all: T[], farthest: number): T[][] =>
  Array.from({ length: farthest }, (_, i) => i + 1).flatMap((step) => Array.from({ length: step }, (_, first) => Array.from({ length: Math.ceil((all.length - first) / step) }, (_, i) => all[first + i * step]!)));

// They also write it byte by byte: <Buffer 73 6b 2d>, 73:6b:2d, 0x73, 0x6b, [115, 107, 45],
// {"0":115,"1":107}, or in the ways of od, xxd and hexdump. So each word there is read as the bytes
// that it could be.
type Span = [from: number, to: number];
type Byte = [value: number, ...Span];
function inHex(word: string, at: number): Byte[] {
  const digits = /^(?:0?x|u00)?((?:[\da-f]{2})+)$/i.exec(word)?.[1] ?? "";
  const from = at + word.length - digits.length;
  return Array.from({ length: digits.length / 2 }, (_, i) => [parseInt(digits.slice(2 * i, 2 * i + 2), 16), from + 2 * i, from + 2 * i + 2]);
}
const inNumbers = (base: number, shape: RegExp) => (word: string, at: number): Byte[] => {
  if (!shape.test(word)) return [];
  const [value, to] = [parseInt(word, base), at + word.length];
  // Two bytes can be one number there, and then the second one stands first.
  return base ** word.length > 1000 ? [[value & 255, at, to], [value >> 8, at, to]] : [[value, at, to]];
};
const READERS = [inHex, inNumbers(10, /^\d{1,3}$/), inNumbers(8, /^[0-3][0-7]{2}$/), inNumbers(2, /^[01]{8}$/), inNumbers(16, /^[\da-f]{4}$/i), inNumbers(8, /^[01][0-7]{5}$/)];
function byteByByte(text: string, secrets: string[]): Span[] {
  const pieces = new Set(secrets.flatMap(inBytes).flatMap((bytes) => Array.from({ length: Math.max(0, bytes.length - PIECE + 1) }, (_, i) => bytes.slice(i, i + PIECE).join())));
  const words = [...text.matchAll(/[\da-z]+/gi)];
  // What stands before a colon can also be the place of the byte.
  const placed = words.filter(({ 0: word, index }) => !/^["']?:/.test(text.slice(index + word.length, index + word.length + 2)));
  return [words, placed].flatMap((some) =>
    READERS.flatMap((read) => {
      const bytes = some.flatMap(({ 0: word, index }) => read(word, index));
      return inSteps(bytes, 4).flatMap((row) => {
        const values = row.map(([value]) => value);
        return row.flatMap(([, from], i): Span[] => (pieces.has(values.slice(i, i + PIECE).join()) ? [[from, row[i + PIECE - 1]![2]]] : []));
      });
    }),
  );
}

// Or sign by sign: ["s","k"], {"0":"s","1":"k"}, s;k or each on a line of its own. Longer words do not
// count for the distance, or the place of a sign would change it more than once. Here a row is the
// places of signs that are read one after another.
const SIGNS = /[\p{L}\p{N}_]{2,}|(["'`])([^\n])\1|(["'`])(?:[\p{L}\p{N}_.-]{2,}|)\3|(\S)/gu;
const FARTHEST = 20;
function signBySign(text: string): number[][] {
  const signs = [...text.matchAll(SIGNS)].flatMap(({ 2: quoted, 4: sign, index }) => (quoted ? [index + 1] : sign ? [index] : []));
  return inSteps(signs, FARTHEST);
}

// Or in parts that are too short to be found: in fours, or in lines of seven signs. So only letters
// and digits count here, and more of them, because "GitHub Pages" is no piece of github_pat_11A.
const LETTERS = 12;
const everySign = (text: string) => Array.from({ length: text.length }, (_, i) => i);
const everyLetter = (text: string) => everySign(text).filter((i) => /[\p{L}\p{N}]/u.test(text[i]!));

// Programs do not agree on which signs of a key they write in another way: %2B, \x2B, \u002B, &#43;,
// &amp;, \/ or "". So a text is also read with what those stand for. `places`: where each sign began.
const WRITTEN = /(?:%|\\x)([\da-f]{2})|\\u([\da-f]{4})|&#(x[\da-f]{2}|\d{2,3});|&(amp|lt|gt|quot|apos);|\\([nrt!-/:-@[-`{-~])|(["'$%])\6/gi;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", n: "\n", r: "\r", t: "\t" };
function asMeant([text, places]: [string, number[]]): [string, number[]] | undefined {
  let [read, done, at] = ["", 0, [] as number[]];
  const copy = (to: number) => {
    read += text.slice(done, to);
    for (; done < to; done++) at.push(places[done]!);
  };
  for (const match of text.matchAll(WRITTEN)) {
    const [all, short, long, number, name, after, twice] = match;
    const sign = after ?? twice ?? name;
    copy(match.index);
    read += sign ? (NAMED[sign.toLowerCase()] ?? sign) : String.fromCharCode(Number(number?.replace(/x/i, "0x") ?? `0x${short ?? long}`));
    at.push(places[done]!);
    done += all.length;
  }
  if (!done) return undefined;
  copy(text.length);
  return [read, [...at, places[done]!]];
}

// Takes every piece of a key out of a text, also when only a part of it is there. It
// cannot see through what a program does on purpose, such as writing it backwards.
export function hide(text: string, secrets: string[]): string {
  if (secrets.some((secret) => secret.length < PIECE)) return text && "[CTRL leaves this out: the key is so short that it could not be found in it]";
  const all = secrets.flatMap(forms).map(small);
  const known = new Set(all.join("").split("")); // most of a text has other signs, and is done sooner
  const pieces = piecesOf(all, PIECE);
  const parts = piecesOf(all.map((form) => everyLetter(form).map((i) => form[i]).join("")), LETTERS);
  const found = byteByByte(text, secrets);
  // JSON inside of JSON has such signs twice.
  let read: [string, number[]] | undefined = [text, [...everySign(text), text.length]];
  for (let times = 0; read && times < 4; times++) {
    const [now, places] = [small(read[0]), read[1]];
    const search = (row: number[], wanted: Set<string>, length: number) => {
      let last = "";
      for (let i = 0; i < row.length; i++) {
        const sign = now[row[i]!]!;
        last = known.has(sign) ? last.slice(1 - length) + sign : "";
        if (last.length === length && wanted.has(last)) found.push([places[row[i - length + 1]!]!, places[row[i]! + 1]!]);
      }
    };
    for (const row of [everySign(now), ...signBySign(now)]) search(row, pieces, PIECE);
    search(everyLetter(now), parts, LETTERS);
    read = asMeant(read);
  }
  let [out, done] = ["", 0]; // `done`: so far the text is copied or hidden
  for (const [from, to] of found.sort(([a], [b]) => a - b)) {
    if (from > done || !done) out += text.slice(done, from) + HIDDEN;
    done = Math.max(done, to);
  }
  return out + text.slice(done);
}

export interface Ended {
  how: "ended" | "time" | "stopped" | "failed";
  code: number | null;
  seconds: number;
  output: string; // without the keys
}
export function sayEnded({ how, code, seconds, output }: Ended): string {
  const first = {
    ended: `It ended with exit code ${code} after ${seconds} s.`,
    time: `CTRL stopped it after ${seconds} s, because that was its time. For more, say how many seconds it may run.`,
    stopped: `It was stopped after ${seconds} s.`,
    failed: "Windows could not start it.",
  }[how];
  return [first, output.includes(HIDDEN) && `Where the key was, it says ${HIDDEN}.`, output ? `\n${output}` : "It wrote nothing."].filter(Boolean).join(output ? "\n" : " ");
}

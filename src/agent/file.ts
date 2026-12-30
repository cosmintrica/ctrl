// Finds a key in a file, for `save_key`. So it goes from there into CTRL, and the AI does
// not have to read it. What does not look clear counts as not found: half a key in the
// vault, or something that is none, would be worse than nothing.
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { isLocal } from "../core/commands";

const LARGEST = 1_000_000;
const LONGEST = 21_000; // a little more than an entry holds
const MOST = 50; // places in one file

// Files in which a text stands in quotes. What has none is a variable, a type or a call.
const CODE = /(?:\.(?:[cm]?[jt]sx?|json[5c]?|html?|ejs|erb|vue|svelte|astro|py[iw]?|rb|php|java|kts?|groovy|gradle|scala|cs|go|rs|swift|dart|c|cc|cpp|h|hpp|ps[dm]?1|tf|tfvars|hcl|toml)|[\\/](?:rake|gem|pod|fast|vagrant|jenkins)file)$/i;
// In these a sign in the middle of a value can be an order.
const SCRIPT = /\.(?:sh|bash|zsh|ksh|bat|cmd)$/i;
// These write comments and texts in ways of their own.
const FOREIGN = /\.(?:sql|lua|p[lm]|r|jl|exs?|erl|hs|fsx?|clj[cs]?|vb[as]?|bas|asp|mm?|ml)$/i;
// From a secret of Kubernetes a program gets something else than what stands there.
const isPacked = (text: string) => /\bkind["']?\s*:\s*["']?\w*Secret\b/.test(text) && /\b(?:encryptedD|d)ata["']?\s*:/.test(text);

// Everything that this name stands for in a file: .env, INI, TOML, YAML, JSON, or a script
// that sets it. Nothing when one of the places is not clear, or when the last one is empty.
export function valuesOf(text: string, name: string, file = ""): string[] {
  const values = FOREIGN.test(file) || isPacked(text) ? [] : (inJson(text, name) ?? inLines(text, name, file));
  const isClear = values.at(-1) && values.every((value) => value !== undefined && !value.includes("\ufffd"));
  return isClear ? [...new Set(values.filter(Boolean) as string[])] : [];
}

// "OpenAI:ApiKey" and "OpenAI.ApiKey" are the property ApiKey inside of OpenAI.
function inJson(text: string, name: string): string[] | undefined {
  if (!/^\s*[{[]/.test(text)) return undefined;
  let all: unknown;
  try {
    all = JSON.parse(text);
  } catch {
    return undefined; // with comments, or an INI file that starts with a [section]
  }
  const end = `.${name.replaceAll(":", ".")}`;
  const found: string[] = [];
  const look = (value: unknown, path: string) => {
    if (value && typeof value === "object") for (const [key, inside] of Object.entries(value)) look(inside, `${path}.${key}`);
    else if (typeof value === "string" && path.endsWith(end)) found.push(value);
  };
  look(all, "");
  return found;
}

// A line that begins with one of these is switched off. In an .npmrc an address stands
// before the name: //registry.npmjs.org/:_authToken=
const OFF = /^\s*(?:[#;!]|::|\/\/(?!\S*\/:$)|--(?:\s|$)|@?rem\s)/i;
// So is all of this, when it begins on a line of its own, up to its end or that of the file.
const BLOCKS = [/^[ \t]*\/\*[^]*?(?:\*\/|(?![^]))/gm, /^[ \t]*<!--[^]*?(?:-->|(?![^]))/gm, /^[ \t]*<#[^]*?(?:#>|(?![^]))/gm, /^=begin\b[^]*?(?:^=end\b|(?![^]))/gm];
// What comes behind one of these can be switched off, or only an example. Nobody can tell.
const BEHIND = /\s(?:#|\/\/\s|\/\*|--\s)|<!--|&\s*(?:rem\s|::)/i;
// In code that is whatever is inside of a text, on one line or on many, or of a comment.
const PARTS = /"(?!"")(?:\\.|[^"\\\n])*"|'(?!'')(?:\\.|[^'\\\n])*'|("""|'''|`)(?:\\[^]|[^\\])*?(?:\1|$)|@(["'])\n[^]*?(?:\n\2@|$)|\/\*[^]*?(?:\*\/|$)|<!--[^]*?(?:-->|$)|<#[^]*?(?:#>|$)|(?:\/\/|#).*/g;
function inLines(all: string, name: string, file: string): (string | undefined)[] {
  const [code, script] = [CODE.test(file), SCRIPT.test(file)];
  const text = BLOCKS.reduce((left, block) => left.replace(block, ""), all);
  const parts = code ? [...text.matchAll(PARTS)] : undefined;
  const exact = name.replace(/[^\w]/g, "\\$&");
  // Not the end of a longer name, and not where it is only used, as in ${NAME:-other}. With
  // += and the like there is more to it than what stands here.
  const places = text.matchAll(new RegExp(`(?<![\\w.-]|\\$\\{)(["'\`]?)${exact}\\1[ \\t]*(?:([+.|?&]{1,2}=)|:=|=>|[=:](?!=))[ \\t]*`, "g"));
  const found: (string | undefined)[] = [];
  let seen = 0;
  for (const place of places) {
    if (++seen > MOST) return [];
    const at = place.index;
    const before = text.slice(text.lastIndexOf("\n", at) + 1, at);
    if (OFF.test(before)) continue;
    const isInside = parts ? parts.some(({ index, 0: part }) => index < at && at < index + part.length) : BEHIND.test(before);
    const rest = text.slice(at + place[0].length).slice(0, LONGEST);
    if (isInside || place[2]) found.push(undefined);
    else if (/^["']/.test(rest)) found.push(quoted(rest, code));
    else found.push(code ? undefined : bare(rest, before, script));
  }
  return found;
}

// Something else can stand there than the value: a variable, or a part of the text.
const STANDS_IN = /\$[\w{($]|#\{|\{\{/;
// In code a text can go on after the end of the line: with a sign, or with another text that
// is not the next name.
const GOES_ON = /^(?:[ \t]*(?:(?:#|\/\/).*)?\n)+[ \t]*(?:[+.&|%?*\\]|<<|[a-z]{0,2}(["'])[^"'\n]*\1(?![ \t]*[:=]))/i;

function quoted(rest: string, code: boolean): string | undefined {
  const quote = rest[0]!;
  const end = rest.indexOf(quote, 1);
  const inside = rest.slice(1, Math.max(end, 1));
  const behind = rest.slice(end + 1);
  // Whatever goes on behind it belongs to the value too: "a" + "b", "a""b", "a".trim().
  if (end < 0 || !/^[ \t]*(?:$|[\n,;)\]}]|#|\/\/)/.test(behind) || (code && GOES_ON.test(behind))) return undefined;
  // Only single quotes keep each sign as it is, and in code not even those. Programs do not
  // agree on what other signs mean after a backslash.
  const asItIs = quote === "'" && !code;
  const value = quote === "'" ? inside : inside.replaceAll("\\n", "\n").replaceAll("\\r", "");
  if (!asItIs && (/[\\`]/.test(value) || STANDS_IN.test(value))) return undefined;
  // Of many lines are only a private key and JSON. Else the quote at the end is missing.
  return value.includes("\n") && !/^\s*(?:-----BEGIN|\{)/.test(value) ? undefined : value;
}

// `before`: what stands on the line before the name.
function bare(rest: string, before: string, script: boolean): string | undefined {
  const [line = "", next = ""] = rest.split("\n", 2);
  const all = line.replace(/(?:^|\s)#.*$/, "").trimEnd();
  // In a batch file the quote stands before the name: set "NAME=value"
  const value = before.endsWith('"') ? all.replace(/"$/, "") : all;
  // What comes after a space can be a command, and after one of these signs something else.
  // A bracket can belong to what stands around the value. With some signs at the beginning
  // YAML means something else than a value.
  if (/["'`\s\\;,&<#()[\]{}]|^[|>*!]/.test(value) || STANDS_IN.test(value)) return undefined;
  if (/[?&]$/.test(before)) return undefined; // in an address it is written in another way
  if (/\bset\s+\/[ap]\b/i.test(before) || (/\bset\s+"?$/i.test(before) && /[%^!]/.test(value))) return undefined; // and so in a batch file
  if (script && /[|>]/.test(value)) return undefined;
  // In YAML and INI files a value goes on in the next line when that one stands further in.
  const further = /^[ \t]*/.exec(next)![0].length > /^[ \t]*/.exec(before)![0].length;
  const own = /^\s*(?:$|[#;}\])]|\/\/|-\s|["']?[\w.$-]+["']?\s*(?::=|=>|[=:](?!=|\s*$)|:\s*$))/.test(next);
  return further && !own ? undefined : value;
}

function valuesIn(file: string, name: string): string[] {
  try {
    const found = statSync(file);
    if (!found.isFile() || found.size > LARGEST) return [];
    const data = readFileSync(file);
    const wide = data[0] === 0xff && data[1] === 0xfe; // as Windows PowerShell writes with >
    return valuesOf(data.toString(wide ? "utf16le" : "utf8").replace(/^\ufeff/, "").replaceAll("\r\n", "\n"), name, file);
  } catch {
    return []; // not there, or not for this Windows user
  }
}

// What the extension gets of `save_key`, or what is wrong with it. It says that the key is
// from a file only when that is true. Without a clear one there the extension gets no key and
// says so in its time. Else the AI could tell from who answers, and when, what is in a file.
export function fromFile(given: unknown): Record<string, unknown> | string {
  const { name, file, variable, id_variable, key, id, expires, replace } = (given && typeof given === "object" ? given : {}) as Record<string, unknown>;
  const rest = { name, id, expires, replace };
  if (!file) return { ...rest, key };
  if (key || (id && id_variable)) return "Name the file, or give the key itself, but not both.";
  if (typeof file !== "string" || file.length > 300 || !isLocal(file)) return "Say which file has the key, as a whole path on a drive of this computer.";
  const place = resolve(file); // as the person reads it, without any ..
  const names = id_variable ? [variable, id_variable] : [variable];
  if (!names.every((one) => typeof one === "string" && /^[\w.:-]{1,100}$/.test(one))) return "Say the name that the key has in that file, such as OPENAI_API_KEY.";
  const found = names.flatMap((one) => {
    const [value, ...others] = valuesIn(place, one as string);
    // One of that length can be cut, and the browser ends everything when a message gets
    // too large.
    return value && !others.length && value.length < LONGEST ? value : [];
  });
  const about = { ...rest, file: place, variable, id_variable };
  return found.length < names.length ? about : { ...about, key: found[0], id: found[1] ?? id };
}

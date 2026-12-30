// Reads a finished build as a stranger would and names what should have stayed at home: how
// the code was written, who built it and where, keys, and what only the tests need.
// scripts/build.mjs asks this before it makes the ZIP. Wherever that is possible it says
// what may be there and not what may not, so that something new has to be let in by hand.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { minifySync, parseSync, runnerImport } from "vite";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");

const TEXT = /\.(?:html|css|m?js|json|webmanifest|svg)$|^\w+\/licenses\.txt$/;
const OTHER = /\.(?:png|avif|woff2)$/;
const CODE = /\.m?js$/;
const LICENSE = /^!|@(?:license|preserve|copyright)\b/i; // a notice that has to stay
const OTHERS = /^\w+\/licenses\.txt$/; // the names in there are of those whose work is in the build

// Whoever builds this: where their files are, what they are called, and names that are nobody's
// business, such as those of people or of other projects. A list of them in here would give them
// away itself, so they stand in `names.local`, one to a line, and git leaves that file out. A
// working copy made with `git worktree` therefore takes the file of the first one.
export function builder(folder = root) {
  const git = (...what) => {
    try {
      return execFileSync("git", what, { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return ""; // no git, or it does not know
    }
  };
  const first = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  const file = [folder, first && dirname(first)].map((place) => place && join(place, "names.local")).find((path) => path && existsSync(path));
  const own = file ? readFileSync(file, "utf8").split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#")) : [];
  return { places: [homedir(), folder], names: [git("config", "--get", "user.name"), git("config", "--get", "user.email")], own };
}

// The same place can be written as C:\\Users\\Ana, c:/users/ana and /c/Users/Ana.
const plain = (path) => path.replaceAll("%20", " ").replace(/[\\/]+/g, "/").toLowerCase();
// In code a name can follow the n of a line break: \nAna.
const alone = (pattern) => new RegExp(`(?<!(?<!\\\\)[\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "iu");
const exactly = (word) => word.replace(/[^\p{L}\p{N}]/gu, (sign) => `\\u{${sign.codePointAt(0).toString(16)}}`);
// "Corner Bakery" is corner-bakery and CornerBakery as well.
const anyhow = (name) => name.split(/[\s_-]+|(?<=\p{Ll})(?=\p{Lu})/u).filter(Boolean).map(exactly).join("[\\s_-]?");
const KNOWN = read("src/core/brands.txt").split(/\r?\n/);
// The address of these sources is public, and so is the account in it.
const HERE = new RegExp(`(?<![\\w-])${JSON.parse(read("package.json")).repository.split(/[:/]/)[1]}(?![\\w-])`, "g");

let words; // reading them all takes a moment
const sources = () => (words ??= readdirSync(join(root, "src"), { recursive: true }).filter((file) => /\.\w+$/.test(file)).map((file) => read(join("src", file))).join("\n"));

// Which of the names a text has in it. In the list of known sites they are sites like any other.
// Whoever builds this can be called Thomas White, and has to get a build as well. So of git only
// the whole name counts, and not one that is a word in the sources, where everybody can read it.
export function namesIn(text, { names = [], own = [] }) {
  const theirs = names.filter((name) => name.length > 4).map((name) => [name, alone(exactly(name))]).filter(([, pattern]) => !pattern.test(sources()));
  const wanted = [...new Map([...theirs, ...own.map((name) => [name, alone(anyhow(name))])])];
  const rest = KNOWN.filter((line) => wanted.some(([, pattern]) => pattern.test(line))).reduce((left, line) => left.replaceAll(line, "\n"), text.replace(HERE, "\n"));
  return wanted.filter(([, pattern]) => pattern.test(rest)).map(([name]) => name);
}

const SIGNS = [
  ["the way to its sources", /sourceMappingURL=/g],
  ["an address of this computer", /\b(?:https?|wss?):\/\/(?:127\.\d|0\.0\.0\.0|\[::1?\]|localhost:\d)/gi],
  ["the folder of a person", /\b[a-z]:(?:\\+|\/+)Users(?:\\+|\/+)[\w.-]+/gi],
  // From the @ on: what stands before it can be a whole file without a space. Those whose work
  // is in the build put their address into their license themselves.
  ["an e-mail address", /(?<=[\w+.-])@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi, (found, file) => !/^@example\.(?:com|net|org)$/i.test(found) && !file.endsWith("/licenses.txt")],
  ["a private key", /-----BEGIN (?:[A-Z\d]+ )*PRIVATE KEY-----/g],
  ["a setting that only tests have", /\benv\.CTRL_\w+/g],
  ["the name of the program in tests", /\bctrl\.test_/g],
  ["a list that every page can read", /\battachShadow\((?!\{mode:[`"']closed[`"'])/g],
  // The program for AIs answers that way. Anywhere else somebody was trying something.
  ["what somebody had printed while trying it", /\bconsole\.(?:log|info|debug|table|dir|trace)\b/g, (_, file) => !file.startsWith("agent/")],
];

let known; // loading them takes longer than looking for them
const issuers = () => (known ??= runnerImport(join(root, "src/core/issuers.ts"), { configFile: false, logLevel: "error" }));

// Whose keys a text has in it. The keys themselves are never in the answer.
export async function keysIn(text) {
  const { ISSUERS, looksFake } = (await issuers()).module;
  return ISSUERS.filter(({ pattern }) => [...text.matchAll(new RegExp(pattern, `g${pattern.flags}`))].some(([key]) => !looksFake(key))).map(({ name }) => name);
}

// `files`: what is in each file of the build, by its path. Returns a sentence for everything
// that is found. A key is never in it, only whose it is.
export async function leftovers(files, { places, names, own } = builder(), env = process.env) {
  const homes = places.map((path) => plain(path).replace(/^[a-z]:/, "")).filter((path) => path.length > 5);
  const secrets = Object.entries(env).filter(([name, value]) => /KEY|TOKEN|SECRET|PASS|CREDENTIAL/i.test(name) && value.length > 11);

  const said = new Set();
  for (const [file, bytes] of Object.entries(files)) {
    const say = (what) => said.add(`${file}: ${what}`);
    const written = TEXT.test(file);
    if (!written && !OTHER.test(file)) say("a kind of file that does not belong there");
    const text = Buffer.from(bytes).toString(written ? "utf8" : "latin1"); // pictures can have notes in them, too
    const paths = plain(text);
    if (homes.some((path) => paths.includes(path))) say("the folder of whoever built it");
    for (const name of namesIn(text, { names: OTHERS.test(file) ? [] : names, own })) say(`the name ${name}`);
    if (!written) continue;

    for (const [what, pattern, counts = () => true] of SIGNS) if ([...text.matchAll(pattern)].some(([found]) => counts(found, file))) say(what);
    for (const name of await keysIn(text)) say(`a key of ${name}`);
    for (const [name, value] of secrets) if (text.includes(value)) say(`what ${name} holds on this computer`);
    if (/\.(?:html|svg)$/.test(file) ? text.includes("<!--") : /\.css$/.test(file) && /\/\*(?!!)/.test(text)) say("a comment");
    if (!CODE.test(file)) continue;

    const { comments } = parseSync(file, text);
    if (comments.some(({ value }) => !LICENSE.test(value))) say("a comment");
    // From code that was made small there is nothing more to take away.
    const code = comments.reduceRight((left, { start, end }) => left.slice(0, start) + left.slice(end), text);
    if (minifySync(file, code, { module: true }).code.length < code.length * 0.95) say("code that is not minified");
  }

  // The rights of the extension are those in the sources. Tests take more.
  const manifest = files["extension/manifest.json"];
  if (manifest) {
    const built = JSON.parse(Buffer.from(manifest).toString());
    if (JSON.stringify(built) !== JSON.stringify({ ...JSON.parse(read("src/extension/manifest.json")), version: built.version })) said.add("extension/manifest.json: not what src/extension/manifest.json says");
  }
  return [...said];
}

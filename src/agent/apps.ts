// The AIs on this computer that can have CTRL, and the entry for it in their settings. Whoever
// speaks for the extension says which AI, and whether. What goes into those files is decided
// here, so nobody can have anything else written there.
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { APPS, isApp, type AppId, type AppState } from "../core/wire";
import { json, toml, Unclear, type Entry, type Form } from "./entry";
import { findProgram, prepare, runQuietly } from "./run";

// Where the settings of this Windows user are.
export interface Person {
  home: string;
  env: NodeJS.ProcessEnv;
}
interface App {
  form: Form;
  files: (person: Person) => string[]; // also one that is not there yet
  program?: string; // that changes its settings itself. Without it on this computer, there is no such AI
  needs?: string; // the same, for one whose folder other programs use as well
}

const servers = json("mcpServers");
const SETTINGS = "claude_desktop_config.json";
const KNOWN: Record<AppId, App> = {
  // It writes that file all the time, and has a command for this.
  "claude-code": { form: servers, program: "claude", files: ({ home, env }) => [join(env.CLAUDE_CONFIG_DIR || home, ".claude.json")] },
  // From the Microsoft Store it has its folder elsewhere, and so has each account of its own.
  "claude-desktop": {
    form: servers,
    files: ({ env: { APPDATA, LOCALAPPDATA } }) =>
      [
        ...(APPDATA ? [join(APPDATA, "Claude")] : []),
        ...inside(LOCALAPPDATA && join(LOCALAPPDATA, "Packages"), /^Claude_/).map((folder) => join(folder, "LocalCache", "Roaming", "Claude")),
        ...inside(LOCALAPPDATA && join(LOCALAPPDATA, "Claude-Accounts"), /^[^.]/),
      ].map((folder) => join(folder, SETTINGS)),
  },
  cursor: { form: servers, files: ({ home }) => [join(home, ".cursor", "mcp.json")] },
  codex: { form: toml, files: ({ home, env }) => [join(env.CODEX_HOME || join(home, ".codex"), "config.toml")] },
  gemini: { form: servers, needs: "gemini", files: ({ home }) => [join(home, ".gemini", "settings.json")] },
  vscode: { form: json("servers"), files: ({ env: { APPDATA } }) => (APPDATA ? [join(APPDATA, "Code", "User", "mcp.json")] : []) },
};

function inside(folder: string | undefined, name: RegExp): string[] {
  try {
    return readdirSync(folder!, { withFileTypes: true }).flatMap((one) => (one.isDirectory() && name.test(one.name) ? join(folder!, one.name) : []));
  } catch {
    return [];
  }
}
const programOf = (name: string, { home, env }: Person) => findProgram(name, home, `${env.PATH ?? env.Path ?? ""};${join(home, ".local", "bin")}`);
function filesOf({ files, program, needs }: App, person: Person): string[] {
  if (program && !programOf(program, person)) return [];
  const all = files(person).filter((file) => program || existsSync(dirname(file)));
  return needs && !all.some(existsSync) && !programOf(needs, person) ? [] : all;
}

// --- How it stands --------------------------------------------------------------------

// Text in UTF-8, or nobody can say what is in it.
function textOf(file: string): string {
  if (!existsSync(file)) return "";
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
  } catch {
    throw new Unclear();
  }
}
// Whether an entry starts this program. Another way to write the same path is the same.
const plain = (path: string) => path.replaceAll("\\\\", "\\").replaceAll("/", "\\").toLowerCase();
const starts = (entry: string, file: string) => plain(entry).includes(`\\${plain(basename(dirname(file)))}\\${plain(basename(file))}`);

type Standing = "ours" | "old" | "none" | "other" | "unclear";
function standing(file: string, form: Form, program: Entry): Standing {
  try {
    const entry = form.find(textOf(file));
    const own = program.args[0]!;
    return entry === undefined ? "none" : !starts(entry, own) ? "other" : plain(entry).includes(plain(own)) ? "ours" : "old";
  } catch {
    return "unclear";
  }
}
const TROUBLE = {
  other: (file: string) => `Something else is called ctrl in ${file}, so CTRL leaves that alone.`,
  unclear: (file: string) => `CTRL cannot read ${file} clearly, so it does not change it.`,
};

export function appsHere(person: Person, program: Entry): AppState[] {
  return (Object.keys(APPS) as AppId[]).flatMap((id) => {
    const files = filesOf(KNOWN[id], person);
    if (!files.length) return [];
    const all = files.map((file) => ({ file, is: standing(file, KNOWN[id].form, program) }));
    const bad = all.find(({ is }) => is === "other" || is === "unclear");
    return { id, places: files.length, has: all.filter(({ is }) => is === "ours").length, ...(bad && { trouble: TROUBLE[bad.is as keyof typeof TROUBLE](bad.file) }) };
  });
}

// --- Changing it --------------------------------------------------------------------------

// All at once, so that no program ever reads half of it. When another one writes in the same
// moment, that comes first.
function change(file: string, edit: (text: string) => string) {
  for (let left = 3; left; left--) {
    const before = textOf(file);
    const after = edit(before);
    if (after === before) return;
    const place = existsSync(file) ? realpathSync(file) : file;
    const fresh = `${place}.${process.pid}`;
    try {
      writeFileSync(fresh, after, { mode: existsSync(place) ? statSync(place).mode : 0o600 });
      if (textOf(file) !== before) continue;
      return renameSync(fresh, place);
    } finally {
      rmSync(fresh, { force: true });
    }
  }
  throw new Error("It changes all the time.");
}

const runs = (command: string[], { home }: Person) =>
  new Promise<string>((done) => {
    const job = prepare(command, home);
    if (typeof job === "string") return done(job);
    runQuietly(job, { keys: {}, secrets: [], seconds: 60 }, ({ output }) => done(output));
  });

// Returns why it did not work. It never touches an entry that is not its own.
export async function setApp(id: string, on: boolean, person: Person, program: Entry): Promise<string | undefined> {
  if (!isApp(id)) return "CTRL does not know that AI.";
  const { form, program: tool } = KNOWN[id];
  const files = filesOf(KNOWN[id], person);
  if (!files.length) return `CTRL does not find ${APPS[id].name} on this computer.`;
  for (const file of files) {
    const is = standing(file, form, program);
    if (is === "other" || is === "unclear") {
      if (on || is === "unclear") return TROUBLE[is](file);
      continue;
    }
    if (on ? is === "ours" : is === "none") continue;
    if (tool) {
      const own = [programOf(tool, person)!, "mcp"];
      const said = is === "none" ? "" : await runs([...own, "remove", "--scope", "user", "ctrl"], person);
      const more = on ? await runs([...own, "add", "--scope", "user", "ctrl", "--", program.command, ...program.args], person) : said;
      if (standing(file, form, program) !== (on ? "ours" : "none")) return `${APPS[id].name} did not do it. It says: ${more.trim().slice(0, 300) || "nothing"}`;
      continue;
    }
    try {
      change(file, (text) => (on ? form.put(text, program) : form.drop(text)));
    } catch (error) {
      return error instanceof Unclear ? TROUBLE.unclear(file) : `Windows did not let CTRL change ${file}. Close ${APPS[id].name} and try again.`;
    }
  }
  return undefined;
}

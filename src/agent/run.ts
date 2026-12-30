// Starts a program with keys in its variables: found by its name, without a shell, and
// stopped together with everything that it started.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { lstatSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { hide, isClear, isLocal, plain, sayUnclear, type Ended } from "../core/commands";

export interface Job {
  file: string;
  args: string[];
  folder: string;
}

// What Windows starts by itself, in the order in which it looks for them.
const KINDS = [".com", ".exe", ".bat", ".cmd"];
const isBatch = (file: string) => /\.(bat|cmd)$/i.test(file);
const windows = (program: string) => join(process.env.SystemRoot || "C:\\Windows", "System32", program);

// The program that a name stands for, as a terminal finds it. Never one from the folder
// where it is started, though: whoever writes there could put another "git" into it.
export function findProgram(name: string, folder: string, path = process.env.PATH ?? ""): string | undefined {
  const kinds = KINDS.includes(extname(name).toLowerCase()) ? [""] : KINDS;
  const places = /[\\/]/.test(name) ? [resolve(folder, name)] : path.split(";").map((place) => join(place.replaceAll('"', ""), name));
  return places.flatMap((place) => kinds.map((kind) => place + kind)).find((file) => isLocal(file) && isFile(file));
}
function isFile(file: string) {
  try {
    return !lstatSync(file).isDirectory();
  } catch {
    return false;
  }
}
function isFolder(folder: string) {
  try {
    return statSync(folder).isDirectory();
  } catch {
    return false; // or nobody can look at it
  }
}

// Finds what a command stands for on this computer, or says why it cannot start.
export function prepare([name = "", ...args]: string[], folder: string): Job | string {
  if (!isLocal(folder) || !isFolder(folder)) return `There is no folder ${folder} on this computer that CTRL can open.`;
  const file = findProgram(name, folder);
  if (!file) return `There is no program "${name}" here. Give its name alone, such as node, and each argument by itself. There is no shell, so its own commands do not work.`;
  if (!isClear(file)) return sayUnclear(file);
  // A .cmd file goes through cmd.exe, for which these are orders, even inside quotes.
  if (isBatch(file) && [file, ...args].some((text) => /["%!^&|<>\n]/.test(text))) return `${name} is a .cmd file, and Windows cannot give it an argument with any of " % ! ^ & | < > or a new line safely. Put that into a file, or start the program behind it, such as node with a script.`;
  return { file, args, folder };
}

// `quiet`: nobody sees it, and it gets no input. Else it takes over the terminal.
function start({ file, args, folder }: Job, keys: Record<string, string>, quiet: boolean): ChildProcess {
  // The variable keeps cmd.exe from looking into that folder first, when a .cmd file starts
  // another program by its name.
  const env: NodeJS.ProcessEnv = { ...process.env, ...(quiet && { NoDefaultCurrentDirectoryInExePath: "1" }) };
  const names = new Set(Object.keys(keys).map((name) => name.toLowerCase()));
  for (const name of Object.keys(env)) if (names.has(name.toLowerCase())) delete env[name];
  const options = { cwd: folder, env: { ...env, ...keys }, windowsHide: quiet, stdio: quiet ? (["ignore", "pipe", "pipe"] as const) : ("inherit" as const) };
  if (!isBatch(file)) return spawn(file, args, options as object);
  const quoted = [file, ...args].map((text) => `"${text.replace(/\\+$/, "$&$&")}"`).join(" ");
  return spawn(windows("cmd.exe"), ["/d", "/v:off", "/s", "/c", `"${quoted}"`], { ...options, windowsVerbatimArguments: true } as object);
}

// Only the beginning and the end of a long output are of use.
const [HEAD, TAIL] = [10_000, 20_000];
const [KEEP_HEAD, KEEP_TAIL] = [100_000, 200_000];
class Output {
  private head: Buffer[] = [];
  private tail: Buffer[] = [];
  private lengths = [0, 0] as [head: number, tail: number];
  private lost = false;

  add = (data: Buffer) => {
    if (this.lengths[0] < KEEP_HEAD) {
      this.head.push(data);
      this.lengths[0] += data.length;
      return;
    }
    this.tail.push(data);
    this.lengths[1] += data.length;
    while (this.lengths[1] - this.tail[0]!.length >= KEEP_TAIL) {
      this.lengths[1] -= this.tail.shift()!.length;
      this.lost = true;
    }
  };
  // The keys go first and only then the middle, so that no half of one is left at a cut.
  read(secrets: string[]): string {
    const clean = (parts: Buffer[]) => hide(plain(Buffer.concat(parts).toString("utf8")), secrets).trim();
    const [first, last] = this.lost ? [clean(this.head), clean(this.tail)] : [clean([...this.head, ...this.tail]), undefined];
    if (last === undefined && first.length <= HEAD + TAIL) return first;
    return `${first.slice(0, HEAD)}\n\n[CTRL left out the middle]\n\n${(last ?? first).slice(-TAIL)}`;
  }
}

// Runs it out of sight and tells how it ended. Returns what stops it before that.
export function runQuietly(job: Job, { keys, secrets, seconds }: { keys: Record<string, string>; secrets: string[]; seconds: number }, done: (ended: Ended) => void): () => void {
  const output = new Output();
  const started = Date.now();
  let child: ChildProcess | undefined;
  let how: Ended["how"] = "ended";
  let over = false;
  const finish = (code: number | null = null) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    child?.stdout?.destroy();
    child?.stderr?.destroy();
    done({ how, code: how === "ended" ? code : null, seconds: Math.round((Date.now() - started) / 1000), output: output.read(secrets) });
  };
  const stop = (why: Ended["how"]) => {
    if (over || how !== "ended") return;
    how = why;
    if (child) stopTree(child);
    setTimeout(finish, 2_000); // if it does not end even so
  };
  const timer = setTimeout(stop, seconds * 1000, "time");
  try {
    child = start(job, keys, true);
    child.stdout!.on("data", output.add);
    child.stderr!.on("data", output.add);
    child.on("error", () => {
      how = "failed";
      finish();
    });
    child.on("close", finish);
    // What it left running can hold on to its output for as long as it likes.
    child.on("exit", (code) => setTimeout(finish, 500, code));
  } catch {
    how = "failed";
    finish();
  }
  return () => stop("stopped");
}

function stopTree({ pid, exitCode, signalCode }: ChildProcess) {
  if (pid === undefined || exitCode !== null || signalCode) return;
  spawnSync(windows("taskkill.exe"), ["/pid", String(pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
}

// Runs it in this terminal, which it has for itself until it ends.
export function runHere(job: Job, keys: Record<string, string>): Promise<number> {
  return new Promise((done, fail) => {
    // Ctrl+C reaches both. This program waits for what the other one makes of it.
    process.on("SIGINT", () => undefined);
    const child = start(job, keys, false);
    child.on("error", fail);
    child.on("close", (code) => done(code ?? 1));
  });
}

// `ctrl run NAME="entry" -- command`: for a person at a terminal, and for programs that keep
// running. The command starts here, so the key comes to this program and goes on into the
// variables of that command, but into no file and not into what the terminal remembers.
import { randomInt } from "node:crypto";
import { basename } from "node:path";
import { repositoryOf } from "./folder";
import { readCommand } from "../core/commands";
import { APPS, isApp, type Why } from "../core/wire";
import { appsHere, setApp, type Person } from "./apps";
import type { Entry } from "./entry";
import { Line } from "./line";
import { prepare, runHere } from "./run";

export const HOW = `Starts a program with a key from CTRL, instead of a file with the key in it:

  ctrl run OPENAI_API_KEY="OpenAI" -- pnpm dev

First the variable that the program reads, then the name of the key in CTRL, then the command.
With #id after the name it is the ID that is saved with the key: AWS_ACCESS_KEY_ID="AWS#id"
In PowerShell a word with & in it needs both kinds of quotes: '"https://example.com/?a=1&b=2"'

  ctrl ais              shows which AIs on this computer have CTRL
  ctrl add cursor       puts CTRL into the settings of one of them, or of each with: ctrl add all
  ctrl remove cursor    takes it out again`;

// What an AI reads instead is in extension/bridge.ts. Here the person reads it.
const SAID: Record<Why, string> = {
  away: 'CTRL cannot be reached. Open the browser that has it, and in its Settings, AIs on this computer, turn on "Let them ask CTRL".',
  old: "CTRL was updated. Run pnpm agents in its folder once more.",
  locked: "CTRL is locked. Unlock it, then try again.",
  no: "The answer in CTRL's window was no.",
  later: "Nobody answered in CTRL's window.",
  late: "Nobody answered in CTRL's window.",
  quiet: "CTRL asks nothing for ten minutes, because the answer was no several times, or too many questions were called off.",
  busy: "Other programs wait for an answer in CTRL's window. Answer them first.",
  gone: "The question ended without an answer.",
};

// What stands before the command. The two dashes can be left out.
export function readWords(words: string[]): { keys: Record<string, string>; command: string[] } | undefined {
  const end = words.findIndex((word) => !/^\w+=/.test(word));
  const command = words.slice(end + (words[end] === "--" ? 1 : 0));
  if (end < 1 || !command.length) return undefined;
  const pairs = words.slice(0, end);
  return { keys: Object.fromEntries(pairs.map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)])), command };
}

// `ctrl ais`, `ctrl add` and `ctrl remove`: the same as the buttons in CTRL's settings.
export async function manageApps(word: "ais" | "add" | "remove", names: string[], { person, program, say = console.log }: { person?: Person; program: Entry; say?: (text: string) => void }): Promise<number> {
  const here = () => (person ? appsHere(person, program) : []);
  const wanted = names.includes("all") ? here().map(({ id }) => id) : names.map((name) => name.toLowerCase());
  const strange = wanted.find((id) => !isApp(id));
  if (strange !== undefined || (word !== "ais" && !names.length)) {
    say(`${strange === undefined ? "Say which one" : `CTRL does not know "${strange}". It knows`}: ${Object.keys(APPS).join(", ")}, or all.`);
    return 2;
  }
  let failed = 0;
  if (word !== "ais")
    for (const id of wanted.filter(isApp)) {
      const why = await setApp(id, word === "add", person!, program);
      if (why) failed = 1;
      say(why ?? (word === "add" ? `${APPS[id].name} has CTRL. ${APPS[id].then}` : `${APPS[id].name} is without CTRL now.`));
    }
  else if (!here().length) say(`None of these is on this computer: ${Object.values(APPS).map(({ name }) => name).join(", ")}.`);
  else for (const { id, places, has, trouble } of here()) say(`${id.padEnd(16)}${has ? (has < places ? `has CTRL in ${has} of ${places} accounts` : "has CTRL") : "does not have CTRL"}${trouble ? `. ${trouble}` : ""}`);
  return failed;
}

interface Options {
  home: string;
  seen: boolean; // somebody can read what this writes
  folder?: string;
  say?: (text: string) => void;
}
export async function runInTerminal(words: string[], { home, seen, folder = process.cwd(), say = console.error }: Options): Promise<number> {
  const stop = (why: string, code = 2) => {
    say(why);
    return code;
  };
  const asked = readWords(words);
  if (!asked) return stop(HOW);
  // An AI that comes this way would get the key itself.
  if (!seen) return stop("ctrl run needs a terminal that a person sees. An AI uses the tool run_with_key of CTRL instead, or asks the person to start this.");
  const command = readCommand({ ...asked, folder });
  if (typeof command === "string") return stop(command);
  const job = prepare(command.command, folder);
  if (typeof job === "string") return stop(job);
  // Whoever reads this terminal can tell its question from any other.
  const number = randomInt(10, 100);
  say(`CTRL asks you in a window of its own. Type this number there: ${number}`);
  const line = new Line(home);
  const answer = await line.call({ name: "a terminal", folder: basename(repositoryOf(folder)) }, { tool: "terminal", args: { ...command, number }, wait: 5 * 60_000 });
  line.end();
  if (!answer.ok) return stop(answer.why ? SAID[answer.why] : answer.say, 1);
  return runHere(job, answer.data as Record<string, string>);
}

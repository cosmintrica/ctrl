// One file for all of it: `host` is what the browser starts, `run`, `ais`, `add` and
// `remove` are for a person at a terminal, and without a word it is the MCP server that an
// AI starts. See docs/architecture.md, "AIs on this computer".
import { homedir } from "node:os";
import { join } from "node:path";
import type { Person } from "./apps";
import { runHost } from "./host";
import { HOME, TESTED } from "./pipe";
import { runServer } from "./server";
import { HOW, manageApps, runInTerminal } from "./terminal";

declare const __VERSION__: string;
const setup = { node: process.execPath, file: import.meta.filename };
// Tests have settings of their own, or none. They never come near those of the person.
const invented = TESTED ? process.env.CTRL_PERSON : undefined;
const person: Person | undefined = !TESTED
  ? { home: homedir(), env: process.env }
  : invented
    ? { home: invented, env: { APPDATA: join(invented, "Roaming"), LOCALAPPDATA: join(invented, "Local"), PATH: join(invented, "bin") } }
    : undefined;

const [word, ...words] = process.argv.slice(2);
if (word === "host") {
  runHost({ home: HOME, input: process.stdin, output: process.stdout, setup, version: __VERSION__, person, done: () => process.exit() });
} else if (word === "ais" || word === "add" || word === "remove") {
  process.exit(await manageApps(word, words, { person, program: { command: setup.node, args: [setup.file] } }));
} else if (word === "run") {
  const seen = [process.stdin, process.stdout, process.stderr].some(({ isTTY }) => isTTY) || (TESTED && process.env.CTRL_SEEN === "yes");
  process.exit(await runInTerminal(words, { home: HOME, seen }));
} else if (word) {
  console.error(HOW);
  process.exit(2);
} else runServer();

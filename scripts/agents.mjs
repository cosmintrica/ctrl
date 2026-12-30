// Lets AIs on this computer ask CTRL: puts one program into the folder .ctrl of this
// Windows user and tells Edge and Chrome where it is. --remove takes all of it away.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { putCommand, removeCommand } from "./command.mjs";
import { clear, hostName, idOf, PROGRAM, register, STORE_ID, unregister } from "./native-host.mjs";

const stop = (why) => {
  console.error(why);
  process.exit(1);
};
if (process.platform !== "win32") stop("This part of CTRL works on Windows only for now.");
// Programs that Claude starts can have a registry of their own, where no browser looks.
if (process.env.CLAUDECODE) stop("Run this in a terminal of your own, not inside Claude. Else the browsers may not find the program.");

const root = resolve(import.meta.dirname, "..");
const folder = join(homedir(), ".ctrl");
const name = hostName();
const file = join(folder, PROGRAM);
// The program itself knows the AIs on this computer and how to change their settings.
const program = (...words) => spawnSync(process.execPath, [file, ...words], { encoding: "utf8" });

if (process.argv.includes("--remove")) {
  // First out of the settings of the AIs, while there is still something that can do it.
  const { status, stdout } = existsSync(file) ? program("remove", "all") : {};
  unregister(name);
  removeCommand(folder);
  clear(folder, name);
  if (stdout) console.log(stdout.trim());
  console.log(status === 0 ? "Removed." : "Removed. An AI can still have CTRL in its own settings. For Claude Code: claude mcp remove --scope user ctrl");
  process.exit();
}

const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const { key } = JSON.parse(readFileSync(join(root, "src/extension/manifest.json"), "utf8"));
try {
  const { bundleAgent } = await import("./bundle-agent.mjs");
  mkdirSync(folder, { recursive: true });
  await bundleAgent(folder, version);
} catch (error) {
  stop(`${error.message}\n\nThe program could not be made. Run pnpm install first, then try again.`);
}
let ctrl = "";
try {
  register({ name, folder, id: [idOf(key), STORE_ID] });
  ctrl = putCommand(folder);
} catch (error) {
  stop(error.message);
}

const here = program("ais").stdout?.trim() ?? "";
console.log(`
AIs on this computer can now ask CTRL, once you let them:

1. In CTRL open Settings, AIs on this computer, and turn on "Let them ask CTRL".
2. Press Add there beside your AI. Or do it here, for one of them or for all:

   ${ctrl} add claude-code
   ${ctrl} add all

   These are on this computer:

${here.replace(/^/gm, "   ")}

   Any other AI that keeps its servers under mcpServers takes this:

${JSON.stringify({ mcpServers: { ctrl: { command: process.execPath, args: [file] } } }, null, 2).replace(/^/gm, "   ")}

For yourself, in a terminal, there is now a command that starts a program with a key from
CTRL, so that no file has to hold it:

   ${ctrl} run OPENAI_API_KEY="OpenAI" -- pnpm dev

pnpm agents --remove takes all of it away again.
`);

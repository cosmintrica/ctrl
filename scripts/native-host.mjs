// What Edge and Chrome need before they start a program for CTRL: a small file that
// names it, and a line in the registry of this Windows user that names the file.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const PROGRAM = "ctrl-agent.mjs";
const BROWSERS = { msedge: "Microsoft\\Edge", chrome: "Google\\Chrome" };
const place = (browser, name) => `HKCU\\Software\\${BROWSERS[browser]}\\NativeMessagingHosts\\${name}`;

// Tests have their own name in every folder, so they never meet the real one or each other.
const root = resolve(import.meta.dirname, "..");
export const hostName = (e2e = false) => (e2e ? `ctrl.test_${createHash("sha256").update(root).digest("hex").slice(0, 10)}` : "ctrl.agents");

// CTRL from the Chrome Web Store has an id of its own, which the store gives it with the first
// upload. Both may start the program.
export const STORE_ID = "";
// The browser makes the id of the extension from the key in its manifest.
export const idOf = (key) =>
  createHash("sha256").update(Buffer.from(key, "base64")).digest("hex").slice(0, 32).replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));

// How a path stands in a .cmd file. Windows reads those with an old set of letters, so the
// name of a person could become another one there. What is in a variable stays as it is.
export function inCmd(path, { USERPROFILE: home } = process.env) {
  const rest = home && path.toLowerCase().startsWith(`${home.toLowerCase()}\\`) ? path.slice(home.length) : undefined;
  if (/[^ -~]/.test(rest ?? path)) throw new Error(`Windows cannot start ${path} from a command file, because of the letters in that path. Install Node in another folder, such as C:\\Program Files\\nodejs.`);
  return (rest === undefined ? "" : "%USERPROFILE%") + (rest ?? path).replaceAll("%", "%%");
}

// The browser starts this in the folder where it is. It leaves that first, or nobody could
// remove the folder. All on one line, because the way to the program is read only once.
export const starter = () => `@cd /d "%SystemRoot%" & "${inCmd(process.execPath)}" "%~dp0${PROGRAM}" host\r\n`;

// `folder` holds the program already. Only the extensions with these ids may start it.
export function register({ name, folder, id, browsers = Object.keys(BROWSERS) }) {
  const start = join(folder, "host.cmd");
  const file = join(folder, `${name}.json`);
  writeFileSync(start, starter());
  writeFileSync(file, JSON.stringify({ name, description: "Lets AIs on this computer ask CTRL", path: start, type: "stdio", allowed_origins: [id].flat().filter(Boolean).map((one) => `chrome-extension://${one}/`) }, null, 2));
  for (const browser of browsers) execFileSync("reg", ["add", place(browser, name), "/ve", "/t", "REG_SZ", "/d", file, "/f"], { stdio: "ignore" });
}

// Takes away what stands in that folder for CTRL, and the folder when nothing else is in it
// and nobody works there. A program that still runs sees that and ends.
export function clear(folder, name) {
  if (!existsSync(folder)) return;
  const ours = [PROGRAM, "host.cmd", `${name}.json`];
  // With a number after it: from a program that ended while it wrote that file.
  for (const file of readdirSync(folder)) if (ours.includes(file) || /^bridge\.json(\.\d+)?$/.test(file)) rmSync(join(folder, file), { force: true });
  try {
    if (!readdirSync(folder).length) rmdirSync(folder);
  } catch {
    // An empty folder does no harm.
  }
}

export function unregister(name, browsers = Object.keys(BROWSERS)) {
  for (const browser of browsers)
    try {
      execFileSync("reg", ["delete", place(browser, name), "/f"], { stdio: "ignore" });
    } catch {
      // It was not there.
    }
}

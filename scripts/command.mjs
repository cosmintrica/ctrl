// The command `ctrl` for a person at a terminal: a file beside the program, and the same one
// in a folder where the terminals of this person look for commands anyway. The PATH itself
// stays as it is.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inCmd, PROGRAM } from "./native-host.mjs";

const FILE = "ctrl.cmd";
// The jump to nowhere ends the file before the program starts. Else Ctrl+C would also ask
// whether to end the file.
const textFor = (folder, env) => `@echo off\r\ngoto #_undefined_# 2>nul || title %COMSPEC% & "${inCmd(process.execPath, env)}" "${inCmd(join(folder, PROGRAM), env)}" %*\r\n`;

const same = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
// Where pnpm and npm put the commands of a person.
const places = ({ PNPM_HOME, LOCALAPPDATA, APPDATA }) =>
  [...[PNPM_HOME, LOCALAPPDATA && join(LOCALAPPDATA, "pnpm")].flatMap((home) => home && [home, join(home, "bin")]), APPDATA && join(APPDATA, "npm")]
    .filter((folder) => folder && existsSync(folder));
const isKnown = (folder, { PATH = "" }) => PATH.split(";").some((known) => known && same(known, folder));
const isOurs = (file) => existsSync(file) && readFileSync(file, "utf8").includes(PROGRAM);

// Returns what to type in a terminal.
export function putCommand(folder, env = process.env) {
  const own = join(folder, FILE);
  writeFileSync(own, textFor(folder, env));
  for (const place of places(env).filter((one) => isKnown(one, env))) {
    const file = join(place, FILE);
    if (existsSync(file) && !isOurs(file)) continue; // somebody else's command has that name
    writeFileSync(file, textFor(folder, env));
    return "ctrl";
  }
  return `& "${own}"`;
}
// Whether terminals still look in that folder or not.
export function removeCommand(folder, env = process.env) {
  for (const file of [folder, ...places(env)].map((place) => join(place, FILE))) if (isOurs(file)) rmSync(file);
}

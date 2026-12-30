// The command `ctrl` as two terminals start it, with a program that only says what it got.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { putCommand, removeCommand } from "../scripts/command.mjs";
import { clear, inCmd, PROGRAM, starter } from "../scripts/native-host.mjs";

let root = "";
let folder = "";
let env = {};
beforeEach(() => {
  // Windows reads a .cmd file with letters among which these are not.
  root = mkdtempSync(join(tmpdir(), "ctrl 100% (\u0218tefan & \u732b) "));
  [folder, env] = [join(root, ".ctrl"), { USERPROFILE: root, APPDATA: join(root, "Roaming"), LOCALAPPDATA: join(root, "Local"), PNPM_HOME: join(root, "pnpm") }];
  for (const name of [".ctrl", "Roaming/npm", "pnpm"]) mkdirSync(join(root, name), { recursive: true });
  writeFileSync(join(folder, PROGRAM), "console.log(JSON.stringify(process.argv.slice(2))); process.exitCode = 7;");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const path = (...names) => [...names.map((name) => join(root, name)), process.env.PATH].join(";");

// What the program got, and how the terminal says that it ended.
function type(shell, line, PATH) {
  const [program, ...args] = shell === "cmd" ? ["cmd.exe", "/d", "/s", "/c", `"${line}"`] : [shell, "-NoProfile", "-Command", `${line}; exit $LASTEXITCODE`];
  try {
    execFileSync(program, args, { env: { ...process.env, ...env, PATH }, encoding: "utf8", windowsVerbatimArguments: shell === "cmd", stdio: ["ignore", "pipe", "pipe"] });
  } catch ({ status, stdout }) {
    return [status, JSON.parse(stdout)];
  }
}

describe("the command for terminals", { timeout: 30_000 }, () => {
  it("passes on every word and how it ended", () => {
    expect(putCommand(folder, { ...env, PATH: path("pnpm") })).toBe("ctrl");
    const want = [7, ["run", "KEY=OpenAI", "OTHER=My key", "--", "pnpm", "test", "a b", "x=y"]];
    for (const shell of ["cmd", "powershell", "pwsh"]) expect([shell, type(shell, 'ctrl run KEY="OpenAI" OTHER="My key" -- pnpm test "a b" x=y', path("pnpm"))]).toEqual([shell, want]);
  });
  it("passes on what stands for something else in a terminal, also from PowerShell when it is quoted twice", () => {
    putCommand(folder, { ...env, PATH: path("pnpm") });
    const address = "http://localhost/?a=1&b=2|c";
    const want = [7, ["run", "KEY=x", "--", "curl", address]];
    expect(type("cmd", `ctrl run KEY=x -- curl "${address}"`, path("pnpm"))).toEqual(want);
    for (const shell of ["powershell", "pwsh"]) expect([shell, type(shell, `ctrl run KEY=x -- curl '"${address}"'`, path("pnpm"))]).toEqual([shell, want]);
  });
  it("says so when Windows could not read the way to Node", () => {
    const home = "C:\\Users\\\u0218tefan";
    expect(["C:\\Program Files\\nodejs\\node.exe", `${home}\\100%\\node.exe`, `${home.toUpperCase()}\\node.exe`].map((path) => inCmd(path, { USERPROFILE: home }))).toEqual(["C:\\Program Files\\nodejs\\node.exe", "%USERPROFILE%\\100%%\\node.exe", "%USERPROFILE%\\node.exe"]);
    for (const path of [`${home}\\\u0218\\node.exe`, `${home}a\\node.exe`, "D:\\\u0218\\node.exe"]) expect(() => inCmd(path, { USERPROFILE: home })).toThrow("Install Node in another folder");
  });
  it("goes where terminals look, and says how to start it when that is nowhere", () => {
    expect(putCommand(folder, { ...env, PATH: path("Roaming/npm/") })).toBe("ctrl");
    expect([existsSync(join(root, "Roaming/npm/ctrl.cmd")), existsSync(join(root, "pnpm/ctrl.cmd"))]).toEqual([true, false]);
    const said = putCommand(folder, { ...env, PATH: "relative;;" });
    expect(said).toBe(`& "${join(folder, "ctrl.cmd")}"`);
    expect(type("pwsh", `${said} run`)).toEqual([7, ["run"]]);
  });
  it("leaves the command of somebody else alone, also when it is removed", () => {
    const theirs = join(root, "pnpm/ctrl.cmd");
    writeFileSync(theirs, "@echo theirs");
    const all = { ...env, PATH: path("pnpm", "Roaming/npm") };
    expect(putCommand(folder, all)).toBe("ctrl");
    expect([readFileSync(theirs, "utf8"), existsSync(join(root, "Roaming/npm/ctrl.cmd"))]).toEqual(["@echo theirs", true]);
    putCommand(folder, all); // once more, after an update
    removeCommand(folder, all);
    expect([existsSync(theirs), existsSync(join(root, "Roaming/npm/ctrl.cmd")), existsSync(join(folder, "ctrl.cmd"))]).toEqual([true, false, false]);
  });
  it("is removed wherever it was put, with all that belongs to CTRL and nothing else", () => {
    mkdirSync(join(root, "Local/pnpm/bin"), { recursive: true });
    for (const place of ["pnpm", "Local/pnpm/bin", "Roaming/npm"]) expect(putCommand(folder, { ...env, PATH: path(place) })).toBe("ctrl");
    for (const name of ["host.cmd", "ctrl.agents.json", "bridge.json", "bridge.json.4711", "bridge.json.old"]) writeFileSync(join(folder, name), "");
    // By a pnpm that has another home by now, in a terminal that looks elsewhere.
    removeCommand(folder, { ...env, PNPM_HOME: undefined, PATH: "C:\\Windows" });
    clear(folder, "ctrl.agents");
    expect(["pnpm", "Local/pnpm/bin", "Roaming/npm"].map((place) => existsSync(join(root, place, "ctrl.cmd")))).toEqual([true, false, false]);
    expect(readdirSync(folder)).toEqual(["bridge.json.old"]);
    rmSync(join(folder, "bridge.json.old"));
    clear(folder, "ctrl.agents");
    expect(existsSync(folder)).toBe(false);
    clear(folder, "ctrl.agents");
  });
  // A program that says one thing and stays until nobody talks to it any more.
  async function up(program, words) {
    const one = spawn(program, words, { cwd: folder, env: { ...process.env, ...env }, windowsVerbatimArguments: program === "cmd.exe", stdio: ["pipe", "pipe", "ignore"] });
    const said = await new Promise((done) => one.stdout.once("data", (data) => done(String(data))));
    return { said, end: () => new Promise((done) => (one.on("exit", done), one.stdin.end())) };
  }
  const stays = "process.stdout.write(JSON.stringify([process.cwd(), ...process.argv.slice(2)])); process.stdin.on('end', () => process.exit()).resume();";
  it("is removed while the browser has the program open, with its folder", async () => {
    writeFileSync(join(folder, PROGRAM), stays);
    writeFileSync(join(folder, "host.cmd"), starter());
    // As browsers do it: in that folder, and with words of their own behind it.
    const { said, end } = await up("cmd.exe", ["/d", "/s", "/c", `""${join(folder, "host.cmd")}" chrome-extension://abc/ --parent-window=0"`]);
    clear(folder, "ctrl.agents");
    const left = existsSync(folder);
    await end();
    // They read every sign of it as a message.
    expect([JSON.parse(said.toLowerCase()), left]).toEqual([[process.env.SystemRoot.toLowerCase(), "host"], false]);
  });
  it("leaves an empty folder where somebody else still works", async () => {
    const { end } = await up(process.execPath, ["-e", stays]);
    clear(folder, "ctrl.agents");
    const left = readdirSync(folder);
    await end();
    expect(left).toEqual([]);
  });
});

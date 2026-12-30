// The settings of AIs, on a computer that is made up. Nothing here comes near those of the
// person who runs the tests.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appsHere, setApp, type Person } from "../src/agent/apps";
import { manageApps } from "../src/agent/terminal";

let home = "";
let person: Person;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "ctrl-apps-"));
  person = { home, env: { APPDATA: join(home, "Roaming"), LOCALAPPDATA: join(home, "Local"), PATH: join(home, "bin") } };
});
afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));

const program = { command: "C:\\Program Files\\nodejs\\node.exe", args: ["C:\\Users\\Ana\\.ctrl\\ctrl-agent.mjs"] };
const put = (path: string, text = "") => {
  const file = join(home, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};
const read = (path: string) => readFileSync(join(home, path), "utf8");
const servers = (path: string, group = "mcpServers") => (JSON.parse(read(path)) as Record<string, unknown>)[group];
const folder = (path: string) => mkdirSync(join(home, path), { recursive: true });
const set = (id: string, on = true) => setApp(id, on, person, program);
const here = () => Object.fromEntries(appsHere(person, program).map(({ id, ...rest }) => [id, rest]));

// It keeps its settings in the same file as the real one, and takes the same words.
function claude(answer = "") {
  put("bin/claude.cmd", `@"${process.execPath}" "%~dp0claude.mjs" %*\r\n`);
  put("bin/claude.mjs", `
    import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
    const [home, words] = [${JSON.stringify(home)}, process.argv.slice(2)];
    appendFileSync(home + "/said.txt", JSON.stringify(words) + "\\n");
    if (${JSON.stringify(answer)}) { console.error(${JSON.stringify(answer)}); process.exit(1); }
    const file = home + "/.claude.json";
    const all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    all.mcpServers ??= {};
    const [, what, , , name, , command, ...args] = words;
    if (what === "remove") delete all.mcpServers[name];
    else if (all.mcpServers[name]) { console.error("It exists already"); process.exit(1); }
    else all.mcpServers[name] = { type: "stdio", command, args, env: {} };
    writeFileSync(file, JSON.stringify(all, null, 2));
  `);
}
const said = () => read("said.txt").trim().split("\n").map((line) => JSON.parse(line) as string[]);

describe("the AIs on this computer", () => {
  it("are those whose settings or program are there", () => {
    expect(here()).toEqual({});
    folder(".gemini/antigravity"); // another program of the same company has that folder too
    expect(here()).toEqual({});
    for (const path of [".cursor", ".codex", "Roaming/Code/User", "Roaming/Claude", "Local/Packages/Claude_abc/LocalCache/Roaming/Claude", "Local/Packages/ClaudeOther", "Local/Claude-Accounts/one", "Local/Claude-Accounts/two"]) folder(path);
    put(".gemini/settings.json", "{}");
    claude();
    const none = { places: 1, has: 0 };
    expect(here()).toEqual({ "claude-code": none, "claude-desktop": { places: 4, has: 0 }, cursor: none, codex: none, gemini: none, vscode: none });
  });

  it("get CTRL and lose it again, and nothing else in their files changes", async () => {
    const files = {
      cursor: put(".cursor/mcp.json", `{\n  // mine\n  "mcpServers": { "files": { "command": "npx", "env": { "TOKEN": "abc" } } }\n}\n`),
      codex: put(".codex/config.toml", `model = "gpt-5"\n\n[mcp_servers.docs]\ncommand = "npx"\n`),
      gemini: put(".gemini/settings.json", `{\n\t"theme": "x",\n\t"mcpServers": {\n\t\t"a": {}\n\t}\n}`),
      vscode: put("Roaming/Code/User/mcp.json", `{ "servers": { "a": {} }, "inputs": [] }`),
    };
    const before = Object.values(files).map((file) => readFileSync(file, "utf8"));
    for (const id of Object.keys(files)) expect(await set(id)).toBeUndefined();
    expect(Object.values(here()).every(({ places, has }) => places === has)).toBe(true);
    expect(servers("Roaming/Code/User/mcp.json", "servers")).toEqual({ a: {}, ctrl: program });
    expect(read(".codex/config.toml")).toContain(`[mcp_servers.ctrl]\ncommand = ${JSON.stringify(program.command)}`);
    expect(read(".cursor/mcp.json")).toContain(`"files": { "command": "npx", "env": { "TOKEN": "abc" } }, "ctrl": `);
    for (const id of Object.keys(files)) expect(await set(id, false)).toBeUndefined();
    expect(Object.values(files).map((file) => readFileSync(file, "utf8"))).toEqual(before);
    // It leaves no copy, because there can be keys of others in those files.
    for (const file of Object.values(files)) expect(readdirSync(dirname(file)).filter((name) => /mcp|config|settings/.test(name))).toHaveLength(1);
  });

  it("get it also where they have no settings yet, and in each of their accounts", async () => {
    for (const path of [".cursor", "Roaming/Claude", "Local/Claude-Accounts/one"]) folder(path);
    put("Local/Claude-Accounts/two/claude_desktop_config.json", `{"mcpServers":{}}`);
    expect(await set("cursor")).toBeUndefined();
    expect(servers(".cursor/mcp.json")).toEqual({ ctrl: program });
    put("Roaming/Claude/claude_desktop_config.json", JSON.stringify({ mcpServers: { ctrl: program } }));
    expect(here()["claude-desktop"]).toEqual({ places: 3, has: 1 });
    expect(await set("claude-desktop")).toBeUndefined();
    expect(here()["claude-desktop"]).toEqual({ places: 3, has: 3 });
    expect(await set("claude-desktop", false)).toBeUndefined();
    expect(here()["claude-desktop"]).toEqual({ places: 3, has: 0 });
  });

  it("have the new place of the program after it moved", async () => {
    put(".cursor/mcp.json", JSON.stringify({ mcpServers: { ctrl: { command: "node", args: ["D:/Old/.ctrl/ctrl-agent.mjs"] } } }));
    expect(here().cursor).toEqual({ places: 1, has: 0 });
    expect(await set("cursor")).toBeUndefined();
    expect(servers(".cursor/mcp.json")).toEqual({ ctrl: program });
    // Somebody wrote it in another way: it is the same program.
    put(".cursor/mcp.json", JSON.stringify({ mcpServers: { ctrl: { command: "node", args: ["c:/users/ana/.ctrl/CTRL-agent.mjs"] } } }));
    expect(here().cursor).toEqual({ places: 1, has: 1 });
  });

  it("keep what is not CTRL's or not clear, and the person hears why", async () => {
    const theirs = JSON.stringify({ mcpServers: { ctrl: { command: "npx", args: ["another-ctrl"] } } });
    const file = put(".cursor/mcp.json", theirs);
    for (const on of [true, false]) await set("cursor", on);
    expect(await set("cursor")).toBe(`Something else is called ctrl in ${file}, so CTRL leaves that alone.`);
    expect(here().cursor).toEqual({ places: 1, has: 0, trouble: expect.stringContaining("Something else is called ctrl") });
    expect(read(".cursor/mcp.json")).toBe(theirs);
    for (const text of ["{ not: 1 }", Buffer.from([0xff, 0xfe, 0x7b, 0x00, 0x7d, 0x00])]) {
      writeFileSync(file, text);
      for (const on of [true, false]) expect(await set("cursor", on)).toContain("cannot read");
      expect(readFileSync(file)).toEqual(Buffer.from(text));
    }
    expect([await set("someone"), await set("codex")]).toEqual(["CTRL does not know that AI.", "CTRL does not find Codex on this computer."]);
  });

  it("change behind a link as well, and the link stays", async () => {
    const real = put("dotfiles/mcp.json", "{}");
    folder(".cursor");
    try {
      symlinkSync(real, join(home, ".cursor/mcp.json"));
    } catch {
      return; // Windows lets only some people make one
    }
    expect(await set("cursor")).toBeUndefined();
    expect(JSON.parse(readFileSync(real, "utf8"))).toEqual({ mcpServers: { ctrl: program } });
    expect(readdirSync(join(home, ".cursor"), { withFileTypes: true })[0]!.isSymbolicLink()).toBe(true);
  });

  it("are asked to do it themselves where they have a command for it", { timeout: 60_000 }, async () => {
    claude();
    expect(await set("claude-code")).toBeUndefined();
    expect(said()).toEqual([["mcp", "add", "--scope", "user", "ctrl", "--", program.command, ...program.args]]);
    expect(servers(".claude.json")).toEqual({ ctrl: { type: "stdio", ...program, env: {} } });
    expect(here()["claude-code"]).toEqual({ places: 1, has: 1 });
    expect(await set("claude-code")).toBeUndefined();
    expect(said()).toHaveLength(1); // it was there
    put(".claude.json", JSON.stringify({ mcpServers: { ctrl: { command: "node", args: ["D:\\.ctrl\\ctrl-agent.mjs"] } } }));
    expect(await set("claude-code")).toBeUndefined();
    expect(said().slice(1).map((words) => words[1])).toEqual(["remove", "add"]);
    expect(await set("claude-code", false)).toBeUndefined();
    expect(servers(".claude.json")).toEqual({});
    claude("No such thing");
    expect(await set("claude-code")).toBe("Claude Code did not do it. It says: No such thing");
  });

  it("can be changed from a terminal too", async () => {
    for (const path of [".cursor", ".codex"]) folder(path);
    const type = async (word: "ais" | "add" | "remove", ...names: string[]) => {
      const lines: string[] = [];
      return [await manageApps(word, names, { person, program, say: (text) => lines.push(text) }), ...lines];
    };
    expect(await type("ais")).toEqual([0, "cursor          does not have CTRL", "codex           does not have CTRL"]);
    expect(await type("add", "Cursor")).toEqual([0, "Cursor has CTRL. Start Cursor again. Its settings show CTRL under MCP."]);
    expect(await type("add", "all")).toEqual([0, expect.stringContaining("Cursor has CTRL"), expect.stringContaining("Codex has CTRL")]);
    expect((await type("ais")).slice(1)).toEqual(["cursor          has CTRL", "codex           has CTRL"]);
    expect(await type("remove", "all")).toEqual([0, "Cursor is without CTRL now.", "Codex is without CTRL now."]);
    expect(await type("add", "gemini")).toEqual([1, "CTRL does not find Gemini CLI on this computer."]);
    expect(await type("add", "word")).toEqual([2, expect.stringContaining('does not know "word". It knows: claude-code, claude-desktop, cursor')]);
    expect(await type("remove")).toEqual([2, expect.stringContaining("Say which one")]);
    expect(await manageApps("ais", [], { program, say: () => undefined })).toBe(0);
    expect(existsSync(join(home, ".claude.json"))).toBe(false);
  });
});

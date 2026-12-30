import { describe, expect, it } from "vitest";
import { json, toml, Unclear, type Entry } from "../src/agent/entry";

const ENTRY: Entry = { command: "C:\\Program Files\\nodejs\\node.exe", args: ["C:\\Users\\Ana O'Neil\\.ctrl\\ctrl-agent.mjs"] };
const servers = json("mcpServers");
const plain = (text: string) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, "").replace(/ \/\/ .*$/gm, "").replace(/,(\s*[}\]])/g, "$1")) as Record<string, Record<string, unknown>>;

// Settings as programs and people write them.
const FILES: Record<string, string> = {
  "two spaces": `{\n  "mcpServers": {\n    "files": {\n      "command": "npx",\n      "args": ["-y", "files, [and] {more}"]\n    }\n  },\n  "theme": "dark"\n}\n`,
  "four spaces": `{\n    "theme": "dark",\n    "mcpServers": {\n        "files": { "command": "npx" }\n    }\n}`,
  tabs: `{\n\t"mcpServers": {\n\t\t"files": {}\n\t}\n}\n`,
  "Windows lines": `{\r\n  "mcpServers": {\r\n    "files": {\r\n      "command": "npx"\r\n    }\r\n  }\r\n}\r\n`,
  "one line": `{"theme":"dark","mcpServers":{"files":{"command":"npx"}},"n":[1,2.5e3,null,true]}`,
  "a server on the line of its group": `{\n  "mcpServers": {"files": {"command": "npx"}}\n}\n`,
  comments: `// mine\n{\n  // the servers\n  "mcpServers": {\n    // this one is slow\n    "files": { "command": "npx" } // keep it\n    // nothing more\n  }\n}\n`,
  "a comma behind the last": `{\n  "mcpServers": {\n    "files": { "command": "npx" }, // keep it\n  },\n}\n`,
};

describe("the entry of CTRL in the settings of another program, as JSON", () => {
  for (const [name, text] of Object.entries(FILES))
    it(`goes in and out again without a trace: ${name}`, () => {
      const after = servers.put(text, ENTRY);
      expect(plain(after)).toEqual({ ...plain(text), mcpServers: { ...plain(text).mcpServers, ctrl: ENTRY } });
      expect(JSON.parse(servers.find(after)!)).toEqual(ENTRY);
      expect(servers.find(text)).toBeUndefined();
      expect(servers.drop(after)).toBe(text);
      expect(servers.drop(text)).toBe(text);
      // Every sign that was there is there, in the same order.
      const left = [...text];
      for (const sign of after) if (sign === left[0]) left.shift();
      expect(left.join("")).toBe("");
      // The same again changes nothing, and a new place replaces the old one.
      expect(servers.put(after, ENTRY)).toBe(after);
      const moved = { ...ENTRY, args: ["D:\\ctrl-agent.mjs"] };
      expect(JSON.parse(servers.find(servers.put(after, moved))!)).toEqual(moved);
      expect(servers.drop(servers.put(after, moved))).toBe(text);
    });
  it("looks like the rest of the file", () => {
    expect(servers.put(FILES.tabs!, { command: "node", args: ["a"] })).toBe(`{\n\t"mcpServers": {\n\t\t"files": {},\n\t\t"ctrl": {\n\t\t\t"command": "node",\n\t\t\t"args": [\n\t\t\t\t"a"\n\t\t\t]\n\t\t}\n\t}\n}\n`);
    expect(servers.put(`{"mcpServers":{"files":{}}}`, { command: "node", args: ["a"] })).toBe(`{"mcpServers":{"files":{}, "ctrl": {"command":"node","args":["a"]}}}`);
    expect(servers.put(FILES["Windows lines"]!, ENTRY).replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });
  it("starts what is not there yet", () => {
    for (const text of ["", " \n", "{}", "{ }\n", "{\n}\n", `{"theme":"dark"}`, `{\n  "theme": "dark"\n}\n`, `{\n  // nothing yet\n}\n`, `{ "mcpServers": {} }`, `{\n  "mcpServers": {}\n}\n`, `{\n  "mcpServers": {\n    // later\n  }\n}\n`]) {
      const after = servers.put(text, ENTRY);
      expect(plain(after).mcpServers).toEqual({ ctrl: ENTRY });
      expect(plain(servers.drop(after)).mcpServers).toEqual({});
      expect(after.includes("//")).toBe(text.includes("//"));
      expect(servers.drop(after).includes("//")).toBe(text.includes("//"));
    }
    expect(servers.put("", { command: "node", args: ["a"] })).toBe(`{\n  "mcpServers": {\n    "ctrl": {\n      "command": "node",\n      "args": [\n        "a"\n      ]\n    }\n  }\n}\n`);
    expect(servers.put(`{\n  "mcpServers": {}\n}\n`, { command: "node", args: [] })).toBe(`{\n  "mcpServers": {\n    "ctrl": {\n      "command": "node",\n      "args": []\n    }\n  }\n}\n`);
    expect(servers.drop(servers.put(`{\n  "mcpServers": {}\n}\n`, ENTRY))).toBe(`{\n  "mcpServers": {}\n}\n`);
  });
  it("can be taken from between two others, with its own comma", () => {
    const entry = JSON.stringify(ENTRY);
    expect(servers.drop(`{ "mcpServers": { "ctrl": ${entry}, "b": 2 } }`)).toBe(`{ "mcpServers": { "b": 2 } }`);
    expect(servers.drop(`{ "mcpServers": { "a": 1, "ctrl": ${entry}, "b": 2 } }`)).toBe(`{ "mcpServers": { "a": 1, "b": 2 } }`);
    expect(servers.drop(`{\n  "mcpServers": {\n    "ctrl": ${entry},\n    // about b\n    "b": 2\n  }\n}`)).toBe(`{\n  "mcpServers": {\n    // about b\n    "b": 2\n  }\n}`);
    expect(servers.drop(`{ "mcpServers": { "ctrl": ${entry} } }`)).toBe(`{ "mcpServers": {} }`);
  });
  it("goes under the name that the program has for it", () => {
    const code = json("servers");
    const after = code.put(`{\n  "inputs": [],\n  "servers": {}\n}`, ENTRY);
    expect(plain(after)).toEqual({ inputs: [], servers: { ctrl: ENTRY } });
    expect(servers.find(after)).toBeUndefined();
  });
  it("leaves alone what is not clear", () => {
    for (const text of ["[]", "null", "{", `{"a":1 "b":2}`, `{"a":1}}`, `{'a':1}`, `{a:1}`, `{"mcpServers":[]}`, `{"mcpServers":null}`, `{"mcpServers":{},"mcpServers":{}}`, `{"mcpServers":{"ctrl":{},"ctrl":{}}}`, `{"a":"b\n"}`, `{"a":"\\x"}`, `{"a":/* `, "[".repeat(100_000)])
      for (const change of [() => servers.find(text), () => servers.put(text, ENTRY), () => servers.drop(text)]) expect(change, text.slice(0, 40)).toThrow(Unclear);
  });
});

const TOML = `# Settings
model = "gpt-5" # [mcp_servers.ctrl] is only a word here
notes = """
[mcp_servers.ctrl]
command = "not this one"
"""
paths = [
  "a",
  'C:\\dir\\', # not the end
]

[mcp_servers.docs]
command = "npx"
args = ["-y", "docs"]

[mcp_servers.docs.env]
TOKEN = "[x]"

# Trusted ones
[projects.'C:\\Users\\Ana']
trust_level = "trusted"
`;
describe("the entry of CTRL in the settings of Codex, as TOML", () => {
  const block = `[mcp_servers.ctrl]\ncommand = "C:\\\\Program Files\\\\nodejs\\\\node.exe"\nargs = ["C:\\\\Users\\\\Ana O'Neil\\\\.ctrl\\\\ctrl-agent.mjs"]\n`;
  it("goes in and out again without a trace", () => {
    for (const text of [TOML, TOML.replaceAll("\n", "\r\n"), "a = 1\n", ""]) {
      const after = toml.put(text, ENTRY);
      const end = text.includes("\r\n") ? "\r\n" : "\n";
      expect(after).toBe(`${text}${text && end}${block.replaceAll("\n", end)}`);
      expect(toml.find(text)).toBeUndefined();
      expect(toml.find(after)).toBe(block.trimEnd().replaceAll("\n", end));
      expect(toml.drop(after)).toBe(text);
      expect(toml.put(after, ENTRY)).toBe(after);
      expect(toml.put(after, { command: "node", args: ["b"] })).toContain('command = "node"');
    }
    expect(toml.put("a = 1", ENTRY)).toBe(`a = 1\n\n${block}`);
  });
  it("goes out from between others, with all that is about it", () => {
    const text = `a = 1\n\n[mcp_servers."ctrl"] # mine\ncommand = "node"\n\n[mcp_servers.ctrl.tools.find]\napproval_mode = "approve"\n\n# about b\n[mcp_servers.b]\ncommand = "b"\n`;
    expect(toml.find(text)).toContain('command = "node"');
    expect(toml.drop(text)).toBe(`a = 1\n\n# about b\n[mcp_servers.b]\ncommand = "b"\n`);
    expect(toml.drop(`${block}\n[b]\n`)).toBe("[b]\n");
  });
  it("leaves alone what is not clear, or written in another way", () => {
    for (const text of [`mcp_servers = { ctrl = { command = "node" } }`, `mcp_servers.ctrl.command = "node"`, `[mcp_servers]\nctrl = { command = "node" }`, `[mcp_servers]\n"ctrl".command = "node"`, `[mcp_servers.ctrl.env]\nA = "b"`, `[mcp_servers.ctrl]\n[mcp_servers.ctrl]`, `a = [`, `a = "b`, `[a`])
      expect(() => toml.find(text), text).toThrow(Unclear);
    expect(toml.find(`[mcp_servers]\n[mcp_servers.controls]\ncommand = "ctrl"\n[other]\nctrl = 1`)).toBeUndefined();
  });
});

// Whose work is in a finished build. Every person and package in here is invented, except for
// those in the last test, which are really in CTRL.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bundleAgent } from "../scripts/bundle-agent.mjs";
import { credits } from "../scripts/licenses.mjs";

const root = resolve(import.meta.dirname, "..");
let folder = "";
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "ctrl-licenses-"))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const free = (who) => `MIT License\r\n\r\nCopyright (c) 2026 ${who}\r\n\r\nPermission is hereby granted to everybody.\r\n`;
// A package with one word in it. Whatever is given comes on top or instead.
const put = (name, { license = "MIT", words = free(name), ...files } = {}) => {
  const all = { "package.json": JSON.stringify({ name, version: "1.2.3", license, type: "module", sideEffects: false }), "index.js": `export const word = "${name}!";`, LICENSE: words, ...files };
  for (const [file, is] of Object.entries(all)) {
    const path = join(folder, "node_modules", name, file);
    mkdirSync(dirname(path), { recursive: true });
    if (is) writeFileSync(path, is);
  }
};
const list = async (code, style = "") => {
  writeFileSync(join(folder, "main.css"), style);
  writeFileSync(join(folder, "main.js"), `import "./main.css";\n${code}`);
  const { plugin, text } = credits();
  await build({ root: folder, configFile: false, publicDir: false, logLevel: "error", plugins: [plugin], build: { write: false, rollupOptions: { input: join(folder, "main.js") } } });
  return text();
};
const use = (...names) => names.map((name, i) => `import { word as w${i} } from "${name}"; postMessage(w${i});`).join("\n");

describe("the list of whose work is in a build", () => {
  it("has the license of every package that was used, once for all that share it", async () => {
    put("one", { words: free("Ana Popescu"), "index.js": 'export { word } from "./word.js";', "word.js": 'import { more } from "./more.js"; export const word = more();', "more.js": "export const more = () => Date.now();" });
    put("@team/two", { words: free("Ana Popescu") });
    put("three", { license: "ISC", words: "", "LICENCE.md": "The words of another license.", NOTICE: "Made by Bogdan." });
    put("idle");
    const text = await list(`${use("three", "@team/two", "one")}\nimport { word } from "idle";`);
    expect(text).toContain("\n@team/two 1.2.3 (MIT)\none 1.2.3 (MIT)\n\nMIT License\n\nCopyright (c) 2026 Ana Popescu\n\nPermission is hereby granted to everybody.\n");
    expect(text).toContain("\nthree 1.2.3 (ISC)\n\nThe words of another license.\n\nMade by Bogdan.\n");
    expect(text.match(/Ana Popescu/g)).toHaveLength(1);
    expect(text).not.toMatch(/idle|\r/);
    expect(text.startsWith("\uFEFF")).toBe(true); // for the names of people in it
  });
  it("says what CTRL itself is and where its sources are, with all the words of its license", async () => {
    const { license, repository, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    put("one");
    const text = await list(use("one"));
    expect(license).toBe("GPL-3.0-only");
    expect(text.startsWith(`\uFEFFCTRL ${version}\nCopyright (C) `)).toBe(true);
    expect(text).toContain(`\nthe end of this file. The sources are at https://github.com/${repository.replace("github:", "")}\n`);
    expect(text.endsWith(`\nCTRL (GPL-3.0-only)\n\n${readFileSync(join(root, "LICENSE"), "utf8").trim()}\n`)).toBe(true);
    expect(text).toMatch(/GNU GENERAL PUBLIC LICENSE\s+Version 3, 29 June 2007[^]+END OF TERMS AND CONDITIONS/);
  });
  it("has what only a style sheet takes in, too", async () => {
    put("font", { license: "OFL-1.1", "all.css": "@font-face{font-family:F;src:url(./f.woff2)}", "f.woff2": "wOF2" });
    put("dots", { "dots.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    const text = await list("", `@import "font/all.css";\nb{background:url("dots/dots.svg")}\ni{background:url(data:image/png;base64,AAAA)}`);
    expect(text).toContain("\nfont 1.2.3 (OFL-1.1)\n");
    expect(text).toContain("\ndots 1.2.3 (MIT)\n");
  });
  it("has what a package took from others and does not say itself", async () => {
    put("kit", { "index.js": '//#region ../../node_modules/.pnpm/fast-uri@3.1.9/node_modules/fast-uri/index.js\nexport const word = "kit!";\n//#endregion' });
    const text = await list(use("kit"));
    expect(text).toMatch(/\nfast-uri \(BSD-3-Clause\)[^\n]*\n\nCopyright \(c\) 2011-2021, Gary Court/);
  });

  // Each of these keeps the build from getting out.
  it.each([
    ["a license that asks for more", { license: "GPL-3.0-only" }, "pack 1.2.3 is under GPL-3.0-only."],
    ["a license that only looks free", { license: "MIT AND CC-BY-NC-4.0" }, "pack 1.2.3 is under MIT AND CC-BY-NC-4.0."],
    ["no license", { "package.json": '{"name":"pack","version":"1.2.3","type":"module"}' }, "pack 1.2.3 is under no license."],
    ["a license without its words", { words: "" }, "pack 1.2.3 comes without the words of its license."],
    ["something of others that it does not name", { "index.js": '// ../node_modules/@somebody/left/index.js\nexport const word = "pack!";' }, "A package has @somebody/left inside"],
  ])("does not exist when a package has %s", async (_, files, why) => {
    put("pack", files);
    await expect(list(use("pack"))).rejects.toThrow(why);
  });

  it("names everybody whose work is in CTRL", { timeout: 60_000 }, async () => {
    const [web, agent] = [credits(), credits()];
    const define = { __E2E__: "false", __GITHUB_API__: '""', __BUILD__: '""', __HOST__: '""' };
    await build({ root: join(root, "src/web"), configFile: false, publicDir: false, logLevel: "error", define, plugins: [react(), web.plugin], build: { write: false } });
    await bundleAgent(folder, "9.9.9", false, [agent.plugin]);
    for (const [{ text }, names] of [
      [web, ["@fontsource-variable/geist ", "@fontsource-variable/geist-mono ", "fflate ", "hash-wasm ", "Argon2 of the Go project ", "BLAKE2, ", "lucide-react ", "react ", "react-dom ", "scheduler ", "tldts ", "Public Suffix List ", "uqr ", "Logos of sites and services"]],
      [agent, ["@modelcontextprotocol/server ", "@opentelemetry/api ", "zod ", "ajv ", "ajv-formats ", "content-type ", "fast-deep-equal ", "fast-uri ", "json-schema-traverse "]],
    ])
      expect(names.filter((name) => !text().includes(`\n${name}`))).toEqual([]);
    expect(agent.text()).not.toMatch(/\nreact|Logos/);
  });
});

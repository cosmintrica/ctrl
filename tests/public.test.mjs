// What a finished build gives away. Every person, address and key in here is invented.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";
import { bundleAgent } from "../scripts/bundle-agent.mjs";
import { builder, keysIn, leftovers, namesIn } from "../scripts/public.mjs";

const root = resolve(import.meta.dirname, "..");
const ANA = { places: ["C:\\Users\\Ana Maria", "D:\\Work\\CTRL"], names: ["Ana Popescu", "anapop", "ana@pop-demo.ro", ""], own: ["Paper Garden", "ChessClub", "Gmail"] };
const look = (files, env = {}) =>
  leftovers(Object.fromEntries(Object.entries(files).map(([file, is]) => [file, typeof is === "string" ? new TextEncoder().encode(is) : is])), ANA, env);

const source = JSON.parse(readFileSync(join(root, "src/extension/manifest.json"), "utf8"));
const manifest = (change) => JSON.stringify({ ...source, version: "9.9.9", ...change }, null, 2);
// Keys are put together here, so that nobody takes one in a file for a real one.
const KEY = `sk-proj-${"a1B2c3D4".repeat(6)}`;
const PEM = ["-----BEGIN", "PRIVATE KEY-----"];
const SECRET = ["zq8xw3rt", "7yp2lm5n"].join("");

describe("a build that anybody may get", () => {
  it("has nothing in it that should have stayed here", async () => {
    expect(
      await look({
        "extension/manifest.json": manifest(),
        "extension/popup.html": '<!doctype html><html lang="en"><head><title>CTRL</title></head><body></body></html>',
        "extension/content.js": "document.createElement(`div`).attachShadow({mode:`closed`}).append(`you@example.com`);",
        "extension/assets/app.css": "a{color:red}/*! The font of somebody, with a license */",
        "extension/assets/app.js": "/*! @license MIT */console.warn(`http://localhost`,`https://example.com/users/ana`,`Update @media`,`\\nGmail|mail.google.com gmail.com\\nZoom?|zoom.us zoom.com`);",
        "extension/icons/icon-16.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
        "web/icons/icon.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
        "web/licenses.txt": "\uFEFFCopyright (c) 2026 Bogdan <bogdan.demo@mail-demo.ro>",
        "agent/ctrl-agent.mjs": `console.log(process.env.PATH,\`${["sk", "ant", "your-api-key-goes-here-0000"].join("-")}\`);`,
      }),
    ).toEqual([]);
  });

  // Each of these is found for one reason only.
  it.each([
    ["a file with the sources", "web/assets/index.js.map", "{}", "a kind of file that does not belong there"],
    ["settings with keys", "extension/.env", "A=1", "a kind of file that does not belong there"],
    ["a text that nobody asked for", "extension/notes.txt", "", "a kind of file that does not belong there"],
    ["the way to the sources", "extension/app.css", "a{color:red}/*! sourceMappingURL=app.css.map */", "the way to its sources"],
    ["a note in code", "extension/a.js", "postMessage(1);/* Ask Ana about this */", "a comment"],
    ["a note in a page", "extension/a.html", "<!doctype html><!-- Not finished --><p>Hello</p>", "a comment"],
    ["a note in a style", "web/a.css", "a{color:red}/* not nice */", "a comment"],
    ["a note in a picture", "web/icons/a.svg", "<svg><!-- drawn by hand --></svg>", "a comment"],
    ["code as it was written", "web/sw.js", 'function whenItOpens(address) {\n  const wanted = address ?? "/";\n  return wanted;\n}\nwhenItOpens(location.href);\n', "code that is not minified"],
    ["an address of the tests", "web/index.html", '<meta content="connect-src http://127.0.0.1:15298">', "an address of this computer"],
    ["a server on this computer", "extension/a.js", "fetch(`ws://localhost:5173`);", "an address of this computer"],
    ["the folder of somebody else", "extension/a.js", "postMessage(`C:\\\\Users\\\\Bogdan\\\\ctrl`);", "the folder of a person"],
    ["an address of somebody", "extension/a.json", '["bogdan.demo@mail-demo.ro"]', "an e-mail address"],
    ["a name that is nobody's business", "agent/a.mjs", "console.log(`What it is called, such as Paper Garden`);", "the name Paper Garden"],
    ["such a name outside of the list of sites", "extension/a.js", "postMessage(`Gmail`);", "the name Gmail"],
    ["a key", "extension/a.js", `postMessage(\`${KEY}\`);`, "a key of OpenAI"],
    ["a private key", "agent/a.mjs", `console.log(\`${PEM.join(" RSA ")}\`);`, "a private key"],
    ["a switch of the tests", "agent/a.mjs", "console.log(process.env.CTRL_HOME);", "a setting that only tests have"],
    ["the program in tests", "extension/a.js", "chrome.runtime.connectNative(`ctrl.test_0123456789`);", "the name of the program in tests"],
    ["a list that is open for pages", "extension/a.js", "document.body.attachShadow({mode:`open`});", "a list that every page can read"],
    ["a list that may be open", "extension/a.js", "(e=>document.body.attachShadow(e))(top.how);", "a list that every page can read"],
    ["what was printed to try something", "extension/a.js", "addEventListener(`input`,e=>console.log(e.target.value));", "what somebody had printed while trying it"],
    ["more rights than the sources ask for", "extension/manifest.json", manifest({ permissions: [...source.permissions, "nativeMessaging"] }), "not what src/extension/manifest.json says"],
  ])("does not hold %s", async (_, file, text, why) => {
    expect(await look({ [file]: text })).toEqual([`${file}: ${why}`]);
  });
  it("is stopped as well when nobody can read its code", async () => {
    expect(await look({ "extension/a.js": "let = ;;(" })).toEqual(["extension/a.js: code that is not minified"]);
  });

  it("does not say where it was built, however that is written", async () => {
    for (const path of ["C:\\\\Users\\\\Ana Maria\\\\a.ts", "c:/users/ana maria/a.ts", "/c/Users/Ana Maria/a.ts", "file:///D:/Work/CTRL/src/a.ts", "D:\\\\Work\\\\CTRL"])
      expect([path, await look({ "extension/a.json": JSON.stringify([path]) })]).toEqual([path, expect.arrayContaining(["extension/a.json: the folder of whoever built it"])]);
    expect(await look({ "web/a.json": '["file:///C:/Users/Ana%20Maria/a.ts"]' })).toContain("web/a.json: the folder of whoever built it");
  });
  it("does not say who built it, not even in a picture", async () => {
    expect(await look({ "web/icons/a.png": "\x89PNG tEXt Author ANA POPESCU" })).toEqual(["web/icons/a.png: the name Ana Popescu"]);
    expect(await look({ "web/a.json": '["https://github.com/anapop/x"]' })).toEqual(["web/a.json: the name anapop"]);
    expect(await look({ "web/a.json": '["Anapopa, Ana, Popescu"]' })).toEqual([]);
    // It can be somebody whose work is in there.
    expect(await look({ "web/licenses.txt": "Copyright (c) 2026 Ana Popescu" })).toEqual([]);
    expect(await look({ "web/licenses.txt": "Paper Garden" })).toEqual(["web/licenses.txt: the name Paper Garden"]);
  });
  it("can be built by somebody whose name is a word in it", () => {
    const text = "Black or White, by Thomas and by Ana White";
    for (const name of ["Thomas White", "White", "black"]) expect([name, namesIn(text, { names: [name] })]).toEqual([name, []]);
    expect(namesIn(text, { names: ["Ana White"] })).toEqual(["Ana White"]);
    expect(namesIn(text, { own: ["White"] })).toEqual(["White"]);
  });
  it("may say under which account its sources are, and no other way of writing that name", () => {
    const [, account, project] = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).repository.split(/[:/]/);
    const who = { names: [account], own: [account] };
    expect(namesIn(`https://github.com/${account}/${project} is by ${account}.`, who)).toEqual([]);
    for (const other of [account.toUpperCase(), `${account}-notes`, `x-${account}`]) expect([other, namesIn(other, who)]).toEqual([other, [account]]);
  });
  it("does not name what is nobody's business, however that is written", async () => {
    for (const name of ["paper garden", "paper-garden", "PAPER_GARDEN", "PaperGarden", "https://www.papergarden.ro/", "\\nPaper Garden"])
      expect([name, await look({ "web/a.json": `["${name}"]` })]).toEqual([name, ["web/a.json: the name Paper Garden"]]);
    expect(await look({ "web/a.json": '["Such as chess-club"]' })).toEqual(["web/a.json: the name ChessClub"]);
    expect(await look({ "web/a.json": '["A paper, a garden, papergardenfan, chessclubs"]' })).toEqual([]);
  });
  it("does not hold what this computer keeps for itself, and nobody repeats it", async () => {
    const [env, file] = [{ DEPLOY_TOKEN: SECRET, API_KEY: "short", HOME_PAGE: "https://example.com" }, "extension/a.json"];
    const said = await look({ [file]: JSON.stringify([env, KEY]) }, env);
    expect(said).toEqual([`${file}: a key of OpenAI`, `${file}: what DEPLOY_TOKEN holds on this computer`]);
    expect(said.join()).not.toMatch(/a1B2|zq8x/);
  });

  it("knows who builds it, and the names that stay on this computer, also in a second working copy", () => {
    expect(builder().places).toEqual([homedir(), root]);
    const folder = mkdtempSync(join(tmpdir(), "ctrl-names-"));
    try {
      const [first, second] = [join(folder, "first"), join(folder, "second")];
      const git = (at, ...what) => execFileSync("git", ["-c", "user.name=Ana Popescu", "-c", "user.email=ana@example.com", ...what], { cwd: at, stdio: "pipe" });
      git(folder, "init", "-q", first);
      expect(builder(first).own).toEqual([]);
      writeFileSync(join(first, "names.local"), "# These stay here\r\nPaper Garden\r\n\r\n  ChessClub \n");
      git(first, "config", "user.name", "Ana Popescu");
      git(first, "commit", "-q", "--allow-empty", "-m", "first");
      git(first, "worktree", "add", "-q", second);
      for (const place of [first, second]) expect(builder(place)).toMatchObject({ places: [homedir(), place], names: ["Ana Popescu", expect.any(String)], own: ["Paper Garden", "ChessClub"] });
      writeFileSync(join(second, "names.local"), "Zoom");
      expect(builder(second).own).toEqual(["Zoom"]);
      expect(builder(folder).own).toEqual([]); // no repository
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

// Somebody who took the sources as a ZIP has no repository, and so nothing that could get into it.
describe.skipIf(!existsSync(join(root, ".git")))("the sources", () => {
  let sources;
  beforeAll(() => {
    const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\0");
    sources = [...new Set(files)].filter((file) => file && existsSync(join(root, file))).map((file) => [file, readFileSync(join(root, file), "utf8")]);
  });

  // Without `names.local` there is nothing to look for, as on the computer of anybody else.
  it("name nobody either", () => {
    const { own } = builder();
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.flatMap(([file, text]) => namesIn(`${file}\n${text}`, { own }).map((name) => `${file}: ${name}`))).toEqual([]);
  });
  // Those who look for lost keys in public places cannot know that one is invented. So the tests
  // write "ghp_" + "aB3d" and the like.
  it("hold no key in one piece, not even an invented one", async () => {
    const found = [];
    for (const [file, text] of sources) for (const name of await keysIn(text)) found.push(`${file}: a key of ${name}`);
    expect(found).toEqual([]);
  });
});

// The same with code of CTRL, as the build makes it.
describe("the build itself", { timeout: 60_000 }, () => {
  const list = async (more, define = {}) => {
    const { output } = [await build({
      configFile: false,
      publicDir: false,
      logLevel: "error",
      root: join(root, "src/extension"),
      define: { __E2E__: "false", ...define },
      build: { write: false, target: "chrome127", rollupOptions: { input: join(root, "src/extension/overlay.ts"), output: { format: "es", entryFileNames: "list.js" }, preserveEntrySignatures: "strict" }, ...more },
    })].flat()[0];
    return look(Object.fromEntries(output.map((file) => [`extension/${file.fileName}`, file.code ?? file.source])));
  };
  it("lets the list in pages through as it is, and not with its sources, as it was written or open for tests", async () => {
    expect(await list()).toEqual([]);
    expect(await list({ sourcemap: "inline" })).toContain("extension/list.js: the way to its sources");
    expect(await list({ sourcemap: "hidden" })).toContain("extension/list.js.map: a kind of file that does not belong there");
    expect(await list({ minify: false })).toEqual(expect.arrayContaining(["extension/list.js: a comment", "extension/list.js: code that is not minified"]));
    expect(await list({}, { __E2E__: "true" })).toEqual(["extension/list.js: a list that every page can read"]);
  });
  it("lets the program for AIs through, and not the one for tests", async () => {
    const folder = mkdtempSync(join(tmpdir(), "ctrl-public-"));
    try {
      const program = async (e2e) => {
        await bundleAgent(folder, "9.9.9", e2e);
        return look({ "agent/ctrl-agent.mjs": readFileSync(join(folder, "ctrl-agent.mjs")) });
      };
      expect(await program(false)).toEqual([]);
      expect(await program(true)).toEqual(["agent/ctrl-agent.mjs: a setting that only tests have"]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

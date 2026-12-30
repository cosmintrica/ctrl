// What the tests of AIs on this computer share: a browser with CTRL and its program, and
// AIs that use it, as many as a test needs. Everything that any of them ever got is
// searched for secrets at the end.
// PLAYWRIGHT_MODULE, BROWSER_CHANNEL, HEADED, SHOTS, ONLY and TIMES work as in run.mjs, PART
// as in guard.mjs. The program is registered for this Windows user under a name of its own,
// while a test runs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { hostName, idOf, PROGRAM, register, unregister } from "../../scripts/native-host.mjs";
import { errors, NOT_AUTOMATED, OFFLINE, QUIET, watchErrors } from "./hand.mjs";
import { measure } from "./measure.mjs";
import { PORT, serve } from "./sites.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const built = resolve(import.meta.dirname, "../../dist/e2e");
export const work = mkdtempSync(join(tmpdir(), "ctrl-bridge-"));
const channel = process.env.BROWSER_CHANNEL ?? "msedge";
export const chrome = channel === "chrome";
const contexts = [];
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
export const MASTER = "tavilo-renuka-sobemi-47";
export const PIN = "43KW21"; // in the notes. Digits alone can also be in a time or in an id
export const SECRET = "Real-Pass-1";
export const KEY = `sk-proj-${"a1B2c3D4".repeat(6)}`;

export const home = join(work, "home");
mkdirSync(home);
// Somebody who is made up. In a test build the buttons for AIs change only their settings.
export const person = join(work, "person");
export const put = (path, text) => {
  const file = join(person, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
};
const env = { ...process.env, CTRL_HOME: home, CTRL_PERSON: person };
copyFileSync(join(built, "agent", PROGRAM), join(home, PROGRAM));
// Each part of the tests has its own program, so that they can run at the same time.
const [part, all] = (process.env.PART ?? "1/1").split("/").map(Number);
const name = `${hostName(true)}_${basename(process.argv[1], ".mjs")}${part}`;
const extension = join(work, "extension");
cpSync(join(built, "extension"), extension, { recursive: true });
const script = readFileSync(join(extension, "background.js"), "utf8");
assert.ok(script.includes(hostName(true)), "the test build knows the name of its program");
writeFileSync(join(extension, "background.js"), script.replaceAll(hostName(true), name));
const { key } = JSON.parse(readFileSync(join(extension, "manifest.json"), "utf8"));
export const install = () => register({ name, folder: home, id: idOf(key), browsers: [channel] });
export const uninstall = () => unregister(name, [channel]);

export const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 60))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
  }
};

// With pages of its own, every name leads to the server of this test.
let net = [OFFLINE];
export async function start(folder) {
  const context = await chromium.launchPersistentContext(join(work, folder), {
    channel,
    headless: !process.env.HEADED,
    env,
    ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
    args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]), QUIET, NOT_AUTOMATED, ...net],
  });
  contexts.push(context);
  context.setDefaultTimeout(6000);
  if (chrome) await (await context.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: extension });
  await watchErrors(context);
  if (!context.serviceWorkers().length) await context.waitForEvent("serviceworker");
  const app = await until(() => context.pages().find((p) => p.url().includes("app.html")), "setup page opens after install");
  const call = (to, method, ...args) =>
    app.evaluate(async ([to, method, args]) => {
      const r = await chrome.runtime.sendMessage({ to, method, args });
      if (!r?.ok) throw new Error(r?.error ?? "no answer");
      return r.value;
    }, [to, method, args]);
  const engine = (method, ...args) => call("engine", method, ...args);
  await engine("setSettings", { lockAfter: 0, theme: "system" }); // nobody touches the keyboard here
  await engine("create", MASTER);
  const windows = () => context.pages().filter((p) => p.url().includes("popup.html?ask"));
  const asked = () => until(() => windows()[0], "CTRL asks in its own window");
  const bridge = () => call("worker", "bridge");
  return {
    context, app, call, engine, asked, windows, bridge,
    turn: async (on) => {
      if ((await engine("snapshot")).settings.bridge > 0 !== on) await engine("setSettings", { bridge: on ? Date.now() : 0 });
      await until(async () => (await bridge()).state === (on ? "on" : "off"), `the way for AIs is ${on ? "open" : "closed"}`);
    },
    allow: async (choice, everyone) => {
      const window = await asked();
      if (choice) await window.getByRole("radio", { name: choice }).click();
      if (everyone) await window.getByRole("checkbox").check();
      await window.getByLabel("Master password").fill(MASTER);
      await window.getByRole("button", { name: "Allow" }).click();
    },
    go: (route) => app.goto(`${app.url().split("#")[0]}#/${route}`),
    refuse: async () => (await asked()).getByRole("button", { name: "No", exact: true }).click(),
    closed: () => until(() => !windows().length, "the window closes"),
  };
}

// An AI: its program, and what it reads from it. `place` is a folder that is really there.
// In the form of MCP of July 2026 there is no greeting: each request says who it comes from.
const heard = [];
export const running = new Set();
export async function ai(client = { name: "claude-code", version: "2.1.0" }, folder = "Shop", place = `C:\\Work\\${folder}`, newest = false) {
  const child = spawn(process.execPath, [join(home, PROGRAM)], { env: { ...env, CLAUDE_PROJECT_DIR: place }, stdio: ["pipe", "pipe", "pipe"] });
  running.add(child);
  child.on("exit", () => running.delete(child));
  child.stderr.on("data", (text) => heard.push(String(text)));
  const waiting = new Map();
  const notes = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    heard.push(line);
    const message = JSON.parse(line);
    if (waiting.has(message.id)) waiting.get(message.id)(message);
    else notes.push(message);
  });
  let last = 0;
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const about = "io.modelcontextprotocol";
  const _meta = newest ? { [`${about}/protocolVersion`]: "2026-07-28", [`${about}/clientInfo`]: client, [`${about}/clientCapabilities`]: {} } : undefined;
  const ask = (method, params) => {
    const id = ++last;
    return new Promise((done) => {
      waiting.set(id, done);
      send({ id, method, params: _meta ? { ...params, _meta } : params });
    });
  };
  const { result: hello } = newest ? await ask("server/discover") : await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: client });
  if (!newest) send({ method: "notifications/initialized" });
  return {
    hello, notes, ask, child,
    cancel: (id = last) => send({ method: "notifications/cancelled", params: { requestId: id } }),
    use: async (tool, args = {}) => {
      const { result } = await ask("tools/call", { name: tool, arguments: args });
      const { text } = result.content[0];
      if (result.isError) return { error: text };
      return ["run_with_key", "save_key", "link_projects"].includes(tool) ? text : JSON.parse(text);
    },
    end: () => new Promise((done) => {
      child.on("exit", done);
      child.stdin.end();
    }),
  };
}

// A person at a terminal. `seen`: what it writes reaches somebody.
export function terminal(words, { seen = true, what = "run" } = {}) {
  const child = spawn(process.execPath, [join(home, PROGRAM), what, ...words], { cwd: work, env: { ...env, CTRL_SEEN: seen ? "yes" : "" }, stdio: ["ignore", "pipe", "pipe"] });
  running.add(child);
  let [text, errors, over] = ["", "", false];
  child.stdout.on("data", (data) => (text += data));
  child.stderr.on("data", (data) => (errors += data));
  const code = new Promise((done) => child.on("close", (code) => {
    running.delete(child);
    over = true;
    done(code);
  }));
  return { child, code, text: () => text, errors: () => errors, over: () => over, number: () => until(() => Number(/: (\d\d)\s/.exec(errors)?.[1]), "it shows a number") };
}

let failed = 0;
let passed = 0;
let count = 0;
export async function test(browser, title, run) {
  if (process.env.ONLY ? !title.includes(process.env.ONLY) : count++ % all !== part - 1) return;
  const before = new Set(browser.context.pages());
  const started = Date.now();
  let late;
  try {
    await browser.turn(true);
    await Promise.race([run(browser), new Promise((_, fail) => (late = setTimeout(fail, 60_000, new Error("It waits for something that does not come"))))]);
    passed++;
    console.log(`  ok  ${title}${process.env.TIMES ? ` (${((Date.now() - started) / 1000).toFixed(1)} s)` : ""}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${title}\n      ${error.message.split("\n").slice(0, 6).join("\n      ")}`);
    if (shots) for (const [i, p] of browser.context.pages().entries()) await p.screenshot({ path: join(shots, `fail-${title.replace(/\W+/g, "-")}-${i}.png`) }).catch(() => {});
  }
  clearTimeout(late);
  for (const child of running) child.kill();
  if (browser.over) return;
  for (const tab of browser.context.pages()) if (!before.has(tab)) await tab.close().catch(() => {});
  // Locking ends every question, permission and refusal, so the next one starts anew.
  await browser.engine("lock");
  await browser.engine("unlock", MASTER);
}
// The same page in both themes, wide and as narrow as a phone. How large a thumb needs
// things to be matters only there, and an open dialog covers the bar on purpose.
export async function look(page, title, sizes = [[1280, 900], [390, 844]], place) {
  for (const colorScheme of ["light", "dark"])
    for (const [width, height] of sizes) {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      if (place) await page.locator(place).evaluate((el) => el.scrollIntoView());
      const dialog = await page.locator("dialog[open]").count();
      const wrong = (await page.evaluate(measure)).filter((what) => (width < 700 || /sideways|is cut/.test(what)) && !(dialog && what.endsWith("is covered")));
      assert.deepEqual(wrong, [], `${title}, ${colorScheme}, ${width} wide`);
      if (shots) await page.screenshot({ path: join(shots, `${title}-${colorScheme}-${width}.png`), fullPage: true });
    }
  await page.setViewportSize({ width: sizes[0][0], height: sizes[0][1] });
}
export const WINDOW = [[424, 760], [340, 560]];

// `run` gets the first browser. `answer` makes the pages of all sites, as in sites.mjs.
export async function play(run, { secrets = [SECRET, KEY, KEY.slice(-4), MASTER], answer } = {}) {
  install();
  const server = answer && (await serve(work, answer));
  if (server) net = [`--host-resolver-rules=MAP * 127.0.0.1:${PORT}, EXCLUDE 127.0.0.1`, "--ignore-certificate-errors"];
  try {
    const browser = await start("one");
    await run(browser);
    const log = JSON.stringify([await browser.engine("activity", {}), await browser.bridge()]);
    await browser.context.close();
    const got = heard.join("\n");
    for (const [what, text] of [["what AIs got", got], ["the log", log]])
      for (const secret of secrets) if (text.includes(secret)) (failed++, console.log(`FAIL  ${secret} is in ${what}`));
    if (passed && got.length < 300) (failed++, console.log("FAIL  the search for secrets looked at nothing"));
  } finally {
    uninstall();
    server?.close();
    server?.closeAllConnections();
    for (const child of running) child.kill();
    for (const context of contexts) await context.close().catch(() => {});
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  for (const error of errors) (failed++, console.log(`FAIL  ${error}`));
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

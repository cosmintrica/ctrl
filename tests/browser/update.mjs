// New files in the extension's folder and nobody presses Reload: the browser keeps
// the old worker beside the new screens, even when it starts again. CTRL has to
// notice that and run the new version by itself, with the vault still there.
//   node scripts/build.mjs --e2e && node tests/browser/update.mjs
// OLD=folder updates from another build, NEW=folder to another one.
// PLAYWRIGHT_MODULE and BROWSER_CHANNEL work as in run.mjs.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { errors, OFFLINE, QUIET, watchErrors } from "./hand.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const built = process.env.NEW ?? resolve(import.meta.dirname, "../../dist/e2e/extension");
const work = mkdtempSync(join(tmpdir(), "ctrl-update-"));
const folder = join(work, "extension");
const MASTER = "tavilo-renuka-sobemi-47";
const chrome = process.env.BROWSER_CHANNEL === "chrome";
const stamp = readFileSync(join(built, "background.js"), "utf8").match(/build:\s*async\s*\(\)\s*=>\s*[`"']([^`"']+)[`"']/)[1];

// Another build of the same code: only its stamp is different.
function put(from, name) {
  rmSync(folder, { recursive: true, force: true });
  cpSync(from, folder, { recursive: true });
  if (name)
    for (const file of readdirSync(folder, { recursive: true }).map(String).filter((f) => f.endsWith(".js")))
      writeFileSync(join(folder, file), readFileSync(join(folder, file), "utf8").replaceAll(stamp, name));
}

let context;
let address;
// `first` opens at once, like a tab that the browser brings back.
async function start(first) {
  context = await chromium.launchPersistentContext(join(work, "profile"), {
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: !process.env.HEADED,
    ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
    args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${folder}`, `--load-extension=${folder}`]), QUIET, OFFLINE],
  });
  context.setDefaultTimeout(8000);
  if (first) void (await context.newPage()).goto(`${address}/${first}`).catch(() => undefined);
  if (chrome && !address) await (await context.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: folder });
  // Like anyone who loads a folder, the browser is in developer mode. Else Chrome blocks a restart.
  await watchErrors(context, address && new URL(address).host);
}
// A page of the extension without its screens, so that it notices nothing itself.
// It goes away when the extension starts anew.
async function ask(to, method, ...args) {
  const page = await context.newPage();
  try {
    await page.goto(`${address}/offscreen.html`);
    return await page.evaluate(async (message) => (await chrome.runtime.sendMessage(message))?.value, { to, method, args });
  } finally {
    await page.close().catch(() => undefined);
  }
}
async function until(what, find) {
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    const found = await find().catch(() => undefined);
    if (found) return found;
  }
  throw new Error(`${what} did not happen`);
}
const runs = (name) => until(`the change to "${name}"`, async () => (await ask("worker", "build")) === name);
// The page for a screen closes and comes back by itself.
const screen = (part) =>
  until(`${part} coming back`, async () => {
    for (const page of context.pages()) if (page.url().includes(part) && (await page.getByLabel("Master password", { exact: true }).isVisible())) return page;
  });
// The list or the notice of CTRL. Nobody can look into those of a finished build, so there only their box counts.
const comes = (tab, what, which = "") => tab.locator(`[popover]${which}:popover-open${process.env.OLD ? "" : ` .${what}`}`).waitFor();
const saved = [["Forum", "Forum-Pass-2"], ["Shop", "Shop-Pass-1"]];
const SITES = {
  "/login": `<form onsubmit="return false"><p><input name="email" autocomplete="username"><input id="pw" type="password" autocomplete="current-password"></p></form>`,
  "/keys": `<h1>Access tokens</h1><p>Your new token</p><input readonly value="${["glpat", "aB3dE5fG7hJ9kL2mN4pQ"].join("-")}">`,
};
async function kept() {
  const { items } = await ask("engine", "snapshot");
  assert.deepEqual((await Promise.all(items.map(async (i) => [i.title, (await ask("engine", "item", i.id)).secret]))).sort(), saved);
}

let failed = 0;
async function test(name, run) {
  try {
    await run();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 5).join("\n      ")}`);
  }
}

await test("new files while the browser runs: the next screen brings the new version", async () => {
  put(process.env.OLD ?? built, process.env.OLD ? undefined : "an older build");
  await start();
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  address = `chrome-extension://${new URL(worker.url()).host}`;
  await ask("engine", "setSettings", { lockAfter: 0 }); // nobody touches the keyboard here
  await ask("engine", "create", MASTER);
  for (const [title, secret] of saved) await ask("engine", "save", { kind: "login", title, url: `https://${title}.demo.ro/`, username: "ana", secret, tags: [] });
  for (const page of context.pages().slice(1)) await page.close(); // the welcome page
  // Two tabs of sites are open meanwhile, one with CTRL's list and one with its notice.
  await context.route("https://**/*", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><title>Demo</title>${SITES[new URL(route.request().url()).pathname]}` }));
  const [shop, keys] = [await context.newPage(), await context.newPage()];
  await shop.goto("https://shop.demo.ro/login");
  await shop.locator("#pw").click();
  await comes(shop, "panel");
  await keys.goto("https://keys.demo.ro/keys");
  await comes(keys, "toast");
  for (const tab of [shop, keys]) await tab.evaluate(() => void (document.querySelector("[popover]").id = "old"));
  put(built);
  assert.notEqual(await ask("worker", "build"), stamp, "the old worker still runs, or this proves nothing");
  void (await context.newPage()).goto(`${address}/app.html#/settings`).catch(() => undefined);
  const page = await screen("app.html#/settings");
  assert.equal(await ask("worker", "build"), stamp);
  await page.getByLabel("Master password", { exact: true }).fill(MASTER);
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.locator("#security").waitFor();
  await kept();
  // What CTRL had in those tabs has nobody left to ask. It goes, says nothing in the browser's list of
  // errors, and the new version is there instead. The one of another build can have its own ways.
  if (!process.env.OLD)
    for (const tab of [shop, keys]) {
      await tab.bringToFront();
      await tab.locator("#old").waitFor({ state: "detached" });
    }
  await shop.bringToFront();
  await shop.locator("[name=email]").click();
  await comes(shop, "panel", ":not(#old)");
  await new Promise((r) => setTimeout(r, 700));
  if (!process.env.OLD) assert.equal(await shop.locator(".panel").count(), 1, "one list, not two");
  for (const tab of [shop, keys]) await tab.close();
  await page.reload(); // nothing starts anew a second time
  await page.locator("#security").waitFor();
  assert.equal(context.pages().filter((p) => p.url().includes("app.html")).length, 1, "one page of CTRL, not two");
});

await test("new files and a restart of the browser: the old worker makes way by itself", async () => {
  await context.close();
  put(built, "a later build");
  await start();
  await runs("a later build");
  assert.equal(context.pages().filter((p) => p.url().startsWith(address)).length, 0, "no page opens for that");
  assert.equal((await ask("engine", "snapshot")).state, "locked");
  await ask("engine", "unlock", MASTER);
  await kept();
});

await test("new files, and only the toolbar button is used", async () => {
  put(built);
  assert.equal(await ask("worker", "build"), "a later build");
  void (await context.newPage()).goto(`${address}/popup.html`).catch(() => undefined);
  await runs(stamp);
  await ask("engine", "unlock", MASTER);
  await kept();
});

await test("new files, and a page of CTRL is there as soon as the browser starts", async () => {
  await context.close();
  put(built, "one more build");
  await start("app.html");
  await runs("one more build");
  await screen("app.html");
  await ask("engine", "unlock", MASTER);
  await kept();
});

await test("CTRL opens in the moment in which it starts anew, and no page stays empty", async () => {
  for (const page of context.pages().slice(1)) await page.close();
  const pages = await Promise.all(Array.from({ length: 6 }, () => context.newPage()));
  // The browser closes the ones that are open by then. Now and then one crashes before it has
  // an address, and nobody could tell what it was going to show.
  const gone = new Set();
  for (const page of pages) for (const end of ["close", "crash"]) page.on(end, () => gone.add(page));
  const last = await context.newPage();
  await last.goto(`${address}/offscreen.html`);
  void last.evaluate(() => chrome.runtime.reload()).catch(() => undefined);
  for (const page of pages) {
    void page.goto(`${address}/app.html`).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 15));
  }
  // The browser itself says which of the others have their extension.
  await until("every page waking up", async () => {
    const page = await context.newPage();
    try {
      await page.goto(`${address}/offscreen.html`);
      const { there, asleep } = await page.evaluate(async () => {
        const url = chrome.runtime.getURL("app.html");
        const awake = (await chrome.runtime.getContexts({ contextTypes: ["TAB"] })).filter((one) => one.documentUrl?.startsWith(url)).map((one) => one.tabId);
        const tabs = await chrome.tabs.query({ url: `${url}*` });
        return { there: tabs.length, asleep: tabs.filter((tab) => !awake.includes(tab.id)).length };
      });
      return !asleep && there >= pages.length - gone.size;
    } finally {
      await page.close();
    }
  });
});

await context?.close().catch(() => {});
rmSync(work, { recursive: true, force: true, maxRetries: 5 });
// What another build left there says nothing about this one.
for (const error of new Set(errors)) (process.env.OLD || failed++, console.log(`${process.env.OLD ? "NOTE" : "FAIL"}  ${error}`));
process.exit(failed ? 1 : 0);

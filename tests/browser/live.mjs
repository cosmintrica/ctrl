// Checks detection and filling on real login pages. It types an invented login
// and never submits it. Sites change, so run this by hand now and then:
//   node scripts/build.mjs --e2e && node tests/browser/live.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NOT_AUTOMATED, press, QUIET, SIGHT } from "./hand.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const PAGES = process.argv.slice(2).length ? process.argv.slice(2) : [
  "https://github.com/login",
  "https://gitlab.com/users/sign_in",
  "https://accounts.google.com/signin",
  "https://www.facebook.com/login",
  "https://www.linkedin.com/login",
  "https://discord.com/login",
  "https://www.reddit.com/login/",
  "https://dash.cloudflare.com/login",
  "https://auth.emag.ro/user/login",
  "https://www.olx.ro/cont/",
  "https://store.steampowered.com/login/",
  "https://www.netflix.com/ro/login",
  "https://www.dropbox.com/login",
  "https://www.paypal.com/signin",
  "https://id.atlassian.com/login",
  "https://www.twitch.tv/login",
  "https://login.yahoo.com/",
  "https://vercel.com/login",
  "https://app.netlify.com/login",
  "https://auth.docker.io/login",
  "https://www.npmjs.com/login",
];
const NAME = "nobody.ctrl.test@example.com";
const extension = resolve(import.meta.dirname, "../../dist/e2e/extension");
const profile = mkdtempSync(join(tmpdir(), "ctrl-live-"));
const context = await chromium.launchPersistentContext(profile, { channel: process.env.BROWSER_CHANNEL ?? "msedge", headless: !process.env.HEADED, viewport: { width: 1280, height: 860 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, NOT_AUTOMATED, QUIET] });
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const app = await context.newPage();
await app.goto(`chrome-extension://${new URL(worker.url()).host}/app.html`);
const engine = (method, ...args) => app.evaluate(async ([method, args]) => (await chrome.runtime.sendMessage({ to: "engine", method, args })).value, [method, args]);
await engine("setSettings", { lockAfter: 0, askIssuers: false });
await engine("create", "tavilo-renuka-sobemi-47");

let last = Promise.resolve();
const take = () => {
  let release;
  const before = last;
  last = new Promise((next) => (release = next));
  return before.then(() => release);
};

async function check(address) {
  let release = await take(); // a new tab comes to the front, also before one that is being checked
  const page = await context.newPage();
  release();
  try {
    await page.goto(address, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.waitForTimeout(4000);
    const at = page.url();
    await engine("save", { kind: "login", title: new URL(at).host, url: at, username: NAME, secret: "Not-A-" + "Real-Login-1", tags: [] });
    const field = page.locator("input:not([type=hidden]):not([type=checkbox]):not([type=search])").filter({ visible: true });
    const count = await field.count();
    if (!count) return [address, "no field on the page", at];
    // A tab in the background is not painted, so the list would rightly ignore keys.
    release = await take();
    await page.bringToFront();
    const panel = page.locator(".panel .row", { hasText: NAME });
    for (let i = 0; i < Math.min(count, 4); i++) {
      await field.nth(i).click({ timeout: 1500 }).catch(async () => { // under a cookie notice, so with the keys
        await field.nth(i).focus();
        await press(page, "Shift+Tab");
        await press(page, "Tab");
      });
      if (await panel.first().waitFor({ timeout: 2500 }).then(() => true, () => false)) {
        await page.waitForTimeout(SIGHT);
        await press(page, "ArrowDown");
        await press(page, "Enter");
        await page.waitForTimeout(900);
        const values = await page.evaluate(() => {
          const all = (root) => [...root.querySelectorAll("input"), ...[...root.querySelectorAll("*")].flatMap((e) => (e.shadowRoot ? all(e.shadowRoot) : []))];
          return all(document).filter((e) => e.getClientRects().length && e.value).map((e) => `${e.type}=${e.type === "password" ? "filled" : e.value}`);
        });
        return [address, values.some((v) => v.includes(NAME)) ? "filled" : "list only", values.join(", ")];
      }
    }
    return [address, "NO LIST", at];
  } catch (error) {
    return [address, "error", error.message.split("\n")[0]];
  } finally {
    release?.();
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `live-${new URL(address).host}.png`) }).catch(() => {});
    await page.close();
  }
}
const queue = [...PAGES];
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let next; (next = queue.shift()); ) console.log((await check(next)).map((x, i) => (i === 0 ? x.padEnd(42) : i === 1 ? x.padEnd(20) : x.slice(0, 110))).join(" "));
}));
await context.close();
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

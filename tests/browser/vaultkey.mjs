// Another key for the whole vault: made on the computer while a phone stays behind. Then the phone
// comes back, once open and once locked, and nothing that only it had is lost.
//   node scripts/build.mjs --e2e && node tests/browser/vaultkey.mjs
// PLAYWRIGHT_MODULE, BROWSER_CHANNEL, HEADED, SHOTS and ONLY work as in run.mjs.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { errors, QUIET, watchErrors } from "./hand.mjs";
import { measure } from "./measure.mjs";
import { listen, startGitHub } from "./sites.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const built = resolve(import.meta.dirname, "../../dist/e2e");
const extension = join(built, "extension");
const work = mkdtempSync(join(tmpdir(), "ctrl-vaultkey-"));
const channel = process.env.BROWSER_CHANNEL ?? "msedge";
const chrome = channel === "chrome";
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const MASTER = "tavilo-renuka-sobemi-47";
const [OLDER, ...TOKENS] = ["zero", "one", "two", "three", "four", "five"].map((name) => `github_pat_${name.repeat(12)}`);
const problems = [];

const github = await startGitHub(TOKENS[0], 0); // a port of its own, because other tests run beside this one
const web = createServer((q, r) => {
  const types = { js: "text/javascript", css: "text/css", html: "text/html", woff2: "font/woff2", png: "image/png", webmanifest: "application/manifest+json" };
  const file = join(built, "web", new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
  existsSync(file) ? r.writeHead(200, { "content-type": types[file.split(".").pop()] ?? "" }).end(readFileSync(file)) : r.writeHead(404).end();
});
await listen(web, 0);
const args = [QUIET, `--host-resolver-rules=MAP 127.0.0.1:15298 127.0.0.1:${github.server.address().port}, MAP 127.0.0.1 127.0.0.1, MAP * ~NOTFOUND`];

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  channel,
  headless: !process.env.HEADED,
  viewport: { width: 1280, height: 940 },
  colorScheme: "dark",
  ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
  args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]), ...args],
});
// Neither the clipboard nor the printer of whoever runs this is touched, and no window of
// Windows opens to share a file.
const harmless = () => {
  if (navigator.clipboard) navigator.clipboard.writeText = async (text) => { globalThis.copied = text; };
  navigator.share = async ({ files: [file] }) => { globalThis.shared = await file.text(); };
  globalThis.print = () => undefined;
};
await context.addInitScript(harmless);
if (chrome) await (await context.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: extension });
await watchErrors(context);
const pocket = await chromium.launch({ channel, args });
const mobile = await pocket.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: "dark" });
await mobile.addInitScript(harmless);
for (const one of [context, mobile]) one.setDefaultTimeout(8000);

const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 80))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
  }
};
const watch = (page) => {
  page.on("pageerror", (e) => problems.push(`${page.url()}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && problems.push(`${page.url()}: ${m.text()}`));
};
const app = await until(() => context.pages().find((p) => p.url().includes("app.html")), "the page after the install");
const phone = await mobile.newPage();
[app, phone].forEach(watch);
await app.evaluate(harmless);
const engine = (method, ...args) => app.evaluate(async ([method, args]) => {
  const reply = await chrome.runtime.sendMessage({ to: "engine", method, args });
  if (!reply?.ok) throw new Error(reply?.error ?? "no answer");
  return reply.value;
}, [method, args]);
const titles = async () => (await engine("snapshot")).items.map(({ title }) => title);

const only = process.env.ONLY;
let stopped = false;
let passed = 0;
async function test(name, run) {
  if (stopped || (only && !name.includes(only) && !name.startsWith("*"))) return;
  try {
    await run();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (error) {
    problems.push(`${name}: ${error.message.split("\n")[0]}`);
    stopped = true; // each one goes on from the one before it
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 6).join("\n      ")}`);
    if (shots) for (const [who, page] of [["app", app], ["phone", phone]]) await page.screenshot({ path: join(shots, `fail-vaultkey-${who}.png`) }).catch(() => {});
  }
}
const shot = async (page, name) => shots && (await page.waitForTimeout(350), await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }));

// Whether a thumb and an eye get along with the screen, on every kind of phone.
async function holds(page, what) {
  const was = page.viewportSize();
  const wrong = [];
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[320, 568], [393, 852], [852, 393], [1280, 940]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(60);
    wrong.push(...(await page.evaluate(measure)).filter((said) => width < 860 || !/iPhone|is only|end of the page/.test(said)).map((said) => `${what} at ${width}x${height}: ${said}`));
  }
  await page.emulateMedia({ reducedMotion: null });
  await page.setViewportSize(was);
  assert.deepEqual(wrong, []);
}

const button = (name, within) => within.getByRole("button", { name, exact: true });
const settings = (page, part) => page.evaluate((part) => { location.hash = `#/settings/${part}`; }, part);
const openWindow = async (page, name, press) => {
  await button(press, page).click();
  const dialog = page.getByRole("dialog", { name, exact: true });
  await dialog.waitFor();
  return dialog;
};
const password = (within) => within.getByLabel("Master password", { exact: true });

await test("a phone and a computer share a vault", async () => {
  await engine("setSettings", { lockAfter: 0 }); // nobody touches the keyboard here
  await engine("create", MASTER);
  await engine("save", { kind: "login", title: "Shop", url: "https://shop.example", username: "ana", secret: "Kept-On-A-1!", tags: [] });
  github.state.older.token = OLDER;
  await engine("connectSync", "me/older-vault", OLDER);
  await engine("connectSync", "me/ctrl-vault", TOKENS[0]);
  await phone.goto(`http://127.0.0.1:${web.address().port}/#join=${await engine("setupCode", MASTER)}`);
  await password(phone).fill(MASTER);
  await button("Bring my vault here", phone).click();
  await phone.locator(".tabs").waitFor();
  // The phone saves something while GitHub is away.
  github.state.down = true;
  await phone.evaluate(() => { location.hash = "#/note/new"; });
  await phone.getByLabel("Name").fill("Only on the phone");
  await button("Save", phone).click();
  await phone.getByRole("heading", { name: "Only on the phone" }).waitFor();
  await until(async () => (await phone.locator(".tabs").count()) === 1, "the phone goes on");
});

await test("the vault gets a new key, once no old token works any more", async () => {
  const before = (await engine("snapshot")).spares;
  await settings(app, "security");
  await app.getByText("New key for the vault", { exact: true }).waitFor();
  const dialog = await openWindow(app, "New key for the vault", "Make a new key");
  await dialog.getByText("then ctrl-vault. Paste it here.").waitFor();
  await holds(app, "the window for a new key");
  await shot(app, "60-new-key");
  await dialog.getByLabel("New token").fill(TOKENS[1]);
  await password(dialog).fill(MASTER);
  [github.state.down, github.state.also] = [false, TOKENS[1]];
  await button("Make a new key", dialog).click();
  await dialog.getByRole("alert").getByText("An old token still works, so nothing has changed.").waitFor();
  assert.deepEqual((await engine("snapshot")).spares, before);
  await holds(app, "what stopped it");
  await shot(app, "61-old-token");
  // Now the person deletes the old one, but not the one of the repository of before.
  [github.state.token, github.state.also] = [TOKENS[1]];
  const asks = app.getByRole("dialog", { name: "Is that repository yours?" });
  for (const answer of ["It is mine", "It is not mine"]) {
    await button("Make a new key", dialog).click();
    await asks.getByText("An old token still works for me/older-vault").waitFor();
    if (answer === "It is mine") {
      await holds(app, "the question whose it is");
      await shot(app, "61-whose-is-it");
      assert.deepEqual((await engine("snapshot")).spares, before);
    }
    await button(answer, asks).click();
  }
  await app.getByRole("heading", { name: "Your vault has a new key" }).waitFor();
  await holds(app, "the keys after it");
  await shot(app, "62-after-it");
  assert.ok(await button("Continue", app).isDisabled());
  const paper = app.getByRole("region", { name: "Paper" });
  await button("Show the code", paper).click();
  assert.match(await paper.locator(".code-block").innerText(), /^[\w\s-]{32,}$/);
  await paper.getByLabel("I have it on paper").check();
  const [file] = await Promise.all([app.waitForEvent("download"), button("Save a backup", app).click()]);
  const header = JSON.parse(JSON.parse(readFileSync(await file.path(), "utf8")).header);
  assert.deepEqual([header.recovery.iv === (await engine("snapshot")).spares.mark, header.keyAt > 0], [true, true]);
  await button("Save it again", app).waitFor();
  await button("Continue", app).click();
  await app.locator("#sync").getByText("Up to date").waitFor();
  assert.equal((await engine("snapshot")).spares.paper, true);
  assert.deepEqual((await titles()).sort(), ["CTRL sync token", "Shop"]);
  await holds(app, "the sync after it");
});

await test("the phone says why it stopped, and comes back with what only it has", async () => {
  await settings(phone, "sync");
  await button("Sync now", phone).click();
  await phone.locator("#sync").getByText("or this vault got a new key on another device").waitFor();
  await holds(phone, "why the phone stopped");
  await shot(phone, "63-phone-stopped");
  const dialog = await openWindow(phone, "Connect this device again", "Connect this device again");
  await dialog.getByLabel("Setup code").fill(await engine("setupCode", MASTER));
  await password(dialog).fill(MASTER);
  await holds(phone, "the window to come back");
  await shot(phone, "64-phone-comes-back");
  await button("Connect", dialog).click();
  await phone.getByRole("status").getByText("This device is connected again. 1 entry that you changed only here came along.").waitFor();
  await dialog.waitFor({ state: "detached" });
  await phone.locator("#sync").getByText("Up to date").waitFor();
  await engine("syncNow", true);
  assert.ok((await titles()).includes("Only on the phone"));
});

await test("a locked phone comes back with a code that it scans", async () => {
  github.state.token = TOKENS[2];
  const kit = await engine("renew", MASTER, TOKENS[2]);
  assert.ok(kit.recoveryCode);
  const code = await engine("setupCode", MASTER);
  await phone.goto("about:blank");
  await phone.goto(`http://127.0.0.1:${web.address().port}/#join=${code}`);
  await phone.getByRole("heading", { name: "Connect this device again" }).waitFor();
  await holds(phone, "the start screen to come back");
  await password(phone).fill(MASTER);
  await button("Bring my vault here", phone).click();
  await phone.getByRole("status").getByText("This device is connected again.").waitFor();
  await settings(phone, "sync");
  await phone.locator("#sync").getByText("Up to date").waitFor();
});

await test("the computer asks whether it was you when the phone made a key", async () => {
  github.state.token = TOKENS[3];
  await settings(phone, "security");
  const made = await openWindow(phone, "New key for the vault", "Make a new key");
  await made.getByLabel("New token").fill(TOKENS[3]);
  await password(made).fill(MASTER);
  await button("Make a new key", made).click();
  await phone.getByRole("heading", { name: "Your vault has a new key" }).waitFor();
  await holds(phone, "the keys after it, on a phone");
  await shot(phone, "65-phone-after-it");
  await button("Save or print", phone).click();
  await phone.getByLabel("I have it on paper").check();
  await button("Continue", phone).click();
  await phone.locator("#sync").getByText("Up to date").waitFor();

  github.state.token = TOKENS[4];
  await settings(app, "security");
  const dialog = await openWindow(app, "New key for the vault", "Make a new key");
  await dialog.getByLabel("New token").fill(TOKENS[4]);
  await password(dialog).fill(MASTER);
  await button("Make a new key", dialog).click();
  const asks = app.getByRole("dialog", { name: "Was that you?" });
  await asks.getByText("has a key that this device never had").waitFor();
  await holds(app, "the question who it was");
  await shot(app, "66-was-that-you");
  await button("It was me", asks).click();
  const back = app.getByRole("dialog", { name: "Connect this device again" });
  github.state.token = TOKENS[3]; // the phone goes on with its own
  await button("Show setup code", phone).click();
  await password(phone.getByRole("dialog")).fill(MASTER);
  await button("Show it", phone).click();
  await back.getByLabel("Setup code").fill(await phone.locator("code.long").innerText());
  await password(back).fill(MASTER);
  await button("Connect", back).click();
  await app.getByRole("status").getByText("This device is connected again.").waitFor();
  await back.waitFor({ state: "detached" });
  await engine("syncNow", true);
  assert.deepEqual((await titles()).sort(), ["CTRL sync token", "Only on the phone", "Shop"]);
});

await test("the computer asks once when there are more old tokens than anybody has", async () => {
  // Whoever has an old copy can write them into the shared file, and names of repositories too.
  for (let n = 1; n <= 55; n++) await engine("save", { kind: "key", title: "CTRL sync token", secret: `github_pat_invented_${n}`, tags: [] });
  for (const name of ["vault-a", "vault-b", "vault-c", "vault-d", "vault-e", "vault-f", "ctrl-vault"]) await engine("connectSync", `me/${name}`, TOKENS[3]);
  github.state.token = TOKENS[4];
  await settings(app, "security");
  const dialog = await openWindow(app, "New key for the vault", "Make a new key");
  await dialog.getByLabel("New token").fill(TOKENS[4]);
  await password(dialog).fill(MASTER);
  await button("Make a new key", dialog).click();
  const asks = app.getByRole("dialog", { name: "Did you delete every old token?" });
  await asks.getByText(/^This vault lists \d\d old tokens and [67] repositories where it was synced before\./).waitFor();
  assert.equal(await asks.getByRole("link", { name: "Open your tokens" }).getAttribute("href"), "https://github.com/settings/personal-access-tokens");
  await holds(app, "the question whether they are deleted");
  await shot(app, "67-all-deleted");
  await button("Not yet", asks).click();
  await button("Make a new key", dialog).click();
  await button("All are deleted", asks).click();
  await app.getByRole("heading", { name: "Your vault has a new key" }).waitFor();
});

await context.close();
await pocket.close();
for (const server of [web, github.server]) (server.close(), server.closeAllConnections());
problems.push(...errors);
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`\n${passed} passed`);
if (problems.length) {
  console.log(`\nProblems:\n${problems.join("\n")}`);
  process.exit(1);
}

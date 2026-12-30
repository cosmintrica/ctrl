// Drives the real extension in Microsoft Edge with temporary profiles.
//   node scripts/build.mjs --e2e && node tests/browser/run.mjs
// The three groups of this file, guard, others, managers, agents, bridge, uses, commands, keep,
// projects, spares, vaultkey, names and update.mjs run side by side, each part with its own
// browser and vault. Names after the command run only those, as in: run.mjs guard app. ONLY=text
// runs the tests whose name contains it.
// Playwright is not a dependency: set PLAYWRIGHT_MODULE to the file URL of an
// installed copy's index.mjs. SHOTS=folder keeps screenshots.
// BROWSER_CHANNEL=chrome uses Google Chrome, which ignores --load-extension and
// takes the extension through its debugging protocol instead.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants, setPriority, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { click, errors, NOT_AUTOMATED, press, QUIET, SIGHT, watchErrors, write } from "./hand.mjs";
import { measure } from "./measure.mjs";
import { AWS_KEY, breach, GITHUB_KEY, listen, NEW_GITHUB_KEY, PORT, pwned, site, startGitHub, startSites, SYNC_KEYS, VERCEL_KEY } from "./sites.mjs";

const group = process.env.GROUP;
if (!group) {
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL); // whoever works at this computer comes first
  // The longest first, and never more at a time than the computer can follow.
  const jobs = ["app", "projects 1/2", "projects 2/2", ...Array.from({ length: 14 }, (_, i) => `guard ${i + 1}/14`), "agents 1/4", "agents 2/4", "agents 3/4", "agents 4/4", "uses 1/3", "uses 2/3", "uses 3/3", "bridge 1/2", "bridge 2/2", "commands 1/2", "commands 2/2", "keep 1/2", "keep 2/2", "others 1/4", "others 2/4", "others 3/4", "others 4/4", "managers 1/4", "managers 2/4", "managers 3/4", "managers 4/4", "spares", "vaultkey", "names", "signals", "pages", "update"]
    .filter((job) => process.argv.length < 3 || process.argv.includes(job.split(" ")[0]));
  const codes = [];
  const started = Date.now();
  const next = () => {
    const job = jobs.shift();
    if (!job) return undefined;
    const [name, part] = job.split(" ");
    const file = ["guard", "others", "managers", "agents", "bridge", "uses", "commands", "keep", "projects", "spares", "vaultkey", "names", "update"].includes(name) ? join(import.meta.dirname, `${name}.mjs`) : import.meta.filename;
    return new Promise((done) => {
      // A page that crashed never answers again, and nobody should wait for it.
      const child = spawn(process.execPath, [file], { timeout: 300_000, env: { ...process.env, GROUP: name, ...(part && { PART: part }) } });
      let text = "";
      child.stdout.on("data", (d) => (text += d));
      child.stderr.on("data", (d) => (text += d));
      child.on("close", (code) => {
        console.log(`${job}, ${code === null ? "stopped" : "after"} ${Math.round((Date.now() - started) / 1000)} s\n${text}`);
        codes.push(code ?? 1);
        done(next());
      });
    });
  };
  await Promise.all(Array.from({ length: 6 }, next));
  process.exit(codes.some(Boolean) ? 1 : 0);
}

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const root = resolve(import.meta.dirname, "../..");
const extension = join(root, "dist/e2e/extension");
const work = mkdtempSync(join(tmpdir(), "ctrl-e2e-"));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const MASTER = "tavilo-renuka-sobemi-47";
const TOKEN = "github_pat_e2e";

const server = await startSites(work);
const github = group === "app" ? await startGitHub(TOKEN) : undefined;
const problems = [];
const contexts = [];
let passed = 0;

// What CTRL copies stays in the page. The clipboard of whoever runs this is theirs.
const keepCopies = () => { if (navigator.clipboard) navigator.clipboard.writeText = async (text) => { globalThis.copied = text; }; };
async function launch(name) {
  const chrome = process.env.BROWSER_CHANNEL === "chrome";
  const context = await chromium.launchPersistentContext(join(work, name), {
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: !process.env.HEADED,
    viewport: { width: 1320, height: 860 },
    colorScheme: "dark",
    ignoreHTTPSErrors: true,
    ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
    args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]), `--host-resolver-rules=MAP * 127.0.0.1:${PORT}, EXCLUDE 127.0.0.1`, "--ignore-certificate-errors", NOT_AUTOMATED, QUIET],
  });
  contexts.push(context);
  context.setDefaultTimeout(5000);
  await context.addInitScript(keepCopies);
  if (chrome) await (await context.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: extension });
  await watchErrors(context);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;
  const watch = (page) => {
    page.on("pageerror", (e) => problems.push(`${page.url()}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/404|favicon/i.test(m.text()) && problems.push(`${page.url()}: ${m.text()}`));
  };
  context.on("page", watch);
  context.pages().forEach(watch);
  return { context, worker, id, url: (page) => `chrome-extension://${id}/${page}` };
}

// Tests marked with * are needed by the ones after them, so their failure ends the run.
// The first argument is the group a test belongs to, or null for all of them.
const only = process.env.ONLY;
let stopped = false;
async function test(where, name, run) {
  if (stopped || (where && where !== group) || (only && !name.includes(only) && !name.startsWith("*"))) return;
  try {
    await run();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (error) {
    problems.push(`${name}: ${error.message.split("\n")[0]}`);
    stopped = name.startsWith("*");
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 6).join("\n      ")}`);
    if (shots) for (const [i, p] of (contexts.at(-1)?.pages() ?? []).entries()) await p.screenshot({ path: join(shots, `fail-${group}-${name.replace(/\W+/g, "-")}-${i}.png`) }).catch(() => {});
  }
}
const shot = async (page, name) => shots && (await page.waitForTimeout(350), await page.screenshot({ path: join(shots, `${name}.png`) }));
const until = async (check, what, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 150));
  }
};

const a = await launch("a");
const app = await until(() => a.context.pages().find((p) => p.url().includes("app.html")), "setup page opens after install");
await app.evaluate(keepCopies); // it can be there before the browser hears of that
const engine = (method, ...args) =>
  app.evaluate(async ([m, x]) => {
    const r = await chrome.runtime.sendMessage({ to: "engine", method: m, args: x });
    if (!r?.ok) throw new Error(r?.error ?? "no answer");
    return r.value;
  }, [method, args]);
const items = async () => (await engine("snapshot")).items.filter((i) => !i.deletedAt);
const find = async (match) => (await items()).find((i) => Object.entries(match).every(([k, v]) => i[k] === v));
const open = async (address) => {
  const page = await a.context.newPage();
  await page.goto(address);
  return page;
};

await test(null, "* create a vault and keep the code on paper", async () => {
  // Nobody touches the keyboard while tests run, so locking on idle would hit at random.
  await engine("setSettings", { lockAfter: 0 });
  await shot(app, "01-start");
  await app.getByRole("button", { name: "Create my vault" }).click();
  await app.getByLabel("Master password", { exact: true }).fill(MASTER);
  await app.getByLabel("Type it again").fill(MASTER);
  await shot(app, "02-create");
  await app.getByRole("button", { name: "Create vault" }).click();
  await app.getByRole("heading", { name: "Keep a second key" }).waitFor();
  await app.getByRole("button", { name: "Show the code" }).click();
  assert.match(await app.locator(".code-block code").innerText(), /[0-9A-Z]{4}/);
  await shot(app, "03-keys");
  await app.getByLabel("I have it on paper").check();
  await app.getByRole("button", { name: "Continue" }).click();
  await app.getByRole("heading", { name: "Bring your passwords" }).waitFor();
});

await test(null, "* import from two browsers without duplicates", async () => {
  const edge = join(work, "Microsoft Edge Passwords.csv");
  const icloud = join(work, "iCloud Passwords.csv");
  writeFileSync(edge, `name,url,username,password,note\ndemo-bank.ro,https://demo-bank.ro/login,martin@example.com,parola123,\nforum-demo.ro,https://forum-demo.ro/,martin,parola123,\nrouter,http://192.168.1.1/,admin,Rk7#mQ2!vX9pLz,home\n`);
  writeFileSync(icloud, `Title,URL,Username,Password,Notes,OTPAuth\nDemo Bank,https://www.demo-bank.ro/,martin@example.com,Different-Pass-81,,\nForum,https://forum-demo.ro/,martin,parola123,,otpauth://totp/Forum?secret=JBSWY3DPEHPK3PXP\n`);
  await app.locator("input[type=file]").setInputFiles([edge, icloud]);
  await app.getByRole("button", { name: /^Import \d/ }).waitFor();
  await shot(app, "04-import");
  await app.getByRole("button", { name: /^Import \d/ }).click();
  await app.getByRole("heading", { name: /added/ }).waitFor();
  assert.equal((await items()).length, 3);
  assert.ok((await find({ title: "Forum" })).hasTotp, "the iCloud file completes the Edge entry and names it");
  assert.ok((await find({ title: "Demo Bank" })).issues.includes("conflict"));
  await app.getByRole("button", { name: "Done" }).click();
});

await test("pages", "a wrong password is not saved, a working one is", async () => {
  const page = await open(site("shop-demo.ro", "/login"));
  await page.getByLabel("Email").fill("martin@example.com");
  await write(page.getByLabel("Password"), "wrong-one");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Wrong password").waitFor();
  assert.equal(await find({ username: "martin@example.com", title: "shop-demo.ro" }), undefined);
  // "Forgot password" with a typed password must not count as a success either.
  await write(page.getByLabel("Password"), "wrong-two");
  await page.getByRole("link", { name: "Forgot" }).click();
  await page.waitForTimeout(2500);
  assert.equal(await find({ title: "shop-demo.ro" }), undefined);
  await page.goto(site("shop-demo.ro", "/login"));
  await page.getByLabel("Email").fill("martin@example.com");
  await write(page.getByLabel("Password"), "Right-One-55!");
  await page.getByLabel("Password").press("Enter");
  await page.locator(".toast").getByText("Saved shop-demo.ro login").waitFor();
  await shot(page, "05-toast-saved");
  const saved = await find({ title: "shop-demo.ro" });
  assert.equal((await engine("item", saved.id)).secret, "Right-One-55!");
  await page.close();
});

await test("pages", "the list under the field fills the login", async () => {
  const page = await open(site("shop-demo.ro", "/login"));
  await page.locator(".panel").getByText("martin@example.com").waitFor();
  const under = await page.getByLabel("Email").boundingBox();
  const list = await page.locator(".panel").boundingBox();
  assert.ok(Math.abs(list.x - under.x) < 2 && list.y >= under.y + under.height && list.y < under.y + under.height + 12, "the list sits right under the field");
  await shot(page, "06-panel");
  await page.waitForTimeout(300);
  await click(page.locator(".panel .row").first());
  await until(async () => (await page.getByLabel("Password").inputValue()) === "Right-One-55!", "password filled");
  assert.equal(await page.getByLabel("Email").inputValue(), "martin@example.com");
  assert.equal(await page.locator(".panel").count(), 0);
  // Keyboard only.
  await page.reload();
  await page.locator(".panel").waitFor();
  // The page put the cursor there by itself. Somebody who goes to the field with Tab gets the keys.
  await press(page, "Tab");
  await press(page, "Shift+Tab");
  await page.locator(".panel").waitFor();
  await page.waitForTimeout(SIGHT);
  await press(page, "ArrowDown");
  await press(page, "Enter");
  await until(async () => (await page.getByLabel("Password").inputValue()) === "Right-One-55!", "filled by keyboard");
  await page.close();
});

await test("pages", "another password updates the entry after a yes, and Undo restores it", async () => {
  const page = await open(site("shop-demo.ro", "/login"));
  await page.getByLabel("Email").fill("martin@example.com");
  await write(page.getByLabel("Password"), "Newer-" + "Pass-77!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".toast").getByText("Update the login for shop-demo.ro?").waitFor();
  const { id } = await find({ title: "shop-demo.ro" });
  assert.equal((await engine("item", id)).secret, "Right-One-55!");
  await click(page.locator(".toast").getByRole("button", { name: "Update" }));
  await page.locator(".toast").getByText("Updated shop-demo.ro").waitFor();
  assert.equal((await engine("item", id)).history[0].secret, "Right-One-55!");
  await page.waitForTimeout(600);
  await click(page.locator(".toast").getByRole("button", { name: "Undo" }));
  await until(async () => (await engine("item", id)).secret === "Right-One-55!", "undo");
  await page.close();
});

await test("signals", "two-step, script-only and framed logins are noticed", async () => {
  let page = await open(site("twostep-demo.ro", "/signin"));
  await page.locator("#who").fill("noc-operator");
  await page.getByRole("button", { name: "Next" }).click();
  await write(page.locator("#pw"), "Step-Two-Pass-9");
  await page.getByRole("button", { name: "Continue" }).click();
  await until(() => find({ title: "twostep-demo.ro", username: "noc-operator" }), "two-step login saved");
  await page.close();

  page = await open(site("spa-demo.ro", "/spa"));
  await page.locator("#u").fill("martin");
  await write(page.locator("#p"), "wrong");
  await page.locator("#go").click();
  await page.getByText("Try again").waitFor();
  await page.waitForTimeout(3200);
  await write(page.locator("#p"), "Spa-Pass-2027");
  await page.locator("#go").click();
  const spa = await until(() => find({ title: "spa-demo.ro" }), "script login saved");
  assert.equal((await engine("item", spa.id)).secret, "Spa-Pass-2027");
  await page.close();

  page = await open(site("frame-demo.ro", "/frame"));
  const frame = page.frameLocator("#f");
  await frame.getByLabel("Email").fill("framed@example.com");
  await write(frame.getByLabel("Password"), "Framed-" + "Pass-3");
  await frame.getByRole("button", { name: "Sign in" }).click();
  await until(() => find({ title: "frame-demo.ro", username: "framed@example.com" }), "framed login saved", 12000);
  await page.close();
});

await test("pages", "signing up offers a strong password and keeps it", async () => {
  const page = await open(site("newshop-demo.ro", "/signup"));
  await page.getByLabel("Email").fill("new@example.com");
  await page.locator("#p1").click();
  await page.locator(".panel").getByText("Use a strong password").waitFor();
  await page.waitForTimeout(300);
  await click(page.locator(".panel .row").first());
  const made = await until(() => page.locator("#p1").inputValue(), "generated");
  assert.equal(await page.locator("#p2").inputValue(), made);
  assert.equal(made.length, 20);
  await page.getByRole("button", { name: "Create account" }).click();
  const item = await until(() => find({ title: "newshop-demo.ro" }), "new account saved");
  assert.equal((await engine("item", item.id)).secret, made);
  assert.equal(item.username, "new@example.com");
  await page.close();
});

await test("signals", "Continue with Google is remembered with the chosen account", async () => {
  const page = await open(site("notes-demo.ro", "/google"));
  await click(page.locator("#g"));
  await page.locator("#acc").click();
  await page.waitForURL("**/home");
  const item = await until(() => find({ title: "notes-demo.ro" }), "sign-in saved", 12000);
  assert.deepEqual([item.via, item.username, item.hasSecret], [["google"], "martin@example.com", false]);
  await page.close();
});

await test("signals", "a key shown by its issuer is saved with its date, a sample asks first", async () => {
  let page = await open(site("github.com", "/settings/tokens"));
  const key = await until(() => find({ issuer: "github" }), "GitHub key saved");
  assert.deepEqual([key.expires, key.expiresFrom, key.tail], ["2027-03-14", "page", GITHUB_KEY.slice(-4)]);
  await page.locator(".toast").getByText("Saved GitHub key").waitFor();
  await page.close();

  page = await open(site("vercel.com", "/account/settings/tokens"));
  await page.locator(".toast").getByText("When does it expire?").waitFor();
  await shot(page, "07-toast-key");
  await page.waitForTimeout(600);
  await click(page.locator(".toast").getByRole("button", { name: "90 days" }));
  await until(async () => (await find({ issuer: "vercel" }))?.days === 90, "expiry chosen in the notice");
  await page.locator(".toast").getByText("Expires in 3 months").waitFor();
  assert.equal((await engine("item", (await find({ issuer: "vercel" })).id)).secret, VERCEL_KEY);
  await page.close();

  page = await open(site("docs-demo.ro", "/docs"));
  await page.locator("#sample").selectText();
  await page.keyboard.press("Control+c");
  await page.locator(".toast").getByText("Save the docs-demo.ro key?").waitFor(); // who made it is not certain here
  assert.equal((await items()).filter((i) => i.issuer === "github").length, 1);
  await page.close();
});

await test("signals", "a renewed key goes where the old one was, and both can be kept", async () => {
  const id = (await find({ issuer: "github" })).id;
  await engine("patch", id, { url: site("github.com", "/settings/tokens/new"), usedBy: "The backup script", expires: "2027-01-02" });
  await app.goto(a.url(`app.html#/key/${id}`));
  await app.getByRole("button", { name: "Renew it" }).click();
  const [page] = await Promise.all([a.context.waitForEvent("page"), app.getByRole("dialog").getByRole("button", { name: "Open" }).click()]);
  await page.locator("#go").click();
  await page.locator(".toast").getByText("Renewed GitHub key").waitFor();
  await shot(page, "08-toast-renewed");
  assert.deepEqual([(await engine("item", id)).secret, (await find({ id })).expires], [NEW_GITHUB_KEY, undefined]); // the page shows no date
  // The open dialog goes on with where the key is used.
  await app.getByRole("dialog").getByText("The new key is in your vault").waitFor();
  assert.equal(await app.getByRole("dialog").locator("#placed").inputValue(), "The backup script");
  await shot(app, "09-renewed");
  await page.waitForTimeout(600);
  await click(page.locator(".toast").getByRole("button", { name: "Keep both" }));
  await until(async () => (await items()).filter((i) => i.issuer === "github").length === 2, "a second entry");
  assert.deepEqual([(await engine("item", id)).secret, (await find({ id })).expires], [GITHUB_KEY, "2027-01-02"]);
  await page.close();
  await app.getByRole("dialog").getByRole("heading", { name: "Renew GitHub key" }).waitFor(); // it was taken back
  await app.keyboard.press("Escape");
});

await test("signals", "a new key offers to replace the one that is running out", async () => {
  const [old, fresh] = [(await find({ issuer: "github", tail: GITHUB_KEY.slice(-4) })).id, (await find({ issuer: "github", tail: NEW_GITHUB_KEY.slice(-4) })).id];
  await engine("purge", fresh);
  const page = await open(site("github.com", "/settings/tokens/new"));
  await page.locator("#go").click();
  await page.locator(".toast").getByText("Saved GitHub key").waitFor();
  await page.waitForTimeout(600);
  await shot(page, "10-toast-replaces");
  await click(page.locator(".toast").getByRole("button", { name: "Replaces GitHub key" }));
  await page.locator(".toast").getByText("Renewed GitHub key").waitFor();
  const left = (await items()).filter((i) => i.issuer === "github");
  assert.deepEqual(left.map((i) => i.id), [old]);
  assert.equal((await engine("item", old)).secret, NEW_GITHUB_KEY);
  await page.close();
});

await test("signals", "with Ask me first, a renewed key is a question", async () => {
  const id = (await find({ issuer: "github" })).id;
  await engine("patch", id, { secret: GITHUB_KEY, expires: "2027-01-02" });
  await engine("setSettings", { capture: "ask" });
  try {
    await app.goto(a.url(`app.html#/key/${id}`));
    await app.getByRole("button", { name: "Renew it" }).click();
    const [page] = await Promise.all([a.context.waitForEvent("page"), app.getByRole("dialog").getByRole("button", { name: "Open" }).click()]);
    await page.locator("#go").click();
    await page.locator(".toast").getByText("Is this the new key for GitHub key?").waitFor();
    assert.equal((await engine("item", id)).secret, GITHUB_KEY, "nothing changes before the answer");
    await page.waitForTimeout(600);
    await shot(page, "12-toast-ask");
    await click(page.locator(".toast").getByRole("button", { name: "Yes, renew it" }));
    await until(async () => (await engine("item", id)).secret === NEW_GITHUB_KEY, "renewed after the answer");
    await page.close();
  } finally {
    await engine("setSettings", { capture: "auto" });
    await app.keyboard.press("Escape");
  }
});

await test("signals", "an AWS key is saved with both halves, never one alone", async () => {
  const page = await open(site("us-east-1.console.aws.amazon.com", "/iam/home#/security_credentials/access-key-wizard"));
  await page.locator("#kid").selectText();
  await page.keyboard.press("Control+c");
  await page.waitForTimeout(1200);
  assert.equal(await find({ issuer: "aws" }), undefined);
  await page.locator("#show").click();
  const key = await until(() => find({ issuer: "aws" }), "AWS key saved");
  assert.deepEqual([key.title, key.username, (await engine("item", key.id)).secret], ["AWS key", AWS_KEY.id, AWS_KEY.secret]);
  await page.close();
});

await test("pages", "a generated password without an account waits on Today", async () => {
  const page = await open(site("club-demo.ro", "/signup"));
  await page.locator("#p1").click();
  await page.locator(".panel").getByText("Use a strong password").waitFor();
  await page.waitForTimeout(300);
  await click(page.locator(".panel .row").first());
  const secret = await until(() => page.locator("#p1").inputValue(), "a password in the field");
  await page.close(); // nothing was sent
  await app.goto(a.url("app.html#/today"));
  const card = app.locator(".card", { hasText: "New passwords without an account" });
  await card.getByText("club-demo.ro").waitFor();
  await shot(app, "11-unsaved");
  await card.getByRole("button", { name: "Keep the password for club-demo.ro" }).click();
  const kept = await until(() => find({ title: "club-demo.ro" }), "an entry for it");
  assert.equal((await engine("item", kept.id)).secret, secret);
  assert.equal((await engine("snapshot")).made.length, 0);
  await engine("purge", kept.id);
});

await test("pages", "a two-factor code fills its field", async () => {
  const page = await open(site("forum-demo.ro", "/2fa"));
  await page.locator("#code").click();
  await page.locator(".panel").getByText("Fill two-factor code").waitFor();
  await page.waitForTimeout(300);
  await click(page.locator(".panel .row").first());
  await until(async () => /^\d{6}$/.test(await page.locator("#code").inputValue()), "code filled");
  await page.close();
});

await test("pages", "known sites have their logo, small ones the icon the browser has", async () => {
  const added = [];
  for (const [title, url] of [["Shopping", "https://www.emag.ro/user"], ["Club", site("club-demo.ro")], ["PayPal", "https://paypal.com.shop-demo.ro/"], ["OpenAI key", undefined]])
    added.push(await engine("save", { kind: url ? "login" : "key", title, url, username: "ana", secret: url ? "Kx7#mQ2!vX9pLz" : "sk-proj-" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9dE1fG", tags: [] }));
  await app.goto(a.url("app.html#/all"));
  const picture = (title) => app.locator(".row", { has: app.getByText(title, { exact: true }) }).locator(".logo").evaluate((el) => ({ url: getComputedStyle(el).backgroundImage, letter: el.textContent }));
  for (const known of ["Shopping", "OpenAI key"]) await until(async () => /logos[^/]*\.avif/.test((await picture(known)).url), `the logo of ${known}`);
  assert.deepEqual((await picture("PayPal")).letter, "P"); // a look-alike address
  assert.equal((await picture("Club")).letter, "C");
  const page = await open(site("club-demo.ro", "/home"));
  await until(async () => /^url\("data:image\/webp/.test((await picture("Club")).url), "the icon from the browser", 9000);
  await page.close();
  const { icons } = await engine("snapshot");
  assert.deepEqual(Object.keys(icons), ["club-demo.ro"]);
  assert.ok(icons["club-demo.ro"].length < 2500, "a small picture");
  assert.ok(await app.evaluate(async (css) => { const i = new Image(); i.src = css.slice(5, -2); await i.decode(); return i.naturalWidth > 2000; }, (await picture("Shopping")).url), "the logo picture opens");
  await shot(app, "logos");
  for (const item of added) await engine("purge", item.id ?? item);
});

await test("pages", "another site gets nothing, and an invisible list cannot be clicked", async () => {
  let page = await open(site("shop-demo.ro.evil-demo.com", "/login"));
  await page.getByLabel("Email").click();
  await page.waitForTimeout(700);
  assert.equal(await page.locator(".panel").count(), 0);
  await page.close();
  for (const hash of ["", "#cover"]) {
    page = await open(site("shop-demo.ro", `/trap${hash}`));
    await page.locator(".panel").waitFor();
    await page.waitForTimeout(700);
    if (!hash) {
      const look = await page.locator(".panel").evaluate((el) => { const s = getComputedStyle(el.getRootNode().host); return [s.opacity, s.filter, s.clipPath]; });
      assert.deepEqual(look, ["1", "none", "none"], "a page cannot restyle the list");
    } else {
      await page.waitForTimeout(SIGHT); // long enough for a list that is in sight
      const box = await page.locator(".panel .row").first().boundingBox();
      await page.mouse.click(box.x + 20, box.y + 10);
      await page.waitForTimeout(400);
      assert.equal(await page.locator("input[type=password]").inputValue(), "", "a covered list ignores clicks");
      await page.locator("input[type=email]").focus();
      await press(page, "ArrowDown");
      await press(page, "Enter");
      await page.waitForTimeout(400);
      assert.equal(await page.locator("input[type=password]").inputValue(), "", "and keys");
    }
    await page.close();
  }
});

await test("pages", "pages cannot reach the vault or its storage", async () => {
  const page = await open(site("shop-demo.ro", "/home"));
  assert.equal(await page.evaluate(() => typeof chrome?.runtime?.sendMessage), "undefined");
  const cdp = await a.context.newCDPSession(page);
  const worlds = [];
  cdp.on("Runtime.executionContextCreated", (e) => worlds.push(e.context));
  await cdp.send("Runtime.enable");
  const own = worlds.find((w) => w.origin === `chrome-extension://${a.id}` || w.auxData?.type === "isolated");
  assert.ok(own, "page script world found");
  const run = (expression) => cdp.send("Runtime.evaluate", { contextId: own.id, awaitPromise: true, returnByValue: true, expression });
  // Even a hijacked page script gets no vault methods, storage or other logins.
  const ask = await run(`chrome.runtime.sendMessage({to:"engine",method:"snapshot",args:[]}).then(r=>String(r),e=>"refused: "+e.message)`);
  assert.match(ask.result.value, /refused|undefined/);
  const store = await run(`chrome.storage.local.get(null).then(r=>JSON.stringify(r),e=>"refused: "+e.message)`);
  assert.match(store.result.value, /refused/);
  const other = (await find({ title: "Forum" })).id;
  const fill = await run(`chrome.runtime.sendMessage({type:"fill",id:${JSON.stringify(other)}}).then(r=>JSON.stringify(r)??"nothing")`);
  assert.ok(!/parola/.test(fill.result.value ?? "nothing"), fill.result.value);
  await page.close();
});

await test("signals", "accounts already open are suggested", async () => {
  const page = await open(site("forgotten-demo.ro", "/home"));
  await until(async () => (await engine("snapshot")).found.some((f) => f.title === "forgotten-demo.ro"), "suggestion", 12000);
  // Whoever keeps it and signs in there once more has given it its first password, and changed none.
  const id = await engine("keepFound", (await engine("snapshot")).found.find((f) => f.title === "forgotten-demo.ro").origin);
  // Later the site shows a name. CTRL proposes it, and the entry stays as it is.
  await page.evaluate(() => document.body.insertAdjacentHTML("afterbegin", '<nav><span>Signed in as ana_pop</span> <a href="/logout">Sign out</a></nav>'));
  await page.locator("h1").first().click();
  await app.goto(a.url("app.html#/today"));
  await app.locator(".row", { hasText: "forgotten-demo.ro" }).filter({ hasText: "ana_pop" }).getByRole("button", { name: "Add the name to forgotten-demo.ro" }).waitFor();
  assert.equal((await engine("item", id)).username, undefined);
  await page.goto(site("forgotten-demo.ro", "/login"));
  await page.getByLabel("Email").fill("ana@example.com");
  await write(page.getByLabel("Password"), "First-Pass-" + "Here-1!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".toast").getByText("Saved forgotten-demo.ro login").waitFor();
  const { username, secret, history } = await engine("item", id);
  assert.deepEqual([username, secret, history ?? []], ["ana@example.com", "First-Pass-Here-1!", []]);
  assert.equal((await engine("snapshot")).items.filter((item) => item.title === "forgotten-demo.ro").length, 1);
  await page.close();
});

await test("signals", "leaks are looked for at the first press, and from then on alone", async () => {
  const save = (host, secret, more = {}) => engine("save", { kind: "login", title: host, url: site(host, "/login"), username: "ana", secret, tags: [], ...more });
  const old = await save("old-demo.ro", "Old-Pass-2018!", { changedAt: Date.parse("2018-01-01T12:00:00") });
  await save("doubt-demo.ro", "Doubt-Pass-77!");
  await save("data-demo.ro", "Data-Pass-77!");
  pwned.breaches = [breach("old-demo.ro", "2019-03-01"), breach("doubt-demo.ro", "2021-05-01"), breach("data-demo.ro", "2022-01-01", ["Email addresses", "Phone numbers"])];
  pwned.leaked = ["parola123", "Later-Pass-78!"];
  assert.deepEqual(pwned.asked, [], "nobody is asked before the first press");
  await app.bringToFront();
  await app.goto(a.url("app.html#/health"));
  assert.equal(await app.getByRole("switch", { name: "Watch for leaks" }).getAttribute("aria-checked"), "false");
  await app.getByRole("button", { name: "Check for leaks" }).click();
  await app.getByText(/passwords checked, 2 found in leaks\. 1 on hacked sites/).waitFor();
  await app.locator(".card", { hasText: "On a hacked site" }).getByText("old-demo.ro").waitFor();
  assert.equal(await app.getByRole("switch", { name: "Watch for leaks" }).getAttribute("aria-checked"), "true");
  const asked = pwned.asked.splice(0);
  assert.deepEqual(asked.filter((one) => !/^api\.pwnedpasswords\.com\/range\/[0-9A-F]{5}$/.test(one)).sort(), ["haveibeenpwned.com/api/v3/breaches", "haveibeenpwned.com/api/v3/latestbreach"]);
  // Only the person knows how old this one is.
  await app.getByRole("button", { name: "My password for doubt-demo.ro is newer" }).click();
  await until(async () => !(await find({ title: "doubt-demo.ro" })).leak, "answered");
  await until(async () => !(await app.getByText("Is your password newer?").count()), "and nobody asks any more");

  // A new login is looked up at once, and nothing else.
  let page = await open(site("later-demo.ro", "/login"));
  await page.getByLabel("Email").fill("ana@example.com");
  await write(page.getByLabel("Password"), "Later-" + "Pass-78!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await until(async () => (await find({ title: "later-demo.ro" }))?.issues.includes("breached"), "the new password was checked");
  assert.deepEqual(pwned.asked.splice(0).map((one) => one.replace(/[0-9A-F]{5}$/, "")), ["api.pwnedpasswords.com/range/"]);
  // One login, one notice: the one that says it was saved also says this.
  const notice = page.locator(".toast");
  await notice.getByText("This password is on a list of leaked ones").waitFor();
  assert.deepEqual([await notice.count(), await notice.locator(".acts button").allInnerTexts()], [1, ["Change it", "Undo"]]);
  await notice.getByText("Saved later-demo.ro login").waitFor();
  assert.equal((await a.worker.evaluate(() => chrome.notifications.getAll())).leaked, undefined);
  await shot(page, "leaked-notice");
  // This site does not say where that is. CTRL leads there and says so.
  const [other] = await Promise.all([a.context.waitForEvent("page"), click(notice.getByRole("button", { name: "Change it" }))]);
  await other.locator(".toast").getByText("Find the password settings here").waitFor({ timeout: 12_000 });
  assert.equal(new URL(other.url()).pathname, "/login");
  await other.close();
  await page.close();
  // What turns up later, without a login, still comes to the desktop.
  await save("found-demo.ro", "parola123");
  await until(async () => (await a.worker.evaluate(() => chrome.notifications.getAll())).leaked, "with a notice");

  // Changing it on the site settles the matter. CTRL leads to the page for that, fills in the old
  // one and offers a new one.
  await app.bringToFront();
  await app.goto(a.url(`app.html#/all/${old}`));
  [page] = await Promise.all([a.context.waitForEvent("page"), app.getByRole("button", { name: "Change it on the site" }).click()]);
  await until(async () => (await page.locator("#old").inputValue().catch(() => "")) === "Old-Pass-2018!", "the old one is filled in", 12_000);
  assert.equal(new URL(page.url()).pathname, "/password");
  await click(page.locator(".panel .row", { hasText: "Use a strong password" })); // the list opens by itself
  await until(async () => (await page.locator("#p2").inputValue()).length > 11, "a strong one is filled in twice");
  const strong = await page.locator("#p1").inputValue();
  await click(page.getByRole("button", { name: "Save the new password" }));
  await until(async () => (await engine("item", old)).secret === strong, "the new password was noticed", 14_000);
  const { issues, leak } = await find({ id: old });
  assert.deepEqual([issues, leak], [[], undefined]);
  await page.close();
});

await test("app", "on a Mac it speaks of a Mac", async () => {
  const mac = await a.context.newPage();
  await mac.addInitScript(() => Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }));
  await mac.goto(a.url("app.html#/settings/agents"));
  await mac.getByText("works only on Windows for now").waitFor();
  assert.equal(await mac.getByRole("switch", { name: "Let AIs on this computer ask CTRL" }).count(), 0);
  assert.equal(await mac.locator("kbd").innerText(), "\u2318 K");
  await mac.close();
});

await test("app", "screens", async () => {
  await engine("save", { kind: "login", title: "shop-demo.ro", url: site("shop-demo.ro", "/login"), username: "martin@example.com", secret: "Right-One-55!", tags: [] });
  await engine("save", { kind: "key", title: "Cloudflare DNS", secret: "abcd-9f8b2c7d1e6a4f3b", expires: date(-3), tags: ["infra"] });
  await engine("save", { kind: "key", title: "OpenAI production", secret: "sk-proj-" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9d", expires: date(5), tags: ["ai"] });
  await engine("save", { kind: "service", title: "FortiGate license", url: "https://10.0.0.1", expires: date(24), tags: ["network"] });
  await engine("save", { kind: "service", title: "Wildcard certificate", url: "https://noc-demo.ro", expires: date(61), tags: ["network"] });
  await engine("save", { kind: "service", title: "Domain renewal", url: "https://registrar-demo.ro", expires: date(290), tags: [] });
  await engine("save", { kind: "login", title: "Club", url: site("club-demo.ro"), username: "martin", secret: "Kx7#mQ2!vX9pLz", tags: [] });
  const club = await open(site("club-demo.ro", "/home"));
  await until(async () => (await engine("snapshot")).icons["club-demo.ro"], "the icon of a small site is kept", 9000);
  await club.close();
  await app.bringToFront();
  await app.goto(a.url("app.html#/today"));
  await app.getByRole("heading", { level: 1, name: /expired/ }).waitFor();
  await shot(app, "10-today");
  await app.goto(a.url("app.html#/health"));
  await shot(app, "11-health");
  await app.goto(a.url(`app.html#/login/${(await find({ title: "Forum" })).id}`));
  await app.locator(".totp").waitFor();
  await shot(app, "12-detail");
  await app.goto(a.url(`app.html#/login/${(await find({ title: "Demo Bank" })).id}`));
  await app.getByRole("button", { name: "Keep this" }).last().click();
  await until(async () => !(await find({ title: "Demo Bank" })).issues.includes("conflict"), "conflict resolved");
  // A date can be taken away again, and an edit leaves alone what it did not touch.
  const key = (await find({ title: "OpenAI production" })).id;
  await app.goto(a.url(`app.html#/key/${key}`));
  await app.getByRole("button", { name: "Renew it" }).click();
  await app.getByRole("dialog").getByRole("button", { name: "Never" }).click();
  await app.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await until(async () => { const k = await engine("item", key); return k.neverExpires && !k.expires; }, "the date is gone");
  await app.getByRole("button", { name: "Edit" }).click();
  await app.getByLabel("Name").fill("OpenAI main");
  await app.getByLabel("Tags").fill("");
  await engine("patch", key, { notes: "Written on another device", expires: date(5) });
  await app.getByRole("button", { name: "Save" }).click();
  await until(async () => (await engine("item", key)).title === "OpenAI main", "renamed");
  const edited = await engine("item", key);
  assert.deepEqual([edited.tags, edited.notes, edited.expires], [[], "Written on another device", date(5)]);
  await app.goto(a.url("app.html#/key/new"));
  await app.getByLabel("Paste anything").fill("sk-ant-api03-" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7");
  assert.equal(await app.getByLabel("Name").inputValue(), "Anthropic key");
  await shot(app, "13-editor");
  await app.getByRole("button", { name: "Cancel" }).click();
  await app.keyboard.press("Control+k");
  await app.keyboard.type("network");
  await app.getByRole("heading", { name: 'Results for "network" 2' }).waitFor();
  assert.equal(await app.locator(".list-pane .row").count(), 2);
  await shot(app, "14-search");
  await app.keyboard.press("Escape");
});
function date(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const LICENSES = /^\s*CTRL [\d.]+\s[^]*\bCTRL uses the work of others/; // its own comes first
await test("app", "the settings are on tabs, and each tab says how it stands", async () => {
  await app.goto(a.url("app.html#/settings"));
  const tab = (name) => app.getByRole("tab", { name: new RegExp(`^${name}`) });
  const open = () => app.getByRole("tab", { selected: true }).locator("b").innerText();
  assert.equal(await app.getByRole("tab").count(), 8);
  assert.equal(await open(), "Security");
  // One tab takes the cursor, and the arrows go on from there, around the end too.
  await tab("Security").focus();
  for (const [key, name] of [["ArrowRight", "Browser"], ["End", "About"], ["ArrowRight", "Security"], ["ArrowLeft", "About"], ["Home", "Security"]]) {
    await app.keyboard.press(key);
    assert.equal(await open(), name);
    assert.equal(await app.evaluate(() => document.activeElement.querySelector("b").innerText), name);
  }
  // A card without a page of its own is found on the one that has it.
  await app.goto(a.url("app.html#/settings/others"));
  await app.locator("#others").waitFor();
  assert.equal(await open(), "Browser");

  // Without a second key a forgotten password is the end, so that comes before all else.
  const { paper } = (await engine("snapshot")).spares;
  assert.ok(paper);
  await tab("Security All set").waitFor();
  await tab("Alerts").click();
  await app.getByRole("switch", { name: "Notices on the desktop" }).click();
  await tab("Alerts 1 of 3 on").waitFor();
  await app.getByRole("switch", { name: "Notices on the desktop" }).click();
  await tab("Alerts 2 of 3 on").waitFor();

  // Newer browsers have taken some shortcuts for themselves, Alt+Shift+C among them. What CTRL
  // says about its own ones is what the browser gave it.
  await tab("Browser").click();
  await app.getByText("Alt+Shift+K opens CTRL, Alt+Shift+L fills in the login on the page.").waitFor();

  await tab("About").click();
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  await app.getByText(`Version ${version}`, { exact: true }).waitFor();
  await app.getByRole("button", { name: "A key: on" }).click();
  assert.equal(await open(), "Alerts");
  await app.goBack();
  assert.equal(await open(), "About");
  const [licenses] = await Promise.all([a.context.waitForEvent("page"), app.getByRole("link", { name: "Read them" }).click()]);
  assert.match(await licenses.locator("body").innerText(), LICENSES);
  await licenses.close();
});

await test("app", "an empty list says in the middle of the page what belongs there", async () => {
  await app.setViewportSize({ width: 1440, height: 900 });
  const blank = app.locator(".blank");
  // How far the mark and the words are from the middle of the page beside the rail.
  const off = () => app.evaluate(() => {
    const middle = (el) => { const { x, y, width, height } = el.getBoundingClientRect(); return [x + width / 2, y + height / 2]; };
    const [sheet, block] = [middle(document.querySelector(".sheet")), document.querySelector(".blank")];
    const parts = [...block.children].map((el) => Math.abs(middle(el)[0] - sheet[0]));
    return [Math.max(...parts), Math.abs(middle(block)[1] - sheet[1])];
  });
  for (const [view, title] of [["note", "No notes yet"], ["codes", "No codes yet"], ["trash", "The trash is empty"]]) {
    await app.goto(a.url(`app.html#/${view}`));
    await blank.getByRole("heading", { name: title }).waitFor();
    const [aside, high] = await off();
    assert.ok(aside <= 1, `${view} is ${aside} px beside the middle`);
    assert.ok(high < 60, `${view} is ${high} px above or below the middle`);
  }
  await app.goto(a.url("app.html#/note"));
  await blank.getByRole("button", { name: "Write a note" }).click();
  await app.getByLabel("Name").waitFor();
  assert.equal(await app.locator(".list-pane").count(), 0); // an empty list beside the form says nothing
  await app.getByRole("button", { name: "Cancel" }).click();
  await blank.waitFor();
  await app.getByLabel("Search").fill("nothing is called like this");
  await blank.getByRole("heading", { name: "Nothing matches" }).waitFor();
  await blank.getByRole("button", { name: "Clear the search" }).click();
  assert.deepEqual(await app.evaluate(() => [document.activeElement.getAttribute("aria-label"), document.activeElement.value]), ["Search", ""]);

  // Where there is something, the list has the page for itself. For an entry it moves aside, and
  // the pressed row stays as high up as it was.
  await app.goto(a.url("app.html#/all"));
  const row = app.locator(".list-pane .row-main", { hasText: "Wildcard certificate" });
  const at = () => row.evaluate((el) => [el.getBoundingClientRect().x, el.getBoundingClientRect().y].map(Math.round));
  const settled = async () => { let was; for (;;) { const is = (await at()).join(); if (is === was) return is.split(",").map(Number); was = is; await app.waitForTimeout(120); } };
  await row.scrollIntoViewIfNeeded(); // else the press itself would scroll there
  const [x, y] = await settled();
  await row.click();
  await app.locator(".detail h1", { hasText: "Wildcard certificate" }).waitFor();
  const [aside, same] = await settled();
  assert.ok(aside < x - 100, `the list moved from ${x} to ${aside}`);
  assert.equal(same, y);
  await app.goBack();
  assert.deepEqual(await settled(), [x, y]);
  await app.setViewportSize({ width: 1320, height: 860 });
});

await test("app", "popup shows the current site", async () => {
  const page = await open(site("shop-demo.ro", "/login"));
  await page.bringToFront();
  const popup = await a.context.newPage();
  await popup.setViewportSize({ width: 384, height: 560 });
  // Opened as a tab the popup would see itself, so it is told the site's tab.
  await popup.addInitScript((url) => {
    const real = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (q) => (q.active ? [{ url }] : real(q));
  }, page.url());
  await popup.goto(a.url("popup.html"));
  await popup.getByRole("heading", { name: "shop-demo.ro" }).waitFor();
  await popup.locator(".row").first().waitFor();
  await shot(popup, "15-popup");
  assert.ok((await popup.evaluate(() => document.body.scrollWidth)) <= 384);
  await popup.getByRole("button", { name: "Make a new password" }).click();
  await popup.getByText("CTRL remembers it for this site").waitFor();
  const { made } = await engine("snapshot");
  assert.deepEqual(made.map((m) => m.origin), [new URL(page.url()).origin]);
  await engine("dismissMade", made[0].id);
  await popup.close();
  await page.close();
});

// A list of codes as a shop makes it: 18 letters and numbers, all different.
const gift = (i) => Array.from({ length: 18 }, (_, k) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[(i * 7919 + k * k * 31 + k * i * 13 + (i >> k % 9) * 5) % 32]).join("");
const redeem = (c) => `https://apps.apple.com/redeem?ctx=offercodes&id=6470001234&code=${c}`;
const GIFTS = [...new Set(Array.from({ length: 700 }, (_, i) => gift(i + 1)))].slice(0, 500);
let pool = "";
await test("app", "* codes from a file go out one by one", async () => {
  const file = join(work, "Harbor_1-month-free.csv");
  writeFileSync(file, ["Code,URL", ...GIFTS.map((c) => `${c},${redeem(c)}`)].join("\r\n"));
  await app.goto(a.url("app.html#/import"));
  await app.locator("input[type=file]").setInputFiles(file); // the importer sees that these are no passwords
  await app.getByText("500 codes", { exact: true }).waitFor();
  assert.equal(await app.getByLabel("Name").inputValue(), "Harbor 1 month free");
  await app.getByLabel("Expires on").fill(date(90));
  await app.getByLabel("Message").fill("Hi {name}! {link}");
  await shot(app, "23-codes-new");
  await app.getByRole("button", { name: "Keep 500 codes" }).click();
  await app.getByText("500 codes kept").waitFor();
  pool = (await find({ kind: "codes" })).id;
  const stock = async () => (await find({ id: pool })).pool;
  assert.deepEqual(await stock(), { total: 500, free: 500, given: 0, used: 0, lost: 0, twice: 0, month: 0, next: 500, pace: 0, waste: 0 });
  // One code for one person, already copied with its message.
  await app.getByLabel("Who is it for?").fill("Ana Pop");
  await app.keyboard.press("Enter");
  await app.getByText("Given to Ana Pop and copied").waitFor();
  const first = await app.locator(".dispenser .ticket code").innerText();
  assert.ok(GIFTS.includes(first));
  assert.equal(await app.evaluate(() => globalThis.copied), `Hi Ana Pop! ${redeem(first)}`);
  await shot(app, "24-codes-given");
  await app.getByRole("button", { name: "Undo" }).click();
  await until(async () => (await stock()).free === 500, "the code is back");
  // One each for a list of people.
  await app.getByLabel("Who is it for?").fill("Ana Pop\ndan@example.com\nRadu");
  await app.getByRole("button", { name: "Give 3 codes" }).click();
  await app.getByRole("heading", { name: "3 codes given" }).waitFor();
  const copied = (await app.evaluate(() => globalThis.copied)).split("\n").map((l) => l.split("\t"));
  assert.deepEqual(copied.map(([who]) => who), ["Ana Pop", "dan@example.com", "Radu"]);
  assert.equal(new Set(copied.map(([, link]) => link)).size, 3);
  await app.getByRole("button", { name: "Give another" }).click();
  await app.getByLabel("Who is it for?").fill("ana pop");
  await app.getByText("Ana Pop already has one", { exact: false }).or(app.getByText("ana pop already has one")).waitFor();
  await app.getByLabel("Who is it for?").fill("");
  // Used, as somebody said, and taken back.
  await app.getByRole("button", { name: "Mark the code of Radu as used" }).click();
  await until(async () => (await stock()).used === 1, "one is used");
  await app.locator(".tracking .row-main", { hasText: "dan@example.com" }).click();
  await shot(app, "25-codes-one");
  await app.getByRole("dialog").getByRole("button", { name: "Take it back" }).click();
  await until(async () => (await stock()).free === 498, "it is free again");
  // What a website handed out, brought as a list.
  const { codes } = await engine("item", pool);
  const site100 = codes.filter((c) => !c.at).slice(0, 100).map((c) => c.code);
  await app.getByRole("button", { name: "Mark from a list" }).click();
  const dialog = app.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Given", exact: true }).click();
  await dialog.getByLabel("Bring the codes that are out").fill(site100.join("\n"));
  await dialog.getByLabel("Who has them?").fill("Our website");
  await dialog.getByText("100 codes will be marked as given.").waitFor();
  await dialog.getByRole("button", { name: "Mark 100 codes" }).click();
  await until(async () => (await stock()).free === 398, "the website has its hundred");
  // Somebody writes that their code does not work.
  await app.getByLabel("Search", { exact: true }).fill(redeem(site100[7]));
  await app.locator(".list-pane .row", { hasText: "Our website" }).waitFor();
  await shot(app, "26-codes-search");
  await app.locator(".list-pane .row-main", { hasText: "Our website" }).click();
  await app.getByRole("dialog").locator(".ticket code", { hasText: site100[7] }).waitFor();
  await app.keyboard.press("Escape");
  await app.getByRole("dialog").waitFor({ state: "hidden" });
  // A file of the same codes adds nothing.
  await app.goto(a.url(`app.html#/codes/${pool}`));
  await app.getByRole("button", { name: "Add codes" }).click();
  await app.getByRole("dialog").locator("input[type=file]").setInputFiles(file);
  await app.getByRole("dialog").getByRole("button", { name: "Add 500 codes" }).click();
  await app.getByRole("dialog").getByRole("alert").getByText("in CTRL already").waitFor();
  await app.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
});

await test("app", "a table says who has what, and a wrong date is put right", async () => {
  const two = [...GIFTS].reverse().slice(0, 8).map((c) => `Z${c.slice(1)}`);
  const day = date(-1);
  const { id } = await engine("addCodes", { kind: "codes", title: "Coffee vouchers", tags: [] }, two.map((code, i) => ({ code, expires: day, ...(i === 7 && { to: "Ana Pop", at: Date.now() - 864e5 }) })));
  const stock = async () => { const { free, given, used, lost } = (await find({ id })).pool; return [free, given, used, lost]; };
  await app.goto(a.url(`app.html#/codes/${id}`));
  await app.getByRole("heading", { name: "No code is left" }).waitFor();
  assert.deepEqual(await stock(), [0, 1, 0, 7]);
  await shot(app, "29-codes-over");
  // The offer goes on: one new date for all of them, also for the one that is out.
  await app.getByRole("button", { name: "Edit", exact: true }).click();
  assert.equal(await app.getByLabel("Expires on").inputValue(), day);
  await app.getByLabel("Expires on").fill(date(60));
  await app.getByRole("button", { name: "Save", exact: true }).click();
  await app.getByLabel("Who is it for?").waitFor();
  assert.deepEqual(await stock(), [7, 1, 0, 0]);
  assert.deepEqual([...new Set((await engine("item", id)).codes.map((c) => c.expires))], [date(60)]);
  // A table with a column for it: its "no" is a no.
  const table = ["Code,Used,Given to", `${two[0]},yes,Dan`, `${two[1]},no,Maria`, `${two[2]},no,`, `${two[7]},yes,`].join("\n");
  await app.getByRole("button", { name: "Mark from a list" }).click();
  const dialog = app.getByRole("dialog");
  await dialog.getByLabel("Bring the used codes").fill(table);
  await dialog.getByText("2 codes will be marked as used. The list says that 2 are not used.").waitFor();
  await shot(app, "30-codes-table");
  await dialog.getByRole("button", { name: "Mark 2 codes" }).click();
  await until(async () => (await stock()).join() === "6,0,2,0", "two are used");
  await app.getByRole("button", { name: "Mark from a list" }).click();
  await dialog.getByRole("radio", { name: "Given", exact: true }).click();
  await dialog.getByLabel("Bring the codes that are out").fill(table);
  await dialog.getByText("1 code will be marked as given, 2 are already. The list says that 1 is not given.").waitFor();
  await dialog.getByRole("button", { name: "Mark 1 code" }).click();
  await until(async () => (await stock()).join() === "5,1,2,0", "one more is out");
  const names = Object.fromEntries((await engine("item", id)).codes.flatMap((c) => (c.at ? [[c.code, c.to]] : [])));
  assert.deepEqual(names, { [two[0]]: "Dan", [two[1]]: "Maria", [two[7]]: "Ana Pop" });
  await engine("trash", id);
  await engine("purge", id);
});

await test("app", "the popup gives a code", async () => {
  const popup = await a.context.newPage();
  await popup.setViewportSize({ width: 384, height: 560 });
  await popup.goto(a.url("popup.html"));
  await popup.getByRole("button", { name: /^Harbor 1 month free/ }).click();
  await popup.getByLabel("Who is it for?").fill("Mihai");
  await popup.keyboard.press("Enter");
  await popup.getByText("Given to Mihai and copied").waitFor();
  const [mine] = (await engine("item", pool)).codes.filter((c) => c.to === "Mihai");
  assert.equal(await popup.locator(".ticket code").innerText(), mine.code);
  assert.equal(await popup.evaluate(() => globalThis.copied), `Hi Mihai! ${redeem(mine.code)}`);
  await shot(popup, "27-popup-code");
  assert.ok((await popup.evaluate(() => document.body.scrollWidth)) <= 384);
  await popup.getByRole("button", { name: "Back", exact: true }).click();
  await popup.getByLabel("Search").fill(mine.code);
  await popup.locator(".row", { hasText: "Mihai" }).waitFor();
  await popup.close();
});

await test("app", "is black or silver, with the light that somebody chose", async () => {
  await app.goto(a.url("app.html#/settings/look"));
  // And in which colour a switch that is on would shine.
  const root = () => app.evaluate(() => {
    const { theme, light } = document.documentElement.dataset;
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--calm)";
    const { color } = getComputedStyle(probe);
    probe.remove();
    return [theme, light, color].join(" ");
  });
  assert.equal(await root(), "dark ice rgb(127, 227, 255)");
  await app.getByRole("radio", { name: "Lime" }).click();
  await until(async () => (await root()) === "dark lime rgb(210, 255, 77)", "the light is lime");
  assert.equal(await app.getByRole("radio", { name: "Lime" }).getAttribute("aria-checked"), "true");
  const theme = (name) => app.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name }).click();
  await theme("Silver");
  await until(async () => (await root()) === "light lime rgb(70, 92, 0)", "it is silver");
  await app.reload();
  await app.getByRole("heading", { name: "Appearance" }).waitFor();
  assert.equal(await root(), "light lime rgb(70, 92, 0)");
  // Or as the computer is, also when that changes while CTRL is open.
  await theme("System");
  await app.emulateMedia({ colorScheme: "dark" });
  await until(async () => (await root()).startsWith("dark"), "it is black like the computer");
  await app.emulateMedia({ colorScheme: "light" });
  await until(async () => (await root()).startsWith("light"), "it is silver like the computer");
  await app.emulateMedia({ colorScheme: null });
  await engine("setSettings", { theme: "dark", light: "ice" });
});

let code = "";
let harbor = "";
await test("app", "* sync turns on and a setup code is shown", async () => {
  const [account] = await items();
  [harbor] = await engine("keepProjects", [{ title: "Harbor", url: "https://harbor-demo.ro", uses: [{ item: account.id, at: Date.now() }, { place: "https://supabase.com/dashboard/project/abcdefghijklmnopqrst", name: "Harbor", at: Date.now() }] }]);
  await app.goto(a.url("app.html#/settings/sync"));
  await app.getByLabel("Repository").waitFor();
  await shot(app, "16-settings");
  await app.getByLabel("Repository").fill("me/ctrl-vault");
  await app.getByLabel("Token").fill(TOKEN);
  await app.getByRole("button", { name: "Turn on sync" }).click();
  await app.locator("#sync").getByText("Up to date").waitFor();
  // Its tab says that something is wrong, so nobody has to look for it.
  const tab = app.getByRole("tab", { name: /^Sync/ });
  github.state.down = true;
  await assert.rejects(engine("syncNow", true));
  await tab.getByText("Problem").waitFor();
  await app.goto(a.url("app.html#/settings/look"));
  await tab.getByText("Problem").waitFor();
  github.state.down = false;
  await engine("syncNow", true);
  await tab.getByText("Up to date").waitFor();
  await app.goto(a.url("app.html#/settings/sync"));
  // Whoever only passes by an open vault cannot choose where the picture with the code leads.
  const address = app.getByLabel("Phone app address");
  const phoneUrl = async () => (await engine("snapshot")).settings.phoneUrl;
  const dialog = app.getByRole("dialog");
  await address.fill("http://phone-demo.ro/ctrl"); // others could change that page on its way
  assert.equal(await app.locator("#sync").getByRole("button", { name: "Save" }).count(), 0);
  await address.fill("phone-demo.ro/ctrl");
  await app.locator("#sync").getByRole("button", { name: "Save" }).click();
  await dialog.getByText("then leads to phone-demo.ro/ctrl,").waitFor();
  await dialog.getByLabel("Master password", { exact: true }).fill("not the right one 12");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByRole("alert").waitFor();
  assert.equal(await phoneUrl(), "");
  await dialog.getByLabel("Master password", { exact: true }).fill(MASTER);
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual([await phoneUrl(), await address.inputValue()], ["https://phone-demo.ro/ctrl", "https://phone-demo.ro/ctrl"]);
  await app.getByRole("button", { name: "Show setup code" }).click();
  await app.getByLabel("Master password", { exact: true }).fill(MASTER);
  await app.getByRole("button", { name: "Show it" }).click();
  await dialog.getByText("The picture opens phone-demo.ro/ctrl.").waitFor();
  code = await app.locator("code.long").innerText();
  await shot(app, "17-setup-code");
  await app.keyboard.press("Escape");
  assert.match(code, /^CTRL2\./);
});

await test("app", "a second browser joins and both stay in step", async () => {
  const b = await launch("b");
  const other = await until(() => b.context.pages().find((p) => p.url().includes("app.html")), "setup page");
  const call = (m, ...x) => other.evaluate(async ([m, x]) => (await chrome.runtime.sendMessage({ to: "engine", method: m, args: x })).value, [m, x]);
  await call("setSettings", { lockAfter: 0 }); // as in the first browser
  await other.getByRole("button", { name: "I already use CTRL" }).click();
  await other.getByLabel("Setup code").fill(code);
  await other.getByLabel("Master password", { exact: true }).fill(MASTER);
  await other.getByRole("button", { name: "Bring my vault here" }).click();
  await other.getByRole("button", { name: "Add", exact: true }).waitFor();
  assert.equal((await call("snapshot")).items.length, (await engine("snapshot")).items.length);
  await call("save", { kind: "note", title: "Written on B", notes: "hello", tags: [] });
  await call("syncNow");
  await engine("syncNow");
  assert.ok(await find({ title: "Written on B" }));
  // Each looks at what the other gave before it gives a code away.
  const [mine] = await engine("giveCodes", pool, ["On A"]);
  await engine("syncNow");
  const [theirs] = await call("giveCodes", pool, ["On B"]);
  await call("syncNow");
  await engine("syncNow");
  const out = (await engine("item", pool)).codes.filter((c) => /^On/.test(c.to));
  assert.deepEqual(out.map((c) => [c.code, c.to]).sort(), [[mine.code, "On A"], [theirs.code, "On B"]].sort());
  assert.deepEqual((await call("snapshot")).items.find((i) => i.id === pool).pool, (await find({ id: pool })).pool);
  await b.context.close();
  contexts.splice(contexts.indexOf(b.context), 1);
});

await test("app", "a new token goes on with the sync, where it is asked for and in its own entry", async () => {
  const sync = app.locator("#sync");
  const right = /^https:\/\/github\.com\/settings\/personal-access-tokens\/new\?.*&contents=write$/;
  // The old one has ended at GitHub.
  github.state.token = SYNC_KEYS[0];
  await assert.rejects(engine("syncNow", true));
  await app.goto(a.url("app.html#/settings/sync"));
  await sync.getByText("It may have expired").waitFor();
  await sync.getByText("choose Only select repositories, then ctrl-vault.").waitFor();
  assert.match(await sync.getByRole("link", { name: "Open the token page" }).getAttribute("href"), right);
  await shot(app, "17-new-token");
  await sync.getByLabel("New token").fill(SYNC_KEYS[0]);
  await sync.getByRole("button", { name: "Replace token" }).click();
  await sync.getByText("Up to date").waitFor();
  assert.equal(await sync.getByLabel("New token").count(), 0);
  // The next one is made where the reminder leads.
  const { id } = await find({ title: "CTRL sync token" });
  github.state.token = SYNC_KEYS[1];
  await app.goto(a.url(`app.html#/key/${id}`));
  await app.getByRole("button", { name: "Renew it" }).click();
  const dialog = app.getByRole("dialog");
  await dialog.getByText("choose Only select repositories, then ctrl-vault.").waitFor();
  await shot(app, "17-renew-token");
  const [page] = await Promise.all([a.context.waitForEvent("page"), dialog.getByRole("button", { name: "Open" }).click()]);
  await page.locator("#go").click();
  assert.match(page.url(), right);
  await page.locator(".toast").getByText("Renewed CTRL sync token").waitFor();
  await page.close();
  await engine("syncNow", true);
  assert.deepEqual([(await engine("snapshot")).sync.error, (await find({ id })).forSync, (await engine("item", id)).secret], [undefined, true, SYNC_KEYS[1]]);
  await app.keyboard.press("Escape");
  code = await engine("setupCode", MASTER); // the first one holds a token that has ended
});

// The version for the phone, on a host as anybody could have one.
async function hostWeb() {
  const { createServer } = await import("node:http");
  const types = { js: "text/javascript", css: "text/css", html: "text/html", woff2: "font/woff2", png: "image/png", webmanifest: "application/manifest+json" };
  const web = createServer((q, r) => {
    const f = join(root, "dist/e2e/web", new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
    existsSync(f) ? r.writeHead(200, { "content-type": types[f.split(".").pop()] ?? "" }).end(readFileSync(f)) : r.writeHead(404).end();
  });
  await listen(web, 0);
  return web;
}

await test("app", "the phone version joins, works narrow and offline", async () => {
  const web = await hostWeb();
  const phone = await chromium.launch({ channel: "msedge" });
  const context = await phone.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: "light" });
  context.setDefaultTimeout(9000);
  const page = await context.newPage();
  page.on("pageerror", (e) => problems.push(`phone: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("ERR_INTERNET_DISCONNECTED") && problems.push(`phone: ${m.text()}`));
  try {
    // What another app keeps at the same address stays.
    const other = await context.newPage();
    await other.goto(`http://127.0.0.1:${web.address().port}/licenses.txt`);
    await other.evaluate(() => caches.open("another app"));
    await other.close();
    await page.goto(`http://127.0.0.1:${web.address().port}/#join=${encodeURIComponent(code)}`);
    assert.equal(await page.getByLabel("Setup code").inputValue(), code);
    await page.getByLabel("Master password", { exact: true }).fill(MASTER);
    await page.getByRole("button", { name: "Bring my vault here" }).click();
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.locator(".dial").waitFor();
    assert.ok(!page.url().includes("join"), "the setup code leaves the address bar");
    await shot(page, "20-phone-today");
    await holds(page, context);
    await page.getByRole("button", { name: "Vault" }).click();
    await page.getByRole("tab", { name: /^Accounts/ }).click();
    const icon = page.locator(".row", { hasText: "Club" }).locator(".logo").first();
    assert.match(await icon.evaluate((el) => getComputedStyle(el).backgroundImage), /^url\("data:image\/webp/, "a kept icon comes along");
    await shot(page, "21-phone-list");
    await page.locator(".list-pane .row-main").first().click();
    await page.getByRole("button", { name: "Back to the list" }).waitFor();
    await shot(page, "22-phone-detail");
    await page.evaluate(() => { location.hash = "#/settings"; });
    assert.deepEqual(await page.getByRole("tablist", { name: "Settings" }).getByRole("tab").locator("b").allInnerTexts(), ["Security", "Alerts", "Sync", "Data", "Look", "About"]);
    await shot(page, "23-phone-settings");
    await page.evaluate(() => navigator.serviceWorker.ready.then(({ active }) => active.state === "activated" || new Promise((go) => active.addEventListener("statechange", go))));
    assert.deepEqual((await page.evaluate(() => caches.keys())).map((name) => name.replace(/^ctrl-\w+$/, "ctrl")).sort(), ["another app", "ctrl"]);
    await context.setOffline(true);
    await page.reload();
    await page.getByLabel("Master password", { exact: true }).fill(MASTER);
    await page.getByRole("button", { name: "Unlock" }).click();
    await page.locator(".list-pane, .dial, .detail").filter({ visible: true }).first().waitFor();
    // Every address is the app, except those of files.
    const beside = await context.newPage();
    await beside.goto(new URL("/licenses.txt", page.url()).href);
    assert.match(await beside.locator("body").innerText(), LICENSES);
    await beside.goto(new URL("/anywhere", page.url()).href);
    await beside.locator("#root > *").first().waitFor();
    await beside.close();
    // The computer gets a new password because nobody knew the old one. The phone, which is
    // locked with the old one, gets in with a new setup code.
    await context.setOffline(false);
    await page.reload();
    const next = "bokari-lunefa-" + "tosemi-12";
    await engine("changePassword", { password: MASTER }, next);
    await engine("syncNow", true);
    await page.getByRole("button", { name: "Forgot the master password" }).click();
    await page.getByRole("button", { name: "I changed it on another device" }).click();
    await page.getByRole("heading", { name: "Connect this device again" }).waitFor();
    for (const [width, height] of [[320, 568], [393, 852], [852, 393]]) {
      await page.setViewportSize({ width, height });
      assert.deepEqual(await page.evaluate(measure), [], `connected again at ${width}x${height}`);
    }
    await page.getByLabel("Setup code").fill(await engine("setupCode", next));
    await page.getByLabel("Master password", { exact: true }).fill(next);
    await page.getByRole("button", { name: "Bring my vault here" }).click();
    await page.locator(".list-pane, .dial, .detail").filter({ visible: true }).first().waitFor();
    await engine("changePassword", { password: next }, MASTER);
    await engine("syncNow", true);

    // A phone stops the whole page in the background, its timers too. The time away counts when
    // somebody comes back, and the first tap then says nothing about it.
    const pocket = await phone.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
    const away = await pocket.newPage();
    await away.clock.install({ time: new Date() });
    await away.addInitScript(() => {
      let hidden = false;
      Object.defineProperty(document, "hidden", { get: () => hidden });
      globalThis.sight = (seen) => { hidden = !seen; document.dispatchEvent(new Event("visibilitychange")); };
    });
    await away.goto(`http://127.0.0.1:${web.address().port}/`);
    await away.getByRole("button", { name: "Create my vault" }).click();
    for (const field of await away.locator('input[type="password"]').all()) await field.fill(MASTER);
    await away.getByRole("button", { name: "Create vault" }).click();
    await away.getByRole("heading", { name: "Keep a second key" }).waitFor();
    const back = async (minutes) => {
      await away.evaluate(() => { dispatchEvent(new PointerEvent("pointerdown")); sight(false); });
      await away.clock.setSystemTime(new Date((await away.evaluate(() => Date.now())) + minutes * 60_000));
      await away.evaluate(() => { sight(true); dispatchEvent(new PointerEvent("pointerdown")); });
      await away.waitForTimeout(500);
      return away.getByRole("button", { name: "Unlock" }).isVisible();
    };
    assert.deepEqual([await back(4), await back(6)], [false, true]);
  } finally {
    await phone.close();
    web.close();
  }
});

// Every tab of the web version has the vault open for itself.
await test("app", "Lock closes every tab of the web version, and a quiet time only its own", async () => {
  const web = await hostWeb();
  const browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: "block" });
  context.setDefaultTimeout(9000);
  try {
    const tabs = [await context.newPage(), await context.newPage(), await context.newPage()];
    for (const [i, tab] of tabs.entries()) {
      tab.on("pageerror", (e) => problems.push(`tab ${i}: ${e.message}`));
      await tab.goto(`http://127.0.0.1:${web.address().port}/`);
      if (!i) {
        await tab.getByRole("button", { name: "Create my vault" }).click();
        for (const field of await tab.locator('input[type="password"]').all()) await field.fill(MASTER);
        await tab.getByRole("button", { name: "Create vault" }).click();
        await tab.getByRole("heading", { name: "Keep a second key" }).waitFor();
        await tab.reload();
      }
      await tab.getByLabel("Master password", { exact: true }).fill(MASTER);
      await tab.getByRole("button", { name: "Unlock", exact: true }).click();
      await tab.getByRole("button", { name: "Lock", exact: true }).waitFor();
    }
    const locked = () => Promise.all(tabs.map((tab) => tab.getByRole("button", { name: "Unlock", exact: true }).isVisible()));
    await tabs[2].evaluate(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 31 * 60_000;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await tabs[2].getByRole("button", { name: "Unlock", exact: true }).waitFor();
    assert.deepEqual(await locked(), [false, false, true]);
    await tabs[1].getByRole("button", { name: "Lock", exact: true }).click();
    // Each of them ends what it is doing first, so they do not close in the same moment.
    for (const tab of tabs) await tab.getByRole("button", { name: "Unlock", exact: true }).waitFor();
  } finally {
    await browser.close();
    web.close();
  }
});

// Every screen on every kind of phone, with the margins an iPhone keeps for its
// camera and its home line, upright and on its side.
async function holds(page, context) {
  const cdp = await context.newCDPSession(page);
  const id = (await page.evaluate(() => location.hash = "#/all") , await page.locator(".list-pane .row-main").first().click(), page.url().split("/").at(-1));
  const wrong = [];
  await page.emulateMedia({ reducedMotion: "reduce" }); // a colour on its way to another one is neither of them
  for (const [width, height, notch] of [[320, 568], [360, 640], [393, 852, true], [430, 932, true], [852, 393, true], [768, 1024]]) {
    const side = width > height;
    await page.setViewportSize({ width, height });
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: !notch ? {} : side ? { top: 0, bottom: 21, left: 59, right: 59 } : { top: 59, bottom: 34, left: 0, right: 0 } });
    for (const place of ["today", "all", "key", `all/${id}`, `all/edit:${id}`, "all/new", "health", "import", "activity", "settings", "settings/alerts", "settings/sync", "settings/data", "settings/look", "settings/about", "more", "trash", "codes", `codes/${pool}`, `codes/edit:${pool}`, "codes/new", "project", `project/${harbor}`, `project/edit:${harbor}`, "project/new", "project/find"]) {
      await page.evaluate((to) => { location.hash = `#/${to}`; }, place);
      await page.waitForTimeout(60);
      for (const theme of ["light", "dark"]) {
        await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
        wrong.push(...(await page.evaluate(measure)).map((what) => `${place} at ${width}x${height}, ${theme}: ${what}`));
      }
    }
  }
  assert.deepEqual(wrong, []);
  // A dialog keeps its margins on the smallest phone.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate((to) => { location.hash = `#/codes/${to}`; }, pool);
  await page.locator(".tracking .row-main").first().click();
  const sticksOut = await page.getByRole("dialog").evaluate((el) => {
    const edge = el.getBoundingClientRect().right - parseFloat(getComputedStyle(el.querySelector(".dialog")).paddingRight) + 1;
    return [...el.querySelectorAll("form *")].filter((e) => e.getBoundingClientRect().right > edge).map((e) => e.outerHTML.slice(0, 80));
  });
  assert.deepEqual(sticksOut, []);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: {} });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { location.hash = "#/today"; });
}

// Somebody may only want to see what is in an old backup. Without the tick nobody else hears of it.
await test("app", "a backup opens alone, or brings its new password to the other devices", async () => {
  const { recoveryCode } = await engine("newRecoveryCode", { password: MASTER });
  await engine("syncNow", true);
  const file = { name: "ctrl.ctrl", mimeType: "application/json", buffer: Buffer.from(await engine("backup")) };
  const c = await launch("c");
  const other = await until(() => c.context.pages().find((p) => p.url().includes("app.html")), "setup page");
  const call = (m, ...x) => other.evaluate(async ([m, x]) => (await chrome.runtime.sendMessage({ to: "engine", method: m, args: x })).value, [m, x]);
  const next = "mirelo-datuno-pesaki-58";
  const restore = async (together) => {
    await other.getByRole("button", { name: "Restore from a backup file" }).click();
    await other.getByLabel("Backup file").setInputFiles(file);
    await other.getByLabel("Recovery code").fill(recoveryCode);
    await other.getByLabel("New master password", { exact: true }).fill(next);
    await other.getByLabel("Type it again").fill(next);
    const tick = other.getByLabel("Sync with my other devices");
    assert.ok(await tick.isChecked());
    await tick.setChecked(together);
    await other.getByText(together ? "other devices take over the new master password" : "Nothing changes on other devices").waitFor();
    await other.getByRole("button", { name: "Open the vault" }).click();
    await other.getByRole("button", { name: "Lock", exact: true }).waitFor();
  };
  const writes = github.state.writes;
  await restore(false);
  assert.equal((await call("snapshot")).items.length, (await engine("snapshot")).items.length);
  await other.goto(c.url("app.html#/settings/sync"));
  await other.getByRole("button", { name: "Turn on sync" }).waitFor();
  await engine("syncNow", true);
  await engine("lock");
  await engine("unlock", MASTER);
  assert.equal(github.state.writes, writes);

  await call("erase", next);
  await restore(true);
  await until(() => github.state.writes > writes, "the backup syncs again");
  await engine("syncNow", true);
  await engine("lock");
  await assert.rejects(engine("unlock", MASTER));
  await engine("unlock", next);
  await engine("changePassword", { password: next }, MASTER);
  await engine("syncNow", true);
  await c.context.close();
  contexts.splice(contexts.indexOf(c.context), 1);
});

await test("app", "a reminder says what expires, and gives no names while locked", async () => {
  const certificate = await engine("save", { kind: "service", title: "Wildcard certificate", expires: date(3), tags: [] });
  const { id } = await engine("addCodes", { kind: "codes", title: "Coffee vouchers", tags: [] }, ["COFFEE-1A2B", "COFFEE-3C4D"].map((code) => ({ code, expires: date(7) })));
  // The browser can say that there is a notice, but not what is in it.
  await a.worker.evaluate(() => {
    const create = chrome.notifications.create.bind(chrome.notifications);
    chrome.notifications.create = (id, note) => create(id, (globalThis.note = note));
  });
  const remind = async () => {
    await a.worker.evaluate(async () => {
      await chrome.notifications.clear("expiry");
      await chrome.storage.local.remove("reminded");
      await chrome.alarms.create("tick", { when: Date.now(), periodInMinutes: 30 });
    });
    return until(() => a.worker.evaluate(async () => "expiry" in (await chrome.notifications.getAll()) && globalThis.note), "the reminder");
  };
  const { message } = await remind();
  assert.ok(message.includes("Wildcard certificate expires in 3 days"), message);
  assert.ok(message.includes("Coffee vouchers: 2 codes expire in 7 days"), message);
  await engine("lock");
  assert.equal((await remind()).message, "Unlock CTRL to see what expires soon.");
  await engine("unlock", MASTER);
  for (const one of [certificate, id]) {
    await engine("trash", one);
    await engine("purge", one);
  }
});

await test("app", "locking hides everything and captures still arrive", async () => {
  const count = (await items()).length;
  await engine("lock");
  await app.goto(a.url("app.html"));
  await app.getByRole("heading", { name: "Locked" }).waitFor();
  const session = await a.worker.evaluate(() => chrome.storage.session.get(null)).catch(() => ({}));
  assert.ok(!("key" in session));
  const disk = await a.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
  for (const secret of ["Right-One-55!", "martin@example.com", "sk-proj-aB3dE5", TOKEN, "forum-demo"]) assert.ok(!disk.includes(secret), `${secret} is readable on disk`);
  const page = await open(site("late-demo.ro", "/login"));
  await page.locator(".panel").getByText("Unlock CTRL").waitFor();
  await page.getByLabel("Email").fill("late@example.com");
  await write(page.getByLabel("Password"), "While-" + "Locked-12");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".toast").getByText("CTRL noted this").waitFor();
  await app.bringToFront();
  await app.getByText(/noticed while locked/).waitFor();
  await shot(app, "18-locked");
  assert.ok(!(await a.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)))).includes("While-Locked-12"));
  await app.getByLabel("Master password", { exact: true }).fill("not the password");
  await app.getByRole("button", { name: "Unlock" }).click();
  await app.getByRole("alert").waitFor();
  await app.getByLabel("Master password", { exact: true }).fill(MASTER);
  await app.getByRole("button", { name: "Unlock" }).click();
  await until(() => find({ title: "late-demo.ro" }), "sealed capture added");
  // Locked again while the key still turns: what was typed is gone.
  await engine("lock");
  await app.getByLabel("Master password", { exact: true }).fill(MASTER);
  await app.getByRole("button", { name: "Unlock" }).click();
  await until(async () => (await engine("snapshot")).state === "open", "the vault is open");
  await engine("lock");
  await app.getByRole("button", { name: "Unlock" }).waitFor();
  assert.equal(await app.getByLabel("Master password", { exact: true }).inputValue(), "");
  await engine("unlock", MASTER);
  await app.getByRole("button", { name: "Add", exact: true }).waitFor();
  assert.ok((await items()).length > count);
  await page.close();
});

await test("app", "locking the computer locks CTRL, whatever the quiet time is", async () => {
  const after = async (state) => {
    await a.worker.evaluate((state) => chrome.idle.onStateChanged.dispatch(state), state);
    await app.waitForTimeout(400);
    return (await engine("snapshot")).state;
  };
  await app.goto(a.url("app.html#/settings"));
  await app.getByLabel("Lock after").selectOption("No time limit");
  await app.getByText("Locking the computer or closing the browser locks CTRL too.", { exact: true }).waitFor();
  assert.equal(await after("idle"), "open");
  assert.equal(await after("locked"), "locked");
  await engine("unlock", MASTER);
  // Nobody may have touched this computer for longer than that, and then the browser says so as well.
  await a.worker.evaluate(() => void (chrome.idle.setDetectionInterval = () => {}));
  await engine("setSettings", { lockAfter: 5 });
  assert.equal(await after("active"), "open");
  assert.equal(await after("idle"), "locked");
  await engine("unlock", MASTER);
  await engine("setSettings", { lockAfter: 0 }); // as it was
});

await test("app", "Windows Hello opens the vault (virtual authenticator)", async () => {
  const cdp = await a.context.newCDPSession(app);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await app.goto(a.url("app.html#/settings/security"));
  await app.getByRole("button", { name: "Set up", exact: true }).click();
  await app.getByRole("dialog").getByLabel("Master password").fill(MASTER);
  await app.getByRole("button", { name: "Turn it on" }).click();
  await until(async () => (await engine("snapshot")).device, "device unlock set up");
  await engine("lock");
  await app.getByRole("button", { name: /Windows Hello/ }).click();
  await until(async () => (await engine("snapshot")).state === "open", "opened by the device");
  // Whoever forgot the password would be locked out with one click, so turning it off asks for it.
  await app.goto(a.url("app.html#/settings/security"));
  await app.locator("#security").getByRole("button", { name: "Turn off", exact: true }).click();
  const dialog = app.getByRole("dialog", { name: "Turn off Windows Hello?" });
  assert.equal(await dialog.getByRole("button", { name: /instead/ }).count(), 0);
  await dialog.getByLabel("Master password").fill("not-" + "the-one");
  await dialog.getByRole("button", { name: "Turn it off" }).click();
  await dialog.getByRole("alert").waitFor();
  assert.ok((await engine("snapshot")).device, "still there");
  await dialog.getByLabel("Master password").fill(MASTER);
  await dialog.getByRole("button", { name: "Turn it off" }).click();
  await until(async () => !(await engine("snapshot")).device, "turned off");
  assert.equal((await engine("snapshot")).state, "open");
});

await test("app", "the worker survives being stopped", async () => {
  const cdp = await a.context.browser()?.newBrowserCDPSession().catch(() => null);
  if (cdp) {
    const { targetInfos } = await cdp.send("Target.getTargets");
    const target = targetInfos.find((t) => t.type === "service_worker" && t.url.includes(a.id));
    await cdp.send("Target.closeTarget", { targetId: target.targetId });
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal((await engine("snapshot")).state, "open");
});

for (const context of contexts) await context.close();
problems.push(...errors);
server.close();
server.closeAllConnections();
github?.server.close();
github?.server.closeAllConnections();
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`\n${passed} passed`);
if (problems.length) {
  console.log(`\nProblems:\n${problems.join("\n")}`);
  process.exit(1);
}

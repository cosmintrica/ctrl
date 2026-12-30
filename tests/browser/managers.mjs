// Settings turns other password managers off and on again, and has the right to do that only for as long as it takes.
//   node scripts/build.mjs --e2e && node tests/browser/managers.mjs
// PLAYWRIGHT_MODULE, BROWSER_CHANNEL, HEADED, ONLY and SHOTS work as in run.mjs, PART as in guard.mjs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { click, errors, NOT_AUTOMATED, OFFLINE, QUIET, watchErrors } from "./hand.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const work = mkdtempSync(join(tmpdir(), "ctrl-managers-"));
const chrome = process.env.BROWSER_CHANNEL === "chrome";
const MASTER = "tavilo-renuka-sobemi-47";
const PASS = ["Real", "Pass", "1"].join("-"); // written whole, it looks like a leak to whoever watches the repository
const RIGHT = "management";
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

// The test build has every right from the start. Here CTRL has to ask for this one, as people have it.
const put = (name, from, change) => {
  const to = join(work, name);
  cpSync(resolve(import.meta.dirname, from), to, { recursive: true });
  const file = join(to, "manifest.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  change(manifest);
  writeFileSync(file, JSON.stringify(manifest));
  return to;
};
const extensions = [
  put("ctrl", "../../dist/e2e/extension", (it) => {
    it.permissions = it.permissions.filter((one) => one !== RIGHT);
    it.optional_permissions = [RIGHT];
  }),
  put("bitwarden", "other", (it) => Object.assign(it, { name: "Bitwarden Password Manager", options_page: "list.html" })),
  put("tabs", "other", (it) => {
    Object.assign(it, { name: "Keeper of tabs", description: "Keeps tabs, and says something about passwords." });
    for (const own of ["content_scripts", "background", "permissions"]) delete it[own];
  }),
];
let context;
let browser;
const start = async () => {
  context = await chromium.launchPersistentContext(join(work, "profile"), {
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: !process.env.HEADED,
    viewport: { width: 1280, height: 1000 },
    ignoreDefaultArgs: ["--enable-automation", "--disable-extensions"],
    args: ["--enable-unsafe-extension-debugging", NOT_AUTOMATED, QUIET, OFFLINE, "--lang=en-US"],
  });
  context.setDefaultTimeout(8000);
  browser = await context.browser().newBrowserCDPSession();
};
await start();
const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Demo</title></head><body style="margin:60px 200px">${body}</body></html>`;
const form = `<form><p><input name="email" autocomplete="username"></p><p style="margin-top:120px"><input id="pw" type="password" autocomplete="current-password"></p><button>Sign in</button></form>`;
const PAGES = {
  "/login": page(form),
};
await context.route("https://**/*", (route) => {
  const body = PAGES[new URL(route.request().url()).pathname];
  return route.fulfill(body ? { contentType: "text/html", body } : { status: 404, body: "" });
});
for (const path of extensions) await browser.send("Extensions.loadUnpacked", { path });
await watchErrors(context);

const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 100))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
  }
};
let app = await until(() => context.pages().find((p) => p.url().includes("app.html")), "setup page opens after install");
const home = app.url();
const engine = (method, ...args) =>
  app.evaluate(async ([m, x]) => {
    const r = await chrome.runtime.sendMessage({ to: "engine", method: m, args: x });
    if (!r?.ok) throw new Error(r?.error ?? "no answer");
    return r.value;
  }, [method, args]);
const go = (to) => app.evaluate((to) => (location.hash = `#${to}`), to);
const pid = (await browser.send("SystemInfo.getProcessInfo")).processInfo.find(({ type }) => type === "browser").id;
const answer = (button, ...which) =>
  new Promise((done, not) =>
    spawn("pwsh", ["-NoProfile", "-File", join(import.meta.dirname, "answer.ps1"), "-Browser", pid, "-Button", button, ...which], { stdio: "ignore" })
      .on("error", not)
      .on("close", (code) => (code ? not(new Error(`The browser did not ask, so nobody could press ${button}`)) : done())));
let allowed = false;
const has = (tab = app) => tab.evaluate((right) => chrome.permissions.contains({ permissions: [right] }), RIGHT);
const gone = (tab) => until(async () => !(await has(tab)), "CTRL gives the right back");
const holds = () => app.evaluate(async (name) => (await navigator.locks.query()).held.some((one) => one.name === name), RIGHT);
const card = () => app.locator("#others");
const its = () => card().getByRole("switch", { name: "Bitwarden Password Manager" });
const isOn = async () => (await its().getAttribute("aria-checked")) === "true";
const press = async () => {
  await app.bringToFront();
  await go("today");
  await go("settings/others");
  await card().getByRole("button", { name: "Look for them" }).click();
};
const look = async () => {
  await press();
  if (!allowed) await answer("Allow"); // the browser asks only once, also when CTRL has given the right back
  allowed = true;
  await its().waitFor();
};
const turnOff = async () => {
  await its().click();
  await app.getByRole("dialog").getByRole("button", { name: "Turn it off" }).click();
  await until(async () => !(await isOn()), "it is off");
};
// A double click as a person makes it: twice in one place, or with its second half on what the first one has brought up.
const twice = async (el, then = undefined) => {
  await el.scrollIntoViewIfNeeded();
  const middle = async (one) => {
    const { x, y, width, height } = await one.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const place = await middle(el);
  for (const clickCount of [1, 2]) {
    await app.mouse.move(...(then && clickCount > 1 ? await middle(then) : place));
    await app.mouse.down({ clickCount });
    await app.mouse.up({ clickCount });
    await app.waitForTimeout(150);
  }
  await app.waitForTimeout(400);
};
const brought = async () => (await engine("snapshot")).items.find(({ source, deletedAt }) => source === "Bitwarden import" && !deletedAt).id;
const shot = (name) => shots && app.screenshot({ path: join(shots, `managers-${name}.png`) });
// Whether the other one brings its list up, on a site that CTRL does not know.
const lists = async () => {
  const tab = await context.newPage();
  await tab.goto("https://plain-demo.ro/login");
  await tab.waitForTimeout(400);
  await click(tab.locator("[name=email]"));
  await tab.waitForTimeout(900);
  const there = await tab.evaluate(() => Boolean(document.querySelector("#other:popover-open")?.checkVisibility({ visibilityProperty: true })));
  await tab.close();
  return there;
};

const [part, parts] = (process.env.PART ?? "1/1").split("/").map(Number);
let failed = 0;
let passed = 0;
let turn = 0;
async function test(name, run) {
  if (turn++ % parts !== part - 1 || (process.env.ONLY && !name.includes(process.env.ONLY))) return;
  const before = new Set(context.pages());
  try {
    await run();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 5).join("\n      ")}`);
  }
  for (const tab of context.pages()) if (!before.has(tab) && tab !== app) await tab.close();
}
// The question of the browser is in a window of its own, and only Windows lets a test press a button there.
const asked = process.platform === "win32" ? test : (name) => console.log(`  --  ${name} (only on Windows)`);

await engine("setSettings", { lockAfter: 0 });
await engine("create", MASTER);
for (const host of ["shop-demo.ro", "bank-demo.ro"]) await engine("save", { kind: "login", title: host, url: `https://${host}/login`, username: "martin", secret: PASS, tags: [] });

await test("CTRL does not have that right by itself", async () => {
  const tab = await context.newPage();
  await tab.goto(home);
  assert.equal(await has(tab), false);
  assert.equal(await tab.evaluate(() => typeof chrome.management?.getAll), "undefined");
});

await asked("whoever says no keeps everything as it is, and may say yes later", async () => {
  await press();
  await answer("Deny");
  await card().getByText("Without that permission of the browser CTRL cannot see your other extensions.").waitFor();
  assert.deepEqual([await has(), await holds(), await card().locator(".others").count()], [false, false, 0]);
  // The question stays there when CTRL locks, so there can be two. A yes to the old one and a no to the new one is a no.
  await press();
  await engine("lock");
  await engine("unlock", MASTER);
  await press();
  await answer("Allow", "-Oldest");
  allowed = true;
  assert.equal(await has(), true); // somebody still asks for it
  await answer("Deny");
  await card().getByText("Without that permission of the browser CTRL cannot see your other extensions.").waitFor();
  await gone();
  assert.equal(await holds(), false);
  await look();
});

await asked("another password manager goes and comes back, and with it its list", async () => {
  assert.equal(await lists(), true);
  await look();
  await shot("found");
  // Only what keeps passwords is there: not CTRL itself, and not whoever only speaks of them.
  assert.deepEqual(await card().locator(".others b").allInnerTexts(), ["Bitwarden Password Manager"]);
  await card().getByText('To end only its list, turn off "Show autofill suggestions on form fields" in its settings, under Autofill.').waitFor();
  // A press alone does nothing yet.
  await its().click();
  await app.getByRole("dialog", { name: "Turn off Bitwarden Password Manager?" }).waitFor();
  await shot("sure");
  await app.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await isOn(), true);
  await turnOff();
  await card().getByText("Off. What you saved in it stays there.").waitFor();
  await shot("off");
  assert.equal(await lists(), false);
  await app.bringToFront();
  await its().click();
  await until(isOn, "it is on again");
  assert.equal(await lists(), true);
});

await asked("a double click is one press", async () => {
  const button = (name) => card().getByRole("button", { name });
  const sure = app.getByRole("dialog");
  await look();
  await twice(button("Done")); // the other button comes up in its place
  assert.deepEqual([await has(), await holds(), await button("Look for them").count()], [false, false, 1]);
  await twice(button("Look for them"), button("Done"));
  assert.deepEqual([await has(), await holds(), await its().count()], [true, true, 1]);
  // A question that comes up stays, and nothing in it is answered yet.
  await twice(its());
  assert.equal(await sure.count(), 1);
  await sure.getByRole("button", { name: "Cancel" }).click();
  await twice(its(), sure.getByRole("button", { name: "Turn it off" }));
  assert.deepEqual([await sure.count(), await isOn()], [1, true]);
  await sure.getByRole("button", { name: "Turn it off" }).click();
  await until(async () => !(await isOn()), "it is off");
  await its().click();
  await until(isOn, "it is on again");
  await app.mouse.move(5, 5);
  await app.getByRole("tab", { name: /^Alerts/ }).click();
  const notices = app.getByRole("switch", { name: "Notices on the desktop" });
  const before = await notices.getAttribute("aria-checked");
  await twice(notices);
  assert.notEqual(await notices.getAttribute("aria-checked"), before);
  await notices.click();
  await until(async () => (await notices.getAttribute("aria-checked")) === before, "it is as it was");
  await gone(); // another tab is another page
});

await asked("the right goes with the list, whichever way somebody leaves that", async () => {
  await look();
  await app.waitForTimeout(1000); // by then the worker has looked whether anybody has the list open
  assert.deepEqual([await has(), await its().count()], [true, 1]);
  await card().getByRole("button", { name: "Done" }).click();
  await gone();
  assert.equal(await card().locator(".others").count(), 0);
  await look();
  await go("today");
  await gone();
  // The question of the browser stays there, even without its page. A yes after that gives the right to nobody.
  assert.equal(await app.evaluate((right) => chrome.permissions.request({ permissions: [right] }), RIGHT), true);
  await gone();
  await look();
  await engine("lock");
  await gone();
  await engine("unlock", MASTER);
  await look();
  const next = await context.newPage();
  await next.goto(home);
  assert.equal(await has(next), true);
  await app.close();
  app = next;
  await gone();
});

await asked("the right ends by itself where no page gave it back", async () => {
  await look();
  const alarm = await app.evaluate((name) => chrome.alarms.get(name), RIGHT);
  const minutes = (alarm.scheduledTime - Date.now()) / 60_000;
  assert.ok(minutes > 8 && minutes <= 10, `it ends in ${minutes} minutes`);
  await app.evaluate((name) => chrome.alarms.create(name, { when: Date.now() + 200 }), RIGHT);
  await gone();
  // Then the list closes as well, and whoever wants to go on is asked again.
  await card().getByRole("button", { name: "Look for them" }).waitFor();
  assert.equal(await card().locator(".others").count(), 0);
  await look();
  // Whoever is about to turn one off by then can still do that, and has the list again.
  await its().click();
  await app.evaluate((name) => chrome.alarms.create(name, { when: Date.now() + 200 }), RIGHT);
  await gone();
  await app.getByRole("dialog").getByRole("button", { name: "Turn it off" }).click();
  await until(async () => (await its().count()) && !(await isOn()), "it is off, and the list is there");
  await app.waitForTimeout(1000);
  assert.equal(await has(), true);
  await its().click();
  await until(isOn, "it is on again");
  // Also when that one cannot be turned off any more.
  const fails = (yes) => app.evaluate((yes) => {
    window.really ??= chrome.management.setEnabled;
    chrome.management.setEnabled = yes ? async () => { throw new Error("That one is gone."); } : window.really;
  }, yes);
  await fails(true);
  await its().click();
  await app.evaluate((name) => chrome.alarms.create(name, { when: Date.now() + 200 }), RIGHT);
  await gone();
  await app.getByRole("dialog").getByRole("button", { name: "Turn it off" }).click();
  await app.getByRole("dialog").getByText("That one is gone.").waitFor();
  await app.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await fails(false);
  await card().getByRole("button", { name: "Done" }).click();
  await gone();
  assert.equal(await holds(), false);
  await look();
  // The same when somebody takes it away in the settings of the browser.
  await app.evaluate((right) => chrome.permissions.remove({ permissions: [right] }), RIGHT);
  await card().getByRole("button", { name: "Look for them" }).waitFor();
});

await asked("what somebody has turned off or on elsewhere is right again when they come back", async () => {
  await look();
  const other = await context.newPage();
  await other.goto(home);
  await other.evaluate(async () => {
    const one = (await chrome.management.getAll()).find(({ name }) => name.startsWith("Bitwarden"));
    await chrome.management.setEnabled(one.id, false);
  });
  await app.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // for Playwright every page is always in front
  await until(async () => !(await isOn()), "it shows that it is off");
  await its().click();
  await until(isOn, "it is on again");
  // Where the browser does not say any more what is there, nothing stays open.
  await app.evaluate(() => {
    window.said = chrome.management.getAll;
    chrome.management.getAll = async () => { throw new Error("Nobody answers."); };
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await gone();
  await card().getByRole("button", { name: "Look for them" }).waitFor();
  await app.evaluate(() => (chrome.management.getAll = window.said));
});

await asked("the settings of the other one, and those of the browser, are one press away", async () => {
  await look();
  const [settings] = await Promise.all([context.waitForEvent("page"), card().getByRole("button", { name: "Its settings", exact: true }).click()]);
  await until(() => /^chrome-extension:\/\/[a-p]{32}\/list\.html$/.test(settings.url()), "its settings open");
  const [all] = await Promise.all([context.waitForEvent("page"), card().getByRole("button", { name: "All extensions" }).click()]);
  await until(() => /^(edge|chrome):\/\/extensions\/$/.test(all.url()), "the page of the browser for extensions opens");
  await card().getByRole("button", { name: "Done" }).click();
});
await test("the list of the browser itself: Edge has a switch for it, and CTRL leads there", async () => {
  await app.bringToFront();
  await go("settings/others");
  if (chrome) return void (await card().getByText("CTRL knows no switch for it").waitFor());
  await card().getByRole("button", { name: "Open its settings" }).click();
  // Such a page is no page for Playwright, so the browser has to say what stands in it.
  const { targetId } = await until(async () => (await browser.send("Target.getTargets")).targetInfos.find(({ url }) => url === "edge://settings/autofill/passwords/settings"), "the settings of Edge open");
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: false });
  let said = "";
  browser.on("Target.receivedMessageFromTarget", ({ message }) => (said = message));
  await until(async () => {
    await browser.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id: 1, method: "Accessibility.getFullAXTree" }) });
    return said && JSON.parse(said).result.nodes.some(({ role, name }) => role?.value === "switch" && name?.value === "Autofill passwords and passkeys");
  }, "the switch is there, with that name");
  await browser.send("Target.closeTarget", { targetId });
});

await asked("whoever brought nothing from there is told to do that first", async () => {
  await look();
  await its().click();
  await app.getByText("What is only in there, CTRL cannot fill in.").waitFor();
  await app.getByRole("button", { name: "Import it first" }).click();
  await app.getByRole("heading", { name: "Bring your passwords" }).waitFor();
  await gone();
  // What comes from there says that the old one is still on, and leads to the switches.
  const bring = async (name) => {
    const login = { type: 1, name, login: { username: "ana", password: PASS, uris: [{ uri: `https://${name.toLowerCase()}-demo.ro/login` }] } };
    await app.locator("input[type=file]").setInputFiles({ name: "bitwarden.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ encrypted: false, folders: [], items: [login] })) });
    await app.getByRole("button", { name: "Import 1" }).click();
    await app.getByRole("heading", { name: "1 entry added" }).waitFor();
  };
  await bring("Forum");
  await app.getByText("The old one is still on.").waitFor();
  await shot("import");
  await app.getByRole("button", { name: "Show me how" }).click();
  await card().getByRole("button", { name: "Look for them" }).click();
  assert.equal((await engine("snapshot")).settings.toldOthers, true);
  await its().click();
  await app.getByRole("dialog").waitFor();
  assert.equal(await app.getByText("What is only in there, CTRL cannot fill in.").count(), 0);
  await engine("trash", await brought()); // what is in the trash is not filled in either
  await app.getByText("What is only in there, CTRL cannot fill in.").waitFor();
  await app.getByRole("button", { name: "Cancel" }).click();
  await card().getByRole("button", { name: "Done" }).click();
  // Once somebody has looked, the next import says no more about it.
  await go("import");
  await bring("Recipes");
  assert.equal(await app.getByText("The old one is still on.").count(), 0);
});

await test("once the passwords are in CTRL, Today says one time that the other one can go", async () => {
  const word = app.getByRole("heading", { name: "CTRL is not alone here" });
  const today = async () => {
    await app.bringToFront();
    await go("settings");
    await go("today");
    await app.getByRole("heading", { name: "Do next" }).waitFor();
    await app.waitForTimeout(300);
  };
  const others = context.serviceWorkers().find((one) => one.url().endsWith("/worker.js"));
  const decides = (yes) => others.evaluate((yes) => chrome.privacy.services.passwordSavingEnabled[yes ? "set" : "clear"](yes ? { value: false } : {}), yes);
  const { items } = await engine("snapshot");
  for (const { id, source } of items) if (source) await engine("trash", id);
  await engine("setSettings", { toldOthers: false });
  await today();
  assert.equal(await word.count(), 0); // nothing has come from anywhere yet
  await engine("runImport", [{ kind: "key", title: "Mail", secret: PASS, tags: [], source: ".env import" }]);
  await today();
  assert.equal(await word.count(), 0); // keys are not what the other one has
  await engine("runImport", [{ kind: "login", title: "Forum", url: "https://forum-demo.ro/login", username: "ana", secret: PASS, tags: [], source: "Bitwarden import" }]);
  await word.waitFor();
  await shot("today");
  const id = await brought();
  await engine("trash", id);
  await until(async () => !(await word.count()), "nothing is left of what came from there");
  await engine("restore", id);
  await word.waitFor();
  // It goes with whoever decides what the browser saves, and comes with that one.
  await decides(false);
  await until(async () => !(await word.count()), "nobody else is there");
  await decides(true);
  await word.waitFor();
  await app.getByRole("button", { name: "Show me how" }).click();
  await card().waitFor();
  await today();
  assert.equal(await word.count(), 0);
  await engine("setSettings", { toldOthers: false });
  await word.waitFor();
  await app.getByRole("button", { name: "Leave the other password manager" }).click();
  await until(async () => !(await word.count()), "the word is gone");
  assert.equal((await engine("snapshot")).settings.toldOthers, true);
});

await asked("where the page, CTRL or the browser ended with the list open, the right goes when the worker starts again", async () => {
  const cut = () => app.evaluate(() => (chrome.permissions.remove = async () => false)); // it ended too soon for the page to do that
  // Only the page is gone. Then it is the next start of the worker that notices.
  await look();
  await cut();
  const next = await context.newPage();
  await next.goto(home);
  await app.close();
  app = next;
  assert.equal(await has(), true);
  await app.getByRole("button", { name: "Lock", exact: true }).waitFor();
  await app.waitForTimeout(1000); // the browser ends no worker that still has to answer
  const page = await context.newCDPSession(app);
  await page.send("ServiceWorker.enable");
  await page.send("ServiceWorker.stopAllWorkers");
  await engine("snapshot");
  await gone();
  await look();
  await cut();
  // This also keeps CTRL in the profile. What came over the protocol would not be there after the next start.
  const all = await context.newPage();
  await all.goto("chrome://extensions");
  await all.evaluate((id) => chrome.developerPrivate.reload(id, { failQuietly: true }), new URL(home).host);
  app = await context.newPage();
  await app.goto(home);
  await gone();
  await engine("unlock", MASTER);
  await look();
  await cut();
  await context.close();
  await start();
  await watchErrors(context, new URL(home).host);
  app = await context.newPage();
  await app.goto(home);
  await gone();
});

await context.close();
rmSync(work, { recursive: true, force: true, maxRetries: 5 });
for (const error of errors) (failed++, console.log(`FAIL  ${error}`));
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

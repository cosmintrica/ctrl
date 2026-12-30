// What opens the vault besides the master password: a phone, a code on paper and Windows
// Hello, from the first minute to the day the password is forgotten. The browser pretends
// the phone and the fingerprint reader. A real iPhone was never here.
//   node scripts/build.mjs --e2e && node tests/browser/spares.mjs
// PLAYWRIGHT_MODULE, BROWSER_CHANNEL, HEADED, SHOTS and ONLY work as in run.mjs.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { errors, OFFLINE, QUIET, watchErrors } from "./hand.mjs";
import { measure } from "./measure.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const built = resolve(import.meta.dirname, "../../dist/e2e");
const extension = join(built, "extension");
const work = mkdtempSync(join(tmpdir(), "ctrl-spares-"));
const channel = process.env.BROWSER_CHANNEL ?? "msedge";
const chrome = channel === "chrome";
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const [NEXT, AFTER] = ["bokari-lunefa-" + "tosemi-12", "tavilo-renuka-" + "sobemi-47"];
const problems = [];

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  channel,
  headless: !process.env.HEADED,
  viewport: { width: 1280, height: 940 },
  colorScheme: "dark",
  ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
  args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]), QUIET, OFFLINE, "--screen-info={1920x1080}"], // a hidden browser has a very small one
});
context.setDefaultTimeout(6000);
// Neither the clipboard nor the printer of whoever runs this is touched, and no window of
// Windows opens to share a file.
const harmless = () => {
  if (navigator.clipboard) navigator.clipboard.writeText = async (text) => { globalThis.copied = text; };
  navigator.share = async ({ files: [file] }) => { globalThis.shared = await file.text(); };
  globalThis.print = () => { globalThis.printed = (globalThis.printed ?? 0) + 1; };
};
await context.addInitScript(harmless);
if (chrome) await (await context.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: extension });
await watchErrors(context);
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const address = `chrome-extension://${new URL(worker.url()).host}`;

const until = async (check, what, ms = 6000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 80))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
  }
};
const watch = (page) => {
  page.on("pageerror", (e) => problems.push(`${page.url()}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${page.url()}: ${m.text()}`));
};
const app = await until(() => context.pages().find((p) => p.url().includes("app.html")), "the page after the install");
watch(app);
await app.bringToFront(); // Chrome asks no phone for a page that is not in front
await app.evaluate(harmless);
const engine = (method, ...args) => app.evaluate(async ([method, args]) => {
  const reply = await chrome.runtime.sendMessage({ to: "engine", method, args });
  if (!reply?.ok) throw new Error(reply?.error ?? "no answer");
  return reply.value;
}, [method, args]);
const spares = async () => (await engine("snapshot")).spares.keys;

const cdp = await context.newCDPSession(app);
await cdp.send("WebAuthn.enable");
async function pretend(transport, more = {}, to = cdp) {
  const { authenticatorId } = await to.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", ctap2Version: "ctap2_1", transport, hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true, ...more,
  } });
  return {
    remove: () => to.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }),
    keys: async () => (await to.send("WebAuthn.getCredentials", { authenticatorId })).credentials,
  };
}

// The real popup of the toolbar. Playwright does not know it as a page, so the browser itself
// passes everything on.
const browser = await context.browser().newBrowserCDPSession();
async function toolbar() {
  const find = async () => (await browser.send("Target.getTargets")).targetInfos.find(({ url }) => url === `${address}/popup.html`);
  await app.evaluate(() => chrome.action.openPopup());
  const { targetId } = await until(find, "the popup");
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: false });
  const answers = [];
  browser.on("Target.receivedMessageFromTarget", (from) => {
    if (from.sessionId !== sessionId) return;
    const { id, result, error } = JSON.parse(from.message);
    answers[id]?.(error ? Promise.reject(new Error(error.message)) : result);
  });
  const send = (method, params = {}) => new Promise((done) => {
    const id = answers.push(done) - 1;
    browser.send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id, method, params }) }).catch((error) => done(Promise.reject(error)));
  });
  const run = async (task, ...args) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(${task})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? "it failed in the popup");
    return result.value;
  };
  const press = (name) => until(() => run((name) => {
    const found = [...document.querySelectorAll("button")].find((one) => one.textContent.trim() === name);
    found?.click();
    return Boolean(found);
  }, name), `${name} in the popup`);
  const isGone = () => until(async () => !(await find()), "the popup closes");
  const close = async () => {
    run(() => window.close()).catch(() => undefined); // nothing comes back from there
    await isGone();
  };
  await send("WebAuthn.enable");
  return { send, run, press, close, isGone };
}

// The next question is answered as when somebody says no on the phone.
const sayNo = (what) => app.evaluate((what) => {
  const { credentials } = navigator;
  credentials[what] = async () => {
    delete credentials[what];
    throw new DOMException("The operation either timed out or was not allowed.", "NotAllowedError");
  };
}, what);
// Some managers hash the question once more when it comes over a QR code.
const hashAgain = () => app.evaluate(() => {
  const { credentials } = navigator;
  const hash = (x) => crypto.subtle.digest("SHA-256", new Uint8Array([...new TextEncoder().encode("WebAuthn PRF\0"), ...new Uint8Array(x.buffer ?? x)]));
  credentials.get = async ({ publicKey }) => {
    delete credentials.get;
    const { first, second } = publicKey.extensions.prf.eval;
    return credentials.get({ publicKey: { ...publicKey, extensions: { prf: { eval: { first: await hash(first), second: await hash(second) } } } } });
  };
});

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
    stopped = name.startsWith("*");
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 6).join("\n      ")}`);
    if (shots) await app.screenshot({ path: join(shots, `fail-spares-${name.replace(/\W+/g, "-")}.png`) }).catch(() => {});
  }
}
const shot = async (page, name) => shots && (await page.waitForTimeout(350), await page.screenshot({ path: join(shots, `${name}.png`), fullPage: true }));

// Whether a thumb and an eye get along with the screen, on every kind of phone.
async function holds(page, what) {
  const was = page.viewportSize();
  const wrong = [];
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [[320, 568], [360, 640], [393, 852], [852, 393], [768, 1024], [1280, 940]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(60);
    // What only a thumb needs does not count where there is a mouse, and there a box scrolls,
    // not the page.
    wrong.push(...(await page.evaluate(measure)).filter((said) => width < 860 || !/iPhone|is only|end of the page/.test(said)).map((said) => `${what} at ${width}x${height}: ${said}`));
  }
  await page.emulateMedia({ reducedMotion: null });
  await page.setViewportSize(was);
  assert.deepEqual(wrong, []);
}

const button = (name, within = app) => within.getByRole("button", { name, exact: true });
const phone = app.getByRole("region", { name: "Your phone" });
const paper = app.getByRole("region", { name: "Paper" });
const hello = app.getByRole("region", { name: "Windows Hello" });
const dialog = app.locator("dialog[open]");
const choose = async (password) => {
  await app.getByLabel("New master password", { exact: true }).fill(password);
  await app.getByLabel("Type it again").fill(password);
};
const turnOnHello = async (password) => {
  await button("Set up").click();
  await dialog.getByLabel("Master password").fill(password);
  await button("Turn it on", dialog).click();
  await dialog.waitFor({ state: "detached" });
  assert.ok((await engine("snapshot")).device);
};
const codeIn = async (where) => (await where.locator(".code-block span").allInnerTexts()).join("-");
const unlock = async (password) => {
  await app.getByLabel("Master password", { exact: true }).fill(password);
  await button("Unlock").click();
};
// The next question of the browser stays open, so that a test sees whether it is taken back.
const holdOn = (what) => app.evaluate((what) => {
  const { credentials } = navigator;
  globalThis.held = undefined;
  credentials[what] = ({ signal }) => new Promise((_, no) => {
    delete credentials[what];
    globalThis.held = signal;
    signal.addEventListener("abort", () => no(signal.reason));
  });
}, what);
// The worker of CTRL may have been asleep. Then its answer comes a moment later.
const slowly = (method) => app.evaluate((method) => {
  const { runtime } = chrome;
  const { sendMessage } = runtime;
  runtime.sendMessage = async (message, ...more) => {
    if (message?.method === method) {
      runtime.sendMessage = sendMessage;
      await new Promise((done) => setTimeout(done, 400));
    }
    return sendMessage.call(runtime, message, ...more);
  };
}, method);
const neverAsked = async (what) => {
  await app.waitForTimeout(900);
  assert.equal(await app.evaluate((what) => (delete navigator.credentials[what], globalThis.held), what), undefined);
};
const asked = (what) => until(() => app.evaluate(() => globalThis.held?.aborted === false), `${what} is asked`);
const takenBack = (what) => until(() => app.evaluate(() => globalThis.held.aborted), `the question to ${what} is taken back`);
let iphone;
let code;
let phrase; // the first master password
let sheet; // when the code was made, as the paper says it

await test("* what CTRL suggests is strong by its own measure", async () => {
  await engine("setSettings", { lockAfter: 0 }); // nobody touches the keyboard here
  await button("Create my vault").click();
  for (let i = 0; i < 12; i++) {
    await app.getByRole("button", { name: /^Suggest/ }).click();
    await app.locator(".meter.strong").getByText("Strong").waitFor();
    assert.equal(await app.locator(".meter i").evaluate((bar) => bar.style.width), "100%");
  }
  phrase = await app.locator("code.phrase").innerText();
  await app.getByLabel("Type it again").fill(phrase);
  await holds(app, "the master password");
  await button("Create vault").click();
  await app.getByRole("heading", { name: "Keep a second key" }).waitFor();
});

await test("* a phone counts only after it has opened the vault once", async () => {
  const go = button("Continue");
  await holds(app, "the three keys");
  await shot(app, "50-keys");
  assert.ok(await go.isDisabled());
  // What it needs is said before anybody scans a code.
  for (const need of ["Right next to this computer", "Bluetooth on both", "Internet on both, any network will do"]) await phone.getByText(need, { exact: true }).waitFor();
  // One that knows passkeys but no secrets, as an iPhone before iOS 18.
  const old = await pretend("cable", { hasPrf: false });
  await button("Add my phone").click();
  await phone.getByRole("alert").getByText("iOS 18.4").waitFor();
  await old.remove();
  // One whose owner says no.
  iphone = await pretend("cable");
  await sayNo("create");
  await button("Add my phone").click();
  await phone.getByRole("alert").getByText("not confirmed").waitFor();
  await phone.getByRole("alert").getByText("It has to be right next to this computer, with Bluetooth and internet on both").waitFor();
  assert.equal(await phone.locator(".reach").count(), 0); // not twice
  await holds(app, "a phone that is too far away");
  await button("Add my phone").click();
  await phone.getByText("The key is on your phone.").waitFor();
  assert.deepEqual([await go.isDisabled(), await spares()], [true, []]);
  // Not this time either. It can be tried again, or begun anew.
  await sayNo("get");
  await button("Try it now").click();
  await phone.getByRole("alert").getByText("not confirmed").waitFor();
  await button("Start again").click();
  await button("Add my phone").click();
  await button("Try it now").click();
  await phone.getByText("has opened this vault once").waitFor();
  // The key that was made and never used is not left on the phone.
  assert.equal((await iphone.keys()).length, 1);
  assert.equal((await iphone.keys())[0].rpId, "ctrl.alt");
  const [key, ...others] = await spares();
  assert.deepEqual([others.length, key.name], [0, "on your phone"]);
  assert.ok(await go.isEnabled());
});

await test("* the code goes on paper, and no other page gets into the printer", async () => {
  await button("Print it").click();
  assert.equal(await app.evaluate(() => globalThis.printed), 1);
  await button("Show the code").click();
  code = await codeIn(paper);
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
  const seen = () => app.evaluate(() => [...document.body.children].filter((el) => el.checkVisibility()).map((el) => el.className || el.id));
  assert.ok(!(await seen()).includes("paper"));
  await app.emulateMedia({ media: "print" });
  assert.deepEqual(await seen(), ["paper"]);
  assert.equal((await app.locator(".paper code span").allInnerTexts()).join("-"), code);
  if (shots && !process.env.HEADED) await app.pdf({ path: join(shots, "51-paper.pdf"), preferCSSPageSize: true, format: "A4" });
  await app.emulateMedia({ media: "screen" });
  await button("Copy", paper).click();
  await until(() => app.evaluate(() => globalThis.copied).then((text) => text === code), "the code is copied");
  const [file] = await Promise.all([app.waitForEvent("download"), button("Save a file").click()]);
  assert.match(file.suggestedFilename(), /^ctrl-\d{4}-\d\d-\d\d\.recovery\.txt$/);
  sheet = await app.locator(".paper header span").textContent();
  assert.match(sheet, /^Made on \d+ [A-Z][a-z]+ \d{4} at \d\d:\d\d$/);
  const text = readFileSync(await file.path(), "utf8");
  assert.ok(text.includes(code) && text.includes(sheet));
  await holds(app, "the open code");
  await paper.getByLabel("I have it on paper").check();
  await paper.getByLabel("Ready").waitFor();
  assert.equal((await engine("snapshot")).spares.paper, false); // not before the person goes on
});

await test("* Windows Hello opens this vault from the first minute", async () => {
  // Without one there is only a word about it.
  await hello.getByText("This computer has none set up").waitFor();
  await pretend("internal");
  await button("Continue").click();
  await app.getByRole("heading", { name: "Bring your passwords" }).waitFor();
  await engine("save", { kind: "note", title: "Wifi", notes: "under the router", tags: [] });
  assert.equal((await engine("snapshot")).spares.paper, true);
  await app.goto(`${address}/app.html#/settings/security`);
  await app.getByRole("tab", { name: "Security All set" }).waitFor();
  await app.getByText(`${sheet}. You have it on paper`).waitFor();
  // Whoever sits down at an open vault and knows only the PIN of Windows gets no further.
  await button("Set up").click();
  await dialog.getByLabel("Master password").fill("not the password");
  await button("Turn it on", dialog).click();
  await dialog.getByRole("alert").waitFor();
  await holds(app, "the question before Windows Hello");
  assert.equal((await engine("snapshot")).device, false);
  // A yes to a question that somebody has cancelled must not count any more.
  await holdOn("create");
  await dialog.getByLabel("Master password").fill(phrase);
  await button("Turn it on", dialog).click();
  await asked("Windows");
  await button("Cancel", dialog).click();
  await takenBack("Windows");
  // The same while CTRL still looks at the password: then Windows is not asked at all.
  await holdOn("create");
  await button("Set up").click();
  await dialog.getByLabel("Master password").fill(phrase);
  await dialog.getByLabel("Master password").press("Enter");
  await app.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await neverAsked("create");
  await turnOnHello(phrase);
  // And while CTRL gets the question to Windows ready.
  const { mark } = (await engine("snapshot")).spares;
  await holdOn("get");
  await slowly("deviceChallenge");
  await button("Make a new one").click();
  await button("Use Windows Hello instead", dialog).click();
  await app.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await neverAsked("get");
  assert.equal((await engine("snapshot")).spares.mark, mark);
  await engine("lock");
  await holdOn("get");
  await slowly("deviceChallenge");
  await button("Use Windows Hello").click();
  await button("Forgot the master password").click();
  await neverAsked("get");
  await button("Back").click();
  await button("Use Windows Hello").click();
  await until(async () => (await engine("snapshot")).state === "open", "opened");
});

await test("the phone opens the vault when the master password is forgotten", async () => {
  await engine("lock");
  await button("Forgot the master password").click();
  await app.getByRole("radio", { name: "My phone" }).waitFor();
  await holds(app, "the forgotten password");
  await shot(app, "52-forgotten");
  // An easy password is refused before anybody gets up for the phone.
  await app.evaluate(() => {
    globalThis.asked = 0;
    navigator.credentials.get = async () => void globalThis.asked++;
  });
  await choose("short1");
  await button("Open with my phone").click();
  await app.getByRole("alert").getByText("at least 10 characters").waitFor();
  assert.equal(await app.evaluate(() => (delete navigator.credentials.get, globalThis.asked)), 0);
  await app.getByRole("radio", { name: "Code on paper" }).click();
  assert.equal(await app.getByRole("alert").count(), 0);
  // A computer whose Bluetooth is off reaches no phone.
  await app.evaluate(() => {
    const { getClientCapabilities } = PublicKeyCredential;
    PublicKeyCredential.getClientCapabilities = async () => (Object.assign(PublicKeyCredential, { getClientCapabilities }), { hybridTransport: false });
  });
  await app.getByRole("radio", { name: "My phone" }).click();
  await app.getByText("Turn on Bluetooth here").waitFor();
  await choose(NEXT);
  await sayNo("get");
  await button("Open with my phone").click();
  await app.getByRole("alert").getByText("not confirmed").waitFor();
  assert.equal((await engine("snapshot")).state, "locked");
  // Whoever goes back, or takes the paper after all, is not asked by the phone any more.
  for (const leave of [app.getByRole("radio", { name: "Code on paper" }), button("Back")]) {
    await holdOn("get");
    await app.getByRole("radio", { name: "My phone" }).click();
    await button("Open with my phone").click();
    await asked("the phone");
    await leave.click();
    await takenBack("the phone");
    assert.equal(await app.getByRole("alert").count(), 0);
  }
  await button("Forgot the master password").click();
  await choose(NEXT);
  await hashAgain();
  await button("Open with my phone").click();
  await button("Lock").waitFor();
  await engine("lock");
  await engine("unlock", NEXT);
});

await test("so does the code on paper", async () => {
  await engine("lock");
  await button("Forgot the master password").click();
  await app.getByRole("radio", { name: "Code on paper" }).click();
  await choose(AFTER);
  await app.getByLabel("Recovery code").fill(code.toLowerCase().replaceAll("-", " "));
  await button("Open the vault").click();
  await button("Lock").waitFor();
  await engine("lock");
  await assert.rejects(engine("unlock", NEXT));
  await engine("unlock", AFTER);
});

let backup;
await test("a new computer needs only the phone and a backup file", async () => {
  backup = join(work, "ctrl.ctrl");
  writeFileSync(backup, await engine("backup"));
  await engine("erase", AFTER);
  await button("Restore from a backup file").click();
  assert.equal(await app.getByRole("radio").count(), 0); // nobody knows yet what opens it
  await app.getByLabel("Backup file").setInputFiles(backup);
  await app.getByRole("radio", { name: "My phone" }).waitFor();
  await holds(app, "a backup");
  await choose(NEXT);
  await button("Open with my phone").click();
  await button("Lock").waitFor();
  const { items } = await engine("snapshot");
  assert.deepEqual(items.map((item) => item.title), ["Wifi"]);
});

await test("only the person adds a key on a phone or takes it away", async () => {
  await app.goto(`${address}/app.html#/settings/security`);
  await button("Try").click();
  await app.getByText("It works. This key opens your vault").waitFor();
  await button("Remove").click();
  await dialog.getByLabel("Master password").fill("not the password");
  await button("Remove", dialog).click();
  await dialog.getByRole("alert").waitFor();
  assert.equal((await spares()).length, 1);
  await dialog.getByLabel("Master password").fill(NEXT);
  await button("Remove", dialog).click();
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(await spares(), []);
  // The way back is only the paper now.
  await engine("lock");
  await button("Forgot the master password").click();
  await app.getByLabel("Recovery code").waitFor();
  assert.equal(await app.getByRole("radio").count(), 0);
  await engine("unlock", NEXT);
  await app.goto(`${address}/app.html#/settings/security`);
  await button("Add a phone").click();
  await dialog.getByLabel("Master password").fill(NEXT);
  await button("Go on", dialog).click();
  await button("Add my phone", dialog).click();
  await button("Try it now", dialog).click();
  await app.getByText("Your phone keeps a second key now").waitFor();
  assert.equal((await spares()).length, 1);
  // The same phone again says that it has one.
  await button("Add a phone").click();
  await dialog.getByLabel("Master password").fill(NEXT);
  await button("Go on", dialog).click();
  await button("Add my phone", dialog).click();
  await dialog.getByRole("alert").getByText("keeps a key to this vault already").waitFor();
  await button("Close", dialog).click();
  // Whoever closes the question while the password is looked at is asked again the next time.
  await button("Add a phone").click();
  await dialog.getByLabel("Master password").fill(NEXT);
  await dialog.getByLabel("Master password").press("Enter");
  await app.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await app.waitForTimeout(900);
  assert.equal(await dialog.count(), 0);
  await button("Add a phone").click();
  await dialog.getByLabel("Master password").waitFor();
  await button("Cancel", dialog).click();
});

await test("a question to the phone does not stay on the screen once CTRL has locked", async () => {
  // Nor once somebody has left the page.
  await holdOn("get");
  await button("Try").click();
  await asked("the phone");
  await app.goto(`${address}/app.html#/health`);
  await takenBack("the phone");
  await app.goto(`${address}/app.html#/settings/security`);
  await holdOn("get");
  await button("Try").click();
  await asked("the phone");
  await engine("lock");
  await takenBack("the phone");
  await engine("unlock", NEXT);
  await button("Add a phone").waitFor();
});

await test("whoever comes in with Windows Hello can choose a new master password", async () => {
  await turnOnHello(NEXT); // the restored vault did not have it
  await button("Change").click();
  await dialog.getByLabel("New master password").fill(AFTER);
  await button("Use Windows Hello instead", dialog).click();
  await dialog.waitFor({ state: "detached" });
  await app.getByText("The new master password counts from now on").waitFor();
  await engine("lock");
  await assert.rejects(engine("unlock", NEXT));
  await engine("unlock", AFTER);
  // The same for a new code, and the old one is of no use any more.
  await app.goto(`${address}/app.html#/today`);
  await app.goto(`${address}/app.html#/settings/security`);
  await button("Make a new one").click();
  await button("Use Windows Hello instead", dialog).click();
  await button("Show the code", dialog).click();
  const next = await codeIn(dialog);
  assert.ok(await button("Done", dialog).isDisabled());
  // The old sheet is worth nothing now, so no slip of the hand may take the new code away.
  await app.mouse.click(5, 5);
  for (const _ of "123") await app.keyboard.press("Escape"); // a browser lets a page refuse only the first
  await app.waitForTimeout(150);
  assert.deepEqual([await dialog.count(), await button("Close", dialog).count()], [1, 0]);
  await holds(app, "the new code");
  // Neither does the way back to another page.
  await app.goBack();
  await app.locator(".steps, .dial").first().waitFor();
  assert.equal(await codeIn(dialog), next);
  await dialog.getByLabel("I have it on paper").check();
  await button("Done", dialog).click();
  await engine("lock");
  await assert.rejects(engine("recover", code, NEXT));
  await engine("recover", next, NEXT);
  code = next;
  writeFileSync(backup, await engine("backup"));
});

await test("the log says it, and neither the code nor the key is left in the storage", async () => {
  const said = (await engine("activity")).map(({ did, what }) => `${did} ${what}`);
  for (const line of ["exported spare", "changed spare", "exported recovery", "changed master"]) assert.ok(said.includes(line), line);
  await app.goto(`${address}/app.html#/activity`);
  await app.getByText("made a second key on a phone").first().waitFor();
  await app.getByText("took away the second key on a phone").first().waitFor();
  const kept = await worker.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]));
  assert.ok(!kept.includes(code) && !kept.includes(code.replaceAll("-", "")));
});

await test("a vault without a way back says so until it has one", async () => {
  await engine("erase", NEXT);
  await app.goto(`${address}/app.html`);
  await button("Create my vault").click();
  await app.getByLabel("Master password", { exact: true }).fill(AFTER);
  await app.getByLabel("Type it again").fill(AFTER);
  await button("Create vault").click();
  await app.getByRole("heading", { name: "Keep a second key" }).waitFor();
  await app.reload(); // as somebody does who wants to go on later
  const step = app.getByRole("button", { name: "Keep a second key" });
  await step.waitFor();
  await holds(app, "the first day");
  await step.click();
  await app.getByText("Do you have that one on paper").waitFor();
  await holds(app, "the open question");
  await button("Make a new one").click();
  await dialog.getByLabel("Master password").fill(AFTER);
  await button("Make it", dialog).click();
  await button("Print it", dialog).click();
  const made = await app.locator(".paper header span").textContent();
  await button("Remind me later", dialog).click();
  // The date tells one sheet from the other, and it is the one on the paper.
  await app.getByText(`${made}. Do you have that one on paper`).waitFor();
  // Another device replaces it at the very moment of the click. The click is about the old one.
  await app.evaluate(() => {
    const { sendMessage } = chrome.runtime;
    chrome.runtime.sendMessage = (message, ...more) => {
      if (message?.method !== "keptCode") return sendMessage.call(chrome.runtime, message, ...more);
      chrome.runtime.sendMessage = sendMessage;
      return sendMessage.call(chrome.runtime, { ...message, args: ["the one before"] }, ...more);
    };
  });
  await button("I have it").click();
  await app.getByRole("alert").getByText("A newer code has replaced that one").waitFor();
  await app.getByText(made).waitFor();
  assert.equal((await engine("snapshot")).spares.paper, false);
  await button("I have it").click();
  await app.getByText(`${made}. You have it on paper`).waitFor();
  assert.equal(await button("I have it").count(), 0);
  await app.goto(`${address}/app.html#/today`);
  await until(() => step.isDisabled(), "the step is done");
});

const anew = async () => {
  for (const password of [AFTER, NEXT, phrase]) if (await engine("erase", password).then(() => true, () => false)) break;
  await app.goto(`${address}/app.html`);
  await button("Create my vault").click();
  await app.getByLabel("Master password", { exact: true }).fill(AFTER);
  await app.getByLabel("Type it again").fill(AFTER);
  await button("Create vault").click();
  await app.getByRole("heading", { name: "Keep a second key" }).waitFor();
};
await test("the setup ends when another window has made a newer code", async () => {
  await anew();
  await button("Print it").click();
  await paper.getByLabel("I have it on paper").check();
  const shown = app.evaluate(() => new Promise((done) => {
    let from = 0;
    new MutationObserver((_, watch) => {
      const there = document.querySelector(".said");
      if (there) from ||= performance.now();
      else if (from) done(performance.now() - from), watch.disconnect();
    }).observe(document.querySelector(".toaster"), { childList: true, subtree: true });
  }));
  await engine("newRecoveryCode", { password: AFTER });
  await app.getByText("Another window or device has made a newer recovery code").waitFor();
  await app.getByRole("button", { name: "Keep a second key" }).waitFor(); // on Today
  assert.equal((await engine("snapshot")).spares.paper, false);
  const time = await shown;
  assert.ok(time > 3500, `ten words stay for ${Math.round(time)} ms, and nobody reads that fast`);
});

// The page hears nothing until it wakes, as a tab that the browser has put to sleep.
const sleep = () => app.evaluate(() => {
  const { sendMessage } = chrome.runtime;
  const awake = new Promise((done) => { globalThis.wake = () => { chrome.runtime.sendMessage = sendMessage; done(); }; });
  chrome.runtime.sendMessage = async (message, ...more) => {
    if (message?.method === "snapshot") await awake;
    return sendMessage.call(chrome.runtime, message, ...more);
  };
});
await test("a code is gone with the next lock, and whoever had it goes on", async () => {
  const lost = app.getByText("CTRL locked before you had the code");
  const gone = async (shown) => {
    await lost.waitFor();
    await app.getByText("Do you have that one on paper").waitFor();
    assert.equal(await dialog.count(), 0);
    const page = await app.evaluate(() => document.documentElement.outerHTML);
    assert.ok(!shown.split("-").some((part) => page.includes(part)), "the code is still there");
  };
  // Whoever passes by later finds neither the code nor a way to use it.
  await anew();
  await button("Show the code").click();
  let shown = await codeIn(paper);
  await engine("lock");
  await unlock(AFTER);
  await gone(shown);
  // A new one from the settings lives no longer.
  await button("Make a new one").click();
  await dialog.getByLabel("Master password").fill(AFTER);
  await button("Make it", dialog).click();
  await button("Show the code", dialog).click();
  shown = await codeIn(dialog);
  await engine("lock");
  await unlock(AFTER);
  await gone(shown);
  // The page slept, and somebody else has opened CTRL in the meantime.
  await anew();
  await button("Show the code").click();
  shown = await codeIn(paper);
  await sleep();
  await engine("lock");
  await engine("unlock", AFTER);
  await app.evaluate(() => globalThis.wake());
  await gone(shown);
  await button("Add a phone").click();
  await dialog.getByLabel("Master password").fill(AFTER);
  await button("Go on", dialog).click();
  await button("Add my phone", dialog).waitFor(); // from here on nobody is asked who it is
  await sleep();
  await engine("lock");
  await engine("unlock", AFTER);
  await app.evaluate(() => globalThis.wake());
  await dialog.waitFor({ state: "detached" });
  // With the tick, or with a phone, there is nothing to make again.
  await anew();
  await button("Print it").click();
  await paper.getByLabel("I have it on paper").check();
  await engine("lock");
  await unlock(AFTER);
  await app.getByRole("heading", { name: "Bring your passwords" }).waitFor();
  await until(async () => (await engine("snapshot")).spares.paper, "the tick is kept");
  await anew();
  await button("Add my phone").click();
  await button("Try it now").click();
  await phone.getByText("has opened this vault once").waitFor();
  await engine("lock");
  await unlock(AFTER);
  await app.getByRole("heading", { name: "Bring your passwords" }).waitFor();
  assert.deepEqual([(await spares()).length, (await engine("snapshot")).spares.paper, await lost.count()], [1, false, 0]);
  // But a sheet from before is worth nothing once there is a newer code, so that one is missed.
  await app.goto(`${address}/app.html#/settings/security`);
  await button("Make a new one").click();
  await dialog.getByLabel("Master password").fill(AFTER);
  await button("Make it", dialog).click();
  await button("Show the code", dialog).click();
  shown = await codeIn(dialog);
  await app.goBack();
  await engine("lock");
  await unlock(AFTER);
  await gone(shown);
  // What was said about the open vault does not stay on the locked screen.
  await engine("lock");
  await app.getByLabel("Master password").waitFor();
  await lost.waitFor({ state: "detached", timeout: 1000 });
});

await test("Windows Hello alone does not finish a new vault", async () => {
  await anew();
  await button("Turn it on", hello).click();
  await hello.getByLabel("Ready").waitFor();
  assert.ok((await engine("snapshot")).device);
  await app.getByText("Windows Hello is gone on the day this computer is").waitFor();
  assert.ok(await button("Continue").isDisabled());
  await holds(app, "Windows Hello alone");
  await button("Print it").click();
  await paper.getByLabel("I have it on paper").check();
  await button("Continue").click();
  await app.getByRole("heading", { name: "Bring your passwords" }).waitFor();
});

await test("Windows Hello asks from the popup of the toolbar, and no window opens beside it", async () => {
  await anew();
  // A window would ask the real Windows, on the screen of whoever runs this.
  await context.addInitScript(() => { if (location.search.includes("device")) navigator.credentials.get = () => new Promise(() => {}); });
  const windows = () => app.evaluate(async () => (await chrome.windows.getAll()).map(({ type, left, width }) => ({ type, middle: left + width / 2 })));
  // Where the browser puts a new one. Playwright gives it another size right after that.
  await app.evaluate(() => chrome.windows.onCreated.addListener(({ type, left, width }) => void (globalThis.made = { type, middle: left + width / 2 })));
  let popup = await toolbar();
  // A pretended reader is there for one page only, so this popup gets its own, with a key in it.
  await pretend("internal", {}, popup);
  await popup.run(async (password) => {
    const [salt, challenge] = [1, 2].map(() => crypto.getRandomValues(new Uint8Array(32)));
    const extensions = { prf: { eval: { first: salt } } };
    const { rawId } = await navigator.credentials.create({ publicKey: {
      challenge, extensions, rp: { name: "CTRL" }, user: { id: challenge.slice(16), name: "CTRL vault", displayName: "CTRL vault" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
    } });
    const made = await navigator.credentials.get({ publicKey: { challenge, extensions, allowCredentials: [{ type: "public-key", id: rawId, transports: ["internal"] }], userVerification: "required" } });
    const [id, question, secret] = [rawId, salt, made.getClientExtensionResults().prf.results.first].map((bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))));
    const reply = await chrome.runtime.sendMessage({ to: "engine", method: "enableDevice", args: [id, question, secret, { password }] });
    if (!reply.ok) throw new Error(reply.error);
  }, AFTER);
  const before = await windows();
  await engine("lock");
  await popup.press("Use Windows Hello");
  await until(async () => (await engine("snapshot")).state === "open", "it opens the vault");
  await until(() => popup.run(() => document.activeElement?.getAttribute("aria-label") === "Search"), "the popup goes on with the open vault");
  assert.deepEqual(await windows(), before);

  // On some system the question itself could close the popup, and then no answer ever comes back.
  await engine("lock");
  const closes = async () => {
    await popup.run(() => void (navigator.credentials.get = async () => new Promise(() => window.close())));
    await popup.press("Use Windows Hello");
    await popup.isGone();
    assert.deepEqual(await windows(), before);
    popup = await toolbar();
  };
  const asksInWindow = async () => {
    const [small] = await Promise.all([context.waitForEvent("page", (page) => page.url().endsWith("popup.html?window&device")), popup.press("Use Windows Hello")]);
    await popup.isGone();
    assert.deepEqual(await app.evaluate(() => globalThis.made), { type: "popup", middle: before[0].middle });
    await small.close();
    popup = await toolbar();
  };
  const next = async () => {
    await popup.close();
    popup = await toolbar();
  };
  const later = async (ms) => {
    await app.evaluate((ms) => localStorage.setItem("asked-in-popup", Number(localStorage.getItem("asked-in-popup")) - ms), ms);
    await next();
  };
  await closes();
  await asksInWindow();
  await later(60_000);
  await closes();
  await later(23 * 3_600_000); // twice in a row, so it stays like that for a day
  await asksInWindow();
  await later(3_600_000);

  // A popup that stays open with its question is fine, and all that is forgotten.
  await popup.run(() => void (navigator.credentials.get = async () => new Promise(() => void (globalThis.times = (globalThis.times ?? 0) + 1))));
  await popup.press("Use Windows Hello");
  await until(() => popup.run(() => globalThis.times), "it asks");
  // It says that Windows asks, and whoever has no patience cannot ask twice.
  const says = () => popup.run(() => [...document.querySelectorAll("button")].filter((one) => one.textContent.includes("Windows Hello")).map((one) => [one.textContent.trim(), one.disabled]));
  assert.deepEqual(await says(), [["Waiting for Windows Hello", true]]);
  await until(() => popup.run(() => !localStorage.length), "nothing is kept");
  assert.deepEqual([await popup.run(() => globalThis.times), await windows()], [1, before]);
  // Whoever goes back to the page then and comes again is asked in the popup again.
  await next();
  await popup.run(() => void (navigator.credentials.get = async () => { throw new DOMException("no", "NotAllowedError"); }));
  await popup.press("Use Windows Hello");
  await until(() => popup.run(() => document.querySelector("[role=alert]")?.textContent.includes("That was not confirmed")), "a no comes back to the popup");
  assert.deepEqual([await popup.run(() => localStorage.length), await windows()], [0, before]);
  await popup.close();
  await app.bringToFront();
});

await test("while Windows asks, the button says so, and the password opens the vault all the same", async () => {
  await anew();
  await button("Turn it on", hello).click();
  await hello.getByLabel("Ready").waitFor();
  for (const first of ["not this one", AFTER]) {
    await engine("lock");
    await app.getByLabel("Master password", { exact: true }).waitFor();
    await holdOn("get");
    await button("Use Windows Hello").click();
    await asked("Windows Hello");
    assert.ok(await button("Waiting for Windows Hello").isDisabled());
    await unlock(first);
    await takenBack("Windows Hello");
    if (first !== AFTER) {
      await app.getByText("That did not open the vault").waitFor();
      await button("Use Windows Hello").waitFor(); // and it can be asked again
      await unlock(AFTER);
    }
    await until(async () => (await engine("snapshot")).state === "open", "the password opens it");
  }
});

// Whoever keeps several can lose the others: each one opens the vault alone.
const [mine, sheetOf, face] = ["the phone", "the paper", "Windows Hello"];
for (const kept of [[mine], [sheetOf], [mine, sheetOf], [mine, face], [sheetOf, face], [mine, sheetOf, face], []])
  await test(`with ${kept.join(", ") || "nothing"}${kept.length ? ", each one opens the vault alone" : " kept, nobody goes on"}`, async () => {
    await anew();
    if (kept.includes(mine)) {
      await iphone.remove(); // a pretended one has room for three keys
      iphone = await pretend("cable");
      await button("Add my phone").click();
      await button("Try it now").click();
      await phone.getByText("has opened this vault once").waitFor();
    }
    if (kept.includes(face)) {
      await button("Turn it on", hello).click();
      await hello.getByLabel("Ready").waitFor();
    }
    let own;
    if (kept.includes(sheetOf)) {
      await button("Show the code").click();
      own = await codeIn(paper);
      await paper.getByLabel("I have it on paper").check();
    }
    assert.equal(await button("Continue").isEnabled(), kept.length > 0);
    if (!kept.length) return;
    await button("Continue").click();
    await app.getByRole("heading", { name: "Bring your passwords" }).waitFor();
    await engine("save", { kind: "note", title: "Router", notes: "under it", tags: [] });
    for (const key of kept) {
      await engine("lock");
      if (key === face) await button("Use Windows Hello").click();
      else {
        await button("Forgot the master password").click();
        if (kept.includes(mine)) await app.getByRole("radio", { name: key === mine ? "My phone" : "Code on paper" }).click();
        await choose(AFTER);
        if (key === sheetOf) await app.getByLabel("Recovery code").fill(own);
        await button(key === mine ? "Open with my phone" : "Open the vault").click();
      }
      await until(async () => (await engine("snapshot")).state === "open", `${key} opens it`);
      assert.deepEqual((await engine("snapshot")).items.map((item) => item.title), ["Router"]);
    }
    // The lock comes while the key still turns. Then the first screen is there again, without the code.
    await engine("lock");
    await button("Forgot the master password").waitFor();
    const page = await app.evaluate(() => [document.documentElement.outerHTML, ...[...document.querySelectorAll("input")].map((field) => field.value)].join(" "));
    assert.ok(!own?.split("-").some((part) => page.includes(part)), "the code is still there");
  });

await test("the phone version opens the same backup with the code and says where the phone helps", async () => {
  const types = { js: "text/javascript", css: "text/css", html: "text/html", woff2: "font/woff2", png: "image/png", webmanifest: "application/manifest+json" };
  const web = createServer((q, r) => {
    const file = join(built, "web", new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
    existsSync(file) ? r.writeHead(200, { "content-type": types[file.split(".").pop()] ?? "" }).end(readFileSync(file)) : r.writeHead(404).end();
  });
  await new Promise((done) => web.listen(0, "127.0.0.1", done));
  const browser = await chromium.launch({ channel, headless: !process.env.HEADED, args: ["--mute-audio"] });
  const take = async () => {
    const pocket = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: "light" });
    await pocket.addInitScript(harmless);
    pocket.setDefaultTimeout(9000);
    const page = await pocket.newPage();
    watch(page);
    await page.goto(`http://127.0.0.1:${web.address().port}/`);
    return page;
  };
  try {
    const page = await take();
    await button("Restore from a backup file", page).click();
    await page.getByLabel("Backup file").setInputFiles(backup);
    await page.getByText("in the CTRL extension on a computer").waitFor();
    assert.equal(await page.getByRole("radio").count(), 0);
    await holds(page, "a backup on a phone");
    await page.getByLabel("Recovery code").fill(code);
    await page.getByLabel("New master password", { exact: true }).fill(AFTER);
    await page.getByLabel("Type it again").fill(AFTER);
    await button("Open the vault", page).click();
    await page.locator(".dial").first().waitFor();
    // A vault that begins there has the paper and the face, and no button for a phone.
    const fresh = await take();
    await button("Create my vault", fresh).click();
    await fresh.getByLabel("Master password", { exact: true }).fill(AFTER);
    await fresh.getByLabel("Type it again").fill(AFTER);
    await button("Create vault", fresh).click();
    await fresh.getByRole("heading", { name: "Keep a second key" }).waitFor();
    assert.equal(await fresh.getByRole("region", { name: "Your phone" }).count(), 0);
    await holds(fresh, "the keys on a phone");
    await shot(fresh, "53-keys-phone");
    await button("Save or print", fresh).click();
    assert.match(await until(() => fresh.evaluate(() => globalThis.shared), "the phone gets the file"), /^CTRL recovery code\r\nMade on /);
    await fresh.getByLabel("I have it on paper").check();
    await button("Continue", fresh).click();
    await fresh.getByRole("heading", { name: "Bring your passwords" }).waitFor();
  } finally {
    await browser.close();
    web.close();
    web.closeAllConnections();
  }
});

await context.close();
problems.push(...errors);
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`\n${passed} passed`);
if (problems.length) {
  console.log(`\nProblems:\n${problems.join("\n")}`);
  process.exit(1);
}

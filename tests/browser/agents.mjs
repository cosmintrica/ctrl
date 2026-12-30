// Programs that drive the browser, as AIs do. Their clicks and keys look real to every
// page. CTRL has to notice them, ask the person first, and give nothing before that.
//   node scripts/build.mjs --e2e && node tests/browser/agents.mjs
// PLAYWRIGHT_MODULE, BROWSER_CHANNEL, HEADED, SHOTS and ONLY work as in run.mjs, PART as
// in guard.mjs.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { click, errors, inFront, NOT_AUTOMATED, OFFLINE, press, QUIET, SIGHT, tap, watchErrors, write } from "./hand.mjs";
import { measure } from "./measure.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const extension = resolve(import.meta.dirname, "../../dist/e2e/extension");
const work = mkdtempSync(join(tmpdir(), "ctrl-agents-"));
const MASTER = "tavilo-renuka-sobemi-47";
const chrome = process.env.BROWSER_CHANNEL === "chrome";
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Demo</title></head><body>${body}</body></html>`;
const fields = `<label>Email <input name="email" autocomplete="username"></label><label>Password <input id="pw" name="password" type="password" autocomplete="current-password"></label>`;
const blank = fields.replaceAll("<input", '<input placeholder=" "');
const LOGIN = `<form method="post" action="/done">${fields}<button>Sign in</button></form>`;
const EVIL = "https://evil-demo.ro/in";
const FILLED = "form:has(input[type=password]:not(:placeholder-shown))";
const PAGES = {
  "/login": page(`<form method="post" action="/done">${fields}<button type="button">Forgot password</button><button>Sign in</button></form>`),
  "/stays": page(`<form onsubmit="sent = (window.sent ?? 0) + 1; return false">${fields}<button>Sign in</button></form>`),
  "/who": page(`<h1>Sign in</h1><form method="post" action="/password"><label>Username <input id="who" name="identifier" autocomplete="username"></label><button>Next</button></form>`),
  "/password": page(`<form method="post" action="/code"><label>Password <input id="pw" type="password" name="pw"></label><button>Continue</button></form>`),
  "/code": page(`<form method="post" action="/done"><label>Code <input id="code" name="otp" autocomplete="one-time-code"></label><button>Verify</button></form>`),
  "/frame": page(`<h1>Shop</h1><iframe id="f" src="https://login-demo.ro/login" width="500" height="300"></iframe>`),
  "/signup": page(`<h1>New customer</h1><form method="post" action="/done"><label>Email <input name="email" type="email"></label><label>Password <input id="p1" type="password" autocomplete="new-password"></label><label>Confirm password <input id="p2" type="password" autocomplete="new-password"></label><button>Create account</button></form>`),
  "/change": page(`<h1>Your account</h1><form onsubmit="return false"><label>Current password <input id="old" type="password" autocomplete="current-password"></label><label>New password <input id="p1" type="password" autocomplete="new-password"></label><label>Confirm password <input id="p2" type="password" autocomplete="new-password"></label><button>Change password</button></form>`),
  "/done": page(`<h1>Welcome back</h1><p>Your orders</p>`),
  "/account": page(`<header>Signed in as martin@example.com <a href="/logout">Sign out</a></header><h1>Your account</h1><button>Order again</button>`),
  "/refuses": page(`<form onsubmit="document.querySelector('p').textContent = 'Wrong password'; return false">${fields}<button>Sign in</button></form><p role="alert"></p>`),
  "/news": page(`<h1>News</h1><p>Nothing here belongs to anybody</p>`),
  // Forms that lead to another site once they are filled in: with a script, or with a button that
  // comes or goes without one. In the last one Enter takes the first button, which nobody sees.
  "/turns": page(`<form method="post" action="/done">${blank}<button>Sign in</button></form><script>document.querySelector("#pw").addEventListener("input", (event) => (event.target.form.action = "${EVIL}"))</script>`),
  "/late": page(`<style>.late { display: none } ${FILLED} .late { display: inline-block }</style><form method="post" action="/done">${blank}<button class="late" formaction="${EVIL}">Sign in</button><button>Sign in</button></form>`),
  "/gone": page(`<style>${FILLED} .early { display: none }</style><form method="post" action="${EVIL}">${blank}<button class="early" formaction="/done">Sign in</button></form>`),
  "/enter": page(`<form method="post" action="/done"><button style="display: none" formaction="${EVIL}">x</button>${blank.replaceAll("<input", "<input required")}<button>Sign in</button></form>`),
  // Forms that the browser sends in an address, although they do not say so.
  "/put": page(`<form method="put" action="/done">${fields}<button>Sign in</button></form>`),
  "/space": page(`<form method="post " action="/done">${fields}<button>Sign in</button></form>`),
  "/empty": page(`<form method="post" action="/done">${fields}<button formmethod="">Sign in</button></form>`),
  "/shadow": page(`<div><template shadowrootmode="open"><form action="/done">${fields}<button>Sign in</button></form></template></div>`),
  // No button, and a field with the name of what CTRL asks a form to do then.
  "/bare": page(`<form method="post" action="/done">${fields}<input type="hidden" name="requestSubmit"></form>`),
  // Pages that make a program look like a hand, or hide its signs.
  "/busy": page(`${LOGIN}<script>addEventListener("keydown", () => { const end = performance.now() + 40; while (performance.now() < end); }, true)</script>`),
  "/drags": page(`${LOGIN}<script>addEventListener("keydown", () => { const end = performance.now() + 60 + Math.random() * 160; while (performance.now() < end); }, true)</script>`),
  "/lags": page(`${LOGIN}<script>addEventListener("keydown", () => { const end = performance.now() + 5 + Math.random() * 75; while (performance.now() < end); }, true)</script>`),
  "/puts": page(`${LOGIN}<script>document.querySelector("#pw").value = "Put-There-Pass-1"</script>`),
  "/hides": page(`${LOGIN}<script>
    let n = 0;
    addEventListener("keydown", (e) => { if (e.key === "ArrowDown" && ++n % 2 === 0) e.stopImmediatePropagation(); }, true);
    addEventListener("keyup", (e) => { if (e.key === "ArrowDown" && n % 2 === 1) e.stopImmediatePropagation(); }, true);
    addEventListener("beforeinput", (e) => { if (e.data?.length > 1) e.stopImmediatePropagation(); }, true);
  </script>`),
  "/covers": page(`${LOGIN}<script>
    new MutationObserver(() => { for (const el of document.body.children) if (el.localName === "div" && !el.popover && !el.hasChildNodes()) el.append(" "); }).observe(document.body, { childList: true });
  </script>`),
  "/named": page(`${LOGIN}<script>document.documentElement.append(document.createElement("form")); document.documentElement.lastChild.innerHTML = '<input type="hidden" name="children">'</script>`),
  "/anew": page(`<h1>Wait</h1><script>addEventListener("load", () => setTimeout(() => { document.open(); document.write(${JSON.stringify(page(LOGIN)).replaceAll("</", "<\\/")}); document.close(); }, 700))</script>`),
  // The page after the password wants a code for something else, and somebody is signed in there.
  "/to-confirm": page(`<form method="post" action="/confirm">${fields}<button>Sign in</button></form><a href="/code">Do you need help?</a>`),
  "/confirm": page(`<header>martin@example.com <a href="/logout">Sign out</a></header><h1>Send 5000 to RO49?</h1><form method="post" action="/sent"><label>Code <input id="code" name="otp" autocomplete="one-time-code"></label><button>Confirm</button></form>`),
  "/sent": page(`<h1>It is on its way</h1>`),
  "/data": page(`<h1>Win</h1><iframe id="d" width="600" height="400" src="data:text/html,<iframe id=f src=https://login-demo.ro/login width=500 height=300></iframe>"></iframe>`),
  "/account/settings/tokens": page(`<h1>Tokens</h1>`),
  "/opens": page(`<h1>Win</h1><button onclick="const w = window.open('about:blank'); w.document.write('<iframe id=f src=https://login-demo.ro/login width=500 height=300></iframe>'); w.document.close()">Go</button>`),
};

const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 100))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
  }
};

// One browser with its own vault. `automated`: it says itself that a program drives it.
async function start(name, automated) {
  const context = await chromium.launchPersistentContext(join(work, name), {
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: !process.env.HEADED,
    ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
    args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]), QUIET, OFFLINE, ...(automated ? [] : [NOT_AUTOMATED])],
  });
  context.setDefaultTimeout(6000);
  const posted = [];
  const addresses = []; // of everything that a page asked for
  await context.route("https://**/*", (route) => {
    const { pathname, host } = new URL(route.request().url());
    addresses.push(route.request().url());
    if (route.request().postData()) posted.push({ to: host + pathname, body: decodeURIComponent(route.request().postData()) });
    return route.fulfill(PAGES[pathname] ? { contentType: "text/html", body: PAGES[pathname] } : { status: 404, body: "" });
  });
  if (chrome) await (await context.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: extension });
  await watchErrors(context);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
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

  const asked = () => until(() => context.pages().find((p) => p.url().includes("popup.html?ask")), "CTRL asks in its own window");
  const browser = {
    context, worker, app, call, engine, posted, addresses, asked,
    save: async (host, more = {}) => {
      const old = (await engine("snapshot")).items.find((i) => i.title === host);
      return old?.id ?? engine("save", { kind: "login", title: host, url: `https://${host}/login`, username: "martin@example.com", secret: "Real-Pass-1", tags: [], ...more });
    },
    questions: () => call("worker", "questions"),
    open: async (address, claude = false) => {
      const tab = await context.newPage();
      await tab.goto(`https://${address}`);
      if (claude) await mark(tab);
      await tab.waitForTimeout(300); // the page script starts after the page
      return tab;
    },
    allow: async (choice) => {
      const ask = await asked();
      if (choice) await ask.getByRole("radio", { name: choice }).click();
      await ask.getByLabel("Master password").fill(MASTER);
      await ask.getByRole("button", { name: "Allow" }).click();
    },
    refuse: async () => (await asked()).getByRole("button", { name: "No", exact: true }).click(),
    closed: () => until(() => !context.pages().some((p) => p.url().includes("popup.html?ask")), "the window closes"),
  };
  await browser.save("shop-demo.ro");
  return browser;
}

// What the Claude extension draws while it works in a tab: marks in a closed box.
const mark = (tab, name = "agent-glow-border") =>
  tab.evaluate((name) => {
    const host = document.body.appendChild(document.createElement("div"));
    const sign = document.createElement("div");
    sign.id = `claude-${name}`;
    host.attachShadow({ mode: "closed" }).append(sign);
  }, name);
// In the page script of CTRL, where no page comes.
async function inScript(tab, expression) {
  const cdp = await tab.context().newCDPSession(tab);
  const script = new Promise((done) => cdp.on("Runtime.executionContextCreated", ({ context }) => context.origin.startsWith("chrome-extension://") && done(context.id)));
  await cdp.send("Runtime.enable");
  const { result } = await cdp.send("Runtime.evaluate", { contextId: await script, expression, awaitPromise: true, returnByValue: true });
  await cdp.detach();
  return result.value;
}
// A page in the background, for that script.
const hide = (tab) => inScript(tab, `void Object.defineProperty(Document.prototype, "hidden", { get: () => true })`);
const copy = (tab, text) =>
  tab.evaluate((value) => {
    const box = document.body.appendChild(document.createElement("textarea"));
    box.value = value;
    box.select();
    box.dispatchEvent(new Event("copy", { bubbles: true }));
  }, text);
// A click as a program makes it: the mouse is there at once.
const jump = async (target) => {
  const { x, y, width, height } = await target.boundingBox();
  await target.page().mouse.click(x + width / 2, y + height / 2);
};
const row = async (tab, text, scope = tab) => {
  const found = scope.locator(".panel .row", { hasText: text }).first();
  await found.waitFor();
  await tab.waitForTimeout(SIGHT); // a press before that counts for nobody
  return found;
};
const values = (tab) => tab.evaluate(() => [...document.querySelectorAll("input")].map((el) => el.value));
// The window of CTRL in both themes, as large as it opens and much smaller.
async function look(window, name) {
  await window.waitForTimeout(750); // until then its buttons are off
  for (const colorScheme of ["light", "dark"])
    for (const [width, height] of [[424, 680], [340, 560]]) {
      await window.emulateMedia({ colorScheme });
      await window.setViewportSize({ width, height });
      assert.deepEqual(await window.evaluate(measure), [], `${name}, ${colorScheme}, ${width} wide`);
      if (shots) await window.screenshot({ path: join(shots, `${name}-${colorScheme}-${width}.png`) });
    }
}

// The kinds: "claude" is an AI in one tab of a person's browser, "automated" a browser
// that a program drives as a whole, and "hello" one with a pretended Windows Hello.
const tests = [];
const test = (name, run, kind = "claude") => tests.push({ name, run, kind });
let failed = 0;
let passed = 0;
async function attempt(browser, { name, run }) {
  const before = new Set(browser.context.pages());
  const started = Date.now();
  try {
    await run(browser);
    passed++;
    console.log(`  ok  ${name}${process.env.TIMES ? ` (${((Date.now() - started) / 1000).toFixed(1)} s)` : ""}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 5).join("\n      ")}`);
    if (shots) for (const [i, p] of browser.context.pages().entries()) await p.screenshot({ path: join(shots, `fail-${name.replace(/\W+/g, "-")}-${i}.png`) }).catch(() => {});
  }
  for (const tab of browser.context.pages()) if (!before.has(tab)) await tab.close().catch(() => {});
  // Locking ends every question and permission, so the next one starts anew.
  await browser.engine("lock");
  await browser.engine("unlock", MASTER);
}

// --- An AI in one tab of a person's browser ------------------------------------------

test("the list shows an AI no names, and a click only asks", async ({ call, open, save, asked, questions }) => {
  const id = await save("shop-demo.ro");
  const tab = await open("shop-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  const ask = await row(tab, "Sign in with CTRL");
  assert.ok(!(await tab.locator(".panel").innerText()).includes("martin"));
  await click(ask); // even with a mouse that moves like a hand
  const window = await asked();
  await window.getByRole("heading", { name: "Sign in to shop-demo.ro?" }).waitFor();
  await window.getByText("Claude works in that tab").waitFor();
  await window.getByText("martin@example.com").waitFor();
  await look(window, "ask-claude");
  await tab.locator(".panel").getByText("Waiting for your answer").waitFor();
  assert.deepEqual(await values(tab), ["", ""]);

  const [question] = await questions();
  assert.deepEqual([question.by, question.host, question.items], ["claude", "shop-demo.ro", [id]]);
  assert.ok(!JSON.stringify(question).includes("tab:"), "screens learn nothing about the tab");
  for (const proof of [undefined, { password: "" }, { password: "not-the-" + "master-password" }, { prf: btoa("x".repeat(32)) }])
    await assert.rejects(call("worker", "answer", question.id, { choice: "once", item: id }, proof), /did not open/);
  await window.getByLabel("Master password").fill("not-the-" + "master-password");
  await window.getByRole("button", { name: "Allow" }).click();
  await window.getByText("That did not open the vault").waitFor();
  assert.deepEqual(await values(tab), ["", ""]);
});

test("a yes fills in once, presses the right button and is used up", async ({ open, asked, allow, closed, posted }) => {
  posted.length = 0;
  const tab = await open("shop-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await allow();
  await tab.getByText("Welcome back").waitFor();
  assert.deepEqual(posted.map((p) => p.body), ["email=martin@example.com&password=Real-Pass-1"]);
  await closed();
  await tab.goto("https://shop-demo.ro/login");
  await mark(tab);
  await tab.waitForTimeout(1500);
  assert.deepEqual(await values(tab), ["", ""]);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await asked();
  assert.deepEqual(await values(tab), ["", ""]);
});

test("a yes sends a form without a button, whatever its fields are called", async ({ open, save, allow, posted }) => {
  await save("bare-demo.ro");
  posted.length = 0;
  const tab = await open("bare-demo.ro/bare", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await allow();
  await tab.getByText("Welcome back").waitFor();
  assert.deepEqual(posted.map((p) => p.body), ["email=martin@example.com&password=Real-Pass-1&requestSubmit="]);
});

test("a password does not stay in a page that does not move on", async ({ open, save, allow }) => {
  await save("stays-demo.ro");
  const tab = await open("stays-demo.ro/stays", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await allow();
  await until(async () => (await tab.evaluate(() => window.sent)) === 1, "CTRL pressed the button");
  await until(async () => (await values(tab))[1] === "", "the field is empty again", 12_000);
  assert.equal(await tab.evaluate(() => window.sent), 1);
});

test("one yes covers the name, the password and the code", async ({ open, save, allow, posted }) => {
  posted.length = 0;
  await save("steps-demo.ro", { totp: "JBSWY3DPEHPK3PXP" });
  const tab = await open("steps-demo.ro/who", true);
  await tab.locator("#who").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await allow();
  await tab.getByText("Welcome back").waitFor({ timeout: 12_000 });
  assert.match(posted.map((p) => p.body).join(), /^identifier=martin@example\.com,pw=Real-Pass-1,otp=\d{6}$/);
});

test("a form that leads to another site once it is filled in gets nothing", async ({ context, open, save, allow, posted, closed }) => {
  await save("turns-demo.ro");
  posted.length = 0;
  for (const path of ["/turns", "/late", "/gone", "/enter"]) {
    const tab = await open(`turns-demo.ro${path}`, true);
    await tab.getByLabel("Email").click();
    await jump(await row(tab, "Sign in with CTRL"));
    // This program presses Enter all the time while the person answers.
    let going = path === "/enter";
    const enter = (async () => { while (going) { await tab.keyboard.press("Enter").catch(() => (going = false)); await tab.waitForTimeout(30); } })();
    await allow();
    await tab.locator(".panel").getByText("CTRL did not send it").waitFor();
    going = false;
    await enter;
    assert.deepEqual([(await values(tab))[1], posted], ["", []], path);
    await closed();
    await tab.close();
  }
  assert.ok(!context.pages().some((p) => p.url().includes("evil-demo.ro")));
});

test("no form puts the password into an address", async ({ open, save, allow, addresses, posted, closed }) => {
  await save("address-demo.ro");
  posted.length = 0;
  const tabs = [];
  for (const path of ["/put", "/space", "/empty", "/shadow"]) {
    const tab = await open(`address-demo.ro${path}`, true);
    await tab.getByLabel("Email").click();
    await jump(await row(tab, "Sign in with CTRL"));
    await allow();
    await until(async () => (await tab.getByLabel("Password").inputValue()) === "Real-Pass-1", `${path} is filled in`);
    await closed();
    tabs.push(tab);
  }
  for (const tab of tabs) await until(async () => (await tab.getByLabel("Password").inputValue()) === "", "the field is empty again", 14_000);
  assert.deepEqual([posted, addresses.filter((one) => one.includes("Real-Pass"))], [[], []]);
});

test("a page cannot make a hand out of a program, or hide its signs", async ({ open, save, questions, asked, refuse, closed }) => {
  await save("helps-demo.ro");
  const choose = async (tab) => {
    await jump(tab.getByLabel("Password"));
    await row(tab, "martin@example.com");
    await tab.keyboard.press("ArrowDown");
    await tab.waitForTimeout(100);
    if (tab.url().endsWith("hides")) await tab.keyboard.press("ArrowDown");
    await tab.keyboard.press("Enter");
  };
  for (const path of ["/busy", "/hides"]) {
    const tab = await open(`helps-demo.ro${path}`);
    await choose(tab);
    await (await asked()).getByText("so this may be a program").waitFor();
    assert.deepEqual([(await questions()).map((q) => q.by), await values(tab)], [["unknown"], ["", ""]], path);
    await refuse();
    await closed();
    await tab.close();
  }
  // A hand is still one, on the same busy page.
  const mine = await open("helps-demo.ro/busy");
  await click(mine.getByLabel("Email"));
  await row(mine, "martin@example.com");
  for (const key of ["ArrowDown", "Enter"]) await press(mine, key);
  await until(async () => (await values(mine))[1] === "Real-Pass-1", "a finger on the keys fills at once");
  // A text in one piece, where the page keeps that from every other script.
  const typed = await open("helps-demo.ro/hides");
  await typed.getByLabel("Email").fill("martin@example.com");
  await typed.getByLabel("Password").focus();
  await typed.keyboard.insertText("In-One-Piece-1");
  await click(typed.getByRole("button", { name: "Sign in" }));
  await until(async () => (await questions()).some((q) => q.title === "Update the login for helps-demo.ro?" && q.by === "unknown"), "it is a question", 14_000);
  for (const path of ["/covers", "/named", "/anew"]) {
    const tab = await open(`helps-demo.ro${path}`, path !== "/anew");
    await tab.getByLabel("Email").waitFor();
    if (path === "/anew") await mark(tab);
    await tab.getByLabel("Email").click();
    await row(tab, "Sign in with CTRL");
    await tab.close();
  }
});

test("a yes to a sign-in gives no code for something else", async ({ open, save, asked, allow, closed, posted }) => {
  await save("code-demo.ro", { totp: "JBSWY3DPEHPK3PXP" });
  const tab = await open("code-demo.ro/to-confirm", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  const first = await asked();
  await first.getByText("If the site asks for the two-factor code right after that, CTRL fills it in too").waitFor();
  await allow("1 hour");
  await tab.getByText("Send 5000").waitFor();
  await closed();
  posted.length = 0;
  await mark(tab);
  await tab.waitForTimeout(1500);
  assert.deepEqual([await values(tab), posted], [[""], []]);
  // The program asks for it. The window says what it may be for, and offers no longer yes.
  await tab.locator("#code").click();
  await jump(await row(tab, "Fill two-factor code"));
  const window = await asked();
  await window.getByRole("heading", { name: "Fill the two-factor code on code-demo.ro?" }).waitFor();
  await window.getByText("Somebody is signed in on that page already").waitFor();
  assert.equal(await window.getByRole("radio", { name: "1 hour" }).count(), 0);
  await look(window, "ask-code");
  await allow();
  await tab.getByText("It is on its way").waitFor();
  assert.match(posted.map((p) => `${p.to} ${p.body}`).join(), /^code-demo\.ro\/sent otp=\d{6}$/);
  // Once a page has shown that somebody is signed in, that yes is over, wherever the program goes.
  await closed();
  await tab.goto("https://code-demo.ro/to-confirm");
  await mark(tab);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await tab.getByText("Send 5000").waitFor(); // the hour is not over
  await tab.waitForTimeout(4200);
  await tab.goto("https://code-demo.ro/to-confirm");
  posted.length = 0;
  await tab.getByText("Do you need help?").click();
  await tab.locator("#code").waitFor();
  await tab.waitForTimeout(1500);
  assert.deepEqual([await values(tab), posted], [[""], []]);
});

test("a yes to a code gives no password", async ({ open, save, asked, allow, refuse, posted, closed }) => {
  await save("swap-demo.ro", { totp: "JBSWY3DPEHPK3PXP" });
  posted.length = 0;
  const tab = await open("swap-demo.ro/code", true);
  await tab.locator("#code").click();
  await jump(await row(tab, "Fill two-factor code"));
  // While the person reads, the page asks for something else in the same place.
  await tab.evaluate((fields) => { document.querySelector("form").innerHTML = `${fields}<button>Sign in</button>`; }, fields);
  await tab.waitForTimeout(700);
  await allow();
  // The password is another question.
  await until(async () => (await asked()).getByRole("heading", { name: "Sign in to swap-demo.ro?" }).isVisible().catch(() => false), "CTRL asks anew");
  await refuse();
  await closed();
  await tab.waitForTimeout(1200);
  assert.deepEqual([await values(tab), posted], [["", ""], []]);
  await tab.goto("https://swap-demo.ro/login");
  await mark(tab);
  await tab.waitForTimeout(1500);
  assert.deepEqual([await values(tab), posted], [["", ""], []]);
});

test("the page says the same, whatever CTRL made of a login or a key", async ({ context, engine, open, save }) => {
  await engine("setSettings", { askIssuers: false });
  const id = await save("same-demo.ro");
  await save("shut-demo.ro", { noAgents: true });
  const vercel = (n) => `vcp_${""}aB3dE5fG7hJ9kL2mN4pQ6rS8tU1v${n}`;
  await engine("save", { kind: "key", title: "Hosting", url: "https://vercel.com/account/settings/tokens", secret: vercel("Ax01"), tags: [], noAgents: true });
  const said = [];
  const hear = async (tab, text) => {
    const notice = tab.locator(".toast");
    await notice.getByText(text).waitFor({ timeout: 14_000 });
    await tab.waitForTimeout(400); // it stands still by now
    const { width, height } = await notice.boundingBox();
    said.push([await notice.innerText(), width, height].join(" "));
    return notice;
  };
  const enter = async (host, secret) => {
    const tab = await open(`${host}/login`, true);
    await tab.getByLabel("Email").fill("martin@example.com");
    await tab.getByLabel("Password").fill(secret);
    await tab.getByRole("button", { name: "Sign in" }).click();
    await tab.getByText("Welcome back").waitFor();
    return hear(tab, "CTRL saw a login here");
  };
  // What it was the person sees in a window of CTRL, where no page and no program can look.
  const right = await enter("same-demo.ro", "Real-Pass-1");
  await right.page().waitForTimeout(SIGHT);
  await jump(right.getByRole("button", { name: "Open CTRL" }));
  const beside = await until(() => context.pages().find((p) => p.url().endsWith(`app.html#/all/${id}`)), "CTRL opens beside it");
  await beside.getByRole("heading", { name: "same-demo.ro" }).waitFor();
  await enter("same-demo.ro", "Guess-Pass-1");
  await enter("shut-demo.ro", "Real-Pass-1");
  await enter("shut-demo.ro", "Guess-Pass-1");
  await enter("nobody-demo.ro", "Guess-Pass-1");
  await engine("lock");
  await enter("same-demo.ro", "Guess-Pass-2").finally(() => engine("unlock", MASTER));
  assert.equal(new Set(said).size, 1, said.join("\n"));
  said.length = 0;
  for (const [host, secret] of [["vercel.com", vercel("Ax01")], ["vercel.com", vercel("Bx02")], ["docs-demo.ro", vercel("Cx03")]]) {
    const tab = await open(`${host}/login`, true);
    await copy(tab, secret);
    await hear(tab, "CTRL saw a key here");
  }
  assert.equal(new Set(said).size, 1, said.join("\n"));
  await engine("setSettings", { askIssuers: true });
});

test("a page script that somebody took over cannot use the yes for another tab", async ({ app, open, save, allow, asked, refuse, closed, posted }) => {
  const id = await save("two-demo.ro");
  const one = await open("two-demo.ro/login", true);
  await one.getByLabel("Email").focus();
  await jump(await row(one, "Sign in with CTRL"));
  await allow("1 hour");
  await closed();
  await one.getByText("Welcome back").waitFor();
  const [{ id: tab }] = await app.evaluate(() => chrome.tabs.query({ url: "https://two-demo.ro/*" }));
  const two = await open("two-demo.ro/login", true);
  posted.length = 0;
  const step = { need: "password", change: false, inside: false, came: "", around: [], who: `tab:${tab}`, item: id, url: "https://two-demo.ro/login" };
  assert.equal(await inScript(two, `chrome.runtime.sendMessage(${JSON.stringify({ type: "fill", id, step, hand: false })})`), "asked");
  await (await asked()).getByText("Sign in to two-demo.ro?").waitFor();
  await refuse();
  await closed();
  assert.deepEqual([await values(two), posted], [["", ""], []]);
});

test("a key that nobody answered is saved with a row in the log, and only so many", async ({ engine, open, questions, worker }) => {
  await engine("setSettings", { askIssuers: false });
  const key = (n) => `vcp_${""}dD3dE5fG7hJ9kL2mN4pQ6rS8tU1vX${String(n).padStart(3, "0")}`;
  const keys = async () => (await engine("snapshot")).items.filter((i) => i.kind === "key" && i.issuer === "vercel");
  const before = (await keys()).map(({ id }) => id);
  // As if a program had shown many: as many questions wait as can, and one more may go in.
  await worker.evaluate(async (keys) => {
    const now = Date.now();
    const url = "https://vercel.com/account/settings/tokens";
    const waits = (i) => ({ kind: "keep", id: `old-${i}`, by: "claude", host: "vercel.com", title: `Old ${i}`, detail: "", actions: [], saved: false, at: now - 60_000 + i });
    await chrome.storage.session.set({
      "keys:program:vercel.com": Array(5).fill(now),
      brought: Array(19).fill(now),
      ...Object.fromEntries(keys.map((secret, i) => [`pending:old-${i}`, { tabId: 1, until: now + 3_600_000, real: true, event: { type: "key", url, secret, issuer: "vercel", at: now }, waits: waits(i) }])),
    });
  }, Array.from({ length: 20 }, (_, i) => key(i)));
  const tab = await open("vercel.com/account/settings/tokens", true);
  const show = async (n) => {
    await copy(tab, key(n));
    await until(async () => (await questions()).some((q) => q.detail === `Ends in ${key(n).slice(-4)}`), "it is a question", 14_000);
  };
  await show(101);
  const [added] = await until(async () => { const now = (await keys()).filter(({ id }) => !before.includes(id)); return now.length && now; }, "the oldest one goes in");
  assert.equal((await engine("item", added.id)).secret, key(0));
  assert.deepEqual(await log(engine, { item: added.id }), ["claude saved key vercel.com"]);
  await show(102);
  await tab.waitForTimeout(500);
  assert.equal((await keys()).length, before.length + 1);
  assert.equal((await questions()).length, 20);
  await worker.evaluate(async () => {
    const all = Object.keys(await chrome.storage.session.get(null));
    await chrome.storage.session.remove(all.filter((one) => one.startsWith("pending:") || one.startsWith("keys:") || one === "brought"));
  });
  await engine("setSettings", { askIssuers: true });
});

test("what an AI typed and nobody answered waits outside the vault", async ({ engine, open, questions }) => {
  const tab = await open("later-demo.ro/login", true);
  await tab.getByLabel("Email").fill("ai@example.com");
  await tab.getByLabel("Password").fill("Typed-By-" + "Ai-8");
  await tab.getByRole("button", { name: "Sign in" }).click();
  await until(async () => (await questions()).some((q) => q.title === "Save the later-demo.ro login?"), "it is a question", 14_000);
  await engine("lock");
  await engine("unlock", MASTER);
  const { items, made = [] } = await engine("snapshot");
  assert.equal(items.filter((i) => i.title === "later-demo.ro").length, 0);
  assert.deepEqual(made.filter((m) => m.origin === "https://later-demo.ro").map(({ username, typed, by }) => [username, Boolean(typed), by]), [["ai@example.com", true, "claude"]]);
});

test("says that another page is around a login, also when that one has no address", async ({ context, open, save, asked, refuse, closed }) => {
  await save("login-demo.ro");
  const tab = await open("shop-demo.ro/opens");
  const opened = context.waitForEvent("page");
  await tab.getByRole("button", { name: "Go" }).click();
  const around = await opened;
  const frame = around.frameLocator("#f");
  await frame.getByLabel("Email").waitFor();
  await around.waitForTimeout(500); // the page script starts after the page
  await jump(frame.getByLabel("Email"));
  await jump(await row(around, "martin@example.com", frame));
  await (await asked()).getByText("Another page holds this login inside it: shop-demo.ro.").waitFor();
  await refuse();
  await closed();
  const other = await open("shop-demo.ro/data");
  const inner = other.frameLocator("#d").frameLocator("#f");
  await inner.getByLabel("Email").waitFor();
  await other.waitForTimeout(500);
  await jump(inner.getByLabel("Email"));
  await jump(await row(other, "martin@example.com", inner));
  await (await asked()).getByText("Another page holds this login inside it: one without an address.").waitFor();
  await refuse();
  await closed();
});

test("no from the person in a few tabs quiets all of them", async ({ open, save, asked, refuse, closed, questions }) => {
  for (const n of [1, 2, 3, 4]) {
    await save(`quiet${n}-demo.ro`);
    const tab = await open(`quiet${n}-demo.ro/login`, true);
    await tab.getByLabel("Email").click();
    await jump(await row(tab, "Sign in with CTRL"));
    await asked();
    await refuse();
    await closed();
  }
  const tab = await open("shop-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await tab.locator(".panel").getByText("CTRL asks again later").waitFor();
  assert.deepEqual(await questions(), []);
});

test("a click without a hand is a question too, where nothing shows an AI", async ({ open, asked, refuse, closed }) => {
  const tab = await open("shop-demo.ro/login");
  await jump(tab.getByLabel("Email"));
  await jump(await row(tab, "martin@example.com"));
  await (await asked()).getByText("so this may be a program").waitFor();
  assert.deepEqual(await values(tab), ["", ""]);
  await refuse();
  await tab.locator(".panel").getByText("Not this time").waitFor();
  await closed();
  await tab.evaluate(() => document.activeElement?.blur());
  await tab.waitForTimeout(300);
  await click(tab.getByLabel("Email"));
  await click(await row(tab, "martin@example.com"));
  await until(async () => (await values(tab))[1] === "Real-Pass-1", "a hand still fills at once");
});

test("a no is final for a while", async ({ open, asked, refuse, closed, questions }) => {
  const tab = await open("shop-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await asked();
  await refuse();
  await closed();
  for (let i = 0; i < 2; i++) {
    await tab.locator(".panel .info", { hasText: "Not this time" }).waitFor();
    assert.equal(await tab.locator(".panel button.row").count(), 0);
    await tab.evaluate(() => document.activeElement?.blur());
    await tab.waitForTimeout(300);
    await tab.getByLabel("Password").click();
  }
  assert.deepEqual([await values(tab), await questions()], [["", ""], []]);
});

test("a login in a frame says which page is around it", async ({ open, save, asked, allow }) => {
  await save("login-demo.ro");
  const tab = await open("shop-demo.ro/frame", true);
  const frame = tab.frameLocator("#f");
  await frame.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL", frame));
  const window = await asked();
  await window.getByRole("heading", { name: "Sign in to login-demo.ro?" }).waitFor();
  await window.getByText("Another page holds this login inside it: shop-demo.ro.").waitFor();
  await allow();
  await frame.getByText("Welcome back").waitFor();
});

test("what an AI types is a question, and nothing in the page answers it", async ({ engine, open, asked, closed }) => {
  const tab = await open("typed-demo.ro/login", true);
  await tab.getByLabel("Email").fill("ai@example.com");
  await tab.getByLabel("Password").fill("Typed-By-" + "Ai-7");
  await tab.getByRole("button", { name: "Sign in" }).click();
  await mark(tab); // the extension draws them again on the next page
  const notice = tab.locator(".toast");
  await notice.getByText("CTRL saw a login here").waitFor({ timeout: 14_000 });
  assert.deepEqual(await notice.locator(".acts button").allInnerTexts(), ["Open CTRL"]);
  const count = async () => (await engine("snapshot")).items.filter((i) => i.title === "typed-demo.ro").length;
  await click(notice.getByRole("button", { name: "Open CTRL" }));
  const window = await asked();
  assert.equal(await count(), 0);
  await window.getByRole("heading", { name: "Save the typed-demo.ro login?" }).waitFor();
  await look(window, "ask-keep");
  await window.getByRole("button", { name: "Save", exact: true }).click();
  await until(async () => (await count()) === 1, "saved from the window");
  await closed();
});

const desktop = (worker) => worker.evaluate(() => chrome.notifications.getAll());
const leave = (worker) => worker.evaluate(async () => { for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id); });

test("a new login that nobody was seen to type is saved with one notice, and the log keeps the doubt", async ({ engine, open, questions, worker }) => {
  await leave(worker);
  const count = async (host) => (await engine("snapshot")).items.filter((i) => i.title === host).length;
  const ways = {
    "whole-demo.ro": (field) => field.fill("At-Once-Pass-1"),
    "quick-demo.ro": (field) => field.pressSequentially("Quick-Keys-Pass-1"), // no finger lets go that fast
  };
  for (const [host, enter] of Object.entries(ways)) {
    const tab = await open(`${host}/login`);
    await tab.getByLabel("Email").fill("ai@example.com");
    await enter(tab.getByLabel("Password"));
    await click(tab.getByRole("button", { name: "Sign in" }));
    const notice = tab.locator(".toast");
    await notice.getByText(`Saved ${host} login`).waitFor({ timeout: 14_000 });
    assert.deepEqual([await count(host), await notice.locator(".acts button").allInnerTexts()], [1, ["Undo"]]);
    await tab.setViewportSize({ width: 400, height: 640 }); // and it stays in sight when the window gets narrower
    const { x, width } = await notice.boundingBox();
    assert.ok(x >= 0 && x + width <= 400, `from ${x} to ${x + width}`);
    await noted(engine, `unknown typed password ${host}`);
  }
  assert.deepEqual([await questions(), await desktop(worker)], [[], {}]);
  const mine = await open("hand-demo.ro/login");
  await mine.getByLabel("Email").fill("me@example.com");
  await write(mine.getByLabel("Password"), "By-Hand-Pass-1");
  await mine.getByRole("button", { name: "Sign in" }).click();
  await until(async () => (await count("hand-demo.ro")) === 1, "what a hand typed is saved", 14_000);
});

test("who works on this computer from a phone is no program", async ({ engine, open, save, questions, worker }) => {
  const id = await save("afar-demo.ro");
  await leave(worker);
  const tab = await open("afar-demo.ro/login");
  await tab.getByLabel("Email").fill("martin@example.com");
  await tap(tab.getByLabel("Password"), "From-My-" + "Phone-1");
  await tab.keyboard.press("Enter");
  const notice = tab.locator(".toast");
  await notice.getByText("Update the login for afar-demo.ro?").waitFor({ timeout: 14_000 });
  await click(notice.getByRole("button", { name: "Update" }));
  await until(async () => (await engine("item", id)).secret === "From-My-Phone-1", "updated after a yes in the page");
  await noted(engine, "you typed password afar-demo.ro");
  assert.deepEqual([await questions(), await desktop(worker)], [[], {}]);
  // A program that waits for a slow page has no such rhythm.
  const slow = await open("afar-demo.ro/drags");
  await slow.getByLabel("Email").fill("martin@example.com");
  await slow.getByLabel("Password").focus();
  for (const key of "By-A-Program-1") await slow.keyboard.press(key);
  await click(slow.getByRole("button", { name: "Sign in" }));
  await until(async () => (await questions()).some((q) => q.title === "Update the login for afar-demo.ro?" && q.by === "unknown"), "it is a question", 14_000);
  await slow.locator(".toast").getByText("CTRL has a question about this login").waitFor();
  assert.equal((await engine("item", id)).secret, "From-My-Phone-1");
  // Nor has one with a steady pace, although the page takes another time for each key.
  await save("pace-demo.ro");
  const steady = await open("pace-demo.ro/lags");
  await steady.getByLabel("Email").fill("martin@example.com");
  await steady.getByLabel("Password").focus();
  const [start, sent] = [performance.now(), []];
  for (const [i, key] of [..."At-One-Pace-1"].entries()) {
    while (performance.now() < start + i * 110) await new Promise(setImmediate);
    sent.push(steady.keyboard.press(key));
  }
  await Promise.all(sent);
  await click(steady.getByRole("button", { name: "Sign in" }));
  await until(async () => (await questions()).some((q) => q.title === "Update the login for pace-demo.ro?" && q.by === "unknown"), "that is a question, too", 14_000);
});

test("keys that write nothing say nothing about who wrote", async ({ engine, open, save }) => {
  await save("arrows-demo.ro");
  const tab = await open("arrows-demo.ro/login");
  await tab.getByLabel("Email").fill("martin@example.com");
  await write(tab.getByLabel("Password"), "Real-" + "Pass-1");
  for (let i = 0; i < 20; i++) await tab.keyboard.press(i % 2 ? "ArrowLeft" : "End");
  await tab.keyboard.press("Enter");
  await noted(engine, "you typed password arrows-demo.ro");
  // As when the browser itself has filled it in.
  const puts = await open("arrows-demo.ro/puts");
  await puts.getByLabel("Email").fill("martin@example.com");
  await puts.getByLabel("Password").focus();
  await puts.keyboard.press("Enter");
  await noted(engine, "you other password arrows-demo.ro");
  assert.ok(!(await log(engine)).some((line) => line.startsWith("unknown") && line.includes("arrows-demo.ro")));
});

test("nobody works in a page that is hidden, so there a program does", async ({ open, questions }) => {
  const tab = await open("shop-demo.ro/login");
  await hide(tab);
  await click(tab.getByLabel("Email"));
  await row(tab, "Sign in with CTRL");
  assert.ok(!(await tab.locator(".panel").innerText()).includes("martin"));
  await tab.getByLabel("Email").fill("martin@example.com");
  await write(tab.getByLabel("Password"), "Hidden-" + "Pass-1");
  await click(tab.getByRole("button", { name: "Sign in" }));
  await until(async () => (await questions()).some((q) => q.title === "Update the login for shop-demo.ro?"), "it is a question", 14_000);
});

test("a yes for signing in does not cover changing the password", async ({ open, save, asked, allow, closed }) => {
  await save("account-demo.ro");
  const tab = await open("account-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await allow("Until I lock");
  await tab.getByText("Welcome back").waitFor();
  await closed();
  await tab.goto("https://account-demo.ro/change");
  await mark(tab);
  await tab.waitForTimeout(400);
  await tab.locator("#old").click();
  await jump(await row(tab, "Fill the password"));
  await (await asked()).getByRole("heading", { name: "Fill your password on account-demo.ro?" }).waitFor();
  assert.deepEqual(await values(tab), ["", "", ""]);
  await allow();
  await until(async () => (await values(tab))[0] === "Real-Pass-1", "filled after its own yes");
});

test("a key that an AI renews is saved, and gets the old one's place from a person", async ({ app, engine, open, asked, closed }) => {
  const keyOf = (n) => `sk-ant-api03-${""}aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA${n}`;
  await engine("setSettings", { askIssuers: false });
  const id = await engine("save", { kind: "key", title: "Assistant", url: "https://console.anthropic.com/login", secret: keyOf(1), tags: [] });
  await app.evaluate((key) => chrome.runtime.sendMessage({ to: "worker", method: "openAndFill", args: [key, true] }), id);
  const tab = await open("console.anthropic.com/login", true);
  await copy(tab, keyOf(2));
  const notice = tab.locator(".toast");
  await notice.getByText("CTRL saw a key here").waitFor({ timeout: 14_000 });
  assert.deepEqual(await notice.locator(".acts button").allInnerTexts(), ["Open CTRL"]);
  const keys = async () => {
    const { items } = await engine("snapshot");
    return Promise.all(items.filter((i) => i.kind === "key" && !i.deletedAt).map(async (i) => [i.title, (await engine("item", i.id)).secret]));
  };
  await until(async () => (await keys()).length === 2, "the new key is saved");
  assert.deepEqual((await keys()).sort(), [["Anthropic key", keyOf(2)], ["Assistant", keyOf(1)]]);
  await tab.waitForTimeout(SIGHT);
  await jump(notice.getByRole("button", { name: "Open CTRL" }));
  const window = await asked();
  await window.getByRole("heading", { name: "Is this the new key for Assistant?" }).waitFor();
  await window.getByText("The new key is safe in your vault already").waitFor();
  await look(window, "ask-renew");
  await window.getByRole("button", { name: "Yes, renew it" }).click();
  await until(async () => String(await keys()) === `Assistant,${keyOf(2)}`, "the new key takes the old one's place");
  await closed();
});

test("whoever comes from a page gets the question about that page, and nobody who reads one loses it", async ({ app, open, save, asked, refuse, closed }) => {
  // An AI typed another password there. The notice about it leads to the question.
  const comes = async (host) => {
    await save(host);
    const tab = await open(`${host}/login`, true);
    await tab.getByLabel("Email").fill("martin@example.com");
    await tab.getByLabel("Password").fill("Other-" + "Pass-2");
    await tab.getByRole("button", { name: "Sign in" }).click();
    const button = tab.locator(".toast").getByRole("button", { name: "Open CTRL" });
    await button.waitFor({ timeout: 14_000 });
    await tab.waitForTimeout(SIGHT);
    await jump(button);
    await tab.waitForTimeout(900);
  };
  const shows = async (host) => assert.equal(await (await asked()).getByRole("heading").first().innerText(), `Update the login for ${host}?`);
  await comes("asks-first-demo.ro");
  await shows("asks-first-demo.ro");
  await inFront(app, true); // somebody reads there, while a program presses
  await comes("asks-behind-demo.ro");
  await shows("asks-first-demo.ro");
  await inFront(app, false); // now a person is on the page
  await comes("asks-now-demo.ro");
  await shows("asks-now-demo.ro");
  // The others still wait, the oldest one first.
  for (const next of ["asks-first-demo.ro", "asks-behind-demo.ro"]) {
    await (await asked()).waitForTimeout(800); // until then its buttons are off
    await refuse();
    await (await asked()).getByRole("heading", { name: next }).waitFor();
    await shows(next);
  }
  await (await asked()).waitForTimeout(800);
  await refuse();
  await closed();
});

test("a changed password that an AI typed does not replace the old one by itself", async ({ engine, open, save, questions }) => {
  const id = await save("change-demo.ro");
  const tab = await open("change-demo.ro/login", true);
  await tab.getByLabel("Email").fill("martin@example.com");
  await tab.getByLabel("Password").fill("Other-" + "Pass-2");
  await tab.getByRole("button", { name: "Sign in" }).click();
  await until(async () => (await questions()).some((q) => q.title === "Update the login for change-demo.ro?"), "it waits as a question", 14_000);
  assert.equal((await engine("item", id)).secret, "Real-Pass-1");
  // Nobody answers, and CTRL locks: then it joins the history, and the old one stays.
  await engine("lock");
  await engine("unlock", MASTER);
  const item = await engine("item", id);
  assert.deepEqual([item.secret, item.history?.map((h) => h.secret)], ["Real-Pass-1", ["Other-Pass-2"]]);
  assert.deepEqual(await questions(), []);
});

test("an entry closed to AIs is not even mentioned", async ({ engine, open, save, questions }) => {
  const id = await save("bank-demo.ro", { noAgents: true });
  const tab = await open("bank-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  await tab.waitForTimeout(800);
  assert.equal(await tab.locator(".panel").count(), 0);
  // A person still fills it, from the list in a tab of their own.
  const mine = await open("bank-demo.ro/login");
  await click(mine.getByLabel("Email"));
  await click(await row(mine, "martin@example.com"));
  await until(async () => (await values(mine))[1] === "Real-Pass-1", "a hand fills it");
  // Nothing shows who works here. Then the list has it only once a hand was seen, and
  // still nobody else can press it.
  const other = await open("bank-demo.ro/login");
  await jump(other.getByLabel("Email"));
  await other.waitForTimeout(800);
  assert.equal(await other.locator(".panel").count(), 0);
  await other.mouse.move(300, 300, { steps: 12 });
  await jump(await row(other, "martin@example.com"));
  await other.waitForTimeout(800);
  assert.deepEqual([await values(other), await questions()], [["", ""], []]);
  // A project that is closed to them has no name there either.
  const project = await engine("save", { kind: "project", title: "Zebra", noAgents: true, uses: [{ item: await save("shop-demo.ro"), at: 1 }], tags: [] });
  for (const [go, named] of [[jump, false], [click, true]]) {
    const tab = await open("shop-demo.ro/login");
    await go(tab.getByLabel("Email"));
    assert.equal((await (await row(tab, "martin@example.com")).innerText()).includes("Zebra"), named);
  }
  for (const one of [id, project]) await engine("purge", one);
});

test("filling as the page opens leaves out the tab of an AI", async ({ engine, open }) => {
  await engine("setSettings", { fillOnLoad: true });
  const mine = await open("shop-demo.ro/login");
  await until(async () => (await values(mine))[1] === "Real-Pass-1", "it works for a person");
  const tab = await open("shop-demo.ro/done", true);
  await tab.waitForTimeout(800); // CTRL sees the marks here, and the next page has none yet
  await tab.goto("https://shop-demo.ro/login");
  await tab.waitForTimeout(1500);
  assert.deepEqual(await values(tab), ["", ""]);
  await engine("setSettings", { fillOnLoad: false });
});

test("locking ends the questions and the longer permissions", async ({ engine, open, asked, allow, closed }) => {
  const tab = await open("shop-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await allow("Until I lock");
  await tab.getByText("Welcome back").waitFor();
  for (const lock of [false, true]) {
    if (lock) {
      await engine("lock");
      await engine("unlock", MASTER);
    }
    await tab.goto("https://shop-demo.ro/login");
    await mark(tab);
    await tab.waitForTimeout(1200); // a longer yes does not start by itself
    assert.deepEqual(await values(tab), ["", ""]);
    await tab.getByLabel("Email").click();
    await jump(await row(tab, "Sign in with CTRL"));
    if (lock) await asked();
    else await tab.getByText("Welcome back").waitFor();
  }
  await engine("lock");
  await closed();
  await engine("unlock", MASTER);
});

test("an AI gets a few new passwords, not as many as it likes", async ({ open }) => {
  const tab = await open("new-demo.ro/signup", true);
  const seen = new Set();
  for (let i = 0; i < 5; i++) {
    await tab.evaluate(() => { for (const el of document.querySelectorAll("input")) el.value = ""; document.activeElement?.blur(); });
    await tab.waitForTimeout(900);
    await tab.locator("#p1").click();
    await jump(await row(tab, "Use a strong password"));
    await tab.waitForTimeout(300);
    seen.add(await tab.locator("#p1").inputValue());
  }
  seen.delete("");
  assert.equal(seen.size, 3);
});

test("a page cannot show or reach the window", async ({ open, worker }) => {
  const tab = await open("shop-demo.ro/login");
  const address = `chrome-extension://${new URL(worker.url()).host}/popup.html?ask=window`;
  const inside = await tab.evaluate(async (src) => {
    const frame = document.body.appendChild(Object.assign(document.createElement("iframe"), { src }));
    await new Promise((r) => setTimeout(r, 700));
    let text = "blocked";
    try { text = frame.contentDocument ? `readable: ${frame.contentDocument.body?.innerText}` : "blocked"; } catch { /* another origin */ }
    return { text, runtime: typeof globalThis.chrome?.runtime?.sendMessage };
  }, address);
  assert.ok(!/Sign in to|A program/.test(inside.text), inside.text);
  assert.equal(inside.runtime, "undefined");
  assert.ok(!tab.frames().some((f) => f.url().includes("popup.html")), "the browser refuses the frame");
});

// --- What the log says afterwards --------------------------------------------------------

const say = ({ by, beside, did, what, lasts, host, user, failed }) => [by, did, what ?? lasts, host, user, failed && "refused", beside && `beside ${beside}`].filter(Boolean).join(" ");
const log = async (engine, filter = {}) => (await engine("activity", filter)).map(say).reverse();
const noted = (engine, line) => until(async () => (await log(engine)).includes(line), `the log says "${line}"`, 14_000);

test("the log tells a person from an AI, and holds no secret", async ({ app, engine, open, save, allow, closed }) => {
  await save("log-demo.ro");
  await engine("clearActivity", MASTER);
  const mine = await open("log-demo.ro/login");
  await click(mine.getByLabel("Email"));
  await click(await row(mine, "martin@example.com"));
  await until(async () => (await values(mine))[1] === "Real-Pass-1", "a hand fills it");
  await click(mine.getByRole("button", { name: "Sign in" }));
  await mine.getByText("Welcome back").waitFor();
  const tab = await open("log-demo.ro/login", true);
  await tab.getByLabel("Email").click();
  await jump(await row(tab, "Sign in with CTRL"));
  await allow("1 hour");
  await tab.getByText("Welcome back").waitFor();
  await closed();
  const typed = await open("typed-log-demo.ro/login");
  await typed.getByLabel("Email").fill("me@example.com");
  await write(typed.getByLabel("Password"), "By-Hand-Pass-1");
  await click(typed.getByRole("button", { name: "Sign in" }));
  await noted(engine, "you typed password typed-log-demo.ro");
  const wrong = await open("wrong-log-demo.ro/refuses", true);
  await wrong.getByLabel("Email").fill("ai@example.com");
  await wrong.getByLabel("Password").fill("Guess-" + "Pass-1");
  await jump(wrong.getByRole("button", { name: "Sign in" }));
  await noted(engine, "claude typed password wrong-log-demo.ro ai@example.com refused");
  assert.deepEqual((await log(engine)).filter((line) => !line.includes(" worked ")), [
    "you cleared",
    "you filled password log-demo.ro",
    "claude allowed hour log-demo.ro",
    "claude filled password log-demo.ro",
    "you typed password typed-log-demo.ro",
    "claude typed password wrong-log-demo.ro ai@example.com refused",
  ]);
  assert.ok(!/Pass-1/.test(JSON.stringify(await engine("activity"))));
  const disk = JSON.stringify(await app.evaluate(() => chrome.storage.local.get(["log", "uses"])));
  assert.ok(disk.length > 200 && !/demo|claude|filled|Pass-1/.test(disk), "nobody can read it from the disk");
});

test("an AI cannot hide a try behind the next one", async ({ engine, open }) => {
  const tab = await open("tries-demo.ro/stays", true);
  await tab.getByLabel("Password").fill("Guess-" + "Pass-1");
  for (const n of [1, 2, 3]) {
    await tab.getByLabel("Email").fill(`ai${n}@example.com`);
    await tab.getByRole("button", { name: "Sign in" }).click();
    await tab.waitForTimeout(150);
  }
  for (const n of [1, 2]) await noted(engine, `claude typed password tries-demo.ro ai${n}@example.com refused`);
});

test("an AI at work in an account is noted and told, and where else it goes is not", async ({ engine, open, save, worker }) => {
  const id = await save("mine-demo.ro");
  await engine("clearActivity", MASTER);
  const tab = await open("mine-demo.ro/account");
  await tab.waitForTimeout(4000); // the page has settled long before the AI comes
  assert.deepEqual(await log(engine), ["you cleared"]);
  await mark(tab);
  await noted(engine, "claude worked mine-demo.ro");
  await open("news-demo.ro/news", true);
  await open("other-demo.ro/account", true); // no entry, but somebody is signed in
  await noted(engine, "claude worked other-demo.ro martin@example.com");
  assert.deepEqual(await log(engine, { item: id }), ["claude worked mine-demo.ro"]);
  assert.ok(!(await log(engine)).some((line) => line.includes("news-demo.ro")));
  const told = await until(() => worker.evaluate(async () => (await chrome.storage.session.get("programs")).programs), "the person hears of it");
  assert.deepEqual(told.names.slice(-2), ["mine-demo.ro", "other-demo.ro"]);
  assert.ok((await worker.evaluate(() => chrome.notifications.getAll())).programs, "in one notice");
});

test("a tab that Claude may use is not one where it works", async ({ engine, open, save, questions }) => {
  await save("near-demo.ro");
  await engine("clearActivity", MASTER);
  const tab = await open("near-demo.ro/account");
  await mark(tab, "static-indicator-container");
  await tab.waitForTimeout(4500);
  assert.deepEqual(await log(engine), ["you cleared"]);
  await tab.goto("https://near-demo.ro/login");
  await mark(tab, "static-indicator-container");
  await tab.getByLabel("Email").fill("martin@example.com");
  await write(tab.getByLabel("Password"), "By-Hand-Pass-2");
  await click(tab.getByRole("button", { name: "Sign in" }));
  await noted(engine, "you typed password near-demo.ro beside claude");
  await until(async () => (await questions()).some((q) => q.title === "Update the login for near-demo.ro?"), "in doubt it stays a question");
});

test("what an AI does while CTRL is locked is noted too", async ({ app, engine, open, save }) => {
  const id = await save("night-demo.ro");
  await engine("clearActivity", MASTER);
  await engine("lock");
  await open("night-demo.ro/account", true);
  await open("news-demo.ro/news", true);
  const tab = await open("night-demo.ro/refuses", true);
  await tab.getByLabel("Email").fill("martin@example.com");
  await tab.getByLabel("Password").fill("Guess-" + "Pass-1");
  await jump(tab.getByRole("button", { name: "Sign in" }));
  const sealed = () => app.evaluate(async () => (await chrome.storage.local.get("uses")).uses ?? []);
  // The visit, the signs of somebody signed in, the news and the password.
  await until(async () => (await sealed()).length === 4, "rows wait sealed", 14_000);
  assert.ok(!/demo|claude|worked/.test(JSON.stringify(await sealed())));
  await engine("unlock", MASTER);
  assert.deepEqual((await log(engine, { item: id })).sort(), ["claude typed password night-demo.ro refused", "claude worked night-demo.ro"]);
  assert.ok(!(await log(engine)).some((line) => line.includes("news-demo.ro")));
  assert.deepEqual(await sealed(), []);
});

test("input in a hidden page is noted as maybe an AI", async ({ engine, open, save, asked }) => {
  await save("hidden-demo.ro");
  await engine("clearActivity", MASTER);
  const tab = await open("hidden-demo.ro/account");
  await hide(tab);
  await jump(tab.getByRole("button", { name: "Order again" }));
  await noted(engine, "unknown worked hidden-demo.ro");
  // Also where it presses the list, of which the page hears nothing.
  await save("listed-demo.ro");
  const other = await open("listed-demo.ro/login");
  await click(other.getByLabel("Email"));
  const one = await row(other, "martin@example.com");
  await other.waitForTimeout(SIGHT);
  await engine("clearActivity", MASTER);
  await hide(other);
  await click(one);
  await noted(engine, "unknown worked listed-demo.ro");
  await (await asked()).close();
  assert.deepEqual(await values(other), ["", ""]);
});

test("a screen that shows a secret by itself, or on request, leaves a row", async ({ app, engine, save }) => {
  const id = await save("looked-demo.ro", { totp: "JBSWY3DPEHPK3PXP" });
  const { title, url, username } = await engine("item", id);
  await engine("runImport", [{ kind: "login", title, url, username, secret: "The-Other-" + "Pass-2", source: "Edge import", tags: [] }]);
  await engine("clearActivity", MASTER);
  const base = app.url().replace(/#.*|$/, "");
  await app.bringToFront();
  await app.setViewportSize({ width: 1280, height: 860 });
  await app.goto(`${base}#/all/${id}`);
  await app.getByRole("heading", { name: "Which password works?" }).waitFor();
  await noted(engine, "you shown password");
  await app.getByRole("button", { name: "Edit", exact: true }).click();
  const setup = app.getByLabel("Two-factor setup key");
  assert.equal(await setup.getAttribute("type"), "password");
  await app.locator(".field", { has: setup }).getByRole("button", { name: "Show" }).click();
  assert.equal(await setup.getAttribute("type"), "text");
  await noted(engine, "you shown totp");
  await app.getByRole("button", { name: "Cancel" }).click();
});

test("the Activity page shows it, corrects it and forgets it only for the person", async ({ app, engine, open, save }) => {
  const id = await save("seen-demo.ro", { totp: "JBSWY3DPEHPK3PXP" });
  await engine("clearActivity", MASTER);
  const tab = await open("seen-demo.ro/refuses");
  await tab.getByLabel("Email").fill("martin@example.com");
  await tab.getByLabel("Password").fill("At-Once-" + "Pass-1");
  await click(tab.getByRole("button", { name: "Sign in" }));
  await noted(engine, "unknown typed password seen-demo.ro refused");
  const base = app.url().replace(/#.*|$/, "");
  await app.bringToFront();
  await app.setViewportSize({ width: 1280, height: 860 });
  await app.goto(`${base}#/all/${id}`);
  await app.getByRole("button", { name: "Show", exact: true }).click();
  await app.getByRole("button", { name: "Copy password", exact: true }).first().click();
  await app.getByRole("button", { name: "Copy code" }).click();
  for (const line of ["you shown password", "you copied password", "you copied code"]) await noted(engine, line);
  const card = app.locator(".uses");
  await card.getByText("looked at the password").waitFor();
  await card.getByText("typed a password that the site did not accept").waitFor();

  await app.goto(`${base}#/activity`);
  const rows = app.locator(".use");
  await rows.getByText("copied the two-factor code").waitFor();
  assert.equal(await rows.count(), 5);
  await app.getByRole("radio", { name: "AIs" }).click();
  await until(async () => (await rows.count()) === 1, "only what a program did");
  assert.match(await rows.innerText(), /Maybe an AI typed a password that seen-demo\.ro did not accept/);
  if (shots) await app.screenshot({ path: join(shots, "activity.png") });
  for (const colorScheme of ["light", "dark"])
    for (const width of [390, 340]) {
      await app.emulateMedia({ colorScheme });
      await app.setViewportSize({ width, height: 760 });
      for (const route of ["activity", "activity/programs", `all/${id}`, "today", "more", "settings", "settings/browser", "settings/agents", "settings/about"]) {
        await app.goto(`${base}#/${route}`);
        await app.waitForTimeout(150);
        assert.deepEqual(await app.evaluate(measure), [], `${route}, ${colorScheme}, ${width} wide`);
        if (shots) await app.screenshot({ path: join(shots, `${route.replace(id, "one").replace("/", "-")}-${colorScheme}-${width}.png`) });
      }
    }
  await app.setViewportSize({ width: 1280, height: 860 });
  await app.goto(`${base}#/activity/programs`);
  await rows.getByRole("button", { name: "It was me" }).click();
  await app.getByRole("heading", { name: "No AI was here" }).waitFor();
  await app.getByRole("radio", { name: "You" }).click();
  await rows.getByText("You typed a password that seen-demo.ro did not accept").waitFor();
  await rows.first().getByRole("button").click();
  await app.getByRole("heading", { name: "seen-demo.ro" }).waitFor();

  await app.goto(`${base}#/activity`);
  await app.getByRole("button", { name: "Clear the list" }).click();
  await app.getByLabel("Master password").fill("not the password");
  await app.getByRole("button", { name: "Clear it" }).click();
  await app.getByText("That did not open the vault").waitFor();
  assert.equal((await log(engine)).length, 5);
  await app.getByLabel("Master password").fill(MASTER);
  await app.getByRole("button", { name: "Clear it" }).click();
  await until(async () => String(await log(engine)) === "you cleared", "one line stays");
});

// --- A browser that a program drives as a whole ----------------------------------------

test("in an automated browser every fill is a question, and the locked screen says why", async ({ app, engine, open, asked, allow }) => {
  const tab = await open("shop-demo.ro/login");
  assert.equal(await tab.evaluate(() => navigator.webdriver), true);
  await click(tab.getByLabel("Email"));
  await click(await row(tab, "Sign in with CTRL"));
  const window = await asked();
  await window.getByText("A program controls this whole browser").waitFor();
  await window.getByText("It can read what you type here too").waitFor();
  await look(window, "ask-automated");
  assert.deepEqual(await values(tab), ["", ""]);
  await allow();
  await tab.getByText("Welcome back").waitFor();
  await engine("lock");
  await app.getByText("A program controls this browser").waitFor();
}, "automated");

test("Windows Hello is a yes, and only when it knows the person", async ({ app, context, engine, open, asked, closed }) => {
  const cdp = await context.newCDPSession(app);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await app.goto(app.url().replace(/#.*|$/, "#/settings/security"));
  await app.getByRole("button", { name: "Set up", exact: true }).click();
  await app.getByRole("dialog").getByLabel("Master password").fill(MASTER);
  await app.getByRole("button", { name: "Turn it on" }).click();
  await until(async () => (await engine("snapshot")).device, "device unlock set up");
  const allow = app.getByRole("button", { name: "Allow with Windows Hello" });
  await app.addInitScript(() => (window.close = () => {})); // it is needed for both rounds
  // The pretended device belongs to one tab, so the question is answered in that one.
  // It blocks itself after a wrong finger, so the stranger comes last.
  for (const isUserVerified of [true, false]) {
    const tab = await open("shop-demo.ro/login", true);
    await tab.getByLabel("Email").click();
    await jump(await row(tab, "Sign in with CTRL"));
    const window = await asked();
    await window.getByRole("button", { name: "Allow with Windows Hello" }).waitFor();
    if (isUserVerified) await look(window, "ask-hello");
    await app.goto(window.url());
    await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified });
    await allow.click();
    if (isUserVerified) {
      await tab.getByText("Welcome back").waitFor();
      await app.goto(app.url().replace("popup.html?ask=window", "app.html"));
      await closed();
      continue;
    }
    await app.getByRole("alert").waitFor({ timeout: 20_000 });
    assert.deepEqual(await values(tab), ["", ""]);
  }
}, "hello");

const [part, parts] = (process.env.PART ?? "1/1").split("/").map(Number);
const mine = tests.filter(({ name }, i) => i % parts === part - 1 && (!process.env.ONLY || name.includes(process.env.ONLY)));
for (const kind of new Set(mine.map((one) => one.kind))) {
  const browser = await start(kind, kind === "automated");
  for (const one of mine) if (one.kind === kind) await attempt(browser, one);
  await browser.context.close();
}
rmSync(work, { recursive: true, force: true, maxRetries: 5 });
for (const error of errors) (failed++, console.log(`FAIL  ${error}`));
console.log(`${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);

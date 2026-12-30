// CTRL beside others that have a list for the same field: the browser itself, and another extension that keeps
// passwords. The list of CTRL comes first and alone, and whoever closes it gets theirs.
//   node scripts/build.mjs --e2e && node tests/browser/others.mjs
// PLAYWRIGHT_MODULE, BROWSER_CHANNEL, HEADED, ONLY and PART work as in guard.mjs. LONG=1 says more of what failed.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { click, errors, NOT_AUTOMATED, OFFLINE, press, QUIET, watchErrors } from "./hand.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const profile = mkdtempSync(join(tmpdir(), "ctrl-others-"));
const chrome = process.env.BROWSER_CHANNEL === "chrome";
// The other one comes after CTRL, so the browser listens to that one.
const extensions = [resolve(import.meta.dirname, "../../dist/e2e/extension"), resolve(import.meta.dirname, "other")];
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: !process.env.HEADED,
  ignoreDefaultArgs: ["--enable-automation", ...(chrome ? ["--disable-extensions"] : [])],
  args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${extensions}`, `--load-extension=${extensions}`]), NOT_AUTOMATED, QUIET, OFFLINE],
});
context.setDefaultTimeout(6000);
const browser = await context.browser().newBrowserCDPSession();

const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Demo</title><style>label{display:block;margin:0 0 110px}input{width:260px;height:26px}</style></head><body style="margin:60px 200px">${body}</body></html>`;
const form = `<form onsubmit="window.sent = (window.sent ?? 0) + 1; return false"><label>Email <input name="email" autocomplete="username"></label><label>Password <input id="pw" name="password" type="password" autocomplete="current-password"></label><button>Sign in</button></form>`;
const shut = (more) => form.replaceAll("<input", `<input readonly ${more}`);
const shy = shut(`onfocus="this.removeAttribute('readonly')"`);
const PAGES = {
  "/login": page(form),
  // Takes its time for a press, and somebody types meanwhile.
  "/busy": page(`${form}<script>addEventListener("mousedown", () => { for (const end = performance.now() + 250; performance.now() < end; ); }, true)</script>`),
  "/search": page(`<label>Search <input id="q"></label><label>Price <input id="price" readonly=" " value="5"></label>${form}`),
  "/code": page(`<form><label>Code <input id="code" name="otp" autocomplete="one-time-code" inputmode="numeric"></label></form>`),
  "/signup": page(`<h1>New customer</h1><form><label>Email <input name="email" type="email"></label><label>Password <input id="pw" type="password" autocomplete="new-password"></label><button>Create account</button></form>`),
  // What looks like such a list, but belongs to the page: one with fields that answer for it, one that is no longer
  // in front when it hears that something has scrolled, and one that goes away for good before it closes.
  "/named": page(`${form}<form id="named" popover="manual" style="inset:auto;left:200px;top:110px;width:300px;height:60px;margin:0"><input name="matches"><input name="getBoundingClientRect"><input name="hidePopover"><input name="isConnected"><iframe src="chrome-extension://nobody/list.html"></iframe></form>${["bare", "gone"].map((id) => `<div id="${id}" popover="manual" style="inset:auto;left:200px;top:110px;width:300px;height:60px;margin:0"><iframe src="chrome-extension://nobody/list.html"></iframe></div>`).join("")}<script>HTMLElement.prototype.showPopover.call(named); bare.showPopover(); gone.showPopover(); document.querySelector("[name=email]").addEventListener("scroll", () => bare.removeAttribute("popover")); gone.addEventListener("beforetoggle", () => gone.remove())</script>`),
  // A login in front of the page itself, with the sign of another extension in it.
  "/own": page(`<div id="box" popover="manual" style="inset:60px auto auto 120px;width:420px;margin:0">${form}<iframe src="chrome-extension://nobody/icon.html" style="width:20px;height:20px;border:0"></iframe></div><script>box.showPopover()</script>`),
  // Asks whether something is missing whenever the cursor leaves a field.
  "/missing": page(`${form.replaceAll("<input", "<input required")}<script>
    const all = document.forms[0];
    Object.assign(window, { asked: 0, wrong: [] });
    const ask = (when) => ++asked && all.checkValidity() !== [...all.querySelectorAll("input")].every(({ value }) => value) && wrong.push(when);
    for (const type of ["change", "blur"]) all.addEventListener(type, ({ target: { name } }) => { ask(\`\${type} of \${name}\`); setTimeout(ask, 0, \`after \${type} of \${name}\`); }, true);
  </script>`),
  // Keeps its fields read only until somebody comes there, so that no browser fills them in. The other one draws them late.
  "/shy": page(shy),
  "/shy/again": page(shut(`onfocus="this.removeAttribute('readonly')" onblur="this.setAttribute('readonly', '')"`)),
  "/shy/soon": page(shut(`onfocus="setTimeout(() => this.removeAttribute('readonly'), 40)"`)),
  "/shy/never": page(shut("")),
  // The site has fixed the name, and only the password is open.
  "/shy/fixed": page(form.replace("<input", `<input readonly value="martin"`)),
  // Shows a key in a field for passwords. The login is in a frame.
  "/shy/key": page(`<label>Your key <input type="password" readonly value="Shown-Key-1"></label><iframe src="https://inner-demo.ro/login" style="width:600px;height:380px;border:0"></iframe>`),
  "/shy/late": page(`<div id="late"></div><script>setTimeout(() => (late.innerHTML = ${JSON.stringify(shy)}), 900)</script>`),
  // Calls off all that waits, also what is not its own.
  "/off": page(`${form}<script>addEventListener("mousedown", () => { for (const [ask, off] of [[setTimeout, clearTimeout], [requestAnimationFrame, cancelAnimationFrame]]) for (let i = ask(() => {}); i > 0; i--) off(i); }, true)</script>`),
  "/around": page(`<iframe src="https://inner-demo.ro/login" style="width:600px;height:380px;border:0"></iframe>`),
};
await context.route("https://**/*", (route) => {
  const body = PAGES[new URL(route.request().url()).pathname];
  return route.fulfill(body ? { contentType: "text/html", body } : { status: 404, body: "" });
});
// Counts the pictures that have two lists in them, and those with a field that nobody can write in. The browser says
// what has another size when all is ready for the next picture, and nothing can change that any more.
await context.addInitScript(() => {
  const lists = () => [...document.querySelectorAll(":popover-open:not(form)")].filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().right > 0);
  Object.assign(window, {
    both: 0, grey: 0, keys: [],
    here: () => ["panel", "other"].filter((name) => lists().some((el) => (name === "other" ? el.id === name : el.shadowRoot?.querySelector(`.${name}`)))).join(" and "),
  });
  let mark;
  const pictures = new ResizeObserver(() => {
    both += Number(here() === "panel and other");
    grey += document.querySelectorAll("[readonly]").length;
  });
  requestAnimationFrame(function next() {
    if (!mark && document.body) pictures.observe((mark = document.body.appendChild(Object.assign(document.createElement("i"), { style: "position:fixed;left:0;top:0;height:1px" }))));
    if (mark) mark.style.width = mark.style.width === "1px" ? "2px" : "1px";
    requestAnimationFrame(next);
  });
  addEventListener("mousedown", ({ target }) => (window.held = target.readOnly), true);
  document.addEventListener("focusin", ({ target }) => (window.held ||= Boolean(target.readOnly))); // or only when the cursor has come
  addEventListener("touchstart", ({ target }) => (window.touched = target.readOnly), true);
  addEventListener("keydown", (event) => event.isTrusted && setTimeout(() => keys.push(`${event.key}${event.defaultPrevented ? " taken" : ""}`)), true);
});

if (chrome) for (const path of extensions) await browser.send("Extensions.loadUnpacked", { path });
await watchErrors(context);
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 100))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
  }
};
const app = await until(() => context.pages().find((p) => p.url().includes("app.html")), "setup page opens after install");
const worker = context.serviceWorkers().find((one) => new URL(one.url()).host === new URL(app.url()).host);
const engine = (method, ...args) =>
  app.evaluate(async ([m, x]) => {
    const r = await chrome.runtime.sendMessage({ to: "engine", method: m, args: x });
    if (!r?.ok) throw new Error(r?.error ?? "no answer");
    return r.value;
  }, [method, args]);
const save = (host, more) => engine("save", { kind: "login", title: host, url: `https://${host}/login`, username: "martin", secret: "Real-Pass-1", tags: [], ...more });
const open = async (address) => {
  const tab = await context.newPage();
  await tab.goto(`https://${address}`);
  await tab.waitForTimeout(500); // CTRL has looked at the form
  return tab;
};
const mail = (tab) => tab.locator("[name=email]");
const here = (tab) => tab.evaluate(() => window.here());
const comes = (tab, what) => until(async () => (await here(tab)) === what, `${what || "nothing"} is there, and not something else`);
// It is there, and stays alone for longer than the other one needs to come up.
const alone = async (tab, what) => {
  await comes(tab, what);
  await tab.waitForTimeout(700);
  assert.deepEqual([await here(tab), await tab.evaluate(() => [both, grey])], [what, [0, 0]]);
};
// The browser counts how often it has shown its own list.
const SHOWN = chrome ? "Autofill.PopupInteraction.PopupLevel.0" : "Microsoft.Autofill.SuggestionHeaderMetric.Autocomplete";
const shown = async () => (await browser.send("Browser.getHistograms", { query: SHOWN })).histograms.find(({ name }) => name === SHOWN)?.count ?? 0;
const shows = async (run) => {
  const before = await shown();
  await run();
  await new Promise((done) => setTimeout(done, 500));
  return (await shown()) - before;
};
const come = async ({ mouse }, el) => {
  const { x, y, height } = await el.boundingBox();
  await mouse.move(x + 90, y + height + 30, { steps: 4 });
  await mouse.move(x + 90, y + height / 2, { steps: 4 });
};
// A quick press, with `then` right behind it: the page gets both one after the other, however busy it is.
const quick = async (tab, el, then) => {
  await come(tab, el);
  return Promise.all([tab.mouse.down(), tab.mouse.up(), then?.()]);
};

const [part, parts] = (process.env.PART ?? "1/1").split("/").map(Number);
let count = 0;
let failed = 0;
let passed = 0;
async function test(name, run) {
  if (count++ % parts !== part - 1 || (process.env.ONLY && !name.includes(process.env.ONLY))) return;
  const before = new Set(context.pages());
  try {
    await run();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, process.env.LONG ? 30 : 5).join("\n      ")}`);
  }
  for (const tab of context.pages()) if (!before.has(tab)) await tab.close();
}

await engine("setSettings", { lockAfter: 0 });
await engine("create", "tavilo-renuka-sobemi-47");
for (const host of ["shop-demo.ro", "bank-demo.ro", "inner-demo.ro"]) await save(host, { totp: "JBSWY3DPEHPK3PXP" });

await test("its list comes alone, and the page gets its keys", async () => {
  const tab = await open("shop-demo.ro/login");
  await click(mail(tab));
  await alone(tab, "panel");
  assert.deepEqual(await tab.locator(".panel button").evaluateAll((all) => all.map((el) => el.tabIndex)), [-1, -1]); // the cursor stays in the page
  // The other one would keep Enter for as long as it believes that its list is there.
  await press(tab, "Enter");
  assert.deepEqual(await tab.evaluate(() => [window.sent, keys]), [1, ["Enter"]]);
  // Here it has opened its list, as it always does with the cursor, and has to hear that nobody needs it.
  await press(tab, "Tab");
  await alone(tab, "panel");
  await press(tab, "Enter");
  assert.deepEqual(await tab.evaluate(() => [window.sent, keys, document.activeElement.id]), [2, ["Enter", "Tab", "Enter"], "pw"]);
  // What somebody writes by hand is their own, and then the other one has its turn.
  await click(mail(tab));
  await press(tab, "c");
  await comes(tab, "other");
  assert.equal(await tab.evaluate(() => both), 0);
});

await test("where CTRL has nothing, everything is as it was", async () => {
  const tab = await open("nothing-demo.ro/login");
  await click(mail(tab));
  await alone(tab, "other");
  assert.deepEqual(await tab.evaluate(() => [held, document.documentElement.dataset.closed]), [false, undefined]);
});

await test("a list to unlock CTRL, and one for a new password, come alone too", async () => {
  const other = await open("nothing-demo.ro/signup");
  await click(other.locator("#pw"));
  await alone(other, "panel");
  assert.equal(await other.evaluate(() => held), true);
  await click(mail(other)); // CTRL has nothing for this one
  await alone(other, "other");
  assert.equal(await other.evaluate(() => held), false);
  await engine("lock");
  const tab = await open("shop-demo.ro/login");
  await click(mail(tab));
  await alone(tab, "panel");
  assert.equal(await tab.evaluate(() => held), true);
  await engine("unlock", "tavilo-renuka-sobemi-47");
});

await test("a field in which nobody signs in, one for a code and the menu of the mouse stay as they are", async () => {
  const tab = await open("shop-demo.ro/search");
  const held = () => tab.evaluate(() => window.held);
  await click(tab.locator("#q"));
  assert.equal(await held(), false, "for a search");
  await click(tab.locator("#price"));
  await press(tab, "7");
  assert.deepEqual(await tab.locator("#price").evaluate((el) => [el.readOnly, el.value]), [true, "5"], "what the page keeps like that");
  await mail(tab).click({ button: "right" }); // in there Paste would be grey
  assert.equal(await held(), false, "for the menu");
  await click(mail(tab));
  assert.equal(await held(), true);
  await tab.goto("https://shop-demo.ro/code");
  await tab.waitForTimeout(500);
  await click(tab.locator("#code"));
  await comes(tab, "panel");
  assert.equal(await held(), false, "for a code");
});

await test("the cursor and what somebody marks are where they would be without CTRL", async () => {
  const marks = [];
  for (const site of ["nothing", "shop"]) {
    const tab = await open(`${site}-demo.ro/login`);
    await mail(tab).fill("one two three four");
    const { x, y } = await mail(tab).boundingBox();
    const at = () => mail(tab).evaluate((el) => [el.selectionStart, el.selectionEnd]);
    const away = async () => {
      await tab.mouse.click(x - 60, y - 40); // the cursor leaves the field
      await tab.waitForTimeout(150);
    };
    const all = [];
    for (const count of [1, 2, 3]) {
      await away();
      await tab.mouse.click(x + 45, y + 12, { clickCount: count });
      all.push(await at());
    }
    await away();
    await tab.mouse.move(x + 3, y + 12);
    await tab.mouse.down();
    await tab.mouse.move(x + 45, y + 12, { steps: 6 });
    await tab.mouse.up();
    all.push(await at());
    assert.equal(await tab.evaluate(() => held), site === "shop");
    marks.push(all);
  }
  const [without, beside] = marks;
  assert.deepEqual(beside, without);
  assert.ok(new Set(without.map(String)).size === 4 && without[3][1] - without[3][0] > 3, String(without)); // each one marks something else
});

await test("after CTRL has filled in the form, Enter sends it", async () => {
  const filled = async (first) => {
    const tab = await open("shop-demo.ro/login");
    await click(tab.locator(first));
    await click(tab.locator(".panel .row"));
    await until(() => tab.evaluate(() => pw.value === "Real-Pass-1" && document.querySelector("[name=email]").value === "martin"), "filled in");
    return tab;
  };
  for (const first of ["[name=email]", "#pw"]) {
    const tab = await filled(first);
    await tab.waitForTimeout(500);
    assert.equal(await here(tab), "");
    await press(tab, "Enter");
    assert.deepEqual(await tab.evaluate(() => [window.sent, keys, document.querySelectorAll("[readonly]").length]), [1, ["Enter"], 0], first);
    assert.ok((await tab.evaluate(() => grey)) < 2, first); // once in some hundred times a picture comes just while a name is held
    await tab.close();
  }
  // The list of CTRL does not come again so soon, and then nobody has to wait for it.
  const tab = await filled("#pw");
  await mail(tab).click();
  assert.equal(await tab.evaluate(() => held), false);
});

await test("whoever closes it gets the others, there and for a while", async () => {
  const tab = await open("shop-demo.ro/login");
  await click(mail(tab));
  await comes(tab, "panel");
  await click(tab.getByRole("button", { name: "Close" }));
  await comes(tab, "other");
  await click(tab.locator("#pw"));
  await alone(tab, "other");
  // Whoever has gone elsewhere meanwhile does not want that one either.
  const gone = await open("bank-demo.ro/login");
  await click(mail(gone));
  await click(gone.getByRole("button", { name: "Close" }));
  await gone.mouse.click(5, 5);
  await alone(gone, "");
  await gone.close();
  await tab.reload();
  await click(mail(tab));
  await alone(tab, "other");
  // Only this site in this tab.
  const second = await open("shop-demo.ro/login");
  await click(mail(second));
  await alone(second, "panel");
  await tab.goto("https://bank-demo.ro/login");
  await click(mail(tab));
  await alone(tab, "panel");
  // Nor does it fill in anything by itself there.
  await engine("setSettings", { fillOnLoad: true });
  await tab.goto("https://shop-demo.ro/login");
  await second.reload();
  await until(() => second.evaluate(() => pw.value === "Real-Pass-1"), "filled in where nobody has closed it");
  assert.equal(await tab.evaluate(() => pw.value), "");
  await engine("setSettings", { fillOnLoad: false });
  await tab.bringToFront();
  await click(mail(tab));
  await alone(tab, "other");
  // Ten minutes later that was another time.
  const later = () => worker.evaluate(async () => {
    const all = await chrome.storage.session.get(null);
    for (const [key, state] of Object.entries(all)) if (state?.aside) await chrome.storage.session.set({ [key]: { ...state, aside: { ...state.aside, at: state.aside.at - 600_000 } } });
  });
  await later();
  await tab.reload();
  await click(mail(tab));
  await alone(tab, "panel");
});

await test("whoever asks for CTRL has its list back", async () => {
  const { id } = (await engine("snapshot")).items.find(({ title }) => title === "shop-demo.ro");
  for (const [way, ask] of [
    ["an account that somebody chooses in CTRL", () => app.evaluate((id) => chrome.runtime.sendMessage({ to: "worker", method: "fillTab", args: [id] }), id)],
    ["the keys of CTRL", () => worker.evaluate(() => void chrome.commands.onCommand.dispatch("fill"))],
    ["the master password", async () => {
      await engine("lock");
      await engine("unlock", "tavilo-renuka-sobemi-47");
    }],
  ]) {
    const tab = await open("shop-demo.ro/login");
    await click(mail(tab));
    await click(tab.getByRole("button", { name: "Close" }));
    await comes(tab, "other");
    await tab.bringToFront();
    await ask();
    await tab.waitForTimeout(1200); // it can fill in the form
    await tab.evaluate(() => void (grey = 0));
    for (const again of [false, true]) {
      if (again) await tab.reload();
      await tab.mouse.click(5, 5);
      await click(mail(tab));
      await alone(tab, "panel").catch((error) => { throw new Error(`${way}: ${error.message}`); });
      assert.equal(await tab.evaluate(() => held), true, way);
    }
    await tab.close();
  }
});

await test("an entry with nothing for a login leaves the field to the others", async () => {
  await save("code-demo.ro", { username: "", secret: "", totp: "JBSWY3DPEHPK3PXP" });
  const tab = await open("code-demo.ro/login");
  for (const field of [mail(tab), tab.locator("#pw")]) {
    await click(field);
    await alone(tab, "other");
    assert.equal(await tab.evaluate(() => held), false);
  }
});

await test("what has changed in CTRL counts from the next press on", async () => {
  const tab = await open("later-demo.ro/login");
  const next = async (what, when) => {
    await tab.waitForTimeout(300);
    await click(mail(tab));
    await alone(tab, what).catch((error) => { throw new Error(`${when}: ${error.message}`); });
    assert.equal(await tab.evaluate(() => held), what === "panel", when);
    await tab.mouse.click(5, 5);
    await comes(tab, "");
  };
  await next("other", "nothing there");
  await engine("lock");
  await next("panel", "locked");
  await engine("unlock", "tavilo-renuka-sobemi-47");
  await next("other", "unlocked");
  // While it lies behind another one it hears nothing, and asks when somebody comes back. A browser that a test
  // drives tells no page of that.
  await app.bringToFront();
  await save("later-demo.ro");
  await tab.bringToFront();
  await tab.evaluate(() => void document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await next("panel", "saved meanwhile");
});

await test("one that does not listen waits too, and comes back", async () => {
  const tab = await open("shop-demo.ro/login#deaf");
  await click(mail(tab));
  await press(tab, "Tab"); // it comes with the cursor
  await alone(tab, "panel");
  assert.equal(await tab.evaluate(() => document.documentElement.dataset.closed), "1");
  await click(tab.getByRole("button", { name: "Close" }));
  await comes(tab, "other");
});

await test("one that always comes back does not keep CTRL busy", async () => {
  const tab = await open("shop-demo.ro/login#stubborn");
  await click(mail(tab));
  await press(tab, "Tab");
  await tab.waitForTimeout(1500);
  const times = () => tab.evaluate(() => Number(document.documentElement.dataset.closed));
  const before = await times();
  await tab.waitForTimeout(700);
  assert.equal(await times(), before);
  assert.ok(before > 3 && before < 30, `closed ${before} times`);
  await press(tab, "Shift+Tab"); // and at the next field it waits again
  await until(async () => (await times()) > before + 3, "closed at the next field too");
});

await test("what else another extension shows stays where it is, and nobody has to press twice", async () => {
  for (const what of ["icon", "note"]) {
    const tab = await open(`shop-demo.ro/login#${what}`);
    await click(mail(tab));
    await comes(tab, "panel");
    await press(tab, "Tab");
    await comes(tab, "panel and other");
    await tab.waitForTimeout(500);
    assert.deepEqual([await here(tab), await tab.evaluate(() => document.documentElement.dataset.closed)], ["panel and other", undefined], what);
    await click(tab.locator(".panel .row"));
    await until(() => tab.evaluate(() => pw.value === "Real-Pass-1"), `filled in, with ${what}`);
    await tab.close();
  }
});

// What comes to the front brings a screen of its own along, out of sight, above all that was there before.
await test("what the page brings to the front later keeps nobody from the list", async () => {
  const tab = await open("shop-demo.ro/login");
  await tab.evaluate(() => {
    window.heard = [];
    for (const name of ["beforetoggle", "toggle"]) addEventListener(name, (event) => { heard.push(event.target.id); if (event.target.id !== "word") event.preventDefault(); }, true);
    window.say = () => {
      const word = Object.assign(document.createElement("div"), { id: "word", popover: "manual", textContent: "Hello" });
      word.style.cssText = "inset:auto 10px 10px auto;margin:0";
      document.body.append(word);
      word.showPopover();
    };
  });
  await click(mail(tab));
  await alone(tab, "panel");
  for (let i = 0; i < 6; i++) {
    await tab.evaluate(() => say());
    await tab.waitForTimeout(250);
  }
  await click(tab.locator(".panel .row"));
  await until(() => tab.evaluate(() => pw.value === "Real-Pass-1"), "filled in");
  // It hears only of its own, or it could call off that of CTRL.
  assert.deepEqual(await tab.evaluate(() => [...new Set(heard)]), ["word"]);
});

await test("a page that always comes to the front again gets that in the end", async () => {
  const tab = await open("shop-demo.ro/login");
  await click(mail(tab));
  await comes(tab, "panel");
  await tab.evaluate(() => {
    const over = Object.assign(document.createElement("div"), { id: "over", popover: "manual" });
    const { left, bottom } = document.querySelector("[name=email]").getBoundingClientRect();
    over.style.cssText = `inset:auto;left:${left}px;top:${bottom}px;width:260px;height:60px;margin:0`;
    document.body.append(over);
    setInterval(() => { over.hidePopover(); over.showPopover(); }, 40);
    requestAnimationFrame(function look() {
      const at = document.elementFromPoint(left + 100, bottom + 30);
      if (at !== over) window.last = performance.now();
      requestAnimationFrame(look);
    });
  });
  await tab.waitForTimeout(4000);
  assert.ok((await tab.evaluate(() => performance.now() - last)) > 1000);
  assert.equal(await here(tab), "panel");
});

await test("the list and the notice of CTRL keep nobody from each other", async () => {
  const tab = await open("shop-demo.ro/login");
  const say = (title) => worker.evaluate(async (title) => {
    const toast = { token: title, tone: "note", title, detail: "Said by a test", until: Date.now() + 60_000, actions: [] };
    for (const { id } of await chrome.tabs.query({ url: "https://shop-demo.ro/login" })) await chrome.tabs.sendMessage(id, { type: "toast", toast });
  }, title);
  const notice = tab.locator(".toast");
  const close = notice.getByRole("button", { name: "Close" });
  await say("Before the list");
  await notice.waitFor();
  await tab.waitForTimeout(500);
  assert.equal(await notice.evaluate((el) => el.style.animation), "", "it came in as ever");
  await click(mail(tab));
  await comes(tab, "panel");
  await click(close);
  await notice.waitFor({ state: "detached" });
  await comes(tab, "panel");
  await say("After the list");
  await notice.waitFor();
  await click(tab.locator(".panel .row"));
  await until(() => tab.evaluate(() => pw.value === "Real-Pass-1"), "filled in");
});

await test("what only looks like such a list does not stop the one of CTRL", async () => {
  const tab = await open("shop-demo.ro/named");
  await click(mail(tab));
  await comes(tab, "panel");
  // It still goes where its field goes, with each picture, whatever else comes to the front.
  await tab.evaluate(() => {
    for (const name of ["hidePopover", "showPopover"]) HTMLElement.prototype[name].call(named);
    for (const what of [window, document]) what.dispatchEvent(new Event("beforetoggle")); // said by the page itself
  });
  const under = () => tab.evaluate(() => {
    const list = [...document.querySelectorAll("[popover]:not(form)")].map((el) => el.shadowRoot?.querySelector(".panel")).find(Boolean);
    return Math.round(list.getBoundingClientRect().top - document.querySelector("[name=email]").getBoundingClientRect().bottom);
  });
  const before = await under();
  await tab.evaluate(() => void (document.body.style.marginTop = "200px"));
  await tab.waitForTimeout(200);
  assert.equal(await under(), before);
  assert.deepEqual(await tab.evaluate(() => [bare.popover, Boolean(document.getElementById("gone"))]), [null, false]);
  await click(tab.getByRole("button", { name: "Close" }));
  await comes(tab, "other"); // and what does not come back stops nobody else. The browser's list of errors is empty in the end
});

await test("a login in front of the page stays there, also with something of another extension in it", async () => {
  const tab = await open("shop-demo.ro/own");
  await click(mail(tab));
  await alone(tab, "panel");
  assert.equal(await tab.evaluate(() => box.matches(":popover-open")), true);
  await click(tab.locator(".panel .row"));
  await until(() => tab.evaluate(() => pw.value === "Real-Pass-1"), "filled in");
});

await test("a field that waits does not count as filled in", async () => {
  const tab = await open("shop-demo.ro/missing");
  await click(mail(tab));
  await press(tab, "c");
  await click(tab.locator("#pw"));
  await comes(tab, "panel");
  assert.deepEqual(await tab.evaluate(() => [held, asked, wrong]), [true, 4, []]);
  // The same where CTRL goes from one to the other.
  await click(tab.locator(".panel .row"));
  await until(() => tab.evaluate(() => pw.value === "Real-Pass-1"), "filled in");
  await tab.waitForTimeout(100);
  assert.deepEqual(await tab.evaluate(() => [asked > 8, wrong]), [true, []]);
});

await test("a login in a frame, where the other list comes in the page around it", async () => {
  const tab = await open("around-demo.ro/around");
  const frame = tab.frames()[1];
  await click(mail(frame));
  await until(() => frame.evaluate(() => here() === "panel"), "the list in the frame");
  await frame.waitForTimeout(700);
  assert.deepEqual([await here(tab), await frame.evaluate(() => here())], ["", "panel"]);
  await press(tab, "Tab"); // and with the cursor
  await frame.waitForTimeout(900);
  assert.deepEqual([await here(tab), await frame.evaluate(() => here())], ["", "panel"]);
  await press(tab, "Enter");
  assert.deepEqual(await frame.evaluate(() => [window.sent, keys]), [1, ["Tab", "Enter"]]);
  await click(frame.getByRole("button", { name: "Close" }));
  await comes(tab, "other");
  assert.equal(await frame.evaluate(() => here()), "");
});

await test("the browser keeps its own list while the one of CTRL comes", async () => {
  // It offers what somebody has written in a field of that name before.
  const known = await open("nothing-demo.ro/login#deaf");
  await click(mail(known));
  await known.keyboard.type("somebody@mail-demo.ro", { delay: 20 });
  await click(known.locator("#pw"));
  await known.keyboard.type("Nobodys-1", { delay: 20 });
  await known.locator("button").click();
  await until(async () => {
    await known.reload();
    await known.waitForTimeout(400);
    return (await shows(() => quick(known, mail(known)))) > 0;
  }, "the browser shows its list, and counts that under this name");
  const tab = await open("shop-demo.ro/login");
  for (const time of ["first", "second"]) assert.equal(await shows(() => quick(tab, mail(tab))), 0, `with the ${time} press`);
  assert.deepEqual([await here(tab), await tab.evaluate(() => [held, grey, document.activeElement.name])], ["panel", [true, 0, "email"]]);
  for (const path of ["shy", "shy/late"]) {
    const closed = await open(`shop-demo.ro/${path}`);
    await mail(closed).waitFor();
    await closed.waitForTimeout(900); // CTRL has looked again
    assert.equal(await shows(() => quick(closed, mail(closed))), 0, `in a field that opens only then, ${path}`);
    assert.deepEqual([await here(closed), await closed.evaluate(() => document.activeElement.readOnly)], ["panel", false], path);
    await closed.close();
  }
  // One that goes and comes back is known at once.
  const back = await open("shop-demo.ro/login");
  await back.evaluate(() => new Promise((done) => {
    const [all] = document.forms;
    all.remove();
    setTimeout(() => done(document.body.prepend(all)), 1500);
  }));
  assert.equal(await shows(() => quick(back, mail(back))), 0, "in a login that comes back");
  await back.close();
  // This key opens it too, also where the page has put the cursor.
  assert.equal(await shows(() => press(tab, "ArrowDown")), 0, "with a key");
  const moved = await open("shop-demo.ro/login");
  await moved.mouse.click(700, 500); // before that no key opens the list of the browser
  await moved.evaluate(() => document.querySelector("[name=email]").focus());
  await comes(moved, "panel");
  assert.equal(await moved.evaluate(() => held), false, "only a press holds it");
  assert.equal(await shows(() => press(moved, "ArrowDown")), 0, "with a key, where the page has put the cursor");
  // Without a mouse that key is the way to it, once Escape has closed the one of CTRL.
  await press(moved, "Escape");
  await comes(moved, "");
  assert.ok((await shows(() => press(moved, "ArrowDown"))) > 0, "with a key, after Escape");
  // And after the x it is there again.
  await moved.close();
  await click(tab.getByRole("button", { name: "Close" }));
  assert.ok((await shows(() => quick(tab, mail(tab)))) > 0, "after the x");
  assert.equal(await tab.evaluate(() => held), false);
});

await test("who writes at once loses no letter, also where the page is busy", async () => {
  for (const [path, first] of [["login"], ["busy"], ["busy", "before the mouse is up"]]) {
    const tab = await open(`shop-demo.ro/${path}`);
    const write = () => tab.keyboard.type("martin@mail-demo.ro");
    if (first) await come(tab, mail(tab)).then(() => Promise.all([tab.mouse.down(), write(), tab.mouse.up()]));
    else await quick(tab, mail(tab), write);
    await tab.waitForTimeout(300);
    assert.equal(await mail(tab).inputValue(), "martin@mail-demo.ro", [path, first].join(" "));
    assert.deepEqual(await tab.evaluate(() => [held, grey, document.querySelectorAll("[readonly]").length]), [true, 0, 0], path);
    await tab.close();
  }
});

await test("fills in the name and the password where the page opens each field only for the cursor", async () => {
  const values = (tab) => tab.evaluate(() => [...document.querySelectorAll("input")].map(({ value }) => value).join());
  const both = (tab, what) => until(async () => (await values(tab)) === "martin,Real-Pass-1", what);
  for (const way of ["shy", "shy/again", "shy/soon"]) {
    const id = await save(`${way.replace("/", "-")}-demo.ro`, { url: `https://${way.replace("/", "-")}-demo.ro/${way}` });
    const address = `${way.replace("/", "-")}-demo.ro/${way}`;
    for (const name of ["email", "password"]) {
      const tab = await open(address);
      await click(tab.locator(`[name=${name}]`));
      await comes(tab, "panel");
      await tab.waitForTimeout(700); // no press counts on what has just come up
      await click(tab.locator(".panel .row"));
      await both(tab, `${way}, from the list under the ${name}`);
      await tab.close();
    }
    for (const [what, ask] of [
      ["the small window", () => app.evaluate((id) => chrome.runtime.sendMessage({ to: "worker", method: "fillTab", args: [id] }), id)],
      ["the keys of CTRL", () => worker.evaluate(() => void chrome.commands.onCommand.dispatch("fill"))],
    ]) {
      const tab = await open(address);
      await tab.bringToFront();
      await ask();
      await both(tab, `${way}, from ${what}`);
      await tab.close();
    }
    const [tab] = await Promise.all([context.waitForEvent("page"), app.evaluate((id) => chrome.runtime.sendMessage({ to: "worker", method: "openAndFill", args: [id] }), id)]);
    await tab.waitForURL(`https://${address}`);
    await both(tab, `${way}, from the entry, which opens the page`);
    await tab.close();
  }
  // Nobody chose anything here, so the page stays as it is. And what never opens gets nothing.
  await engine("setSettings", { fillOnLoad: true });
  const alone = await open("shy-demo.ro/shy");
  await alone.waitForTimeout(1200);
  assert.deepEqual([await values(alone), await alone.evaluate(() => document.querySelectorAll("[readonly]").length)], [",", 2]);
  await engine("setSettings", { fillOnLoad: false });
  await alone.goto("https://shy-demo.ro/shy/never");
  await alone.bringToFront();
  await worker.evaluate(() => void chrome.commands.onCommand.dispatch("fill"));
  await alone.waitForTimeout(1200);
  assert.equal(await values(alone), ",");
  // The list of the next field stays when the one before does not open.
  await alone.goto("https://shy-demo.ro/shy/fixed");
  await alone.waitForTimeout(500);
  await alone.evaluate(() => {
    document.querySelector("[name=email]").focus();
    setTimeout(() => pw.focus(), 40);
  });
  await comes(alone, "panel");
  await alone.waitForTimeout(400);
  assert.equal(await here(alone), "panel");
  // A key that the page shows is no login, so with the keys the list comes in the frame.
  await alone.goto("https://shy-demo.ro/shy/key");
  await alone.waitForTimeout(500);
  await alone.bringToFront();
  await worker.evaluate(() => void chrome.commands.onCommand.dispatch("fill"));
  await comes(alone.frames()[1], "panel");
  await alone.close();
});

await test("a field is held for no picture, and free once the mouse is up where the page calls off all that waits", async () => {
  const slow = await open("shop-demo.ro/login");
  await come(slow, mail(slow));
  await slow.mouse.down();
  await comes(slow, "panel");
  await slow.waitForTimeout(300);
  assert.deepEqual(await slow.evaluate(() => [held, grey]), [true, 0], "while the mouse is still down");
  await slow.mouse.up();
  const tab = await open("shop-demo.ro/off");
  await click(mail(tab));
  await tab.waitForTimeout(200);
  await tab.keyboard.insertText("martin@mail-demo.ro"); // as when somebody speaks, without a key
  assert.deepEqual([await tab.evaluate(() => held), await mail(tab).inputValue()], [true, "martin@mail-demo.ro"]);
});

await test("a finger gets its keyboard at once", async () => {
  const tab = await open("shop-demo.ro/login");
  const touch = await context.newCDPSession(tab);
  await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const { x, y } = await mail(tab).boundingBox();
  for (const time of ["first", "second"]) {
    for (const type of ["touchStart", "touchEnd"]) await touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [{ x: x + 40, y: y + 10 }] : [] });
    await comes(tab, "panel");
    assert.deepEqual(await tab.evaluate(() => [touched, held]), [false, false], `with the ${time} touch`);
  }
});

await test("a program in a hidden page can write at once", async () => {
  const tab = await open("shop-demo.ro/login");
  // Tells it only to the script of CTRL.
  const cdp = await context.newCDPSession(tab);
  const own = new Promise((done) => cdp.on("Runtime.executionContextCreated", ({ context }) => context.origin && app.url().startsWith(context.origin) && done(context.id)));
  await cdp.send("Runtime.enable");
  await cdp.send("Runtime.evaluate", { contextId: await own, expression: 'void Object.defineProperty(Document.prototype, "hidden", { get: () => true })' });
  await click(mail(tab));
  assert.equal(await tab.evaluate(() => held), false);
});

await test("what is closed to AIs holds nothing before a hand was seen", async () => {
  await save("closed-demo.ro", { noAgents: true });
  const tab = await open("closed-demo.ro/login");
  const { x, y } = await mail(tab).boundingBox();
  await tab.mouse.click(x + 40, y + 10); // the mouse was nowhere before
  assert.equal(await tab.evaluate(() => held), false);
  await click(tab.locator("#pw"));
  await comes(tab, "panel");
  await click(mail(tab));
  assert.equal(await tab.evaluate(() => held), true);
});

await test("the settings say so when another extension decides whether the browser keeps passwords", async () => {
  await app.bringToFront();
  await app.evaluate(() => (location.hash = "#settings/others"));
  const ask = app.getByRole("switch", { name: "Browser asks to save passwords" });
  await ask.waitFor();
  await app.getByText("Another extension decides this, such as iCloud Passwords.").waitFor();
  assert.deepEqual([await ask.isDisabled(), await ask.getAttribute("aria-checked")], [true, "false"]);
  // Once that one lets go of it, CTRL can decide. It shows what the browser does, and at once.
  const other = context.serviceWorkers().find((one) => one.url().endsWith("/worker.js"));
  await other.evaluate(() => chrome.privacy.services.passwordSavingEnabled.clear({}));
  await app.getByText("While this is off, only CTRL asks.").waitFor();
  assert.deepEqual([await ask.isDisabled(), await ask.getAttribute("aria-checked")], [false, "true"]);
  await ask.click();
  await until(async () => (await ask.getAttribute("aria-checked")) === "false", "it is off");
  assert.deepEqual(await app.evaluate(() => chrome.privacy.services.passwordSavingEnabled.get({})), { value: false, levelOfControl: "controlled_by_this_extension" });
  await other.evaluate(() => chrome.privacy.services.passwordSavingEnabled.set({ value: true }));
  await app.getByText("Another extension decides this, such as iCloud Passwords.").waitFor();
  assert.deepEqual([await ask.isDisabled(), await ask.getAttribute("aria-checked")], [true, "true"]);
});

await context.close();
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
for (const error of errors) (failed++, console.log(`FAIL  ${error}`));
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

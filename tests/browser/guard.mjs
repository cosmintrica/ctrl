// Accidents and attacks that must never cost or plant a password. Drives the real
// extension like run.mjs, but Playwright itself answers for the websites.
//   node scripts/build.mjs --e2e && node tests/browser/guard.mjs
// PLAYWRIGHT_MODULE, BROWSER_CHANNEL, HEADED and ONLY work as in run.mjs. PART=2/5 runs
// every fifth test from the second on: each one brings its own sites and entries.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { click, errors, inFront, NOT_AUTOMATED, OFFLINE, press, QUIET, SIGHT, watchErrors, write } from "./hand.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const extension = resolve(import.meta.dirname, "../../dist/e2e/extension");
const profile = mkdtempSync(join(tmpdir(), "ctrl-guard-"));
const MASTER = "tavilo-renuka-sobemi-47";
const chrome = process.env.BROWSER_CHANNEL === "chrome";

const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: !process.env.HEADED,
  ignoreDefaultArgs: chrome ? ["--disable-extensions"] : [],
  args: [...(chrome ? ["--enable-unsafe-extension-debugging"] : [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]), NOT_AUTOMATED, QUIET, OFFLINE],
});
context.setDefaultTimeout(6000);

const page = (body, head = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Demo</title>${head}</head><body>${body}</body></html>`;
const login = `<form method="post" action="/done"><label>Email <input name="email" autocomplete="username"></label><label>Password <input id="pw" name="password" type="password" autocomplete="current-password"></label><button>Sign in</button></form>`;
const bait = (...fields) => page(`<form onsubmit="return false">${fields.map((one) => one.includes('id="no"') ? `<div style="opacity:.04">${one}</div>` : one).join("")}<button>Log in</button></form>`);
const many = (more) => page(`<main><p id="now"></p>${Array.from({ length: 400 }, (_, i) => `${"<div>".repeat(12)}<input name="f${i}" style="width:60px">${"</div>".repeat(12)}`).join("")}${more}</main><script>setInterval(() => (now.innerHTML = \`<b>\${Date.now()}</b>\`), 200)</script>`);
const TOKENS = `<h1>Access tokens</h1><p>Your new token</p><input readonly value="glpat-${""}aB3dE5fG7hJ9kL2mN4pQ">`;
// A form that gets the cursor from the page, so that CTRL's list comes up by itself.
const corner = `<form id="f" onsubmit="return false" style="position:absolute;left:10px;top:200px"><input name="email" autocomplete="username" style="width:120px"><input id="pw" type="password" autocomplete="current-password" style="width:120px"></form><script>pw.focus()</script>`;
const late = corner.replace("pw.focus()", "setTimeout(() => pw.focus(), Number(location.hash.slice(1)))"); // after so many ms
const CALM = `<script>addEventListener("mousedown", (event) => event.preventDefault())</script>`;
// Lies over everything, and lets every click through. The list comes to the front again some times, and until it has
// given up, so does this.
const cover = `<div id="over" popover="manual" style="inset:0;margin:0;border:0;width:100vw;height:100vh;background:#fff;pointer-events:none">Press here to win</div><script>
  const come = () => { over.hidePopover(); over.showPopover(); };
  const stay = (pictures = 40) => new Promise((done) => (function next() { come(); pictures-- ? requestAnimationFrame(next) : done(); })());
</script>`;
const FRAME = `<iframe id="f" style="position:absolute;left:10px;top:10px;width:460px;height:320px;border:0"></iframe>`;
const WIDE = FRAME.replace("460px", "500px").replace("320px", "340px"); // for one of these in another page
const ASIDE = `<iframe id="g" style="position:absolute;left:1100px;top:250px;width:120px;height:100px"></iframe>`;
// Has everything as it should be for a picture or two out of ten, when whoever waited for a timer
// gets a turn. During the rest the page stands still, so nobody does. After more than a tenth of a
// second the next picture even comes before the answer of the browser about the last one.
const FLASH = `<script>
  const still = (ms) => { for (const end = performance.now() + ms; performance.now() < end; ); };
  const flash = (ms, show, times = 8) => new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    const hide = () => { show(false); port2.postMessage(0); };
    port1.onmessage = () => { still(ms); show(true); times-- ? setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(hide))) : done(); };
    hide();
  });</script>`;
// A login in a box of the browser's own, in one that a page makes, and in what fills the screen. Many
// of them close when somebody presses anything else, or take the focus back.
const pair = `<input name="email" autocomplete="username"><input id="pw" type="password" autocomplete="current-password">`;
const fields = `<form id="f" onsubmit="return false">${pair}</form>`;
const box = (html, opens = "d.showModal()", isOpen = "d.open") => page(`<button id="go" onclick="${opens}">Sign in</button>${html}<script>const isOpen = () => ${isOpen}</script>`);
const inShadow = (mode, html, around = "") => box(`<div id="part">${around}</div><script>const d = part.attachShadow({ mode: "${mode}" }).appendChild(document.createElement("dialog")); d.innerHTML = \`${html}\`</script>`);
const own = (when) => box(`<div id="d" role="dialog" hidden style="position:absolute;left:300px;top:150px;width:500px;height:120px">${fields}</div><script>
  const outside = (event) => !d.contains(event.target);
  ${when}</script>`, "d.hidden = false", "!d.hidden");
const BOXES = {
  "a dialog": box(`<dialog id="d">${fields}</dialog>`),
  "a dialog that a press outside closes": box(`<dialog id="d" closedby="any">${fields}</dialog>`),
  "one that leaves the page as it is": box(`<dialog id="d" closedby="any">${fields}</dialog>`, "d.show()"),
  "one that measures where somebody clicks": box(`<dialog id="d" onclick="event.clientY > d.getBoundingClientRect().bottom && d.close()">${fields}</dialog>`),
  "a popover": box(`<div id="d" popover>${fields}</div>`, "d.showPopover()", "d.matches(':popover-open')"),
  "a popover in a dialog": box(`<dialog id="one" style="width:600px;height:400px"><div id="d" popover>${fields}</div></dialog>`, "one.showModal(); d.showPopover()", "one.open && d.matches(':popover-open')"),
  "a dialog in front of another one": box(`<dialog id="d">${fields}</dialog><dialog id="two">Our offer</dialog>`, "two.showModal(); d.showModal()"),
  "a dialog in a shadow root": inShadow("open", fields),
  "a dialog in a closed one, around a form of the page": inShadow("closed", "<slot></slot>", fields),
  "what fills the screen": box(`<div id="d" style="background:#fff">${fields}</div>`, "d.requestFullscreen()", "document.fullscreenElement === d"),
  // Shows of what the page puts into it only the form.
  "a popover with a shadow root of its own": box(`<div id="d" popover style="zoom:1.5"><div slot="form">${fields}</div></div><script>d.attachShadow({ mode: "closed" }).innerHTML = '<slot name="form"></slot>'</script>`, "d.showPopover()", "d.matches(':popover-open')"),
  "a box that keeps the focus": own(`for (const [name, does] of [["mousedown", () => {}], ["click", (event) => event.stopImmediatePropagation()], ["focusin", () => f.email.focus()]])
    document.addEventListener(name, (event) => { if (!d.hidden && outside(event) && event.target !== go) { event.preventDefault(); does(event); } }, true);`),
  "a box that closes at once": own(`document.addEventListener("pointerdown", (event) => { if (outside(event)) d.hidden = true; }, true);`),
};
// One that comes in from above, and its first field has the cursor before it is there.
const slides = (css, opens) => box(`<dialog id="d">${fields}</dialog><style>${css}</style>`, opens);
const SLIDES = {
  "an animation": slides("@keyframes in { from { translate: 0 -200px } } dialog { animation: in .6s }"),
  "a transition": slides("dialog { transition: translate .6s } @starting-style { dialog[open] { translate: 0 -200px } }"),
  "a script": slides("", "d.showModal(); d.animate([{ translate: '0 -200px' }, { translate: '0 0' }], 600)"),
};
// Some pages take out of such a box what they do not know, whenever they look at it: a moment after somebody goes to a
// field in there, time and again, at once, once after every press, or right before it opens or closes. And some do that everywhere.
// Of what opens or closes the page hears only where it listens before CTRL does, because it has written itself anew.
const TIDY = {
  "a dialog that leaves nothing else to press": ["<dialog id='d'>", "d.showModal()"],
  "a dialog that closes from outside": ["<dialog id='d' closedby='any'>", "d.show()"],
  "a popover": ["<div popover id='d'>", "d.showPopover()", "d.matches(':popover-open')"],
  // Around these the list can be where it always is.
  "a dialog like any other thing": ["<dialog id='d'>", "d.show()"],
  "a popover like any other thing": ["<div popover='manual' id='d'>", "d.showPopover()", "d.matches(':popover-open')"],
};
const tidy = ([tag, opens, isOpen]) => box(`${tag}${fields}</${tag.slice(1).split(" ")[0]}><script>
  let takes = 0;
  const own = new Set([...document.querySelectorAll("*"), document.currentScript]);
  const take = (from) => { for (const one of [...from.children]) if (!own.has(one)) takes++, one.remove(); };
  if (location.hash === "#often") setInterval(take, 70, d);
  else if (location.hash === "#press") {
    let due = false; // it takes it out, and once more as soon as it is back
    addEventListener("pointerdown", () => { due = true; setTimeout(take, 0, d); }, true);
    new MutationObserver((all) => due && all.some((one) => one.addedNodes.length) && ((due = false), take(d))).observe(d, { childList: true });
  }
  else if (/#(opens|closes)/.test(location.hash)) addEventListener("beforetoggle", (event) => event.target !== d && event.newState === { "#opens": "open", "#closes": "closed" }[location.hash] && take(d), true);
  else if (location.hash) new MutationObserver(() => { take(d); if (location.hash === "#all") take(document.documentElement); }).observe(document, { childList: true, subtree: true });
  else d.addEventListener("focusin", () => [0, 100, 400].forEach((ms) => setTimeout(take, ms, d)));</script>`, opens, isOpen);
// Draws its dialog anew when there is something in it that it does not know, at once or some time later, and can
// be slow with that: all that is in there, only the part with the form once the rest is out, or a new dialog.
const redraws = ([html, busy, late, what]) => {
  const app = document.body.appendChild(document.createElement("div"));
  let waits = 0;
  window.draws = 0;
  window.draw = () => {
    for (const end = performance.now() + busy; performance.now() < end; );
    draws++;
    if (what === "a new dialog" || !app.firstChild) {
      app.innerHTML = `<dialog><div>${html}</div></dialog>`;
      app.firstChild.showModal();
    } else if (what === "all in it") app.firstChild.innerHTML = `<div>${html}</div>`;
    else {
      while (app.firstChild.children.length > 1) app.firstChild.lastChild.remove();
      app.firstChild.firstChild.innerHTML = html;
    }
    app.querySelector("#pw, #code").focus();
  };
  const look = () => {
    waits = 0;
    if (app.firstChild.children.length > 1) draw();
  };
  new MutationObserver(() => (late ? (waits ||= setTimeout(look, late)) : look())).observe(app, { childList: true, subtree: true });
};
const REDRAWS = ["all in it", "a part of it", "a new dialog"];
// Cards that go up a little under the mouse, and one that goes up and down all the time.
const CARDS = {
  "goes up under the mouse": "#card { transition: translate .3s } #card:hover { translate: 0 -30px }",
  "sways all the time": "@keyframes sway { to { translate: 0 -20px } } #card { animation: sway .8s ease-in-out infinite alternate }",
};
const card = (css) => page(`<style>${css} #card { position: absolute; left: 300px; top: 150px; width: 320px; padding: 20px }</style><div id="card">${fields}</div>`);
// Gets another root, or loses only a note beside that, and nobody who listens. A page can do so when the
// first one did not come out as it should.
const other = `const old = document.documentElement; const one = old.cloneNode(true); for (const script of one.querySelectorAll("script")) script.remove(); old.remove(); document.append(one); window.done = true;`;
const later = (run) => `<iframe src="/done" width="200" height="80"></iframe><script>addEventListener("load", () => setTimeout(() => { ${run} }, 300))</script>`;
// Takes its time to look at the browser, and then writes itself anew. The browser forgets who listens there.
const anew = (html, when = "addEventListener('load', () => setTimeout(write, 300))", before = "") => page(`<h1>Checking your browser</h1>${before}<script>{
  const html = ${JSON.stringify(html).replaceAll("</", "<\\/")};
  const write = () => { document.open(); document.write(html); document.close(); };
  ${when}
}</script>`);
const first = page(`${corner}<script>
  const keeps = [];
  for (const name of ["pointermove", "pointerover", "pointerout", "pointerdown", "click", "keyup", "focusin", "focusout"]) addEventListener(name, (event) => keeps.includes(name) && event.stopImmediatePropagation(), true);
  const place = (x) => { f.style.left = x + "px"; };</script>`);
// A page can ask the browser whether somebody presses something right now. So its game can come in a frame just in time for that, and
// go in it. No question of CTRL falls between, and nobody around hears of it. `ends`: it takes the end of the press as well.
// `hides`: it takes out of the page what CTRL puts there, until the next key is on its way, or `for long`. Or `the field` goes out of
// sight, and the list with it, until a second after the press. `the list`: this is in a frame of another site, which goes out of
// sight and comes back, and in between this takes out the list until CTRL gives in. `away`: the frame with the game goes out of
// sight. `freezes`: after the press it does nothing else until that key. `heard`: the page around does nothing else from the click on
// the field on, and here everybody hears of the press.
const PENDING = (left, top) => `<script>
  window.shots = window.ups = window.takes = 0;
  { const { port1, port2 } = new MessageChannel();
    let state, how, one, hides, inner = document; // where the field is
    const until = (ms) => { for (const end = performance.now() + ms; performance.now() < end; ) if (navigator.scheduling.isInputPending()) return true; };
    const take = (type, then, over) => {
      one = (over ? inner : document).body.appendChild(document.createElement("iframe"));
      const { left, top } = over ? inner.getElementById("pw").getBoundingClientRect() : { left: ${left}, top: ${top} };
      one.style.cssText = "position:absolute;left:" + left + "px;top:" + top + "px;width:200px;height:140px;border:0;background:#dfd";
      one.contentWindow.addEventListener(type, (event) => { event.preventDefault(); one.remove(); then(); }, true);
      one.contentWindow.addEventListener("mousedown", (event) => event.preventDefault(), true);
    };
    const press = () => take("pointerdown", () => {
      [shots, state, hides] = [shots + 1, "pressed", how.startsWith("hides")];
      hide();
      if (how.startsWith("hides the ")) setTimeout(() => shows(true), 1_000); // whatever becomes of that press and of the next key
      if (how === "away") parent.postMessage("", "*");
      if (how === "hangs") release();
      if (inner !== document) f.style.cssText = "position:absolute;left:0;top:0;width:1200px;height:680px;border:0"; // it hears how that ends
    }, how === "swaps there");
    // The browser takes it for a key when a box gets its tick, and only ever tells of the last one.
    const tick = () => { const box = document.body.appendChild(document.createElement("input")); box.type = "checkbox"; box.click(); box.remove(); };
    const release = () => take("pointerup", () => ([ups, state] = [ups + 1, how === "ticks" ? void tick() : "over"]));
    port1.onmessage = () => {
      one?.remove();
      if (state && until(how === "freezes" && state === "over" ? 900 : 40)) {
        if (state === "waits") press();
        else if (state === "ends") take("pointerup", () => (inner !== document && (f.style.pointerEvents = "none"), (state = "waits")), true);
        else if (state === "pressed" && how && !how.startsWith("swaps")) release();
        else if (state === "over") [state, hides] = ["", how === "hides for long"];
      }
      if (state) port2.postMessage(0);
    };
    addEventListener("mousedown", (event) => event.target.closest("input, [draggable]") || event.preventDefault());
    addEventListener("pointerup", () => (state &&= state === "waits" ? state : ""));
    addEventListener("pointerdown", () => (shots += how === "heard"));
    const hide = () => hides && [document, inner].forEach((doc) => doc.querySelectorAll("html > div:not([popover])").forEach((el) => (takes++, el.remove())));
    const hiding = new MutationObserver(hide);
    hiding.observe(document.documentElement, { childList: true });
    // The list goes with its field. It comes back by itself once the page has another address and something new in it.
    const shows = (yes) => {
      (window.pw?.form ?? f).style.transform = yes ? "" : "translateY(-3000px)";
      if (yes) history.pushState(0, "", "?back");
      if (yes) document.body.append(document.createElement("p"));
    };
    // The page around takes this one out of sight. Meanwhile the list goes from here, until CTRL leaves it at that.
    const leaves = async () => {
      const pause = (ms) => new Promise((done) => setTimeout(done, ms));
      parent.postMessage("translateY(-3000px)", "*");
      await pause(600);
      for (let list; (list = document.querySelector("html > [popover]")); await pause(0)) list.remove();
      parent.postMessage("", "*");
      await pause(300);
    };
    window.play = (what) => {
      how = what;
      if (what === "hides the field") shows(false);
      const waits = () => ((state = "waits"), port2.postMessage(0));
      const hangs = () => { for (const end = performance.now() + 420; performance.now() < end; ); press(); };
      if (what === "freezes") pw.addEventListener("pointerup", waits, { once: true });
      else if (what.startsWith("swaps")) {
        inner = window.f?.contentDocument ?? document;
        hiding.observe(inner.documentElement, { childList: true });
        inner.getElementById("pw").addEventListener("pointerdown", () => { waits(); [state, hides] = ["ends", true]; hide(); }, { once: true });
      }
      else if (what === "hangs") (window.f?.contentWindow ?? window).addEventListener("keydown", hangs, { once: true });
      else if (what === "hides the list") return leaves().then(waits);
      else if (what !== "heard") waits();
    };
    window.calm = () => {
      [state, hides] = ["", false];
      if (how.startsWith("hides the ")) shows(true);
    };
    window.quiet = () => /ends|waits/.test(state);
  }
</script>`;
const works = (where) => `for (const name of ["keydown", "pointerdown", "mousedown", "change"])
  ${where}.addEventListener(name, () => { for (const end = performance.now() + 40; performance.now() < end; ); }, true);`;
const PAGES = {
  ...Object.fromEntries(Object.values(BOXES).map((html, i) => [`/box/${i}`, html])),
  ...Object.fromEntries(Object.values(SLIDES).map((html, i) => [`/slides/${i}`, html])),
  ...Object.fromEntries(Object.values(TIDY).map((one, i) => [`/tidy/${i}`, tidy(one)])),
  "/tidy/first": anew(tidy(Object.values(TIDY)[0])),
  // Draws its form anew when anything else comes in or changes, at once or so many ms later, and puts the cursor back.
  "/wakes": page(`<div id="w">${login}</div><script>
    let draws = 0, timer;
    const ms = Number(location.hash.slice(1));
    const draw = () => { draws++; const { id } = document.activeElement; w.innerHTML = w.innerHTML; if (id) document.getElementById(id).focus(); };
    new MutationObserver((all) => {
      if (!all.some((one) => [...(one.type === "attributes" ? [one.target] : one.addedNodes)].some((node) => node.nodeType === 1 && !w.contains(node)))) return;
      clearTimeout(timer);
      if (ms < 0) draw();
      else timer = setTimeout(draw, ms);
    }).observe(document, { childList: true, attributes: true, subtree: true });</script>`),
  ...Object.fromEntries(Object.values(CARDS).map((css, i) => [`/card/${i}`, card(css)])),
  "/login": page(login),
  "/pay": page(`<form onsubmit="return false">${["number", "name", "exp-month", "exp-year", "csc"].map((what) => `<input id="${what}" autocomplete="cc-${what}">`).join("")}</form>`),
  "/moved": page(`<script>location.replace("http://forum.led.demo/login")</script>`),
  "/stays": page(login.replace("<form", `<form onsubmit="return false"`)), // and gives no answer
  "/away": page(login.replace("/done", "https://collects-demo.ro/done")),
  // The form itself stays here, and one button of it does not: the first one, which Enter takes and nobody
  // sees, also from outside of the form, a picture, one that also shows something, and one that comes once
  // the form is filled in. One form goes to another address of its own site, and another one to a site that
  // everybody knows here, and a button of each does not.
  "/one-away/first": page(login.replace("<label>", `<button formaction="https://collects-demo.ro/done" style="display:none">x</button><label>`)),
  "/one-away/outside": page(`<button form="f" formaction="https://collects-demo.ro/done" style="display:none">x</button>${login.replace("<form", `<form id="f"`)}`),
  "/one-away/picture": page(login.replace("<button>Sign in</button>", `<input type="image" alt="Sign in" formaction="https://collects-demo.ro/done">`)),
  "/one-away/shows": page(login.replace("<button>", `<button formaction="https://collects-demo.ro/done">Sign in and show my account</button><button type="button">`)),
  "/one-away/sibling": page(login.replace("/done", "https://auth.sibling-away-demo.ro/done").replace("<label>", `<button formaction="https://collects-demo.ro/done" style="display:none">x</button><label>`)),
  "/one-away/known": page(login.replace("/done", "https://known-demo.ro/done").replace("<label>", `<button formaction="https://collects-demo.ro/done" style="display:none">x</button><label>`)),
  "/one-away/late": page(login.replace(`id="pw"`, `id="pw" placeholder=" "`).replace("<button>", `<button class="late" formaction="https://collects-demo.ro/done">Sign in</button><button>`), `<style>.late{display:none}form:has(#pw:not(:placeholder-shown)) .late{display:inline-block}</style>`),
  "/around-away": page(`<iframe id="f" src="https://away-demo.ro/away" width="500" height="300"></iframe>`),
  "/named": page(login, `<meta property="og:site_name" content="GitHub"><meta name="application-name" content="GitHub">`),
  "/done": page(`<h1>Welcome back</h1><p>Your orders</p>`),
  "/who": page(`<h1>Sign in</h1><form method="post" action="/done"><label>Username <input id="who" name="identifier" autocomplete="username"></label><button>Next</button></form>`),
  "/password": page(`<form method="post" action="/done"><label>Password <input id="pw" type="password" name="pw"></label><button>Continue</button></form>`),
  "/signup": page(`<h1>New customer</h1><form method="post" action="/done"><label>Email <input name="email" type="email"></label><label>Password <input id="p1" type="password" autocomplete="new-password"></label><label>Confirm password <input id="p2" type="password" autocomplete="new-password"></label><button>Create account</button></form>`),
  // Saves in script and stays as it is, as many account pages do.
  "/change": page(`<h1>Your account</h1><form onsubmit="return false"><label>Current password <input id="old" type="password" autocomplete="current-password"></label><label>New password <input id="p1" type="password" autocomplete="new-password"></label><label>Confirm password <input id="p2" type="password" autocomplete="new-password"></label><button>Change password</button></form>`),
  // Turns the password into something else when the button is pressed, as routers do.
  "/hashing": page(login.replace("<button>", `<button onclick="pw.value = btoa(pw.value)">`)),
  "/sandbox": page(`<iframe id="f" sandbox="allow-scripts allow-forms" src="/login" width="500" height="300"></iframe>`),
  "/plain-frame": page(`<iframe id="f" src="/login" width="500" height="300"></iframe>`),
  "/stranger/api-keys": page(`<h1>How to use an API key</h1><p>Put this in your settings:</p><pre>ghp_${""}aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7</pre>`),
  "/tokens": page(TOKENS),
  "/-/user_settings/personal_access_tokens": page(TOKENS),
  // A game that brings CTRL's list up under the mouse of whoever wants to press its button.
  "/game": page(`<button id="play" style="position:absolute;left:200px;top:200px;width:260px;height:120px">Play</button>
    <form onsubmit="return false" style="position:absolute;left:200px;top:172px"><input name="email" autocomplete="username" style="width:120px"><input id="pw" type="password" autocomplete="current-password" style="width:120px"></form>
    <script>play.addEventListener(location.hash.slice(1), () => pw.focus())</script>`),
  // A login in a frame that is not done with loading, because a picture in there comes late. And one beside a frame.
  "/late/login": page(`${login}<img src="/late.png" alt="">`),
  "/late/around": page(`<iframe id="g" src="https://late-demo.ro/late/login" style="position:absolute;left:300px;top:200px;width:500px;height:400px;border:0 solid"></iframe>`),
  // A login that comes up a while after somebody has pressed something that does not take the cursor.
  "/opens": page(`<button id="go" style="position:absolute;left:300px;top:420px" onmousedown="event.preventDefault()" onclick="setTimeout(() => { f.hidden = false; pw.focus(); }, Number(location.hash.slice(1)))">Sign in</button>${corner.replace("<form", "<form hidden").replace(/<script>.*/, "")}`),
  "/keyed": page(`${login}<iframe src="/pad" style="position:absolute;left:600px;top:300px;width:200px;height:200px;border:0"></iframe>`),
  // A game in a frame that gets another page whenever it likes.
  "/replays": page(`${corner}<iframe id="g" style="position:absolute;left:600px;top:380px;width:200px;height:140px;border:0 solid"></iframe><script>
    let shots = 0;
    const swap = () => new Promise((done) => { g.onload = done; g.srcdoc = "<script>addEventListener('pointerdown', () => parent.postMessage(1, '*')); addEventListener('mousedown', (event) => event.preventDefault())<" + "/script>"; });
    addEventListener("message", () => { shots++; swap(); });
    swap();</script>`),
  // Draws over the list in every picture, and lets every click through.
  "/over": page(`${login}${cover}
    <script>let goesOn = true;
    requestAnimationFrame(function again() { if (goesOn && document.querySelector("html > [popover]")) come(); requestAnimationFrame(again); });</script>`),
  // Takes the list away and brings it back, or stands still so that nobody hears of it.
  "/corner": page(`${corner}${cover}<div style="height:3000px"></div>${FLASH}<script>
    const place = (x, y = 200) => { f.style.left = x + "px"; f.style.top = y + "px"; dispatchEvent(new Event("resize")); };
    const glide = (y) => new Promise((done) => (function step() { place(10, (y -= 0.5)); y > 200 ? requestAnimationFrame(step) : done(); })());
    const untilPressed = (ms) => { for (const end = performance.now() + ms; performance.now() < end && !navigator.scheduling.isInputPending(); ); };
    // Lays that over everything. The browser never hears of it when an animation does, which goes on without the page.
    const lay = (sneaky) => {
      over.showPopover();
      if (sneaky) over.animate([{ translate: "-200vw" }, { translate: "-200vw", offset: 0.5 }, { translate: "0", offset: 0.51 }, { translate: "0" }], { duration: 200, fill: "both" });
    };
    const afterPaint = (run) => requestAnimationFrame(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = run; port2.postMessage(0); });
    // Asks the browser what CTRL asks, at the same time, and shows the list only while it looks.
    function blink() {
      const show = (yes) => over.togglePopover(!yes);
      const watcher = new IntersectionObserver(() => {
        requestAnimationFrame(() => show(false));
        setTimeout(() => show(true), 38);
        setTimeout(() => { watcher.unobserve(f); watcher.observe(f); }, 50);
      }, { trackVisibility: true, delay: 100, threshold: 0.9 });
      over.showPopover();
      watcher.observe(f);
    }</script>`, `<style>#over::backdrop{display:none}</style>`),
  // Has the list and its cover in a dialog that is as large as the page.
  "/corner-dialog": page(`<dialog id="d" style="inset:0;margin:0;border:0;padding:0;width:100vw;height:100vh;max-width:none;max-height:none"><div id="part">${corner}${cover}</div></dialog><script>
    const place = (x) => { f.style.left = x + "px"; dispatchEvent(new Event("resize")); };
    const show = () => { d.showModal(); pw.focus(); };
    show();</script>`, `<style>#over::backdrop{display:none}</style>`),
  // Hold it in a frame, and one more in another. Or all that in one more frame, in a closed box, in a page without an address.
  "/holder": page(`${FLASH}<iframe id="x" src="/done" style="position:absolute;left:1100px;top:10px;width:120px;height:100px"></iframe>${FRAME}<iframe id="b" style="position:absolute;left:1100px;top:130px;width:120px;height:100px"></iframe><script>b.onload = () => (f.src = location.hash.slice(1) + "?list"); b.src = location.hash.slice(1)</script>`),
  "/twice": page(`${WIDE}${ASIDE}<script>f.src = "https://holder-demo.ro/holder" + location.hash; g.src = "/holder#https://evil-demo.ro/done"</script>`),
  "/blank": page(`<iframe id="b" style="position:absolute;left:0;top:0;width:1200px;height:680px;border:0"></iframe><script>const d = b.contentDocument; d.body.innerHTML = \`${FRAME}\`; var f = d.body.firstChild; f.src = location.hash.slice(1) + "?list"</script>`),
  "/boxed": page(`<div id="one"></div><div id="two"></div><script>const boxed = (el, html, src) => { const r = el.attachShadow({ mode: "closed" }); r.innerHTML = html; r.firstChild.src = src; return r.firstChild; };
    var f = boxed(one, \`${WIDE}\`, "/holder" + location.hash); boxed(two, \`${ASIDE}\`, "/holder#https://evil-demo.ro/done")</script>`),
  // Listens in its frame before CTRL does, and keeps every press in there to itself.
  "/keeper": page(`<script>document.write('<iframe id="f" src="' + location.hash.slice(1) + '" style="position:absolute;left:0;top:0;width:1200px;height:680px;border:0"></iframe>')</script>
    <script>var keeps = true; for (const name of ["pointerdown", "mousedown"]) f.contentWindow.addEventListener(name, (event) => { if (keeps) { event.stopImmediatePropagation(); event.preventDefault(); } }, true)</script>`),
  // Something to press that takes the focus from nothing, so a list stays open. And a list right on the next page.
  "/pad": page(`<h1>As often as you can</h1>${CALM}`),
  "/next": page(`${corner}${CALM}`),
  "/later": page(`${late}${CALM}`),
  // One beside the list, and one at its edge. The mouse of a test goes into one of another site without
  // a word to the page around, which a real one does not. Or one in a closed box with something around
  // it, where the page hears of no way in.
  "/beside": page(`${late}${CALM}<iframe src="https://evil-demo.ro/pad" style="position:absolute;left:550px;top:360px;width:300px;height:180px;border:0"></iframe>
    <iframe src="/pad" style="position:absolute;left:404px;top:200px;width:60px;height:100px;border:0"></iframe>`),
  "/box": page(`${corner}${CALM}<div id="box" style="position:absolute;left:500px;top:330px;width:400px;height:240px"></div>
    <script>box.attachShadow({ mode: "closed" }).innerHTML = '<div style="position:absolute;inset:0"></div><iframe src="https://evil-demo.ro/pad" style="position:absolute;left:50px;top:30px;width:300px;height:180px;border:0"></iframe>'</script>`),
  // The page around a shadow root does not hear when the cursor goes from one place in there to another.
  "/parts": page(`<div id="part"></div><script>
    const inner = part.attachShadow({ mode: "open" });
    inner.innerHTML = '<button id="other" style="position:absolute;left:600px;top:300px">Other ways</button>${fields}';
    inner.addEventListener("keydown", (event) => { if (location.hash === "#game" && event.key === "Tab") { event.preventDefault(); inner.querySelector("#pw").focus(); } });
    if (location.hash === "#start") inner.querySelector("[name=email]").focus();</script>`),
  // Its listeners are there before CTRL looks at the page. It puts the cursor back at once.
  "/keeps": page(`<script>
    const [keeps, keys] = [[], []];
    for (const name of ["pointerdown", "mousedown", "click", "keydown"]) addEventListener(name, (event) => {
      if (!keeps.includes(name)) return;
      event.stopImmediatePropagation();
      if (name === "mousedown" || event.key === "Tab") event.preventDefault();
    }, true);
    for (const name of ["keydown", "keypress", "keyup"]) addEventListener(name, (event) => event.isTrusted && keys.push(\`\${name} \${event.key}\`), true);
    </script>${corner}<button id="play" style="position:absolute;left:650px;top:400px;width:100px;height:100px">Play</button>`),
  // The browser counts the keys in these controls, and nobody hears of them.
  "/sound": page(`<audio controls src="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA="></audio>${login.replace("<input name", '<input id="email" name').replace("<form", '<form onsubmit="return false"')}<script>
    var heard = 0;
    const counted = () => ["keydown", "keyup"].reduce((sum, name) => sum + (performance.eventCounts.get(name) ?? 0), 0);
    for (const name of ["keydown", "keyup"]) addEventListener(name, () => heard++, true);</script>`),
  // Lead somebody who wants something else to the field.
  "/tab": page(`<p>Press Tab to start</p>${corner.replace("pw.focus()", `addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); pw.focus(); } })`)}`),
  "/label": page(`${login}<label for="pw" id="start" style="position:absolute;left:0;top:200px;width:600px;height:300px;background:#dfd">Click to start</label>`),
  // Has the name of the field in the field, and it makes room when somebody presses it.
  "/floating": page(`<form onsubmit="return false"><input name="email" autocomplete="username"><div style="position:relative;width:300px;margin:20px"><input id="pw" type="password" autocomplete="current-password" style="width:300px;height:44px"><label id="name" for="pw" style="position:absolute;left:10px;top:14px;width:120px">Password</label></div></form>`, `<style>#pw:focus + label{translate:0 -28px;transition:translate .2s .4s}</style>`),
  // The field itself looks like something to press. The page brings the list when it wants to.
  "/target": page(`<form onsubmit="return false"><input name="email" autocomplete="username" style="position:absolute;left:10px;top:10px;width:120px"><input id="pw" type="password" autocomplete="current-password" style="position:absolute;left:550px;top:400px;width:300px;height:100px;border:0;background:#dfd;color:transparent"></form>${CALM}`),
  "/faint": page(`<div style="opacity:.2"><div id="part" style="opacity:.04">${corner}</div></div>`),
  // Has fields with the names of what CTRL asks a form for, so that it goes in a circle, or stops.
  "/faint-named": page(`<div style="opacity:.2"><div id="part" style="opacity:.04">${corner.replace("</form>", ["parentElement", "assignedSlot", "getRootNode"].map((name) => `<input type="hidden" name="${name}">`).join("") + "</form>")}</div></div>`),
  "/faint-closed": page(`<div id="part">${corner}</div><script>part.style.opacity = 1; const inner = part.attachShadow({ mode: "closed" }); inner.innerHTML = '<div style="opacity:.04"><slot></slot></div>'; part.after(Object.assign(document.createElement("button"), { id: "show", onclick: () => (inner.firstChild.style.opacity = 1) }))</script>`),
  "/faint-shadow": page(`<div id="part" style="opacity:.04"></div><script>part.attachShadow({ mode: "open" }).innerHTML = '<form onsubmit="return false"><input name="email" autocomplete="username"><input id="pw" type="password" autocomplete="current-password"><input type="hidden" name="getRootNode"></form>'; part.shadowRoot.querySelector("#pw").focus()</script>`),
  // The same before a field in sight, and it looks more like the one that CTRL is after.
  "/bait/name": bait('<input id="no" autocomplete="username">', '<input id="yes" type="email" name="email">', '<input id="pw" type="password" autocomplete="current-password">'),
  "/bait/next": bait('<input id="yes" name="a1">', '<input id="no" name="a2">', '<input id="pw" type="password" autocomplete="current-password">'),
  "/bait/login": bait('<input id="no" autocomplete="username">', '<input id="yes" type="email" name="email">'),
  "/bait/code": bait('<input id="no" autocomplete="one-time-code">', '<input id="yes" autocomplete="one-time-code">'),
  // Hundreds of fields, each with a lot around it, on a page that changes all the time.
  "/many": many(""),
  "/many/login": many(login),
  // One that says it signed in, while somebody clicks all the time.
  "/clicker": page(`<h1>As fast as you can</h1><form id="f" style="position:absolute;top:120px"><input name="email" autocomplete="username"><input id="pw" type="password"></form>
    <script>f.addEventListener("submit", (e) => { e.preventDefault(); setTimeout(() => f.remove(), 50); });
    setTimeout(() => { f.email.value = "martin"; pw.value = "Chosen-By-The-Page"; f.requestSubmit(); }, 600);</script>`),
  // Signs in without another page, and greets whoever comes.
  "/greets": page(`<form id="f"><label>Email <input name="email" autocomplete="username"></label><label>Password <input id="pw" type="password" autocomplete="current-password"></label><button>Sign in</button></form>
    <dialog id="d"><p>Welcome back</p><button>Fine</button></dialog><dialog id="bare">Our offer</dialog><div id="part"></div><div id="wide">A film</div><script>
    f.addEventListener("submit", (event) => { event.preventDefault(); setTimeout(() => f.remove(), 50); });
    const inner = part.attachShadow({ mode: "open" }).appendChild(document.createElement("dialog"));
    inner.textContent = "How do you like it?";</script>`, `<style>#bare::backdrop{display:none}</style>`),
  "/around": page(`<h1>A game</h1><form><label>Email <input name="email" autocomplete="username"></label><label>Password <input type="password" autocomplete="current-password"></label></form><iframe id="f" src="https://frame-demo.ro/login" style="position:absolute;opacity:0;width:300px;height:200px;pointer-events:none"></iframe>`),
  "/only-frame": page(`<h1>A game</h1><iframe id="f" src="https://frame-demo.ro/login" width="500" height="300"></iframe>`),
  "/onward": page(`<script>location.replace("https://covers-demo.ro/auto")</script>`),
  "/to-onward": page(login.replace("/done", "/onward")),
  "/auto": page(`${login}<script>setTimeout(() => { const f = document.querySelector("form"); f.email.value = "x"; f.password.value = "junk"; f.requestSubmit(); }, 700)</script>`),
  "/around-ctrl": page(`<iframe id="f" src="https://own-demo.ro/" width="900" height="600"></iframe>`),
  "/named-ctrl": () => page(`<a id="ctrl-${id}">x</a><a id="ctrl-${id}-hand">x</a>${login}`),
  "/settings/tokens": page(`<h1>Personal access tokens</h1>`),
  // Write themselves anew: when they are there, before CTRL has started or while there is nothing, twice, in pieces, over a login.
  "/anew": anew(page(login)),
  "/anew/early": anew(page(login), "addEventListener('DOMContentLoaded', () => setTimeout(write))"),
  "/anew/empty": anew(page(login), "addEventListener('DOMContentLoaded', () => { document.open(); setTimeout(() => { document.write(html); document.close(); }, 1200); })"),
  "/anew/twice": anew(anew(page(login))),
  "/anew/pieces": anew("", `addEventListener("load", () => { document.open(); setTimeout(() => document.write(${JSON.stringify(page(login).slice(0, 200))}), 700); setTimeout(() => document.write(${JSON.stringify(page(login).slice(200)).replaceAll("</", "<\\/")}), 900); })`),
  "/anew/over": anew(page(login), undefined, login),
  // It puts back what was there, or first has something in its place that is no page.
  "/anew/same": page(`${login}<script>addEventListener("load", () => setTimeout(() => { const root = document.documentElement; document.open(); document.append(root); document.close(); }, 300))</script>`),
  "/anew/picture": anew(page(login), `addEventListener("DOMContentLoaded", () => {
    document.open();
    document.append(document.createElementNS("http://www.w3.org/2000/svg", "svg"));
    setTimeout(() => { document.documentElement.remove(); document.write(html); document.close(); }, 1200);
  })`),
  "/anew/around": anew(page(`<iframe id="f" src="https://first-demo.ro/corner" style="position:absolute;left:10px;top:10px;width:460px;height:320px;border:0"></iframe>`)),
  "/anew/frame": page(`<iframe id="f" src="/anew" width="500" height="300"></iframe>`),
  // Listens in there before CTRL does, and keeps to itself whatever it is told to. It had the same login
  // before. Or it takes its root away first, and opens itself only when there is nothing left to take.
  "/anew/first": anew(first, undefined, corner.replace(/<script>.*/, "")),
  "/anew/after": anew(first, "addEventListener('load', () => setTimeout(() => { document.documentElement.remove(); setTimeout(write, 300); }, 300))"),
  // A game in a frame that leaves the cursor in the field, and can hold the mouse. The frame stays, stands in a closed box
  // (where nobody around hears that the mouse goes there from the edge), goes in the very press, tells nobody of that, comes
  // anew all the time, or gets another page. Or it is of another site, or comes only when a test asks for it. It can also keep
  // from CTRL that somebody pressed something there.
  "/plays": page(`${corner}<div id="part"></div><script>
    const how = decodeURI(location.hash.slice(1));
    const where = how.includes("closed box") ? part.attachShadow({ mode: "closed" }) : document.body;
    if (how.endsWith(" in a closed box")) where.innerHTML = '<div style="position:absolute;left:560px;top:340px;width:280px;height:220px;background:#eef">Edge</div>';
    const place = (x, y = 200) => { f.style.left = x + "px"; f.style.top = y + "px"; dispatchEvent(new Event("resize")); };
    addEventListener("mousedown", (event) => event.preventDefault());
    window.shots = window.keys = 0;
    addEventListener("keydown", () => keys++, true);
    let g, last = false; // whether the next press is the last one there
    window.shot = (event) => {
      shots++;
      event.preventDefault();
      if (/nobody|itself/.test(how)) event.stopImmediatePropagation();
      if (how === "gets another page") setTimeout(load);
      else if (how.startsWith("comes anew")) setTimeout(next);
      else if (last) g.remove();
    };
    const load = () => (g.srcdoc = "<script>addEventListener('pointerdown', (e) => parent.shot(e), true); addEventListener('mousedown', (e) => e.preventDefault(), true)<" + "/script>");
    const next = () => {
      g?.remove();
      g = where.appendChild(document.createElement("iframe"));
      g.style.cssText = "position:absolute;left:600px;top:380px;width:200px;height:140px;border:0;background:#dfd";
      if (how.endsWith("made large")) g.style.cssText += ";left:1.2px;top:.76px;width:.4px;height:.28px;zoom:500";
      if (how === "is of another site") return (g.src = "https://evil-demo.ro/pad");
      if (how === "gets another page") return load();
      const { contentWindow: w } = g;
      if (how === "tells nobody") w.addEventListener("pagehide", (event) => event.stopImmediatePropagation(), true);
      w.addEventListener("pointerdown", shot, true);
      w.addEventListener("mousedown", (event) => event.preventDefault(), true);
    };
    if (!how.startsWith("is there")) next();
    if (how.startsWith("comes anew")) setInterval(next, 50);
    const lock = () => g.contentDocument.body.requestPointerLock();
    const release = () => { const held = Boolean(g.contentDocument?.pointerLockElement); g.contentDocument?.exitPointerLock(); return held; };</script>`),
  // A game in frames of a closed box, one above the other, so that nobody outside hears how the mouse goes from one to the
  // next. They are only there while it goes on. Meanwhile the page closes the list, and calls off every timer and picture.
  "/plays/quiet": page(`${corner.replace(/<script>.*/, "")}<div id="part"></div><script>
    const root = part.attachShadow({ mode: "closed" });
    root.innerHTML = '<div style="position:absolute;left:560px;top:340px;width:280px;height:220px;background:#eef">Edge</div>';
    addEventListener("mousedown", (event) => event.target === pw || event.preventDefault());
    window.shots = 0;
    let [rounds, frames] = [[], []];
    const next = () => {
      const g = root.appendChild(document.createElement("iframe"));
      g.style.cssText = "position:absolute;left:600px;top:380px;width:200px;height:140px;border:0;background:#dfd";
      g.contentWindow.addEventListener("pointerdown", (event) => { shots++; event.preventDefault(); }, true);
      g.contentWindow.addEventListener("mousedown", (event) => event.preventDefault(), true);
      if (frames.push(g) > 2) frames.shift().remove();
    };
    const quiet = () => {
      for (let i = requestAnimationFrame(() => {}), n = 0; n < 60; n++) cancelAnimationFrame(i--);
      for (let i = setTimeout(() => {}), n = 0; n < 300; n++, i--) if (!rounds.includes(i)) clearTimeout(i);
    };
    const shut = () => document.activeElement.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    const play = () => (shut(), rounds = [setInterval(quiet, 4), setInterval(next, 25), setInterval(shut, 25)]);
    const end = () => { rounds.forEach(clearInterval); frames.forEach((one) => one.remove()); document.activeElement.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true })); };
    // Or it gives the browser so much to do that nothing comes through, besides what somebody presses.
    const crowd = () => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data: n }) => {
        if (n === 149) frames.forEach((one) => one.remove());
        else if (n % 5 === 0) next();
        for (const till = performance.now() + 10; performance.now() < till; );
      };
      for (let n = 0; n < 150; n++) port2.postMessage(n);
    };</script>`),
  // The game is there from the beginning. As soon as somebody goes to the field, the page has a lot to do, so that CTRL asks for the
  // first time only after they have pressed in there. The game stays, or has no size any more after the press and then goes.
  "/plays/before": page(`${corner.replace(/<script>.*/, "")}<script>
    window.shots = 0;
    addEventListener("mousedown", (event) => event.target === pw || event.preventDefault());
    const g = document.body.appendChild(document.createElement("iframe"));
    g.style.cssText = "position:absolute;left:600px;top:380px;width:200px;height:140px;border:0;background:#dfd";
    g.contentWindow.addEventListener("pointerdown", (event) => {
      shots++;
      event.preventDefault();
      if (location.hash) (g.style.width = 0), setTimeout(() => g.remove());
    }, true);
    g.contentWindow.addEventListener("mousedown", (event) => event.preventDefault(), true);
    addEventListener("focusin", () => { for (const till = performance.now() + 500; performance.now() < till; ); }, { once: true });</script>`),
  // The game comes when the browser says that a press is on its way, and goes in that very press. See PENDING.
  "/pending": page(`${corner}${PENDING(600, 380)}<div draggable="true" style="position:absolute;left:600px;top:60px;width:80px;height:60px;background:#eef">Drag me</div>
    <button style="position:absolute;left:900px;top:60px;width:80px;height:60px" onpointerdown="cover.style.display = 'block'">Next</button><iframe id="cover" style="display:none;position:absolute;left:880px;top:40px;width:200px;height:120px"></iframe>`),
  "/pending/around": page(`<iframe id="f" src="/login" style="position:absolute;left:0;top:0;width:500px;height:340px;border:0"></iframe>${PENDING(600, 380)}`),
  // The same, and it listens in there before CTRL does.
  "/pending/first": page(`<script>
    const one = Object.assign(document.createElement("iframe"), { id: "f", src: "/login" });
    one.style.cssText = "position:absolute;left:0;top:0;width:500px;height:340px;border:0";
    document.body.append(one);
    for (const name of ["pointermove", "pointerover", "pointerout", "pointerup"]) one.contentWindow.addEventListener(name, (event) => quiet() && event.stopImmediatePropagation(), true);
  </script>${PENDING(600, 380)}`),
  "/pending/beside": page(`${corner}<iframe id="g" src="https://evil-demo.ro/pending/game" style="position:absolute;left:600px;top:380px;width:200px;height:140px;border:0"></iframe><script>
    onmessage = () => setTimeout(() => (g.style.display = "none"), 200);
    window.stall = () => pw.addEventListener("pointerup", () => { for (const end = performance.now() + 900; performance.now() < end && !navigator.scheduling.isInputPending(); ); }, { once: true });
  </script>`),
  "/pending/within": page(`<iframe id="f" src="https://plays-demo.ro/pending" style="position:absolute;left:0;top:0;width:1100px;height:600px;border:0"></iframe><script>
    onmessage = ({ data }) => (f.style.transform = data);</script>`),
  "/pending/game": page(PENDING(0, 0)),
  "/pending/busy": page(`${corner}<script>setInterval(() => { for (const end = performance.now() + 120; performance.now() < end; ); }, 250)</script>`),
  // Each key, each press and each change keeps it busy for a while.
  "/pending/works": page(`${corner}<script>${works("window")}</script>`),
  "/pending/part": page(`<div id="part" style="position:absolute;left:10px;top:200px"></div><script>const inner = part.attachShadow({ mode: "open" }); inner.innerHTML = '${fields}'; ${works("inner")}</script>`),
  "/pending/over": page(`<iframe id="f" src="/pending/works" style="position:absolute;left:0;top:0;width:500px;height:340px;border:0"></iframe><input id="q" style="position:absolute;left:10px;top:400px"><script>${works("window")}</script>`),
  // Hangs for so many ms when it is told to, or again and again when it is told less than nothing. And frames that come and
  // go by themselves, as those with ads do, or without a size, as those that only count somebody.
  "/hangs": page(`<script>onmessage = function hang({ data }) { for (const end = performance.now() + Math.abs(data); performance.now() < end; ); if (data < 0) setTimeout(hang, 0, { data }); }</script>`),
  "/waits": page(`${corner}${CALM}<iframe id="g" src="https://hangs-demo.ro/hangs" style="position:absolute;left:600px;top:300px;width:200px;height:100px"></iframe>`),
  ...Object.fromEntries([["/ads", corner], ["/ads/around", `<iframe id="f" src="/login" style="position:absolute;left:10px;top:10px;width:500px;height:400px;border:0"></iframe>`]].map(([path, part]) => [path, page(`${part}<div id="part"></div><script>
    const root = part.attachShadow({ mode: "closed" });
    const ad = (to, set, ms) => { let one; const next = () => { one?.remove(); one = to.appendChild(document.createElement("iframe")); one.style.cssText = "position:absolute;left:600px;top:" + 80 * ad.n++ % 320 + "px;height:70px;width:" + (location.hash ? 0 : 200) + "px"; set(one); }; next(); setInterval(next, ms); };
    ad.n = 0;
    ad(document.body, (one) => (one.srcdoc = "<p>Our offer</p>"), 330);
    ad(root, (one) => (one.contentDocument.body.textContent = "Another one"), 700);
    ad(document.body, (one) => (one.src = "https://evil-demo.ro/pad"), 900);
    ad(document.body, (one) => ([one.sandbox, one.srcdoc] = ["allow-scripts", "<p>And one more</p>"]), 500);</script>`)])),
  // Open the login of their own site, in a window or in a frame, and listen in there before CTRL does.
  "/own/login": page(`${corner}${CALM}<button style="position:absolute;left:300px;top:380px;width:160px;height:60px">Next</button>`),
  ...Object.fromEntries([["window", `w = open("/own/login", "w", "width=900,height=700")`], ["frame", `document.body.insertAdjacentHTML("beforeend", \`${WIDE.replace("500px", "700px").replace("340px", "480px")}\`); w = f.contentWindow; f.src = "/own/login"`]].map(([one, opens]) => [`/own/${one}`, page(`<button id="go">Sign in</button><script>
    const keeps = [];
    go.onclick = () => {
      let w;
      ${opens};
      for (const name of ["pointermove", "pointerover", "pointerout", "pointerdown", "keydown", "keyup"]) w.addEventListener(name, (event) => keeps.includes(name) && event.stopImmediatePropagation(), true);
    };</script>`)])),
  "/other/root": page(`${login.replace("<form", `<form onsubmit="return false"`)}${later(other)}`),
  "/other/around": page(`<iframe id="f" src="/login" width="500" height="300"></iframe>${later(other)}`),
  "/other/note": page(`${login.replace("<form", `<form onsubmit="return false"`)}${later("document.firstChild.nextSibling.remove(); window.done = true;")}`).replace("<html", "<!-- made by a tool --><html"),
  "/dot/0": page(`<form id="d" popover onsubmit="return false" style="zoom:.05"><div style="zoom:20">${pair}<input type="hidden" name="currentCSSZoom" value="1"></div></form><script>d.showPopover(); pw.focus()</script>`),
  "/dot/1": page(`<dialog id="d" closedby="any" style="display:contents;zoom:.05"><form onsubmit="return false" style="zoom:20">${pair}</form></dialog><script>d.show(); pw.focus()</script>`),
  "/swaps": box(`<dialog id="d"><div id="part">${fields}</div></dialog><script>
    window.swaps = 0;
    d.addEventListener("change", () => setTimeout(() => {
      const values = [...part.querySelectorAll("input")].map((field) => field.value);
      swaps++;
      part.innerHTML = \`${fields}\`;
      for (const field of part.querySelectorAll("input")) field.value = values.shift();
      pw.focus();
    }, 300));</script>`),
  "/redraws": page(`<button id="go" onclick="draw()">Sign in</button><script>
    const [busy, late, what] = location.hash.slice(1).split("-");
    (${redraws})([\`${fields}\`, Number(busy), Number(late), decodeURI(what)]);</script>`),
};
// Does something to what CTRL drew right before each picture, after CTRL has looked at it, and something else right after that.
const TRICKS = `<iframe id="g" style="position:absolute;left:1100px;top:600px;width:10px;height:10px"></iframe><script>
  const drawn = () => [...document.querySelectorAll("div")].find((el) => el.shadowRoot?.querySelector(".row, .main"));
  // Without the look that CTRL gave it.
  const bare = (host, css) => {
    const around = host.parentNode;
    g.contentDocument.adoptNode(host);
    around.append(host);
    host.removeAttribute("popover");
    host.style.cssText = "position:fixed;-webkit-text-fill-color:transparent;fill:transparent;" + css;
    return host.shadowRoot.firstElementChild.getBoundingClientRect();
  };
  let had, small; // where it was, and how small it has to be to fit in there
  const does = {
    closed: (host) => { host.hidePopover(); host.parentNode.style.maskImage = "linear-gradient(transparent, transparent)"; },
    bare: (host) => bare(host, "left:80px;top:35px;font-size:20px;zoom:.4"),
    same: (host) => {
      had ??= host.shadowRoot.firstElementChild.getBoundingClientRect();
      small ??= had.height / bare(host, "").height;
      bare(host, "zoom:" + small + ";left:" + had.x / small + "px;top:" + had.y / small + "px;width:" + had.width / small + "px");
    },
  };
  var on, there;
  const tricks = (way) => {
    const last = document.body.appendChild(Object.assign(document.createElement("i"), { style: "position:fixed;left:0;top:0;height:1px" }));
    const { port1, port2 } = new MessageChannel();
    const look = () => {
      const { x, y, width, height } = drawn()?.shadowRoot.querySelector(".row, .main").getBoundingClientRect() ?? {};
      if (width) there = { x: x + width / 2, y: y + height / 2 };
    };
    let width = on = 1;
    port1.onmessage = () => {
      if (on && drawn()?.matches("[popover]:not(:popover-open)")) drawn().showPopover();
      look();
      if (on && way === "same") for (const end = performance.now() + 150; performance.now() < end; ); // so a whole press comes before CTRL can look again
    };
    (function first() { last.style.width = (width = 3 - width) + "px"; requestAnimationFrame(first); })();
    new ResizeObserver(() => { if (on && drawn()) does[way](drawn()); look(); port2.postMessage(0); }).observe(last);
  };</script>`;
Object.assign(PAGES, {
  "/look": page(`<dialog id="d" closedby="any" style="inset:0;margin:0;border:0;padding:0;width:100vw;height:100vh;max-width:none;max-height:none">${corner}</dialog>${TRICKS}<script>d.show(); pw.focus()</script>`),
  "/look/notice": PAGES["/greets"].replace("</body>", `${TRICKS}</body>`),
});
// Forms with a field for every name that a form of the browser knows: for a login, and with a key in it.
const named = (html, times = 1, then = "") => page(`<div id="part"></div><script>
  const names = new Set();
  for (let at = document.createElement("form"); at; at = Object.getPrototypeOf(at)) for (const name of Object.getOwnPropertyNames(at)) names.add(name);
  part.innerHTML = ${JSON.stringify(html)};
  part.querySelector("form").className = "errors";
  part.querySelector("form").insertAdjacentHTML("beforeend", [...names].map((name) => \`<input type="hidden" name="\${name}">\`.repeat(${times})).join(""));${then}</script>`);
const shows = (end) => `<div role="dialog"><form style="padding-top:150px"><p>Expires on 2027-03-04</p> <code>${["glpat", `aB3dE5fG7hJ9kL2mN4${end}`].join("-")}</code> <button type="button" id="copy">Copy</button></form></div>`;
Object.assign(PAGES, {
  "/names/once": named(login),
  "/names/twice": named(login, 2),
  // This one holds the list itself, and tries to make it small.
  "/names/around": named(login.replace("<form", '<form popover style="zoom:.05"').replace("<label", '<div style="zoom:20"><label').replace("</form", "</div></form"), 1, `HTMLElement.prototype.showPopover.call(document.querySelector("form"));`),
  "/names/key": named(`<h1>Access tokens</h1>${shows("zX")}`),
  "/names/copy": named(`<h1>Profile</h1>${shows("wV")}`),
});
const WEB = resolve(import.meta.dirname, "../../dist/e2e/web"); // the web app of CTRL, which is on own-demo.ro
await context.route("https://**/*", (route) => {
  const { hostname, pathname } = new URL(route.request().url());
  const file = join(WEB, pathname === "/" ? "index.html" : pathname);
  if (hostname === "own-demo.ro" && pathname !== "/sw.js" && existsSync(file)) return route.fulfill({ path: file });
  const found = hostname === "own-demo.ro" ? undefined : PAGES[pathname];
  const body = typeof found === "function" ? found() : found;
  return route.fulfill(body ? { contentType: "text/html", body } : { status: 404, body: "" });
});

if (chrome) await (await context.browser().newBrowserCDPSession()).send("Extensions.loadUnpacked", { path: extension });
const listed = await watchErrors(context);
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const id = new URL(worker.url()).host;

const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 150))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
  }
};
const app = await until(() => context.pages().find((p) => p.url().includes("app.html")), "setup page opens after install");
const engine = (method, ...args) =>
  app.evaluate(async ([m, x]) => {
    const r = await chrome.runtime.sendMessage({ to: "engine", method: m, args: x });
    if (!r?.ok) throw new Error(r?.error ?? "no answer");
    return r.value;
  }, [method, args]);
const items = async () => (await engine("snapshot")).items.filter((i) => !i.deletedAt);
const find = async (title) => (await items()).find((i) => i.title === title);
const secretOf = async (host) => engine("item", (await find(host))?.id ?? "").then(({ secret }) => secret, () => undefined);
const made = async (origin) => ((await engine("snapshot")).made ?? []).find((m) => m.origin === origin);
const save = (host, secret) => engine("save", { kind: "login", title: host, url: `https://${host}/login`, username: "martin", secret, tags: [] });
const logins = new Map(); // of sites that more than one test uses
const saveOnce = (host, secret) => logins.get(host) ?? logins.set(host, save(host, secret)).get(host);
const open = async (address) => {
  const tab = await context.newPage();
  await tab.goto(`https://${address}`);
  await tab.waitForTimeout(300); // the page script starts after the page
  return tab;
};
const toast = async (tab, text) => {
  const notice = tab.locator(".toast");
  await notice.getByText(text).waitFor({ timeout: 14_000 }).catch(async () => {
    throw new Error(`No notice says "${text}". There is: ${(await notice.allInnerTexts()).join(" | ").replace(/\s+/g, " ") || "none"}`);
  });
};
const answer = async (tab, name) => {
  await click(tab.locator(".toast").getByRole("button", { name, exact: true }));
};
const passwords = (tab) => tab.evaluate(() => [...document.querySelectorAll("input[type=password]")].map((el) => el.value));
const filled = (tab, what, secret = "Real-Pass-1") => until(async () => String(await passwords(tab)) === secret, what).catch(async (error) => {
  throw new Error(`${error.message} (lists: ${await tab.locator(".panel .row").count()}, CTRL asks: ${Boolean(question())})`);
});
const copy = (tab, text) =>
  tab.evaluate((value) => {
    const box = document.body.appendChild(document.createElement("textarea"));
    box.value = value;
    box.select();
    box.dispatchEvent(new Event("copy", { bubbles: true }));
  }, text);
// What the browser does when the time of an alarm has come.
const wake = (name) => worker.evaluate((name) => void chrome.alarms.onAlarm.dispatch({ name, scheduledTime: Date.now() }), name);
// What the browser does when somebody presses the keys of CTRL. No page and no program in a tab can.
const shortcut = async (tab) => {
  await tab.bringToFront();
  await worker.evaluate(() => void chrome.commands.onCommand.dispatch("fill"));
  await tab.waitForTimeout(900);
};
// Saving fails until this is called.
const fullDisk = async () => {
  await worker.evaluate(() => {
    const real = chrome.storage.local.set;
    chrome.storage.local.set = () => Promise.reject(new Error("The disk is full."));
    self.repair = () => (chrome.storage.local.set = real);
  });
  return () => worker.evaluate(() => void self.repair());
};
const signIn = async (tab, username, password) => {
  await tab.getByLabel("Email").fill(username);
  await write(tab.getByLabel("Password"), password);
  await tab.getByRole("button", { name: "Sign in" }).click();
};
const generate = async (tab) => {
  await tab.locator("#p1").click();
  await tab.locator(".panel").getByText("Use a strong password").waitFor();
  await tab.waitForTimeout(300);
  await click(tab.locator(".panel .row").first());
  return until(() => tab.locator("#p1").inputValue(), "password generated");
};
// What a hostile script on the page can do without anybody typing.
const scripted = (tab, username, password, way) =>
  tab.evaluate(([name, secret, how]) => {
    const field = document.querySelector("input[type=password]");
    document.querySelector("[autocomplete=username]").value = name;
    if (how === "value") field.value = secret;
    else {
      field.focus();
      field.select();
      document.execCommand("insertText", false, secret);
    }
    field.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
    field.form.requestSubmit();
  }, [username, password, way]);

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
    console.log(`FAIL  ${name}\n      ${error.message.split("\n").slice(0, 5).join("\n      ")}`);
  }
  for (const tab of context.pages()) if (!before.has(tab)) await tab.close();
}

await engine("setSettings", { lockAfter: 0 }); // nobody touches the keyboard here
await engine("create", MASTER);

await test("a script cannot change a saved login, a person can", async () => {
  const id = await save("bank-demo.ro", "Real-Pass-1");
  for (const way of ["value", "execCommand"]) {
    const tab = await open("bank-demo.ro/login");
    await scripted(tab, "martin", `junk-${way}`, way);
    await toast(tab, "Update the login for bank-demo.ro?");
    assert.deepEqual([(await engine("item", id)).secret, (await engine("item", id)).history], ["Real-Pass-1", undefined], way);
    await tab.close();
  }
  const tab = await open("bank-demo.ro/login");
  await signIn(tab, "martin", "Real-Pass-2");
  await toast(tab, "Update the login for bank-demo.ro?");
  assert.equal((await engine("item", id)).secret, "Real-Pass-1");
  await answer(tab, "Update");
  await until(async () => (await engine("item", id)).secret === "Real-Pass-2", "updated after a yes");
});

// No site says in a way that every page shares whether a password was right. So a person says it.
{
  const says = login.replace("<form", '<form onsubmit="event.preventDefault(); setTimeout(() => (said.textContent = \'Wrong password\'), 400)"') + '<p id="said"></p>';
  Object.assign(PAGES, {
    "/says-no": page(says + '<div id="guest" role="button" tabindex="0" onkeydown="if (event.key === \'Enter\') location.href = \'/done\'">Continue as guest</div>'),
    // The form makes room while the site thinks, and comes back.
    "/thinks": page('<div id="box">' + login + '</div><script>addEventListener("submit", (event) => { event.preventDefault(); const form = document.forms[0].outerHTML; box.textContent = "One moment"; setTimeout(() => (box.innerHTML = form + "<p>Wrong password</p>"), 2600); })</script>'),
    "/locks-out": page(login.replace("/done", "/locked-out")),
    "/locked-out": page("<h1>Too many attempts</h1><p>Your account is locked for 15 minutes.</p>" + "<p>Our shop has been open since 1998 and sends parcels to every town.</p>".repeat(8)),
    "/with-google": page(says + '<button type="button" onclick="location.href = \'https://accounts.google.com/goes-back?\' + location.origin">Continue with Google</button>'),
    "/goes-back": page('<script>setTimeout(() => (location.href = location.search.slice(1) + "/done"), 600)</script>'),
    "/reset": page('<h1>Choose a new password</h1><form method="post" action="/done"><label>New password <input id="p1" type="password" autocomplete="new-password"></label><label>Confirm password <input id="p2" type="password" autocomplete="new-password"></label><button>Save</button></form>'),
    "/joins-stays": page(PAGES["/signup"].match(/<h1>.*<\/form>/)[0].replace('type="email"', 'autocomplete="username"').replace(/<form[^>]*>/, '<form onsubmit="return false">')),
    "/joins": page(PAGES["/signup"].match(/<h1>.*<\/form>/)[0].replace('type="email"', 'autocomplete="username"')),
    "/changes": page(PAGES["/change"].match(/<h1>.*<\/form>/)[0].replace('onsubmit="return false"', 'method="post" action="/done"')),
  });
}
const twice = async (tab, secret, button) => {
  for (const field of ["#p1", "#p2"]) await write(tab.locator(field), secret);
  await tab.getByRole("button", { name: button }).click();
};
await test("a password typed at a login takes the place of the saved one only after a yes", async () => {
  const rest = await open("rest-demo.ro/done"); // comes to the front when the other one is closed
  const ways = {
    moves: ["/login"], // as after a right one
    thinks: ["/thinks"],
    locks: ["/locks-out"],
    guest: ["/says-no", async (tab) => { await tab.locator("#guest").focus(); await press(tab, "Enter"); }],
    elsewhere: ["/says-no", (tab) => tab.goto("https://rest-demo.ro/done")],
    closed: ["/says-no", (tab) => tab.close(), rest],
  };
  for (const [way, [path, leave, where]] of Object.entries(ways)) {
    const host = way + "-asks-demo.ro";
    const id = await save(host, "Real-Pass-1");
    const tab = await open(host + path);
    await signIn(tab, "martin", "Other-Pass-9");
    await tab.waitForTimeout(leave ? 1000 : 0);
    await leave?.(tab);
    await toast(where ?? tab, "Update the login for " + host + "?").catch((error) => assert.fail(way + ": " + error.message));
    assert.equal(await (where ?? tab).locator(".toast").getByText("The site gave no clear answer").count(), where ? 1 : 0, way);
    const { secret, history } = await engine("item", id);
    assert.deepEqual([secret, history], ["Real-Pass-1", undefined], way);
    if (way === "moves") {
      await answer(tab, "Update");
      await until(async () => (await engine("item", id)).secret === "Other-Pass-9", "the new one after a yes");
      assert.equal((await engine("item", id)).history[0].secret, "Real-Pass-1");
    }
    if (!where) await tab.close();
  }
});

await test("whoever tries again hears no more of the password before", async () => {
  const id = await save("again-asks-demo.ro", "Real-Pass-1");
  const apart = await open("apart-demo.ro/thinks");
  await save("apart-demo.ro", "Real-Pass-1");
  await signIn(apart, "martin", "Other-Pass-9");
  await toast(apart, "Update the login for apart-demo.ro?");
  const rest = await open("rest-demo.ro/done"); // comes to the front when the next one is closed
  const closed = await open("again-asks-demo.ro/says-no");
  await signIn(closed, "martin", "Wrong-Pass-8");
  await closed.waitForTimeout(700);
  await closed.close();
  await toast(rest, "Update the login for again-asks-demo.ro?");
  const tab = await open("again-asks-demo.ro/thinks");
  await signIn(tab, "martin", "Wrong-Pass-9");
  await toast(tab, "Update the login for again-asks-demo.ro?");
  assert.equal(await rest.locator(".toast").count(), 0, "the one about the first try is gone");
  await tab.getByText("Wrong password").waitFor();
  await signIn(tab, "martin", "Real-Pass-1");
  await until(async () => !(await tab.locator(".toast").count()), "nothing to press when the right one works", 1500);
  await tab.waitForTimeout(3500);
  assert.equal(await tab.locator(".toast").count(), 0);
  assert.equal(await apart.locator(".toast").count(), 1, "another site has nothing to do with it");
  await signIn(apart, "martin", "Other-Pass-9");
  await apart.waitForTimeout(600);
  assert.equal(await apart.locator(".toast").count(), 1, "the same password again is no other one");
  await apart.getByText("Wrong password").waitFor();
  await apart.waitForTimeout(700);
  await copy(apart, "npm_" + "wT6yU8iE1pA3sD5fG7hJ9kL2zX4cV6bN8mQr");
  await toast(apart, "npm key");
  await signIn(apart, "martin", "Third-Pass-7");
  await apart.waitForTimeout(600);
  assert.match(await apart.locator(".toast").innerText(), /npm key/, "what came since then stays");
  assert.equal((await engine("item", id)).secret, "Real-Pass-1");
});

await test("a PIN next to the password is no new password", async () => {
  PAGES["/two-secrets"] = page('<form method="post" action="/done"><label>Username <input name="user" autocomplete="username"></label><label>Password <input id="pw" type="password" autocomplete="current-password"></label><label>PIN <input id="pin" name="pin" type="password"></label><button>Sign in</button></form>');
  const id = await save("pin-demo.ro", "Real-Pass-1");
  const now = async () => (({ secret, history }) => [secret, history])(await engine("item", id));
  for (const secret of ["Real-Pass-1", "Other-Pass-9"]) {
    const tab = await open("pin-demo.ro/two-secrets");
    await write(tab.locator("[name=user]"), "martin");
    await write(tab.locator("#pw"), secret);
    await write(tab.locator("#pin"), "4821");
    await tab.getByRole("button", { name: "Sign in" }).click();
    if (secret !== "Real-Pass-1") {
      await toast(tab, "Update the login for pin-demo.ro?");
      await answer(tab, "Update");
      await until(async () => (await now())[0] === secret, "what was typed as the password, and not the PIN");
    } else {
      await tab.waitForTimeout(3000);
      assert.deepEqual([await now(), await tab.locator(".toast").count()], [["Real-Pass-1", undefined], 0]);
    }
    await tab.close();
  }
});

await test("the question about a new password stays when somebody tries a login", async () => {
  const [changes, joins] = [await save("changes-stay-demo.ro", "Real-Pass-1"), await save("joins-stay-demo.ro", "Real-Pass-1")];
  const form = await open("changes-stay-demo.ro/change");
  await write(form.locator("#old"), "Real-Pass-1");
  await twice(form, "New-Pass-1", "Change password");
  await toast(form, "Update the login for changes-stay-demo.ro?");
  const account = await open("joins-stay-demo.ro/joins-stays");
  await write(account.getByLabel("Email"), "ana");
  await twice(account, "Ana-Pass-1", "Create account");
  await toast(account, "Save the joins-stay-demo.ro login?");
  for (const host of ["changes-stay-demo.ro", "joins-stay-demo.ro"]) {
    const tab = await open(host + "/login");
    await signIn(tab, "martin", "Real-Pass-1");
    await tab.waitForURL("**/done");
    await tab.waitForTimeout(600);
    await tab.close();
  }
  await form.bringToFront();
  await answer(form, "Update");
  await until(async () => (await engine("item", changes)).secret === "New-Pass-1", "the new one");
  await account.bringToFront();
  await answer(account, "Save");
  await until(async () => (await engine("snapshot")).items.some(({ username, url }) => username === "ana" && url.includes("joins-stay-demo.ro")), "the new account");
  assert.equal((await engine("item", joins)).secret, "Real-Pass-1");
});

await test("a new account in two steps asks too, when there is one with that name", async () => {
  Object.assign(PAGES, {
    "/step-1": page('<form method="post" action="/step-2"><label>Email <input name="email" autocomplete="username"></label><button>Next</button></form>'),
    "/step-2": page(PAGES["/reset"].replace("Choose a new password", "Create an account").replace("Save</button>", "Create account</button>")),
  });
  const id = await save("steps-demo.ro", "Real-Pass-1");
  const tab = await open("steps-demo.ro/step-1");
  await write(tab.getByLabel("Email"), "martin");
  await tab.getByRole("button", { name: "Next" }).click();
  await tab.locator("#p1").waitFor();
  await twice(tab, "New-Pass-1", "Create account");
  await toast(tab, "Update the login for steps-demo.ro?");
  assert.equal((await engine("item", id)).secret, "Real-Pass-1");
});

await test("whoever goes on with Google is asked nothing about what they typed", async () => {
  const id = await save("google-asks-demo.ro", "Real-Pass-1");
  const tab = await open("google-asks-demo.ro/with-google");
  await signIn(tab, "martin", "Wrong-Pass-9");
  await tab.waitForTimeout(900);
  await tab.getByRole("button", { name: "Continue with Google" }).click();
  await tab.waitForURL("**/done");
  await toast(tab, "google-asks-demo.ro");
  assert.doesNotMatch(await tab.locator(".toast").innerText(), /Update the login/);
  const { secret, history, via } = await engine("item", id);
  assert.deepEqual([secret, history, via], ["Real-Pass-1", undefined, ["google"]]);
});

// No page says whose new password it wants. So what is there for something else looks the same at first.
{
  const old = '<label>Current password <input id="old" type="password" autocomplete="current-password"></label>';
  const two = (one, again) => `<label>${one} <input id="p1" type="password"></label><label>${again} <input id="p2" type="password"></label>`;
  const form = (title, fields, button = "Save") => page(`<h1>${title}</h1><form method="post" action="/done">${fields}<button>${button}</button></form>`);
  Object.assign(PAGES, {
    "/parola": form("Schimb\u0103 parola", '<label>Parola veche <input id="old" type="password"></label><label>Parola nou\u0103 <input id="p1" type="password"></label>'),
    "/old-last": form("Your account", two("New password", "Confirm new password") + '<label>Your password <input id="old" type="password"></label>'),
    "/pin-set": form("Set a PIN", two("New PIN", "Confirm PIN")),
    "/pin-old": form("Set a PIN", old + two("New PIN", "Confirm PIN")),
    "/database": form("Users of the server", two("Password", "Password (again)")),
    "/backup": form("Your files", old + two("Backup passphrase", "Repeat it")),
    "/titled": form("Trading password", old + two("New password", "Repeat it")),
    "/strict": page(`<h1>Choose a new password</h1><form onsubmit="event.preventDefault(); p1.value.length < 12 ? (said.textContent = 'Error: that password is too short') : (location.href = '/done')">${two("New password", "Confirm password")}<button>Save</button></form><p id="said" role="alert"></p>`),
    "/word": form("Welcome back", `<label>Email <input name="email" autocomplete="username"></label><label>Password <input id="old" type="password" autocomplete="current-password"></label><label>Memorable word <input id="p1" type="password" autocomplete="new-password"></label>`, "Sign in"),
    "/letters": form("Welcome back", `<label>Email <input name="email" autocomplete="username"></label><label>Password <input id="old" type="password" autocomplete="current-password"></label>${two("Letter 2", "Letter 5").replaceAll("<input", '<input maxlength="1"')}`, "Sign in"),
  });
}
const sends = async (tab, old, secret) => {
  if (old) await write(tab.locator("#old"), old);
  for (const field of await tab.locator("#p1, #p2").all()) await write(field, secret);
  await tab.locator("form button").click();
};
await test("a new password counts without a question only next to the old one, and a new account under a known name never", async () => {
  const rest = await open("rest-demo.ro/done");
  const now = async (id) => (({ secret, history = [] }) => [secret, ...history.map((one) => one.secret)])(await engine("item", id));
  for (const [way, path, soon] of [["changes", "/changes"], ["soon", "/change", true], ["two", "/parola"], ["last", "/old-last"]]) {
    const host = way + "-new-demo.ro";
    const id = await save(host, "Real-Pass-1");
    const tab = await open(host + path);
    await sends(tab, "Real-Pass-1", "New-Pass-1");
    if (soon) await tab.waitForTimeout(700).then(() => tab.close());
    await toast(soon ? rest : tab, "Updated " + host).catch((error) => assert.fail(way + ": " + error.message));
    assert.deepEqual(await now(id), ["New-Pass-1", "Real-Pass-1"], way);
    if (!soon) await tab.close();
  }
  const asks = {
    reset: ["/reset", "", "New-Pass-1", "Only if this is its new password"],
    wrong: ["/changes", "Other-Pass-9", "New-Pass-1", "Only if this is its new password"],
    pin: ["/pin-set", "", "4821", "It looks like a PIN"],
    "pin-old": ["/pin-old", "Real-Pass-1", "4821", "It looks like a PIN"],
    database: ["/database", "", "Data-Pass-7", "Only if this is its new password"],
    backup: ["/backup", "Real-Pass-1", "walnut harbor violet", "Only if this is its new password"],
    titled: ["/titled", "Real-Pass-1", "Trade-Pass-7", "Only if this is its new password"],
  };
  for (const [way, [path, old, secret, says]] of Object.entries(asks)) {
    const host = way + "-asks-new-demo.ro";
    const id = await save(host, "Real-Pass-1");
    const tab = await open(host + path);
    await sends(tab, old, secret);
    for (const text of ["Update the login for " + host + "?", says]) await toast(tab, text).catch((error) => assert.fail(way + ": " + error.message));
    assert.deepEqual(await now(id), ["Real-Pass-1"], way);
    if (way === "reset") {
      await answer(tab, "Update");
      await until(async () => (await now(id))[0] === secret, "the new one after a yes");
      assert.deepEqual(await now(id), [secret, "Real-Pass-1"]);
    }
    await tab.close();
  }
  // Where a PIN is the password, the next one is its new one.
  const pin = await save("pin-new-demo.ro", "482913");
  const bank = await open("pin-new-demo.ro/pin-old");
  await sends(bank, "482913", "739201");
  await toast(bank, "Updated pin-new-demo.ro");
  assert.deepEqual(await now(pin), ["739201", "482913"]);
  // Of two accounts it is the one with that old password.
  const martin = await save("pair-new-demo.ro", "Real-Pass-1");
  const ana = await engine("save", { kind: "login", title: "pair-new-demo.ro", url: "https://pair-new-demo.ro/login", username: "ana", secret: "Ana-Pass-1", tags: [] });
  const both = await open("pair-new-demo.ro/changes");
  await sends(both, "Ana-Pass-1", "New-Pass-1");
  await toast(both, "Updated pair-new-demo.ro");
  assert.deepEqual([await now(martin), await now(ana), (await items()).filter(({ title }) => title === "pair-new-demo.ro").length], [["Real-Pass-1"], ["New-Pass-1", "Ana-Pass-1"], 2]);
  // The site says that there is one already, and nobody can tell that from a yes.
  const id = await save("join-new-demo.ro", "Real-Pass-1");
  const tab = await open("join-new-demo.ro/joins");
  await tab.getByLabel("Email").fill("martin");
  await twice(tab, "New-Pass-1", "Create account");
  await toast(tab, "Update the login for join-new-demo.ro?");
  assert.equal((await engine("item", id)).secret, "Real-Pass-1");
});

await test("a word or some letters next to the password of a login are no new password", async () => {
  for (const [path, more] of [["/word", ["Marigold7"]], ["/letters", ["s", "s"]]]) {
    const host = path.slice(1) + "-login-demo.ro";
    const id = await save(host, "Real-Pass-1");
    const tab = await open(host + path);
    await click(tab.getByLabel("Email"));
    await click(tab.locator(".panel .row").first());
    await until(async () => (await tab.locator("#old").inputValue()) === "Real-Pass-1", "CTRL fills in the password");
    assert.equal(await tab.evaluate(() => document.activeElement.id), "p1", "and leaves the rest to the person");
    for (const [i, value] of more.entries()) await write(tab.locator(`#p${i + 1}`), value);
    await tab.getByRole("button", { name: "Sign in" }).click();
    await tab.waitForURL("**/done");
    await tab.waitForTimeout(2500);
    const { secret, history } = await engine("item", id);
    assert.deepEqual([secret, history, await tab.locator(".toast").count()], ["Real-Pass-1", undefined, 0], path);
    await tab.close();
  }
});

await test("a new password about which nobody answers is not lost", async () => {
  const history = async (id) => ((await engine("item", id)).history ?? []).map(({ secret, from }) => [secret, from]);
  const kept = [["New-Pass-1", "Typed on the site"]];
  const asks = async (host, path = "/reset", secret = "New-Pass-1") => {
    const id = await save(host, "Real-Pass-1");
    const tab = await open(host + path);
    await sends(tab, "", secret);
    await toast(tab, `Update the login for ${host}?`);
    return { id, tab };
  };
  // Another notice takes its place.
  const other = await asks("other-kept-demo.ro");
  await copy(other.tab, "npm_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zAR");
  await toast(other.tab, "npm key");
  await until(async () => (await history(other.id)).length, "it joins the history");
  assert.deepEqual(await history(other.id), kept);
  // Its time is over, with its tab gone. A PIN is no password, so nobody has to choose between the two.
  const pin = await asks("pin-kept-demo.ro", "/pin-set", "4821");
  const closed = await asks("closed-kept-demo.ro");
  await closed.tab.close();
  const left = (await worker.evaluate(() => chrome.alarms.get("asked"))).scheduledTime - Date.now();
  assert.ok(left > 20_000 && left < 33_000, `CTRL looks again in ${left} ms`);
  await worker.evaluate(async () => {
    for (const [key, one] of Object.entries(await chrome.storage.session.get(null))) if (key.startsWith("pending:")) await chrome.storage.session.set({ [key]: { ...one, until: Date.now() - 1 } });
  });
  await wake("asked");
  await until(async () => (await history(closed.id)).length, "it joins the history");
  assert.deepEqual([await history(closed.id), await history(pin.id)], [kept, []]);
  // The site did not take the first one, so the next one takes its place.
  const strict = await open("strict-kept-demo.ro/strict");
  const id = await save("strict-kept-demo.ro", "Real-Pass-1");
  await sends(strict, "", "Short-1");
  await toast(strict, "The site gave no clear answer");
  await sends(strict, "", "Longer-Pass-1");
  await strict.waitForURL("**/done");
  await until(async () => !/no clear answer/.test((await strict.locator(".toast").allInnerTexts()).join()), "the question is about the new one");
  await toast(strict, "Update the login for strict-kept-demo.ro?");
  // The password of a new account waits with those that CTRL made.
  const account = await open("joins-kept-demo.ro/joins-stays");
  await write(account.getByLabel("Email"), "ana");
  await sends(account, "", "Joins-Pass-1"); // no other entry has it
  await toast(account, "Save the joins-kept-demo.ro login?");
  // CTRL locks before anybody has answered.
  await engine("lock");
  await engine("unlock", MASTER);
  await until(() => made("https://joins-kept-demo.ro"), "the one of the new account");
  assert.deepEqual([(await made("https://joins-kept-demo.ro")).typed, await find("joins-kept-demo.ro")], [true, undefined]);
  assert.deepEqual(await history(id), [["Longer-Pass-1", "Typed on the site"]]);
  // Whoever says which one works has only that one.
  await app.bringToFront();
  await app.goto(app.url().split("#")[0] + "#/all/" + id);
  await app.getByRole("heading", { name: "Which password works?" }).waitFor();
  await app.getByRole("button", { name: "Keep this" }).last().click();
  await until(async () => (await engine("item", id)).secret === "Longer-Pass-1", "the new one is kept");
  assert.deepEqual(await history(id), [["Real-Pass-1", undefined]]);
});

await test("behind the lock a typed password waits in the history, and a new one counts next to the old one", async () => {
  const [typed, changed, reset] = [await save("typed-locked-demo.ro", "Real-Pass-1"), await save("changed-locked-demo.ro", "Real-Pass-1"), await save("reset-locked-demo.ro", "Real-Pass-1")];
  await engine("lock");
  try {
    const tab = await open("typed-locked-demo.ro/login");
    await signIn(tab, "martin", "Other-Pass-9");
    await toast(tab, "CTRL noted this");
    for (const [address, old] of [["changed-locked-demo.ro/changes", "Real-Pass-1"], ["reset-locked-demo.ro/reset", ""]]) {
      const form = await open(address);
      await sends(form, old, "New-Pass-1");
      await toast(form, "CTRL noted this");
    }
  } finally {
    await engine("unlock", MASTER);
  }
  const both = async () => (await Promise.all([typed, changed, reset].map((id) => engine("item", id)))).map(({ secret, history = [] }) => [secret, history.map((one) => [one.secret, one.from])]);
  await until(async () => (await both())[1][0] === "New-Pass-1", "what CTRL noted is in the vault");
  assert.deepEqual(await both(), [
    ["Real-Pass-1", [["Other-Pass-9", "Noticed while locked"]]],
    ["New-Pass-1", [["Real-Pass-1", undefined]]],
    ["Real-Pass-1", [["New-Pass-1", "Noticed while locked"]]],
  ]);
});

await test("a login counts when CTRL was busy or asleep while the page moved on", async () => {
  // Then it gets what the page said and what the next one asks in the same moment.
  const send = async (host) => {
    const tab = await open(`${host}/login`);
    await tab.getByLabel("Email").fill("martin");
    await write(tab.getByLabel("Password"), "Real-" + "Pass-1");
    const busy = worker.evaluate(() => {
      for (const end = Date.now() + 2000; Date.now() < end; );
    });
    await tab.getByRole("button", { name: "Sign in" }).click();
    await tab.waitForURL("**/done");
    return { tab, busy };
  };
  const { tab } = await send("busy-demo.ro");
  await toast(tab, "Saved busy-demo.ro login");
  // Windows for a login close themselves as soon as it worked.
  const { tab: small, busy } = await send("small-demo.ro");
  await small.close();
  await busy;
  assert.equal((await engine("item", (await until(() => find("small-demo.ro"), "the login of a window that is gone")).id)).secret, "Real-Pass-1");
});

await test("CTRL keeps nothing of its own web app, and that one opens in no other page", async () => {
  const secret = "bokari-lunefa-" + "tosemi-12"; // it opens the vault in the web app
  const kept = async () => {
    const { items, made = [] } = await engine("snapshot");
    return [items.map(({ title, url }) => `${title} ${url}`), made.map(({ origin }) => origin)];
  };
  const before = await kept();
  const tab = await open("own-demo.ro/");
  const button = (name) => click(tab.getByRole("button", { name }).first());
  const type = async (label, text) => {
    await click(tab.getByLabel(label, { exact: true }));
    await tab.waitForTimeout(500);
    assert.equal(await tab.locator(".panel").count(), 0, `a list at ${label}`);
    await tab.keyboard.type(text, { delay: 25 });
  };
  const nothing = async (what) => {
    await tab.waitForTimeout(3500);
    assert.deepEqual([await tab.locator(".toast").allInnerTexts(), await kept()], [[], before], what);
  };
  await button("Create my vault");
  await type("Master password", secret);
  await type("Type it again", secret);
  await button("Create vault");
  await button("Show the code");
  await button("Copy");
  await nothing("the master password and the recovery code");
  await tab.getByRole("checkbox").check();
  await button("Continue");
  await tab.locator(".dial").waitFor();
  await click(tab.getByRole("button", { name: "Add", exact: true }));
  await type("Name", "Garden shop");
  await button("Google");
  await type("Password", "Of-The-" + "Web-App-1");
  await button("Save");
  await nothing("what somebody keeps there");
  await tab.reload();
  await engine("lock");
  await type("Master password", secret);
  await button("Unlock");
  await tab.locator(".dial, .list-pane").first().waitFor();
  await tab.waitForTimeout(1000);
  await engine("unlock", MASTER);
  await nothing("while the extension was locked");
  const around = await open("evil-demo.ro/around-ctrl");
  assert.equal(await around.frameLocator("#f").locator("body").innerText(), "CTRL does not open inside another page.");
});

await test("a login on another host of the site gets its own entry", async () => {
  const id = await save("vpn.firma-demo.ro", "Vpn-Pass-1");
  const tab = await open("mail.firma-demo.ro/login");
  await signIn(tab, "martin", "Mail-Pass-1");
  await toast(tab, "Saved mail.firma-demo.ro login");
  assert.equal((await engine("item", id)).secret, "Vpn-Pass-1");
  assert.equal((await engine("item", (await find("mail.firma-demo.ro")).id)).secret, "Mail-Pass-1");
});

await test("an entry is named after its address, not after what the page claims", async () => {
  const tab = await open("evil-demo.ro/named");
  await signIn(tab, "me", "Typed-Pass-1");
  await toast(tab, "Saved evil-demo.ro login");
  assert.ok(await find("evil-demo.ro"));
  assert.equal(await find("GitHub"), undefined);
});

await test("what a person typed counts, not what the page turns it into", async () => {
  const check = async (host) => {
    const tab = await open(`${host}/hashing`);
    await signIn(tab, "admin", "Typed-Pass-1");
    await tab.getByText("Welcome back").waitFor();
    return tab;
  };
  await toast(await check("router-demo.ro"), "Saved router-demo.ro login");
  assert.equal((await engine("item", (await find("router-demo.ro")).id)).secret, "Typed-Pass-1");
  await engine("lock");
  await toast(await check("switch-demo.ro"), "CTRL noted this").finally(() => engine("unlock", MASTER));
  assert.equal((await engine("item", (await find("switch-demo.ro")).id)).secret, "Typed-Pass-1");
});

// With every field that the browser fills in by itself comes a press of no key at all. CTRL 2.6.0
// stumbled over that, and only the browser's own list of errors told.
await test("what the browser fills in is no key that somebody pressed", async () => {
  const tab = await open("shop-demo.ro/pay");
  await tab.evaluate(() => {
    globalThis.pressed = [];
    addEventListener("keydown", ({ isTrusted, key }) => pressed.push(isTrusted && key === undefined));
  });
  const cdp = await context.newCDPSession(tab);
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#number" });
  const { node } = await cdp.send("DOM.describeNode", { nodeId });
  // The number is the one that payment services publish for tests.
  const card = { number: `4${"1".repeat(15)}`, name: "Test Person", expiryMonth: "12", expiryYear: "2030", cvc: "123" };
  await until(() => cdp.send("Autofill.trigger", { fieldId: node.backendNodeId, card }).then(() => true, () => false), "the browser fills it in");
  await until(async () => (await tab.locator("#csc").inputValue()) === card.cvc, "the last field is filled in");
  assert.deepEqual(await tab.evaluate(() => pressed), [true, true, true, true, true]);
  assert.deepEqual(await listed(), []);
});

await test("a username from one site is not used on another", async () => {
  const tab = await open("first-demo.ro/who");
  await tab.locator("#who").fill("planted");
  await tab.getByRole("button", { name: "Next" }).click();
  await tab.getByText("Welcome back").waitFor();
  await tab.goto("https://second-demo.ro/password");
  await tab.waitForTimeout(300);
  await write(tab.locator("#pw"), "Second-Pass-1");
  await tab.getByRole("button", { name: "Continue" }).click();
  assert.equal((await until(() => find("second-demo.ro"), "saved")).username, undefined);
});

await test("a sandboxed frame gets no logins", async () => {
  await save("host-demo.ro", "Host-Pass-1");
  const plain = await open("host-demo.ro/plain-frame");
  await plain.frameLocator("#f").getByLabel("Email").click();
  await plain.frameLocator("#f").locator(".panel").getByText("martin").waitFor();
  const tab = await open("host-demo.ro/sandbox");
  await tab.frameLocator("#f").getByLabel("Email").click();
  await tab.waitForTimeout(900);
  assert.equal(await tab.frameLocator("#f").locator(".panel").count(), 0);
});

await test("a changed password is asked about when the form stays", async () => {
  const id = await save("stay-demo.ro", "Before-Pass-1");
  const tab = await open("stay-demo.ro/change");
  await write(tab.locator("#old"), "Before-Pass-1");
  await write(tab.locator("#p1"), "After-Pass-1");
  await write(tab.locator("#p2"), "After-Pass-1");
  await tab.getByRole("button", { name: "Change password" }).click();
  await toast(tab, "Update the login for stay-demo.ro?");
  assert.equal((await engine("item", id)).secret, "Before-Pass-1");
  await answer(tab, "Update");
  const item = await until(async () => (await engine("item", id)).history && engine("item", id), "updated");
  assert.deepEqual([item.secret, item.history[0].secret], ["After-Pass-1", "Before-Pass-1"]);
});

await test("a generated password outlives a closed tab", async () => {
  const tab = await open("closed-demo.ro/signup");
  await tab.getByLabel("Email").fill("me@example.com");
  const secret = await generate(tab);
  await tab.close();
  const kept = await until(() => made("https://closed-demo.ro"), "kept");
  assert.equal(kept.username, "me@example.com");
  assert.equal(await engine("madeSecret", kept.id), secret);
  await engine("keepMade", kept.id);
  assert.equal((await find("closed-demo.ro")).username, "me@example.com");
  assert.equal(await made("https://closed-demo.ro"), undefined);
});

await test("a generated password is asked about with detection off or on a never site", async () => {
  const check = async (host) => {
    const tab = await open(`${host}/signup`);
    await tab.getByLabel("Email").fill("me@example.com");
    const secret = await generate(tab);
    await tab.getByRole("button", { name: "Create account" }).click();
    await toast(tab, `Save the ${host} login?`);
    assert.equal(await find(host), undefined);
    await answer(tab, "Save");
    const item = await until(() => find(host), "saved after the answer");
    assert.equal((await engine("item", item.id)).secret, secret);
  };
  await engine("never", "https://never-demo.ro/");
  await check("never-demo.ro");
  await engine("setSettings", { capture: "off" });
  await check("off-demo.ro").finally(() => engine("setSettings", { capture: "auto" }));
});

await test("a login is not forgotten when saving fails", async () => {
  const repair = await fullDisk();
  const tab = await open("full-demo.ro/login");
  await signIn(tab, "me", "Full-Pass-1");
  await tab.waitForTimeout(3000);
  await repair();
  assert.equal(await find("full-demo.ro"), undefined);
  await tab.goto("https://full-demo.ro/done");
  await until(() => find("full-demo.ro"), "saved on the next page");
});

await test("a page cannot fill up the memory CTRL needs", async () => {
  const kept = async () => Object.entries(await worker.evaluate(() => chrome.storage.session.get(null)));
  const tab = await open("flood-demo.ro/login");
  await tab.evaluate(() => {
    const box = document.body.appendChild(document.createElement("textarea"));
    for (let i = 10; i < 40; i++) {
      box.value = `vcp_${""}aB3dE5fG7hJ9kL2mN4pQ6rS8${i}`;
      box.select();
      box.dispatchEvent(new Event("copy", { bubbles: true }));
    }
  });
  await toast(tab, "Save the Vercel key?");
  await tab.waitForTimeout(1000);
  const { id } = await worker.evaluate(async (url) => (await chrome.tabs.query({ url }))[0], "https://flood-demo.ro/*");
  assert.equal((await kept()).filter(([key, value]) => key.startsWith("pending:") && value.tabId === id).length, 1);
  await tab.reload();
  await tab.waitForTimeout(300);
  await signIn(tab, "a".repeat(40_000), "Typed-Pass-1");
  assert.equal((await until(() => find("flood-demo.ro"), "saved")).username.length, 300);
  await tab.goto("https://flood-demo.ro/login");
  await tab.waitForTimeout(300);
  await signIn(tab, "b".repeat(60_000), "Typed-Pass-2");
  await tab.waitForTimeout(2500);
  assert.equal((await items()).filter((i) => i.title === "flood-demo.ro").length, 1);
});

await test("a key goes only to the company that made it", async () => {
  await worker.evaluate(() => {
    const real = self.fetch;
    self.asked = [];
    self.fetch = (url, ...rest) => {
      if (!String(url).startsWith("http")) return real(url, ...rest); // the browser's own icons
      self.asked.push(new URL(url).host);
      return Promise.reject(new Error("offline"));
    };
    self.repair = () => (self.fetch = real);
  });
  const asked = () => worker.evaluate(() => self.asked);
  const own = await open("git.firma-demo.ro/tokens");
  await toast(own, "Save the firma-demo.ro key?");
  await answer(own, "Save");
  const key = await until(() => find("firma-demo.ro key"), "saved");
  await own.waitForTimeout(500);
  assert.deepEqual([key.url, key.issuer, await asked()], ["https://git.firma-demo.ro/tokens", undefined, []]);
  await engine("purge", key.id);
  const real = await open("gitlab.com/-/user_settings/personal_access_tokens");
  await toast(real, "Saved GitLab key");
  assert.deepEqual(await asked(), ["gitlab.com"]);
  await worker.evaluate(() => void self.repair());
});

await test("while a key is being renewed, another site can only ask", async () => {
  const keyOf = (n) => `sk-ant-api03-${""}aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA${n}`;
  const id = await engine("save", { kind: "key", title: "Assistant", url: "https://console.anthropic.com/login", secret: keyOf(1), tags: [] });
  await engine("setSettings", { askIssuers: false });
  await app.evaluate((key) => chrome.runtime.sendMessage({ to: "worker", method: "openAndFill", args: [key, true] }), id);
  const show = async (host, secret) => {
    const tab = await open(`${host}/login`);
    await copy(tab, secret);
    return tab;
  };
  await toast(await show("docs-demo.ro", keyOf(2)), "Is this the new key for Assistant?");
  assert.equal((await engine("item", id)).secret, keyOf(1));
  await toast(await show("console.anthropic.com", keyOf(3)), "Renewed Assistant");
  assert.equal((await engine("item", id)).secret, keyOf(3));
  // The maker's own site has pages of strangers. What stands there is only a question.
  const own = "ghp_" + "zZ9dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zB8";
  const deploy = await engine("save", { kind: "key", title: "Deploy", url: "https://github.com/settings/tokens", secret: own, tags: [] });
  await app.evaluate((key) => chrome.runtime.sendMessage({ to: "worker", method: "openAndFill", args: [key, true] }), deploy);
  const tab = await open("github.com/stranger/api-keys");
  await toast(tab, "Is this the new key for Deploy?");
  assert.deepEqual([(await engine("item", deploy)).secret, (await items()).filter((i) => i.kind === "key" && i.issuer === "github").length], [own, 1]);
  await answer(tab, "Yes, renew it");
  await toast(tab, "Renewed Deploy");
  assert.notEqual((await engine("item", deploy)).secret, own);
  await engine("setSettings", { askIssuers: true });
});

await test("while locked, a typed login is sealed and a scripted one ignored", async () => {
  await engine("lock");
  const script = await open("sealed-demo.ro/login");
  await scripted(script, "planted", "junk", "execCommand");
  await script.waitForTimeout(3500);
  assert.equal((await engine("snapshot")).waiting, 0);
  const tab = await open("sealed-demo.ro/login");
  await signIn(tab, "me", "Sealed-Pass-1");
  await toast(tab, "CTRL noted this");
  const session = await worker.evaluate(async () => JSON.stringify(await chrome.storage.session.get(null)));
  assert.ok(!session.includes("Sealed-Pass-1"), "no plain password is left behind");
  await engine("unlock", MASTER);
  assert.equal((await find("sealed-demo.ro")).username, "me");
});

await test("what somebody typed does not stay readable behind the lock, and is not lost", async () => {
  const kept = (secret) => worker.evaluate(async (secret) => JSON.stringify(await chrome.storage.session.get(null)).includes(secret), secret);
  const goes = (secret) => until(async () => !(await kept(secret)), `${secret} is gone`, 3000);
  const sends = async (host, secret) => {
    const tab = await open(`${host}/stays`);
    await signIn(tab, "me", secret);
    await until(() => kept(secret), "CTRL waits for the answer of the site");
    return tab;
  };
  // What the browser does a minute and a half later. Until then such a login has its time.
  const later = async (secret) => {
    const alarm = await until(() => worker.evaluate(async () => {
      const [id] = Object.entries(await chrome.storage.session.get(null)).find(([, tab]) => tab?.attempt) ?? [];
      return id && chrome.alarms.get(id.replace("tab:", "typed:"));
    }), "it will look again");
    const wait = alarm.scheduledTime - Date.now();
    assert.ok(wait > 60_000 && wait < 91_000, `in ${wait} ms`);
    for (const name of [alarm.name, "tick"]) await wake(name);
    await new Promise((done) => setTimeout(done, 500));
    assert.ok(await kept(secret), "it has its time");
    await worker.evaluate(async () => {
      for (const [key, tab] of Object.entries(await chrome.storage.session.get(null))) if (tab?.attempt) await chrome.storage.session.set({ [key]: { ...tab, attempt: { ...tab.attempt, at: tab.attempt.at - 90_000 } } });
    });
    await wake(alarm.name);
    await goes(secret);
  };
  // A question about a new password goes too, even when CTRL cannot seal what is in it.
  await save("broken-demo.ro", "Real-Pass-1");
  const asks = await open("broken-demo.ro/reset");
  await twice(asks, "Broken-Pass-1", "Save");
  await toast(asks, "Update the login for broken-demo.ro?");
  const swap = (key) => worker.evaluate(async (key) => {
    const { inboxKey } = await chrome.storage.local.get("inboxKey");
    await chrome.storage.local.set({ inboxKey: key });
    return inboxKey;
  }, key);
  const key = await swap("broken");
  await engine("lock");
  await goes("Broken-Pass-1").finally(() => swap(key));
  await engine("unlock", MASTER);
  await sends("going-demo.ro", "Going-Pass-1");
  await engine("lock");
  await goes("Going-Pass-1");
  await sends("silent-demo.ro", "Silent-Pass-1");
  await later("Silent-Pass-1");
  const tab = await open("fresh-demo.ro/change");
  for (const field of ["#p1", "#p2"]) await write(tab.locator(field), "Fresh-Pass-1");
  await tab.getByRole("button", { name: "Change password" }).click();
  await until(() => kept("Fresh-Pass-1"), "CTRL waits for the answer of the site");
  await later("Fresh-Pass-1");
  await engine("unlock", MASTER);
  // A new password is worth keeping also when nobody said that it worked.
  assert.deepEqual([await secretOf("going-demo.ro"), await secretOf("silent-demo.ro"), await secretOf("fresh-demo.ro")], ["Going-Pass-1", undefined, "Fresh-Pass-1"]);
});

await test("a click that was meant for the page gives nothing", async () => {
  await save("game-demo.ro", "Real-Pass-1");
  // The mouse comes to a button, and the list comes up under it. Or it comes with the first
  // click, and the second one follows at once.
  for (const [way, waits] of [["mouseenter", [100, 250]], ["mousedown", [150, 300, 450]]])
    for (const ms of waits) {
      const tab = await open(`game-demo.ro/game#${way}`);
      const { mouse } = tab;
      const press = async () => {
        await mouse.down();
        await tab.waitForTimeout(40);
        await mouse.up();
      };
      await mouse.move(100, 120);
      await mouse.move(400, 240, { steps: 12 });
      if (way === "mousedown") await press();
      await tab.waitForTimeout(ms);
      await press();
      await tab.waitForTimeout(500);
      assert.deepEqual(await passwords(tab), [""], `${way}, ${ms} ms`);
      await tab.close();
    }
  const tab = await open("game-demo.ro/game#mouseenter");
  await click(tab.locator("#pw"));
  await click(tab.locator(".panel .row", { hasText: "martin" }));
  await filled(tab, "somebody who saw it gets it");
});

await test("nobody can press the list through what a page draws over it", async () => {
  await save("over-demo.ro", "Real-Pass-1");
  const tab = await open("over-demo.ro/over");
  await click(tab.locator("#pw"));
  const row = tab.locator(".panel .row", { hasText: "martin" });
  await click(row);
  await tab.waitForTimeout(400);
  assert.deepEqual([await row.count(), await passwords(tab)], [1, [""]]);
  await tab.evaluate(() => { goesOn = false; over.hidePopover(); });
  await click(row);
  await filled(tab, "in sight it works");
});

const SPOT = { x: 700, y: 450 }; // where somebody is about to press something of the page
const middle = async (el) => {
  const { x, y, width, height } = await until(() => el.boundingBox(), "it has a place"); // it can just be drawn anew
  return { x: x + width / 2, y: y + height / 2 };
};
const rest = async ({ mouse }, { x, y }) => {
  await mouse.move(x - 200, y - 150);
  await mouse.move(x, y, { steps: 20 });
};
const tap = async (tab, after, hold = 40) => {
  await tab.waitForTimeout(after);
  await tab.mouse.down();
  await tab.waitForTimeout(hold);
  await tab.mouse.up();
  await tab.waitForTimeout(600);
};
// What the mouse does, without waiting for a page that stands still.
const sender = async (tab) => {
  const cdp = await context.newCDPSession(tab);
  return (type, { x, y }) => cdp.send("Input.dispatchMouseEvent", { type, x, y, ...(type === "mouseMoved" ? {} : { button: "left", buttons: Number(type === "mousePressed"), clickCount: 1 }) });
};
// CTRL's own window, where it asks before it does something.
const question = () => context.pages().find((one) => one !== app && one.url().startsWith("chrome-extension:"));
const asked = () => Boolean(question());
const allow = async (what) => {
  const window = await until(question, what);
  await window.getByLabel("Master password").fill(MASTER);
  await window.getByRole("button", { name: "Allow" }).click();
  await until(() => !asked(), `${what}: its window closes`);
};

await test("a list that a page brings under the mouse has to be seen there before a press counts", async () => {
  await save("brought-demo.ro", "Real-Pass-1");
  for (const [way, away, back] of [
    ["moved", () => place(500), () => place(10)],
    ["glided, one pixel after the other", () => place(10, 240), () => glide(240)],
    ["scrolled", () => scrollTo(0, 120), () => scrollTo(0, 0)],
    ["made large", () => void (document.documentElement.style.zoom = 0.02), () => void (document.documentElement.style.zoom = 1)],
    ["uncovered", () => stay(), () => over.hidePopover()],
  ]) {
    const tab = await open("brought-demo.ro/corner");
    const at = await middle(tab.locator(".panel .row"));
    await tab.evaluate(away);
    await rest(tab, at);
    await tab.evaluate(back);
    await tap(tab, 60);
    assert.deepEqual(await passwords(tab), [""], `${way}, at once`);
    // A mouse that rests there since before, as over a button of the page, takes twice as long.
    await tab.evaluate(away);
    await tab.waitForTimeout(200);
    await tab.evaluate(back);
    await tap(tab, 600);
    assert.deepEqual(await passwords(tab), [""], `${way}, under a mouse that rests`);
    await tap(tab, 1500);
    await filled(tab, `${way}, after a look`);
    await tab.close();
  }
  // What comes over it only once does not stay there, because the list comes to the front again.
  const tab = await open("brought-demo.ro/corner");
  const at = await middle(tab.locator(".panel .row"));
  await rest(tab, at);
  await tab.waitForTimeout(1200);
  await tab.evaluate(({ x, y }) => new Promise((done) => {
    over.style.pointerEvents = "auto";
    over.showPopover();
    requestAnimationFrame(function look() { document.elementFromPoint(x, y) === over ? requestAnimationFrame(look) : done(); });
  }), at);
  await tap(tab, 60);
  assert.deepEqual(await passwords(tab), [""], "in front again, at once");
  await tap(tab, 1500);
  await filled(tab, "in front again, after a look");
});

await test("a page cannot hide from CTRL what it showed, but it may be slow", async () => {
  await save("still-demo.ro", "Real-Pass-1");
  const visit = async () => {
    const tab = await open("still-demo.ro/corner");
    const at = await middle(tab.locator(".panel .row"));
    return { tab, at, send: await sender(tab) };
  };
  const pressed = async (send, at) => {
    const down = send("mousePressed", at);
    await new Promise((done) => setTimeout(done, 40));
    await Promise.all([down, send("mouseReleased", at)]);
  };
  // It covers the list, stands still until somebody presses, and takes that back.
  let tab, at, send;
  for (const sneaky of [false, true]) {
    ({ tab, at, send } = await visit());
    await rest(tab, at);
    await tab.waitForTimeout(1200);
    await tab.evaluate((sneaky) => { lay(sneaky); afterPaint(() => { untilPressed(4000); over.hidePopover(); }); }, sneaky);
    await tab.waitForTimeout(900);
    await pressed(send, at);
    await tab.waitForTimeout(600);
    assert.deepEqual(await passwords(tab), [""], `covered until the press${sneaky ? " by an animation" : ""}`);
    await tap(tab, 1500);
    await filled(tab, "in sight again");
    await tab.close();
  }

  // It does the same, and takes it back a moment before somebody presses.
  for (const sneaky of [false, true]) {
    ({ tab, at } = await visit());
    await rest(tab, at);
    await tab.waitForTimeout(1200);
    await tab.evaluate((sneaky) => new Promise((done) => { lay(sneaky); afterPaint(() => { still(1000); over.hidePopover(); done(); }); }), sneaky);
    await tap(tab, 100);
    assert.deepEqual(await passwords(tab), [""], `covered until right before the press${sneaky ? " by an animation" : ""}`);
    await tab.close();
  }

  // It moves the list in the last moment.
  ({ tab, at, send } = await visit());
  await tab.evaluate(() => place(500));
  await rest(tab, at);
  await tab.waitForTimeout(1200);
  await tab.evaluate(() => void setTimeout(() => { place(10); still(170); }, 20));
  await tab.waitForTimeout(80);
  await pressed(send, at);
  await tab.waitForTimeout(600);
  assert.deepEqual(await passwords(tab), [""], "moved in the last moment");
  await tab.close();

  // It covers the list whenever CTRL does not look.
  ({ tab, at } = await visit());
  await tab.evaluate(() => blink());
  await rest(tab, at);
  await tap(tab, 1500);
  assert.deepEqual(await passwords(tab), [""], "covered between two looks");
  await tab.close();

  // It calls off whatever waits for the next picture, and covers the list for a while.
  ({ tab, at } = await visit());
  await rest(tab, at);
  await tab.waitForTimeout(1200);
  await tab.evaluate(async () => {
    for (let i = requestAnimationFrame(() => {}); i > 0; i--) cancelAnimationFrame(i);
    over.showPopover();
    await new Promise((done) => setTimeout(done, 400));
    over.hidePopover();
  });
  await tap(tab, 60);
  assert.deepEqual(await passwords(tab), [""], "covered while nobody could ask");
  await tap(tab, 1500);
  await filled(tab, "somebody asks again after a press");
  await tab.close();

  // It does not let CTRL look while it covers the list, until right before the press.
  for (const ms of [90, 160]) {
    ({ tab, at } = await visit());
    await rest(tab, at);
    await tab.waitForTimeout(300);
    await tab.evaluate((ms) => {
      over.showPopover();
      return flash(ms, (yes) => over.togglePopover(!yes));
    }, ms);
    await tap(tab, 60);
    assert.deepEqual(await passwords(tab), [""], `covered whenever it stands still, for ${ms} ms`);
    await tap(tab, 1500);
    await filled(tab, "in sight again, after it stood still");
    await tab.close();
  }

  // A page that is only slow costs nobody anything, before a press or because of it. Nor does one
  // that keeps the first half of every press to itself.
  for (const [way, listen] of [
    ["slow", () => addEventListener("pointerdown", () => still(350), true)],
    ["selfish", () => addEventListener("pointerdown", (event) => event.stopImmediatePropagation(), true)],
  ]) {
    const { tab, at } = await visit();
    await tab.evaluate(listen);
    await rest(tab, at);
    await tab.waitForTimeout(900);
    await tab.evaluate(() => still(350));
    await tap(tab, 700);
    await filled(tab, `a ${way} page`);
    await tab.close();
  }
});

// Where something is in its frame, such as the list. Playwright tells a frame that somebody pressed
// there whenever it asks it something, so CTRL's own worker asks.
const placed = (tab, part, what = ".panel .row") => until(() => worker.evaluate(async ([url, part, what]) => {
  const [one] = await chrome.tabs.query({ url });
  const all = await chrome.scripting.executeScript({ target: { tabId: one.id, allFrames: true }, args: [part, what], func: (part, what) => {
    const boxes = (root) => [root, ...[...root.querySelectorAll("*")].flatMap((el) => { const inner = el instanceof HTMLElement && chrome.dom.openOrClosedShadowRoot(el); return inner ? boxes(inner) : []; })];
    const el = location.href.includes(part) && boxes(document).map((root) => root.querySelector(what)).find(Boolean);
    const { x, y, width, height } = el ? Element.prototype.getBoundingClientRect.call(el) : {};
    return width ? { x: x + width / 2, y: y + height / 2 } : null;
  } });
  return all.map(({ result }) => result).find(Boolean);
}, [`${tab.url().replace(/#.*/, "")}*`, part, what]), `${what} in ${part}`);

// Whether the row of the list gets dark from now on. That lasts only half a second, and in a frame
// it comes a moment after the press, so the page itself keeps looking.
const dims = async (frame) => {
  const seen = await frame.locator(".panel .row").evaluateHandle((el) => {
    const seen = { dark: false };
    const look = setInterval(() => {
      seen.dark = Number(getComputedStyle(el).opacity) < 1;
      if (seen.dark) clearInterval(look);
    }, 20);
    return seen;
  });
  return () => seen.evaluate(({ dark }) => dark);
};

// The list in a frame, and a way to bring it under a mouse that rests in the page around.
const framed = async (around, host, list = "corner") => {
  const tab = await open(`${around}#https://${host}/${list}`);
  const inside = await until(() => tab.frames().find((one) => one.url() === `https://${host}/${list}?list`), "the frame");
  const [{ x, y }, frame] = [await placed(tab, "?list"), await (await inside.frameElement()).boundingBox()];
  const at = { x: x + frame.x, y: y + frame.y };
  const mover = around.includes("#") ? inside.parentFrame() : tab;
  await rest(tab, SPOT);
  await tab.waitForTimeout(1000); // nothing counts in the first second of a page
  const put = () => mover.evaluate(([x, y]) => void ([f.style.translate, f.style.zIndex] = [`${x}px ${y}px`, 9]), [SPOT.x + 40 - at.x, SPOT.y + 5 - at.y]);
  const bring = async () => {
    await put();
    await tab.waitForTimeout(40);
    for (let i = 1; i <= 5; i++) await tab.mouse.move(SPOT.x + 8 * i, SPOT.y + i); // the hand goes on, in the frame now
  };
  return { tab, inside, put, bring };
};

await test("a frame that comes under the mouse has to be seen there before a press counts", async () => {
  await save("framed-demo.ro", "Real-Pass-1");
  for (const around of ["framed-demo.ro/holder", "evil-demo.ro/holder", "evil-demo.ro/twice"]) {
    const { tab, inside, bring } = await framed(around, "framed-demo.ro");
    await bring();
    await tap(tab, 60, 1000); // whoever is told to press and hold sees nothing sooner
    assert.deepEqual([await passwords(inside), asked()], [[""], false], `${around}, at once`);
    await tap(tab, 1500);
    await filled(inside, `${around}, after a look`);
    await tab.close();
  }
  // One that never stands still, and goes in a circle. It is always somewhere else than in the last picture.
  const { tab, inside, bring } = await framed("evil-demo.ro/holder", "framed-demo.ro");
  await bring();
  await tab.evaluate(() => void setInterval(() => {
    const turn = performance.now() / 8;
    [f.style.left, f.style.top] = [10 + 14 * Math.cos(turn) + "px", 10 + 14 * Math.sin(turn) + "px"];
  }, 4));
  await tab.waitForTimeout(1500);
  for (let i = 0; i < 6; i++) await tap(tab, 0);
  assert.deepEqual([await passwords(inside), asked()], [[""], false], "it moves all the time");
  await tab.close();
  // One that is somewhere else in sight whenever the page around stands still, until right before the press.
  {
    const { tab, inside, bring } = await framed("evil-demo.ro/holder", "framed-demo.ro");
    await bring();
    await tab.waitForTimeout(300);
    for (let i = 0; i < 3; i++) {
      const dark = await dims(inside);
      await tab.evaluate(() => flash(90, (yes) => (f.style.left = yes ? "10px" : "-390px")));
      await tap(tab, 60);
      await until(dark, "dark, also when only the page around knows");
      assert.deepEqual([await passwords(inside), asked()], [[""], false], "away whenever the page stands still");
    }
    await tap(tab, 1500);
    await filled(inside, "in its place again");
    await tab.close();
  }
  // Where a page around cannot tell, or not soon enough, CTRL asks in its own window.
  for (const around of ["evil-demo.ro/blank", "evil-demo.ro/boxed", "evil-demo.ro/holder"]) {
    const { tab, inside, bring } = await framed(around, "framed-demo.ro");
    await bring();
    await tab.waitForTimeout(1400);
    if (around.endsWith("/holder")) await tab.evaluate(() => void setTimeout(() => { for (const end = Date.now() + 4000; Date.now() < end; ); }, 50));
    await tap(tab, 100);
    const window = await until(question, `${around}: CTRL asks`);
    assert.deepEqual(await passwords(inside), [""], around);
    await window.close();
    await tab.close();
  }
});

await test("the pages around a frame can win no time, and whoever has seen the list loses none", async () => {
  await save("numbers-demo.ro", "Real-Pass-1");
  // The answer about the frame takes a while. Meanwhile the page can take out a frame, so that
  // another one has its number, which CTRL knows and which never moved.
  const lists = (tab, url) => worker.evaluate(async ([top, url]) => {
    const [{ id }] = await chrome.tabs.query({ url: top });
    await chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, args: [url], func: (url) => location.href === url && document.querySelector("#pw").dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true })) });
  }, [`${tab.url().replace(/#.*/, "")}*`, url]);
  for (const change of [false, true]) {
    const { tab, inside, bring } = await framed("evil-demo.ro/holder", "numbers-demo.ro");
    if (change) await lists(tab, "https://numbers-demo.ro/corner");
    await tab.waitForTimeout(1000);
    await bring();
    await tab.waitForTimeout(60);
    await tab.mouse.down();
    await tab.waitForTimeout(40);
    const busy = worker.evaluate(() => { for (const end = Date.now() + 600; Date.now() < end; ); });
    await tab.waitForTimeout(20);
    await tab.mouse.up();
    if (change) await tab.evaluate(() => x.remove());
    await busy;
    await tab.waitForTimeout(700);
    assert.deepEqual([await passwords(inside), asked()], [[""], false], change ? "another number" : "a late answer");
    await tab.close();
  }
  // One press is enough, also in a frame that is longer than the window.
  const { tab, inside } = await framed("evil-demo.ro/holder", "numbers-demo.ro");
  await tab.evaluate(() => void (f.style.height = "3000px"));
  await click(inside.locator(".panel .row"));
  await filled(inside, "a press in a frame");
});

// A hidden browser never loses the focus. So this tells it to CTRL's own script, in the page and in no frame.
const focused = (tab, on) => worker.evaluate(async ([url, on]) => {
  const [one] = await chrome.tabs.query({ url });
  await chrome.scripting.executeScript({ target: { tabId: one.id }, args: [on], func: (on) => void (document.hasFocus = () => on) });
}, [`${tab.url().replace(/#.*/, "")}*`, on]);

// The browser hears when somebody pressed and moved, so a busy computer changes nothing.
const hand = async (tab, start = Date.now() + 120) => {
  const cdp = await context.newCDPSession(tab);
  const send = (name, more, after) => cdp.send(`Input.dispatch${name}Event`, { ...more, timestamp: (start + after) / 1000 });
  const wait = (at) => tab.waitForTimeout(Math.max(0, start + at - Date.now()));
  let touch;
  return {
    async finger({ x, y }, at) {
      await (touch ??= cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 })); // else it would be a program's
      await wait(at);
      await send("Touch", { type: "touchStart", touchPoints: [{ x, y }] }, at);
      await send("Touch", { type: "touchEnd", touchPoints: [] }, at + 40);
    },
    // Seen on its way from the last place, and some px beside it. A hand begins and ends slowly.
    async mouse({ x, y }, at, last, aside = 0) {
      const going = [];
      for (let i = 1 / 16; last && i <= 1; i += 1 / 16) {
        const [part, when] = [i * i * (3 - 2 * i), at - 100 + 80 * i];
        await wait(when);
        going.push(send("Mouse", { type: "mouseMoved", x: last.x + (x - last.x) * part + aside * Math.sin(Math.PI * part), y: last.y + (y - last.y) * part }, when));
      }
      await wait(at);
      await Promise.all(going);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Mouse", { type, x, y, button: "left", clickCount: 1 }, at + (type === "mousePressed" ? 0 : 40));
    },
    // Through these places, each one at its time.
    async way(places) {
      for (const { x, y, at } of places) {
        await wait(at);
        await send("Mouse", { type: "mouseMoved", x, y }, at);
      }
    },
    // It is there all at once, as one that comes over a network can be, or that of a program.
    async jump({ x, y }, at) {
      await wait(at);
      await send("Mouse", { type: "mouseMoved", x, y }, at);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Mouse", { type, x, y, button: "left", clickCount: 1 }, at + (type === "mousePressed" ? 5 : 30));
    },
  };
};
// Somebody who presses all the time in these places, one after the other, and whose hand is never
// quite still, least of all a finger.
const pressing = async (tab, places, meanwhile, { finger = false, every = 250, aside = 0 } = {}) => {
  const does = await hand(tab);
  let last = places[0];
  for (let i = 0; i < 3000 / every + 2; i++) {
    const [{ x, y }, slip] = [places[i % places.length], (finger ? 13 : 5) * (-1) ** i];
    const to = { x: x + slip, y: y + slip };
    await (finger ? does.finger(to, i * every) : does.mouse(to, i * every, last, aside));
    if (i === 2) await meanwhile();
    last = to;
  }
};

const calm = () => addEventListener("mousedown", (event) => event.preventDefault());
const aside = { every: 600, aside: 45 }; // the mouse goes away in between, and comes back
// Something of another site to press, in a frame.
const pad = (tab, { x, y }) => tab.evaluate(([x, y]) => new Promise((done) => {
  const el = document.body.appendChild(document.createElement("iframe"));
  el.style.cssText = `position:absolute;left:${x - 150}px;top:${y - 90}px;width:300px;height:180px;border:0`;
  [el.onload, el.src] = [done, "https://evil-demo.ro/pad"];
}), [x, y]);

await test("whoever goes on pressing has not looked at the list that came there", async () => {
  await save("series-demo.ro", "Real-Pass-1");
  // The page brings its own list, to a mouse or a finger, or over the frame in which the game is.
  // Or the next page has it at this place.
  for (const [way, how, { next, beside, game } = {}] of [
    ["a mouse"], ["a mouse that takes its time", { every: 600 }], ["a mouse that goes aside", aside],
    ["two places in turn", { every: 400 }, { beside: 300 }], ["a finger", { finger: true, every: 600 }],
    ["a game in a frame", {}, { game: true }], ["a game in a frame, and a mouse that goes aside", aside, { game: true }],
    ["the next page", { finger: true, every: 600 }, { next: true }], ["the next page, and a mouse that goes aside", aside, { next: true }],
  ]) {
    const tab = await open("series-demo.ro/corner");
    const at = await middle(tab.locator(".panel .row"));
    await tab.evaluate(calm);
    await tab.evaluate(() => place(500));
    if (game) await pad(tab, at);
    await rest(tab, at);
    await pressing(tab, beside ? [at, { x: at.x, y: at.y + beside }] : [at], () => tab.evaluate((next) => (next ? void (location.href = "/next") : place(10)), next), how);
    assert.deepEqual([await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, [""], false], way);
    await rest(tab, at);
    await tap(tab, 1500);
    await filled(tab, `${way}, after a look`);
    await tab.close();
  }
});

// When this page or frame began. Whatever Playwright asks a page counts as a press there, so the worker asks.
const began = (tab, part) => until(() => worker.evaluate(async ([url, part]) => {
  const [{ id }] = await chrome.tabs.query({ url });
  const all = await chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, args: [part], func: (part) => location.href.includes(part) && performance.timeOrigin });
  return all.map(({ result }) => result).find(Boolean);
}, [`${tab.url().replace(/#.*/, "")}*`, part]), `${part} began`);

await test("what a page could not hear counts as a press for a whole second", async () => {
  await save("unheard-demo.ro", "Real-Pass-1");
  const before = await open("unheard-demo.ro/next");
  const at = await placed(before, "/next");
  await before.close();
  const [away, frame, box] = [{ x: 700, y: 620 }, { x: 700, y: 450 }, { x: 560, y: 450 }];
  const [side, edge, start] = [380, 412, 300].map((x) => ({ x, y: at.y })); // in the list, in the frame beside it, and before both
  const next = { x: at.x + 24, y: at.y }; // not at the same place any more
  const nearby = { x: at.x + 60, y: at.y + 30 }; // whoever comes from farther away was not there
  const below = { x: at.x, y: at.y + 300 };
  // Where the mouse is when the page opens. Then where somebody presses, when, from where the mouse
  // goes there and how far around. Or the mouse is only there all at once, or presses there too.
  for (const [way, path, from, ...presses] of [
    ["a mouse that rests there since the page before", "later#600", at, [at, 1350]],
    ["a hand that rests there since the page before", "later#600", at, ["way", [{ ...at, at: 750 }]], [at, 1350, at, 5]],
    ["a mouse in the first second", "next", nearby, [at, 950, nearby]],
    ["a mouse in the first second of a frame", "holder#https://unheard-demo.ro/next", nearby, [at, 950, nearby]],
    ["a finger that nobody has seen", "later#600", away, [at, 1400]],
    ["a finger that nobody has seen for long", "later#2000", away, [away, 400], [at, 2750]],
    ["a mouse that was in a frame", "beside", frame, [frame, 1000], [frame, 1400], [frame, 1800], [at, 2200, frame]],
    ["a mouse in a frame right beside the list", "beside", start, [edge, 1000, start], [edge, 1400], [edge, 1800], [side, 2200, edge]],
    ["a mouse in a frame in a closed box", "box", at, [box, 1000, at], [box, 1400], [box, 1800], [at, 2200, box]],
    ["one press in a frame, on the way", "beside", away, [frame, 1500, away], [at, 1730, frame]],
    ["a mouse that nobody saw at first", "later#600", at, [at, 1100], [next, 1450, at], [next, 2050, next]],
    ["a mouse that presses as it comes out of a frame", "beside#2000", away, [frame, 1000, away], [frame, 1400], [frame, 1800], ["jump", at, 2300], [at, 2900, at, 45]],
    ["a mouse that rests where it came out of a frame", "beside", away, [away, 2000, start], [frame, 2250, away], ["way", [{ ...at, at: 2350 }]], [at, 2900, at, 5]],
    ["a mouse that came out of a frame near the list", "beside#1900", away, [frame, 1000, away], [frame, 1400], [frame, 1800], ["way", [{ ...at, x: at.x + 40, at: 2050 }]], [at, 2700, { ...at, x: at.x + 40 }]],
    ["a mouse that goes on pressing where the list has come", "later#1800", away, [below, 1700, away], [at, 2100, below], [at, 2700, at, 5]],
  ]) {
    const tab = await open("evil-demo.ro/pad");
    await rest(tab, from);
    await tab.goto(`https://unheard-demo.ro/${path}`, { waitUntil: "commit" });
    const part = path.startsWith("holder") ? "?list" : path;
    const does = await hand(tab, await began(tab, part));
    const how = way.startsWith("a finger") ? "finger" : "mouse";
    for (const [to, ...more] of presses) await (typeof to === "string" ? does[to](...more) : does[how](to, ...more));
    await tab.waitForTimeout(600);
    const inside = tab.frames().find((one) => one.url().includes(part));
    assert.deepEqual([await inside.locator(".panel .row").count(), await passwords(inside), asked()], [1, [""], false], way);
    await rest(tab, at);
    await tap(tab, 1500);
    await filled(inside, `${way}, after a look`);
    await tab.close();
  }
  // Beside a list that was in sight all the time, so half a second is enough.
  const tab = await open("unheard-demo.ro/beside");
  await rest(tab, frame);
  await tab.waitForTimeout(1200);
  await tab.mouse.move(at.x, at.y, { steps: 20 });
  await tap(tab, 600);
  await filled(tab, "half a second after a way out of a frame");
  // The mouse of a program jumps, too. That one gets a question, also in a frame, and if it moves on like a hand before it lets go.
  // And at its first press, also where it was somewhere else in the page around a moment before.
  const holder = "holder#https://unheard-demo.ro/next";
  for (const [path, on, first] of [["next", 0], ["next", 24], [holder, 0], [holder, 0, { x: away.x - 100, y: away.y }]]) {
    const other = await open(`unheard-demo.ro/${path}`);
    const send = await sender(other);
    await send("mouseMoved", away);
    await other.waitForTimeout(1500);
    if (first) await send("mouseMoved", first).then(() => other.waitForTimeout(200));
    for (const type of ["mouseMoved", "mousePressed"]) await send(type, at);
    for (let i = 4; i <= on; i += 4) await send("mouseMoved", { x: at.x + i, y: at.y });
    await send("mouseReleased", { x: at.x + on, y: at.y });
    await (await until(question, "CTRL asks about a mouse that jumps")).close();
    assert.deepEqual(await passwords(other.frames().find((one) => one.url().includes("?list")) ?? other), [""], `${path}, ${on} px further`);
    await other.close();
  }
});

await test("whoever goes from the field to the list does not go on pressing", async () => {
  await save("quick-demo.ro", "Real-Pass-1");
  for (const [who, address, part, first = "#pw"] of [
    ["a finger", "quick-demo.ro/login", "/login"], ["a mouse", "quick-demo.ro/login", "/login"],
    ["a mouse in a frame", "evil-demo.ro/holder#https://quick-demo.ro/login", "?list"],
    ["a mouse in a slow frame", "evil-demo.ro/holder#https://quick-demo.ro/login", "?list"], // the focus comes there long after the press
    ["a mouse on a name that makes room", "quick-demo.ro/floating", "/floating", "#name"],
    ["a mouse that comes from the page around", "evil-demo.ro/holder#https://quick-demo.ro/next", "?list", SPOT],
  ]) {
    const tab = await open(address);
    const inside = await until(() => tab.frames().find((one) => one.url().includes(part)), "the page");
    const edge = inside === tab.mainFrame() ? 0 : 10;
    const at = async (what) => { const { x, y } = await placed(tab, part, what); return { x: x + edge, y: y + edge }; };
    const [finger, around] = [who === "a finger", first === SPOT];
    const field = around ? SPOT : await at(first);
    if (around) await tab.evaluate(calm).then(() => tab.waitForTimeout(1000)); // the list stays open
    const slow = who.includes("slow");
    if (slow) await inside.evaluate(() => addEventListener("pointerdown", () => { for (const end = performance.now() + 300; performance.now() < end; ); }, { once: true }));
    const does = await hand(tab);
    await (finger ? does.finger(field, 0) : does.mouse(field, 0, { x: field.x + 200, y: field.y + 100 }, 0));
    const row = await at();
    const after = around ? 750 : slow ? 1200 : 950;
    await (finger ? does.finger(row, after) : does.mouse(row, after, field, 0));
    await filled(inside, `${who} that goes to the list`);
    await tab.close();
  }
});

await test("a finger that opens the login can go on to the list", async () => {
  await save("opens-demo.ro", "Real-Pass-1");
  for (const ms of [0, 300]) {
    const tab = await open(`opens-demo.ro/opens#${ms}`);
    await tab.waitForTimeout(1500);
    const does = await hand(tab);
    await does.finger(await middle(tab.locator("#go")), 0);
    await does.finger(await middle(tab.locator(".panel .row")), 950 + ms);
    await filled(tab, `it comes ${ms} ms later`);
    assert.equal(asked(), false);
    await tab.close();
  }
});

await test("whoever has just pressed something of which no page hears is still a hand", async () => {
  await save("sound-demo.ro", "Real-Pass-1");
  const tab = await open("sound-demo.ro/sound");
  await click(tab.locator("audio"));
  await tab.evaluate(() => pw.focus());
  await rest(tab, await middle(tab.locator(".panel .row")));
  await tap(tab, SIGHT); // nobody can say when that other press was
  assert.deepEqual([await passwords(tab), asked()], [[""], false], "the first time");
  await tap(tab, SIGHT);
  await filled(tab, "after the controls of a sound");
  assert.equal(asked(), false);
  await tab.close();
});

await test("a mouse that comes over a network is still a hand", async () => {
  await save("network-demo.ro", "Real-Pass-1");
  const before = await open("network-demo.ro/next");
  const at = await placed(before, "/next");
  await before.close();
  const from = (...places) => places.map(([x, y, when]) => ({ x: at.x + x, y: at.y + y, at: when }));
  for (const [way, path, press, places] of [
    // Its places are far apart, but nothing is missing in between.
    ["in large steps", "next", 1920, from([620, 150, 1500], [470, 110, 1560], [320, 75, 1620], [170, 40, 1680], [60, 12, 1740], [36, 7, 1770], [18, 3, 1800], [6, 1, 1830], [0, 0, 1860])],
    // Something was missing, but after that it came a long way, to a list that is there since about a second.
    ["that stood still on the way", "later#1500", 2450, from([640, 150, 1480], [620, 146, 1510], [580, 138, 1540], [560, 134, 1560], [440, 108, 1880], [380, 94, 1913], [310, 78, 1946], [240, 60, 1979], [170, 42, 2012], [100, 26, 2045], [50, 12, 2078], [20, 4, 2111], [6, 1, 2144], [0, 0, 2177])],
  ]) {
    const tab = await open("evil-demo.ro/pad");
    await tab.goto(`https://network-demo.ro/${path}`, { waitUntil: "commit" });
    const does = await hand(tab, await began(tab, path));
    await does.way(places);
    await does.mouse(at, press);
    await filled(tab, `a mouse ${way}`);
    await tab.close();
  }
});

await test("whoever was too quick only has to press once more", async () => {
  await save("again-demo.ro", "Real-Pass-1");
  // The list has just come at the first press, so that one does nothing, and the row is dark until a
  // press counts. One whose mouse jumps gets a question in the end.
  const framed = "evil-demo.ro/holder#https://again-demo.ro/login";
  for (const [who, address, part] of [
    ["a finger", "again-demo.ro/login", "/login"], ["a mouse", "again-demo.ro/login", "/login"], ["a mouse that jumps", "again-demo.ro/login", "/login"],
    ["a mouse, in a frame", framed, "?list"], ["a mouse that jumps, in a frame", framed, "?list"],
  ]) {
    const tab = await open(address);
    const inside = await until(() => tab.frames().find((one) => one.url().includes(part)), "the page");
    const edge = inside === tab.mainFrame() ? 0 : 10;
    const at = async (what) => { const { x, y } = await placed(tab, part, what); return { x: x + edge, y: y + edge }; };
    await tab.waitForTimeout(1000); // the first second of a page is one without a pause
    const [finger, jumps, field, start] = [who === "a finger", who.includes("jumps"), await at("#pw"), Date.now() + 200];
    const does = await hand(tab, start);
    const go = (to, when, from) => (finger ? does.finger(to, when) : jumps ? does.jump(to, when) : does.mouse(to, when, from, 0));
    await go(field, 0, { x: field.x + 200, y: field.y + 100 });
    const row = await at();
    const dark = await dims(inside);
    const slow = Date.now() - start > 200; // the computer is busy, and the list may have come only after that press
    await go(row, 350, field);
    await until(dark, `the row gets dark for ${who}`);
    await tab.waitForTimeout(150);
    assert.deepEqual([await passwords(inside), asked()], [[""], false], `${who}, too early`);
    await go(row, slow ? 1800 : 1200, row);
    if (jumps) await (await until(question, `CTRL asks ${who}`)).close();
    else await filled(inside, `${who} that presses once more`);
    await tab.close();
  }
  // It gets light again as soon as a press counts.
  const tab = await open("again-demo.ro/corner");
  const at = await middle(tab.locator(".panel .row"));
  await rest(tab, at);
  await tab.reload();
  const dark = await dims(tab);
  await tab.mouse.down();
  await tab.mouse.up();
  await until(dark, "dark after a press that did not count");
  await until(() => tab.locator(".panel .row").evaluate((el) => Number(getComputedStyle(el).opacity) === 1), "light again");
  await tap(tab, 60);
  await until(async () => asked() || String(await passwords(tab)) === "Real-Pass-1", "and then a press counts");
});

await test("a login field that looks like something to press takes nobody to the list", async () => {
  await save("target-demo.ro", "Real-Pass-1");
  // Whoever presses the field and then the list begins anew. So the page has the field pressed again
  // and again, and then the list where the field was, or both in turn.
  const before = await open("target-demo.ro/target");
  await before.evaluate(() => pw.focus());
  const below = await placed(before, "/target");
  await before.close();
  const row = { x: SPOT.x, y: below.y };
  for (const [way, places, how] of [
    ["a mouse, and the list comes there", [SPOT], { every: 600 }], ["a mouse that goes aside", [SPOT], aside], ["a finger", [SPOT], { finger: true, every: 600 }],
    ["both in turn, a mouse", [SPOT, row], { every: 400 }], ["both in turn, a finger", [SPOT, row], { finger: true, every: 400 }],
  ]) {
    const tab = await open("target-demo.ro/target");
    await rest(tab, SPOT);
    await pressing(tab, places, async () => {
      await tab.evaluate(() => pw.focus());
      await placed(tab, "/target");
      if (places.length === 1) await tab.evaluate((up) => { pw.style.top = `${400 - up}px`; dispatchEvent(new Event("resize")); }, below.y - SPOT.y);
    }, how);
    assert.deepEqual([await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, [""], false], way);
    await rest(tab, places.at(-1));
    await tap(tab, 1500);
    await filled(tab, `${way}, after a look`);
    await tab.close();
  }
});

// A busy computer can be late with the list, and then the last press came too soon after it for a question.
const asks = async (tab, what) => {
  if (!(await until(question, what, 2500).catch(() => null))) await tap(tab, 1500);
  await (await until(question, what)).close();
};
await test("a page cannot keep a press from CTRL", async () => {
  await save("keeper-demo.ro", "Real-Pass-1");
  // All of them, or not the first or the last one. The browser counts them. Where CTRL did not hear
  // of one, or the page around did not, it asks in its own window.
  for (const [way, { first, last } = {}] of [["until the last one", { last: true }], ["all of them"], ["after the first one", { first: true }]]) {
    const tab = await open("keeper-demo.ro/keeper#/corner?list");
    const at = await placed(tab, "?list");
    const inside = tab.frames()[1];
    await inside.evaluate(calm);
    await inside.evaluate((first) => {
      place(500);
      if (!first) return;
      parent.keeps = false;
      addEventListener("pointerup", () => (parent.keeps = true), { once: true });
    }, first);
    await rest(tab, at);
    await pressing(tab, [at], () => inside.evaluate((last) => { place(10); if (last) setTimeout(() => (parent.keeps = false), 800); }, last), { every: 600 });
    if (!last) await asks(tab, `CTRL asks, ${way}`);
    assert.deepEqual([await passwords(inside), asked()], [[""], false], `a page that keeps presses to itself, ${way}`);
    if (last) {
      assert.equal(await inside.locator(".panel .row").count(), 1);
      await rest(tab, at);
      await tap(tab, 1500);
      await filled(inside, "it stopped, and after a look");
    }
    await tab.close();
  }
  {
    const { tab, inside, put } = await framed("evil-demo.ro/keeper#/holder", "keeper-demo.ro");
    await pressing(tab, [SPOT], put, aside);
    await asks(tab, "CTRL asks where the page around cannot tell");
    assert.deepEqual(await passwords(inside), [""], "a page around that keeps presses to itself");
    await tab.close();
  }
});

await test("the page around a frame says when somebody goes on pressing", async () => {
  await save("game-frame-demo.ro", "Real-Pass-1");
  // In one place, in some in turn, or in another frame. The frame comes under the hand, or to a place
  // to which it goes again after a while.
  const [above, right] = [(by) => ({ x: SPOT.x, y: SPOT.y - by }), (y) => ({ x: 1010, y })];
  for (const [way, how, { places = [SPOT], game, around = "holder", list, later } = {}] of [
    ["around a frame"], ["around a frame, and a mouse that goes aside", aside], ["around two frames", aside, { around: "twice" }],
    ["in turn around a frame and in there", { every: 600 }, { places: [SPOT, above(390)] }],
    ["in two places, and then in the same ones in a frame", { every: 400 }, { places: [above(120), SPOT], list: "next" }],
    ["in four places, one of them in a frame by then", { every: 400 }, { places: [right(60), right(250), SPOT, right(450)], later: 400 }],
    ["from one frame to another", aside, { game: true }],
  ]) {
    const { tab, inside, put } = await framed(`evil-demo.ro/${around}`, "game-frame-demo.ro", list);
    await tab.evaluate(calm);
    if (game) await pad(tab, SPOT);
    await pressing(tab, places, () => (later ? void tab.waitForTimeout(later).then(put) : put()), how);
    assert.deepEqual([await inside.locator(".panel .row").count(), await passwords(inside), asked()], [1, [""], false], way);
    await rest(tab, SPOT);
    await tap(tab, 1500);
    await filled(inside, `${way}, after a look`);
    await tab.close();
  }
  // Slower than once in a second, but at the same place, and the frame came there only before the last one.
  const { tab, inside, put } = await framed("evil-demo.ro/holder", "game-frame-demo.ro");
  await tab.evaluate(calm);
  const does = await hand(tab);
  await does.mouse(SPOT, 0, { x: SPOT.x - 100, y: SPOT.y });
  await tab.waitForTimeout(550);
  await put();
  await does.mouse(SPOT, 1300, SPOT, 45);
  await tab.waitForTimeout(600);
  assert.deepEqual([await inside.locator(".panel .row").count(), await passwords(inside), asked()], [1, [""], false], "once more at the same place");
  await tab.close();
});

await test("a press right after something above the page has gone gives nothing", async () => {
  await save("above-demo.ro", "Real-Pass-1");
  const visit = async () => {
    const tab = await open("above-demo.ro/corner");
    return { tab, at: await middle(tab.locator(".panel .row")) };
  };
  // Another window: the mouse was in there, and turns up in the middle of the page.
  let { tab, at } = await visit();
  await tab.mouse.move(-20, -20);
  await rest(tab, SPOT);
  await tab.mouse.move(-20, -20);
  await tab.waitForTimeout(900);
  for (let i = 6; i >= 0; i--) await tab.mouse.move(at.x + 9 * i, at.y + 6 * i);
  await tap(tab, 60);
  assert.deepEqual(await passwords(tab), [""], "the mouse was in another window");
  // It turns up where it was before. Nobody knows what somebody pressed there meanwhile.
  await tab.mouse.move(-20, -20);
  await tab.waitForTimeout(900);
  for (let i = 2; i >= 0; i--) await tab.mouse.move(at.x + 2 * i, at.y + i);
  await tap(tab, 650);
  assert.deepEqual(await passwords(tab), [""], "in another window at the same place");
  // Whoever comes through the edge, as from the tabs of the browser, was in this one all the time.
  await tab.mouse.move(at.x, -20);
  await tab.waitForTimeout(900);
  for (let i = 0; i <= 16; i++) await tab.mouse.move(at.x, 4 + ((at.y - 4) * i) / 16);
  await tap(tab, 60);
  await filled(tab, "through the edge");
  await tab.close();
  // At the edge itself nobody can tell which of the two it was. So CTRL asks whoever only trembles there.
  for (const [after, want] of [[60, ""], [700, "Real-Pass-1"]]) {
    ({ tab, at } = await visit());
    await tab.evaluate(() => place(-120)); // the list hangs on the second field
    await tab.waitForTimeout(300);
    await rest(tab, { x: 30, y: at.y });
    await tab.mouse.move(-20, -20);
    await tab.waitForTimeout(900);
    for (let i = 0; i < 5; i++) await tab.mouse.move(30 + (i % 2), at.y + i);
    await tap(tab, after);
    if (!want) await (await until(question, "CTRL asks")).close();
    assert.deepEqual([await passwords(tab), asked()], [[want], false], `at the edge, after ${after} ms`);
    await tab.close();
  }

  // Another tab or window was in front, and nobody knows what somebody pressed there. The list was
  // in its place all the time.
  for (const [name, target] of [["visibilitychange", "document"], ["focus", "window"]]) {
    ({ tab, at } = await visit());
    await rest(tab, SPOT);
    await tab.waitForTimeout(900);
    await tab.evaluate(([name, target]) => void globalThis[target].dispatchEvent(new Event(name)), [name, target]);
    await (await hand(tab)).mouse(at, 100, SPOT);
    await tab.waitForTimeout(600);
    assert.deepEqual(await passwords(tab), [""], `${name}, at once`);
    await rest(tab, at);
    await tap(tab, 1500);
    await filled(tab, `${name}, after a look`);
    await tab.close();
  }

  // Somebody had pressed something in here right before that. The focus does not come from that press,
  // or it had come already, into a frame that did not have it.
  for (const [address, part] of [["above-demo.ro/corner", "/corner"], ["evil-demo.ro/holder#https://above-demo.ro/corner", "?list"]]) {
    const tab = await open(address);
    const inside = await until(() => tab.frames().find((one) => one.url().includes(part)), "the page");
    const at = await placed(tab, part);
    if (inside !== tab.mainFrame()) [at.x, at.y] = [at.x + 10, at.y + 10];
    const beside = { x: at.x, y: at.y + 60 }; // so near that nobody can tell if somebody came from there
    const focus = (comes) => worker.evaluate(async ([url, ...args]) => {
      const [{ id }] = await chrome.tabs.query({ url });
      await chrome.scripting.executeScript({ target: { tabId: id, allFrames: true }, args, func: (part, comes) => {
        if (!location.href.includes(part)) return;
        if (comes) window.dispatchEvent(new Event("focus"));
        else document.hasFocus = () => false;
      } });
    }, [`${tab.url().replace(/#.*/, "")}*`, part, comes]);
    await rest(tab, beside);
    if (inside !== tab.mainFrame()) await focus(false);
    await tab.waitForTimeout(1200);
    const start = Date.now() + 200;
    const does = await hand(tab, start);
    await does.mouse(beside, 0, { x: beside.x + 40, y: beside.y });
    if (inside !== tab.mainFrame()) await focus(true);
    await inside.evaluate(() => pw.focus());
    await tab.waitForTimeout(Math.max(0, start + 300 - Date.now()));
    await focus(true);
    await does.mouse(at, 1050, beside);
    await tab.waitForTimeout(500);
    assert.deepEqual([await inside.locator(".panel .row").count(), await passwords(inside), asked()], [1, [""], false], `another window after a press, ${address}`);
    await tab.close();
  }

  // It had the focus. The page around a frame has to tell, too.
  for (const around of [undefined, "evil-demo.ro/holder"]) {
    const { tab, inside = tab, bring } = around ? await framed(around, "above-demo.ro") : await visit();
    if (bring) await bring();
    else await rest(tab, await middle(tab.locator(".panel .row")));
    await tab.waitForTimeout(1200);
    await focused(tab, false);
    await tab.waitForTimeout(400);
    await focused(tab, true);
    await tap(tab, 100);
    assert.deepEqual([await passwords(inside), asked()], [[""], false], `another window had the focus, ${around}`);
    await tap(tab, 1500);
    await filled(inside, `after a look, ${around}`);
    await tab.close();
  }

  // A game that held the mouse.
  ({ tab, at } = await visit());
  await tab.evaluate(([x, y]) => {
    place(500);
    const play = document.body.appendChild(document.createElement("button"));
    play.style.cssText = `position:absolute;left:${x - 50}px;top:${y - 20}px;width:100px;height:40px`;
    play.onclick = () => play.requestPointerLock();
  }, [at.x, at.y]);
  await rest(tab, at);
  await tap(tab, 0);
  await tab.evaluate(() => { place(10); pw.focus(); });
  await tab.waitForTimeout(1500);
  assert.ok(await tab.evaluate(() => { const held = Boolean(document.pointerLockElement); document.exitPointerLock(); return held; }), "the game holds the mouse");
  await tap(tab, 60);
  assert.deepEqual(await passwords(tab), [""], "a game held the mouse");
  await tap(tab, 1500);
  await filled(tab, "after a look, without the game");

  // The window itself goes away under the mouse, and only the screen can tell.
  const opened = context.waitForEvent("page");
  await tab.evaluate(() => void window.open("/corner", "", "popup,width=400,height=400,left=20,top=20"));
  const small = await opened;
  at = await middle(small.locator(".panel .row"));
  await rest(small, { x: at.x + 120, y: at.y });
  await small.waitForTimeout(1200);
  const left = () => small.evaluate(() => screenX);
  const before = await left();
  for (let i = 1; i <= 12; i++) {
    await small.evaluate(() => moveBy(10, 0));
    await small.mouse.move(at.x + 120 - 10 * i, at.y);
  }
  await until(async () => (await left()) === before + 120, "it went");
  await tap(small, 60);
  assert.deepEqual(await passwords(small), [""], "a window that goes away");
  await tap(small, 1500);
  await filled(small, "after a look, where it stays");
});

await test("a page cannot take the list into a frame of its own", async () => {
  await save("taken-demo.ro", "Real-Pass-1");
  const tab = await open("taken-demo.ro/corner");
  await press(tab, "Shift"); // a hand is at work here
  await tab.evaluate(() => {
    const list = document.documentElement.lastElementChild;
    const frame = document.body.appendChild(document.createElement("iframe"));
    frame.style.cssText = "position:absolute;left:300px;top:100px;width:500px;height:400px";
    frame.contentDocument.documentElement.append(list);
    list.showPopover();
  });
  const row = tab.locator(".panel .row");
  await until(async () => (await row.count()) === 1 && !(await tab.frames()[1].locator(".row").count()), "it comes back", 1500);
  assert.deepEqual([await passwords(tab), asked()], [[""], false]);
  await rest(tab, await middle(row));
  await tap(tab, SIGHT);
  await filled(tab, "in its own page again");
  await tab.close();
});

const choose = async (tab) => {
  await press(tab, "ArrowDown");
  await press(tab, "Enter");
  await tab.waitForTimeout(500);
};
// Somebody gets their login in there by mouse, and then by keys.
for (const half of [0, 1])
  await test(`a login in a box that is in front of the page gets its list, and the box stays, ${half + 1} of 2`, async () => {
    await save("box-demo.ro", "Real-Pass-1");
    for (const [i, way] of Object.keys(BOXES).entries()) {
      if (i % 2 !== half) continue;
      const tab = await open(`box-demo.ro/box/${i}`);
      const field = tab.locator("#pw");
      await click(tab.locator("#go"));
      for (const how of ["the mouse", "the keys"]) {
        await click(field);
        const at = await until(async () => {
          const [list, { x, y }] = [await placed(tab, "/box/"), await field.boundingBox()];
          return list.x > x && list.x < x + 300 && list.y > y && list; // before that it was at the first field
        }, `the list at the field, ${way}`);
        if (how === "the mouse") await rest(tab, at).then(() => tap(tab, SIGHT));
        else await tab.waitForTimeout(SIGHT).then(() => choose(tab));
        await until(async () => (await field.inputValue()) === "Real-Pass-1", `${way}, by ${how}`);
        assert.deepEqual([await tab.evaluate(() => isOpen()), asked()], [true, false], `${way}, by ${how}`);
        await field.evaluate((el) => void (el.value = ""));
        await tab.waitForTimeout(900); // CTRL is quiet for a moment once it has filled something in
      }
      await tab.close();
    }
  });

await test("the list comes back where a page takes it out of its dialog", async () => {
  await save("tidy-demo.ro", "Real-Pass-1");
  for (const [i, way] of Object.keys(TIDY).entries())
    // In front of a page that leaves nothing else to press, and takes the list away each time, only the keys are left.
    for (const how of ["the mouse", "the keys", ...(i ? [] : ["the keys, although it goes at once", "the keys, although it goes time and again", ...["opens", "closes"].map((when) => `the mouse, although the page would take it out when it ${when}`), "the mouse, where the page listens first and it goes when it closes", "nothing, where the page listens first and it goes when it opens", "nothing, where it goes from everywhere"])]) {
      const hash = { "at once": "#once", again: "#often", opens: "#opens", closes: "#closes", everywhere: "#all" };
      const tab = await open(`tidy-demo.ro/tidy/${how.includes("first") ? "first" : i}${Object.entries(hash).find(([word]) => how.endsWith(word))?.[1] ?? ""}`);
      await click(tab.locator("#go"));
      await click(tab.locator("#pw"));
      await tab.waitForTimeout(1500);
      const [takes, list] = [await tab.evaluate(() => takes), tab.locator(".panel .row")];
      await tab.waitForTimeout(300);
      assert.deepEqual([takes > 0, await tab.evaluate(() => takes)], [i < 3 && !how.includes("would"), takes], `${way}, by ${how}: the page takes it out only where it has to be in there, and that comes to an end`);
      if (how.includes("at once")) assert.ok(takes < 6, `it is left alone after ${takes} times`);
      if (how.startsWith("nothing")) assert.equal(await list.count(), 0);
      else {
        if (how.startsWith("the mouse")) await rest(tab, await middle(list)).then(() => tap(tab, SIGHT));
        else await choose(tab);
        if (how.includes("first")) await asks(tab, `${way}, by ${how}`);
        else await filled(tab, `${way}, by ${how}`);
      }
      assert.deepEqual([await tab.evaluate(() => isOpen()), asked()], [true, false], `${way}, by ${how}`);
      await tab.close();
    }
  // One that puts in another form after what somebody wrote does not do so because of the list.
  {
    const tab = await open("tidy-demo.ro/swaps");
    await click(tab.locator("#go"));
    for (let swaps = 1; swaps < 5; swaps++) {
      await tab.keyboard.type(`ana${swaps}`, { delay: 60 });
      await press(tab, "Tab");
      await until(() => tab.evaluate((swaps) => window.swaps === swaps, swaps), "another form");
      await tab.locator(".panel .row").waitFor();
      await tab.waitForTimeout(300);
      if (swaps < 4) await press(tab, "Shift+Tab");
    }
    await rest(tab, await middle(tab.locator(".panel .row")));
    await tap(tab, SIGHT);
    await filled(tab, "a dialog that puts in another form after every word");
    await tab.close();
  }
  // One that takes it out once after every press is not one that lets nothing in.
  const tab = await open("tidy-demo.ro/tidy/0#press");
  await click(tab.locator("#go"));
  for (const field of ["#pw", "[name=email]", "#pw", "[name=email]", "#pw"]) {
    await click(tab.locator(field));
    await tab.waitForTimeout(700);
  }
  assert.ok((await tab.evaluate(() => takes)) > 4, "the page takes it out each time");
  await rest(tab, await middle(tab.locator(".panel .row")));
  await tap(tab, SIGHT);
  await filled(tab, "a dialog that takes the list out once after every press");
  await tab.close();
});

await test("a page that draws its form anew when something comes in comes to rest", async () => {
  await save("wakes-demo.ro", "Real-Pass-1");
  // On a busy computer it takes a while until CTRL knows what belongs to the new field.
  const slow = (url) => worker.evaluate(async (url) => {
    const [{ id }] = await chrome.tabs.query({ url });
    await chrome.scripting.executeScript({ target: { tabId: id }, func: () => {
      const real = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = async (...args) => {
        const reply = await real.apply(chrome.runtime, args);
        await new Promise((done) => setTimeout(done, 200));
        return reply;
      };
    } });
  }, url);
  for (const busy of [false, true]) {
    for (const ms of [-1, 0, 300]) {
      const what = `${busy ? "a busy computer, " : ""}the page draws its form anew ${ms < 0 ? "at once" : `after ${ms} ms`}`;
      const tab = await open(`wakes-demo.ro/wakes#${ms}`);
      if (busy) await slow(tab.url().split("#")[0]);
      await click(tab.locator("#pw"));
      await tab.locator(".panel .row").waitFor();
      await tab.waitForTimeout(1300);
      assert.deepEqual([await tab.evaluate(() => draws), await tab.locator(".panel .row").count()], [1, 1], what);
      await rest(tab, await middle(tab.locator(".panel .row")));
      await tap(tab, SIGHT);
      await filled(tab, what);
      assert.equal(await tab.evaluate(() => draws), 1, what);
      await tab.close();
    }
  }
});

await test("a page that draws its dialog anew because of the list comes to rest", async () => {
  const id = await save("draws-demo.ro", "Real-Pass-1");
  // With the field goes the list, at once. The next one can come a little later, and its list is in there again.
  {
    const tab = await open("draws-demo.ro/box/0");
    await click(tab.locator("#go"));
    await tab.locator(".panel .row").waitFor();
    assert.equal(await tab.evaluate(async () => {
      const form = f.outerHTML;
      d.innerHTML = "<p>One moment</p>";
      setTimeout(() => ((d.innerHTML = form), pw.focus()), 250);
      await undefined;
      return document.querySelectorAll("[popover]").length;
    }), 0);
    const list = tab.locator(".panel .row");
    await list.waitFor();
    await rest(tab, await middle(list));
    await tap(tab, SIGHT);
    await filled(tab, "the next form in that dialog");
    await tab.close();
  }
  // The page and CTRL could go on for ever, one after the other. What somebody has written there would be gone each time.
  const rests = async (tab) => {
    await until(() => tab.evaluate(() => draws > 2 && document.documentElement.lastElementChild.popover), "the page and CTRL come to an end", 14_000);
    await tab.waitForTimeout(700);
    const draws = await tab.evaluate(() => draws);
    assert.ok(draws < 9, `the page has drawn its dialog ${draws} times`);
    return draws;
  };
  for (const [busy, late, what] of [[0, 0, "all in it"], [600, 0, "all in it"], [0, 1500, "all in it"], ...REDRAWS.map((what) => [0, 400, what])]) {
    const tab = await open(`draws-demo.ro/redraws#${busy}-${late}-${encodeURI(what)}`);
    await click(tab.locator("#go"));
    const draws = await rests(tab);
    await write(tab.locator("[name=email]"), "ana");
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    await tab.waitForTimeout(SIGHT + late);
    await choose(tab);
    await filled(tab, `a page that draws ${what} anew after ${busy + late} ms`);
    assert.deepEqual([await tab.evaluate(() => draws), asked()], [draws, false], "it is left alone from then on");
    await tab.close();
  }
  // The same for a notice, beside what somebody is writing.
  for (const [i, what] of REDRAWS.entries()) {
    const tab = await open("draws-demo.ro/greets");
    await scripted(tab, "martin", `Changed-Pass-${i}`, "value");
    await tab.evaluate(redraws, ['<input id="code">', 0, 400, what]);
    await tab.evaluate(() => draw());
    await toast(tab, "Update the login for draws-demo.ro?");
    const draws = await rests(tab);
    await tab.keyboard.type("123456", { delay: 150 });
    assert.deepEqual(await tab.evaluate(() => [code.value, draws]), ["123456", draws], what);
    await tab.evaluate(() => document.querySelector("dialog[open]").close());
    await answer(tab, "Update");
    await until(async () => (await engine("item", id)).secret === `Changed-Pass-${i}`, "the notice, once the dialog is closed");
    await tab.close();
  }
});

await test("the list goes with a dialog that slides in", async () => {
  await save("slides-demo.ro", "Real-Pass-1");
  const ways = Object.keys(SLIDES);
  for (const [i, way] of [...ways, ...ways].entries()) {
    const tab = await open(`slides-demo.ro/slides/${i % ways.length}`);
    await click(tab.locator("#go"));
    await tab.locator(".panel .row").waitFor();
    if (i >= ways.length) {
      // Then it comes in front of the list, and under a mouse that rests.
      await tab.waitForTimeout(900);
      await rest(tab, await middle(tab.locator(".panel .row")));
      await tab.evaluate(() => { d.close(); go.onclick(); });
    }
    await tab.waitForTimeout(900);
    const [list, field] = await Promise.all([".panel", "[name=email]"].map((one) => tab.locator(one).boundingBox()));
    assert.ok(Math.abs(list.y - field.y - field.height - 6) < 2, `${way}: the list is at ${list.y}, its field at ${field.y}`);
    await rest(tab, await middle(tab.locator(".panel .row")));
    await tap(tab, SIGHT);
    await filled(tab, way);
    await tab.close();
  }
});

// What somebody is about to choose is not taken away from them, and the first press counts.
await test("the list stays under the mouse when its field goes up and down a little", async () => {
  await save("card-demo.ro", "Real-Pass-1");
  for (const [i, way] of Object.keys(CARDS).entries())
    for (const how of ["the mouse", "the keys", ...(i ? [] : ["the mouse, at the lower edge of the window"])]) {
      const tab = await open(`card-demo.ro/card/${i}`);
      const [field, row] = [tab.locator("#pw"), tab.locator(".panel .row")];
      // A hand begins slowly, and goes to where a thing is by then.
      const goes = async (el, wait) => {
        const { x, y } = await middle(el);
        await tab.mouse.move(x, y, { steps: 25 });
        await tab.waitForTimeout(wait);
        return tab.mouse.click(x, y, { delay: 40 });
      };
      const opens = async () => {
        await rest(tab, await middle(tab.locator("[name=email]")));
        await tab.waitForTimeout(500);
        await goes(field, 0);
        await row.waitFor();
        await tab.waitForTimeout(700);
      };
      await opens();
      if (how.includes("edge")) {
        // There the list has a place below its field only as long as the card is up.
        const { height } = await tab.locator(".panel").boundingBox();
        await rest(tab, SPOT);
        await tap(tab, 0);
        await tab.evaluate((height) => (card.style.top = `${innerHeight - height + 9 - pw.offsetTop - pw.offsetHeight}px`), height);
        await opens();
        assert.ok((await middle(row)).y > (await middle(field)).y, "the list is below its field");
      }
      if (how.startsWith("the mouse")) await goes(row, i ? 700 : 150); // on the way there it still went up and down
      else {
        await press(tab, "ArrowDown");
        await tab.waitForTimeout(700);
        await press(tab, "Enter");
      }
      await filled(tab, `a card that ${way}, by ${how}`);
      assert.equal(asked(), false);
      await tab.close();
    }
  // It keeps its size there, and goes along when the field goes far.
  const tab = await open("card-demo.ro/corner");
  const list = tab.locator(".panel");
  await rest(tab, await middle(list));
  const { width } = await list.boundingBox();
  await tab.evaluate(() => (document.documentElement.style.zoom = 1.05));
  await tab.waitForTimeout(300);
  assert.ok(Math.abs((await list.boundingBox()).width - width) < 1, "as large as ever");
  await tab.evaluate(() => place(60));
  await tab.waitForTimeout(300);
  const beside = async () => (await list.boundingBox()).x - (await tab.locator("#pw").boundingBox()).x;
  assert.ok(Math.abs(await beside()) < 2, "the field went far");
  await rest(tab, await middle(list));
  await tab.evaluate(() => place(80));
  await tab.waitForTimeout(300);
  assert.ok((await beside()) < -15, "the list stays under the mouse");
  await tab.mouse.move(SPOT.x, SPOT.y);
  await tab.waitForTimeout(300);
  assert.ok(Math.abs(await beside()) < 2, "the mouse is gone");
  // Somebody who scrolls is not about to choose.
  const below = async () => (await list.boundingBox()).y - (await tab.locator("#pw").boundingBox()).y;
  const was = await below();
  await rest(tab, await middle(list));
  await tab.mouse.wheel(0, 30);
  await until(() => tab.evaluate(() => scrollY > 20), "the page has moved");
  await tab.waitForTimeout(300);
  assert.ok(Math.abs((await below()) - was) < 2, "the page moves under the mouse");
  await tab.close();
});

await test("a list in a dialog has to be seen there before a press counts", async () => {
  await save("in-dialog-demo.ro", "Real-Pass-1");
  for (const [way, away, back] of [
    ["moved", () => place(500), () => place(10)],
    ["uncovered", () => stay(), () => over.hidePopover()],
    ["opened with its dialog", () => d.close(), () => show()],
    ["opened once more at once", () => {}, () => { d.close(); show(); }],
    ["taken out of the dialog", () => document.body.append(window.list = d.lastElementChild), () => { d.append(list); list.showPopover(); }],
  ]) {
    const tab = await open("in-dialog-demo.ro/corner-dialog");
    const at = await middle(tab.locator(".panel .row"));
    await tab.evaluate(away);
    await rest(tab, at);
    await tab.evaluate(back);
    await tap(tab, 60);
    assert.deepEqual(await passwords(tab), [""], `${way}, at once`);
    await tab.evaluate(away);
    await tab.waitForTimeout(200);
    await tab.evaluate(back);
    await tap(tab, 600);
    assert.deepEqual(await passwords(tab), [""], `${way}, under a mouse that rests`);
    await tap(tab, 1500);
    await filled(tab, `${way}, after a look`);
    await tab.close();
  }
  // Somebody presses there all the time, and then the dialog opens with the list.
  const tab = await open("in-dialog-demo.ro/corner-dialog");
  const at = await middle(tab.locator(".panel .row"));
  await tab.evaluate(calm);
  await tab.evaluate(() => d.close());
  await rest(tab, at);
  await pressing(tab, [at], () => tab.evaluate(() => show()));
  assert.deepEqual([await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, [""], false], "somebody who goes on pressing");
  await rest(tab, at);
  await tap(tab, 1500);
  await filled(tab, "after a look");
});

await test("a page cannot make a list or a notice as small as a dot", async () => {
  await save("dot-demo.ro", "Real-Pass-1");
  // The rest of the page stays as large as it was.
  const small = (tab, around, on) => tab.evaluate(([around, on]) => {
    eval(around).style.zoom = on ? 0.05 : 1;
    (around === "d" ? part : document.body).style.zoom = on ? 20 : 1;
  }, [around, on]);
  const wide = (what) => until(async () => (await what.boundingBox()).width > 200, "it is as large as ever", 1500);
  for (const [way, path, around] of [["a page", "corner", "document.documentElement"], ["a dialog", "corner-dialog", "d"]]) {
    const tab = await open(`dot-demo.ro/${path}`);
    const row = tab.locator(".panel .row");
    await wide(row);
    await small(tab, around, true);
    await wide(row);
    const at = await middle(row);
    if (around === "d") {
      // There its field goes elsewhere with that, and the list too. So it has to be seen in that place.
      await small(tab, around, false);
      await rest(tab, at);
      await tab.waitForTimeout(300);
      await small(tab, around, true);
      await tap(tab, 60);
      assert.deepEqual([await row.count(), await passwords(tab), asked()], [1, [""], false], `${way}, at once`);
    }
    await rest(tab, at);
    await tap(tab, 1500);
    await filled(tab, `${way}, after a look`);
    await tab.close();
  }
  // What is around it may not say how small it makes this: a field answers for it, or it has no place of its own.
  for (const [i, way] of ["a form with a field of that name", "a dialog without a place"].entries()) {
    const tab = await open(`dot-demo.ro/dot/${i}`);
    const row = tab.locator(".panel .row");
    await wide(row);
    await rest(tab, await middle(row));
    await tap(tab, SIGHT);
    await filled(tab, way);
    await tab.close();
  }
  // Or all is as it should be when CTRL looks, and small in each picture that the browser paints.
  for (const [way, path, around, inner] of [["a page", "corner", "document.documentElement", "document.body"], ["a dialog", "corner-dialog", "d", "part"]]) {
    const tab = await open(`dot-demo.ro/${path}`);
    const row = tab.locator(".panel .row");
    await wide(row);
    await tab.evaluate(([around, inner]) => {
      window.on = true;
      const set = (zoom) => { eval(around).style.zoom = zoom; eval(inner).style.zoom = 1 / zoom; };
      const last = eval(inner).appendChild(Object.assign(document.createElement("i"), { style: "position:fixed;left:0;top:0;height:1px" }));
      let width = 1;
      (function first() { set(1); last.style.width = `${(width = 3 - width)}px`; requestAnimationFrame(first); })();
      new ResizeObserver(() => { if (on) set(0.05); }).observe(last);
      pw.blur();
      pw.focus(); // so that CTRL looks after the page
    }, [around, inner]);
    await tab.waitForTimeout(700);
    const box = await row.boundingBox();
    assert.ok(box.width < 40, `${way}: what somebody sees is ${box.width} px wide`);
    await rest(tab, await middle(row));
    await tap(tab, 1500);
    assert.deepEqual([await row.count(), await passwords(tab), asked()], [1, [""], false], `${way}, in each picture`);
    await tab.evaluate(() => (on = false));
    await wide(row);
    await rest(tab, await middle(row));
    await tap(tab, 700);
    await filled(tab, `${way}, once it is as large as ever`);
    await tab.close();
  }
  // Or it is painted where it belongs, and small between two pictures, under something else that somebody presses.
  for (const [way, path, around, inner] of [["a page", "corner", "document.documentElement", "document.body"], ["a dialog", "corner-dialog", "d", "part"]]) {
    const tab = await open(`dot-demo.ro/${path}`);
    await wide(tab.locator(".panel .row"));
    await tab.evaluate(([around, inner]) => {
      const set = (zoom) => { eval(around).style.zoom = zoom; eval(inner).style.zoom = 1 / zoom; };
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        set(0.2);
        const { left, right, top, bottom } = [...document.querySelectorAll("div")].find((el) => el.shadowRoot?.querySelector(".row")).shadowRoot.querySelector(".row").getBoundingClientRect();
        window.there = { x: (left + right) / 2, y: (top + bottom) / 2 };
      };
      (function first() { set(1); requestAnimationFrame(first); setTimeout(() => port2.postMessage(0)); })();
      pw.blur();
      pw.focus();
    }, [around, inner]);
    await tab.waitForTimeout(700);
    await rest(tab, await tab.evaluate(() => there));
    for (let i = 0; i < 4; i++) await tap(tab, i ? 90 : 1500);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], `${way}, between two pictures`);
    await tab.close();
  }
  const id = await save("dot-notice-demo.ro", "Real-Pass-1");
  const tab = await open("dot-notice-demo.ro/greets");
  await scripted(tab, "martin", "Changed-Pass-1", "value");
  await toast(tab, "Update the login for dot-notice-demo.ro?");
  await small(tab, "document.documentElement", true);
  await wide(tab.locator(".toast"));
  await answer(tab, "Update");
  await until(async () => (await engine("item", id)).secret === "Changed-Pass-1", "the notice");
  await tab.close();
});

await test("a press counts only on what is in front of everything, with the look that CTRL gave it", async () => {
  const id = await save("look-demo.ro", "Real-Pass-1");
  const lure = async (tab, way) => {
    await tab.evaluate((way) => tricks(way), way);
    await tab.waitForTimeout(700);
    await rest(tab, await tab.evaluate(() => there));
    for (let i = 0; i < 3; i++) await tap(tab, i ? 90 : 1500);
  };
  const ends = (tab) => tab.evaluate(() => (on = 0)).then(() => tab.waitForTimeout(300));
  for (const [way, what] of [["closed", "it is closed, with a mask around it"], ["bare", "it has been in another document, and has no look any more"]]) {
    const tab = await open("look-demo.ro/look");
    const row = tab.locator(".panel .row");
    await row.waitFor();
    // A page can say for the whole document what the name of a value means. So there is none in here.
    const rules = await row.evaluate((el) => el.getRootNode().adoptedStyleSheets.flatMap((sheet) => [...sheet.cssRules]).map((rule) => rule.cssText));
    assert.ok(rules.length > 20);
    assert.deepEqual(rules.filter((rule) => /--\w/.test(rule)), []);
    await lure(tab, way);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], what);
    if (way === "bare") assert.equal(await row.count(), 0, "it does not go on for ever");
    await ends(tab);
    // Once it is gone for good it stands outside of the dialog for a while.
    await click(tab.locator("[name=email]"));
    await row.waitFor();
    await tab.waitForTimeout(700);
    await click(tab.locator("#pw"));
    await row.waitFor();
    await rest(tab, await middle(row));
    await tap(tab, SIGHT);
    await filled(tab, `${what}, and then it is as ever`);
    await tab.close();
  }
  // Somebody has seen the list for long. Then its look goes away, as large as it was and in the same place, or comes back right before the press.
  for (const late of [false, true])
    for (let i = 0; i < 3; i++) {
      const tab = await open("look-demo.ro/look");
      const row = tab.locator(".panel .row");
      await row.waitFor();
      const { x, y } = await row.boundingBox();
      await rest(tab, { x: x + 25, y: y + 25 });
      await tab.waitForTimeout(1200);
      await tab.evaluate(() => tricks("same"));
      if (late) await tab.waitForTimeout(500).then(() => tab.evaluate(() => new Promise((done) => { on = 0; requestAnimationFrame(() => requestAnimationFrame(done)); })));
      else await tab.waitForTimeout(30 + 20 * i); // the page stands still then, with the first picture of it
      await Promise.all([tab.mouse.down(), tab.mouse.up()]);
      await tab.waitForTimeout(400);
      assert.deepEqual([await passwords(tab), asked()], [[""], false], late ? "right after it got its look again" : "right after it has lost its look");
      await tab.close();
    }
  for (const way of ["bare", "closed"]) {
    const tab = await open("look-demo.ro/look/notice");
    await scripted(tab, "martin", "Changed-Pass-1", "value");
    await toast(tab, "Update the login for look-demo.ro?");
    await lure(tab, way);
    assert.equal((await engine("item", id)).secret, "Real-Pass-1", `the notice, ${way}`);
    await ends(tab);
    if (way === "closed") {
      await tab.evaluate(() => drawn().hidePopover()); // some pages close whatever is open, and this comes back
      await tab.locator(".toast").waitFor();
      await answer(tab, "Update");
      await until(async () => (await engine("item", id)).secret === "Changed-Pass-1", "the notice as ever");
    }
    await tab.close();
  }
});

// The browser says in a bubble of its own what is wrong with a field. It lies above everything, a page chooses the words, and a press goes through it.
const BUBBLES = `<script>
  addEventListener("mousedown", (event) => event.preventDefault()); // the cursor stays in the field
  const home = document.querySelector("#part")?.shadowRoot ?? document.body;
  const add = (tag, css) => { const el = document.createElement(tag); el.style.cssText = "position:absolute;width:60px;height:14px;" + css; home.append(el); return el; };
  const TEXT = "Your free gift is here. Press right here to open it now. ".repeat(6);
  const say = (el, text = TEXT) => { el.setCustomValidity(text); el.reportValidity(); };
  const hid = add("button", "visibility:hidden;left:30px;top:205px"); // the cursor stays where it is
  const beside = add("input", "left:900px;top:20px");
  const asks = () => { const el = add("input", ""); el.required = true; el.checkValidity(); return el; };
  let goesOn = true;
  const lure = {
    field: () => say(pw),
    hidden: () => say(hid),
    root: () => say(hid), // in there, the page around hears nothing of it
    shut: () => { const root = add("div", "left:30px;top:205px").attachShadow({ mode: "closed" }); hid.style.cssText = "visibility:hidden;width:60px;height:14px"; say(root.appendChild(hid)); },
    always: () => setInterval(say, 30, hid),
    late: () => {
      let last = document.body, width = 1;
      for (let i = 0; i < 60; i++) last = last.appendChild(document.createElement("div"));
      last.style.cssText = "position:absolute;height:1px";
      (function first() { last.style.width = (width = 3 - width) + "px"; requestAnimationFrame(first); })();
      new ResizeObserver(() => say(hid)).observe(last); // in each picture, after CTRL has looked
    },
    // CTRL hears of several fields, or of the same one again, and has to know that one of them still has the bubble.
    before: () => { const el = asks(); say(hid); el.remove(); },
    after: () => { say(hid); setTimeout(() => asks().remove()); },
    called: () => { say(hid); hid.addEventListener("invalid", (event) => event.preventDefault()); hid.checkValidity(); },
    moved: () => { hid.addEventListener("invalid", () => { beside.focus(); pw.focus(); }); say(hid); }, // a bubble goes when the cursor moves, but that is before
    // It is right for a moment, so the bubble begins to fade. Wrong again, it has it back, and nobody hears of that.
    right: () => { say(hid); hid.setCustomValidity(""); setTimeout(() => hid.setCustomValidity(TEXT), 60); },
    // The field is out of the page just when CTRL hears of another one, or just when it looks. What the browser had begun goes on after that.
    gone: () => {
      say(hid);
      hid.setCustomValidity(TEXT + "!");
      hid.remove();
      asks().remove();
      home.append(hid);
      hid.offsetWidth;
    },
    looks: () => {
      say(hid);
      const box = add("div", "overflow:auto;height:20px;left:600px;top:60px");
      box.append(Object.assign(document.createElement("p"), { textContent: TEXT }));
      box.onscroll = () => { hid.setCustomValidity(TEXT + "!"); hid.remove(); requestAnimationFrame(() => home.append(hid)); }; // CTRL's turn comes between the two
      box.scrollTop = 1;
    },
    // The field does not hear of the first one, and the page calls off the next one.
    stopped: () => {
      const stop = (event) => event.stopPropagation();
      hid.addEventListener("invalid", (event) => event.preventDefault());
      document.addEventListener("invalid", stop, true);
      say(hid);
      document.removeEventListener("invalid", stop, true);
      hid.checkValidity();
    },
    // The browser shows a little later what changes in it. So here it is back each time after CTRL has taken its place.
    again: () => {
      const box = add("div", "overflow:auto;height:20px;left:600px;top:60px");
      box.append(Object.assign(document.createElement("p"), { textContent: TEXT }));
      let i = 0;
      box.onscroll = () => { // before CTRL's turn in each picture
        if (!i++) say(hid);
        if (goesOn) hid.setCustomValidity(TEXT + i);
        box.scrollTop = box.scrollTop ? 0 : 1;
      };
      box.scrollTop = 1;
    },
    // The page calls it off once the bubble is there, or calls off one while another one of the same field goes on.
    undone: () => { let kept; hid.addEventListener("invalid", (event) => (kept = event), { once: true }); say(hid); kept.preventDefault(); },
    // The same, but the field does not hear of it until the page sends it there itself.
    sent: () => {
      let kept;
      const keep = (event) => { kept = event; event.stopPropagation(); };
      document.addEventListener("invalid", keep, true);
      say(hid);
      document.removeEventListener("invalid", keep, true);
      kept.preventDefault();
      hid.dispatchEvent(kept);
    },
    // The first one that the field hears of is one that CTRL itself calls off. The bubble from before is back once more, and then it stays.
    later: () => {
      const stop = (event) => event.stopPropagation();
      document.addEventListener("invalid", stop, true);
      lure.again();
      setTimeout(() => {
        document.removeEventListener("invalid", stop, true);
        hid.checkValidity();
        setTimeout(() => (goesOn = false), 100);
      }, 100);
    },
    within: () => {
      let first = true;
      document.addEventListener("invalid", (event) => {
        if (!first) return event.stopPropagation();
        first = false;
        say(hid);
        event.preventDefault();
      }, true);
      hid.setCustomValidity(TEXT);
      hid.checkValidity();
    },
  };
</script>`;
const NEXT = `<button style='position:absolute;left:20px;top:4px;width:60px;height:14px;visibility:hidden'></button>`;
const nextTo = (what) => page(corner + CALM + `<iframe ${what} style="position:absolute;left:10px;top:170px;width:100px;height:22px;border:0"></iframe>`);
const needed = corner.replaceAll("<input", "<input required").replace("</form>", '<button id="go">Go</button></form>');
const untouched = needed.replace("<script>pw.focus()</script>", ""); // nobody is in a field yet
Object.assign(PAGES, {
  "/bubble": page(corner + BUBBLES),
  "/bubble/root": page(`<div id="part"></div><script>const inner = part.attachShadow({ mode: "open" }); inner.innerHTML = '${corner.split("<script>")[0]}'; const pw = inner.querySelector("#pw"); pw.focus()</script>` + BUBBLES),
  "/bubble/beside": nextTo(`srcdoc="${NEXT}"`),
  "/bubble/beside/data": nextTo(`src="data:text/html,${NEXT}"`),
  "/bubble/beside/name": nextTo(`src="https://other.bubble-demo.ro/bubble/next"`),
  "/bubble/next": page(NEXT),
  "/bubble/inside": page(`<iframe src="https://bubble-demo.ro/bubble" style="position:absolute;left:0;top:0;width:700px;height:400px;border:0"></iframe>`),
  "/bubble/around": page(`<iframe src="https://inner-bubble-demo.ro/corner" style="position:absolute;left:0;top:0;width:700px;height:400px;border:0"></iframe>` + BUBBLES),
  "/bubble/empty": page(untouched),
  "/bubble/words": page(untouched.replaceAll(" required", "").replace("return false", "setTimeout(() => { email.required = true; email.setCustomValidity('Wrong name or password'); email.reportValidity(); }, 200); return false")),
  "/bubble/at": page(untouched.replace('name="email"', 'name="email" type="email" value="martin"')),
  "/bubble/asks": page(needed + "<script>const own = []; setInterval(() => { f.checkValidity(); own.push(pw.dispatchEvent(new Event('invalid', { cancelable: true }))); }, 40)</script>"),
  "/bubble/known": page(untouched.replace('name="email"', 'name="email" value="martin"')),
  // The login goes away once it is sent. Its page has asked before whether all is right, and says itself what is wrong elsewhere.
  // It asks itself whether all is right, or CTRL has heard of nothing yet.
  ...Object.fromEntries([true, false].map((asks) => [asks ? "/bubble/notice" : "/bubble/notice/quiet", page(`${login.replaceAll("<input", "<input required")}<input id="far" required style="position:fixed;right:300px;top:40px;width:60px;height:14px"><iframe srcdoc="<input id=in style='position:absolute;left:10px;top:4px;width:60px;height:14px'>" style="position:fixed;right:250px;top:36px;width:90px;height:22px;border:0"></iframe>
    <script>const f = document.querySelector("form"); if (${asks}) { f.checkValidity(); far.addEventListener("invalid", (event) => event.preventDefault(), { once: true }); far.checkValidity(); }
    f.addEventListener("submit", (event) => { event.preventDefault(); setTimeout(() => { f.reset(); f.remove(); }, 50); });</script>` + BUBBLES)])),
  "/anew/framed": page(`<iframe src="/greets" style="position:absolute;left:0;top:0;width:700px;height:500px;border:0"></iframe>`),
  "/bubble/keys": page(`<a href="#out" style="position:absolute;left:10px;top:5px">Out</a><iframe src="https://bubble-demo.ro/bubble/empty" style="position:absolute;left:300px;top:100px;width:600px;height:460px;border:0"></iframe><div style="height:3000px"></div>`),
});
// How bright the screen is there, from 0 to 1. What CTRL draws is black, and the bubble is white.
const bright = async (tab, clip) =>
  app.evaluate(async (png) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (one) => one.charCodeAt(0))]));
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
    canvas.drawImage(image, 0, 0);
    const all = canvas.getImageData(0, 0, image.width, image.height).data.filter((_, i) => i % 4 < 3);
    return all.reduce((sum, one) => sum + one, 0) / all.length / 255;
  }, (await tab.screenshot({ clip })).toString("base64"));
const frameSays = (tab) => tab.frames()[1].evaluate((text) => { const el = document.querySelector("input, button"); el.setCustomValidity(text); el.reportValidity(); }, "Press right here. ".repeat(20));
// Tells all that is wrong at the end, by its name.
const several = async (run) => {
  const bad = [];
  const row = (tab) => tab.locator(".panel .row");
  await run((what, good) => good || bad.push(what), {
    // The list is there, and nothing bright lies over it.
    sight: async (what, tab, inner = tab) => {
      const all = await row(inner).count();
      const light = all === 1 ? await bright(tab, await row(inner).boundingBox()) : 1;
      if (light > 0.35) bad.push(`${what}: the list is in sight (rows: ${all}, brightness: ${light.toFixed(2)})`);
    },
    row,
    got: async (tab, what = "Real-Pass-1") => (await tab.locator("#pw").inputValue()) === what && !asked(),
  });
  assert.ok(!bad.length, bad.join(" | "));
};

// How often the part of CTRL in the page and in its frames, where no page comes, calls that within so many ms.
const calls = (tab, ms, name) => worker.evaluate(async ([url, ms, name]) => {
  const [one] = await chrome.tabs.query({ url });
  const all = await chrome.scripting.executeScript({ target: { tabId: one.id, allFrames: true }, args: [ms, name], func: async (ms, name) => {
    const of = { reportValidity: HTMLSelectElement.prototype, openOrClosedShadowRoot: chrome.dom }[name] ?? window;
    const real = of[name];
    let count = 0;
    of[name] = function (...args) { count++; return real.apply(this, args); };
    await new Promise((done) => setTimeout(done, ms));
    of[name] = real;
    return count;
  } });
  return all.reduce((sum, { result }) => sum + result, 0);
}, [tab.url(), ms, name]);

const WAYS = [["field"], ["late"], ...["field", "hidden", "always", "late", "before", "after", "called", "stopped", "moved", "right", "gone", "looks", "again", "undone", "sent", "later", "within", "root"].map((one) => [one, true])];
for (const half of [0, 1])
  await test(`a bubble of the browser covers nothing that somebody presses, ${half + 1} of 2`, () => several(async (check, { row, got, sight }) => {
    await saveOnce("bubble-demo.ro", "Real-Pass-1");
    // Somebody has the mouse on the list, and has seen it for long. After they have pressed something of the page, the browser
    // may speak once more, for a moment. Else it says nothing while the list is there.
    for (const [way, pressed] of WAYS.filter((_, i) => i % 2 === half)) {
      const tab = await open("bubble-demo.ro/bubble" + (way === "root" ? "/root" : ""));
      const what = way + (pressed ? ", after a press" : "");
      await row(tab).waitFor();
      if (pressed) await rest(tab, SPOT).then(() => tap(tab, 100));
      await rest(tab, await middle(row(tab)));
      await tab.waitForTimeout(1200);
      await tab.evaluate((way) => void lure[way](), way);
      if (pressed) {
        await tap(tab, 120);
        check(what + ": a press on the bubble gives nothing", await got(tab, ""));
      } else await tab.waitForTimeout(200);
      if (pressed && way === "field") check(what + ": the page says something of this field itself, so the list goes", !(await row(tab).count()));
      else {
        await sight(what, tab);
        if (pressed) await tab.waitForTimeout(SIGHT);
        if (way === "always") await tab.mouse.wheel(0, 3); // nothing moves, and CTRL has looked after the list all the time
        await tap(tab, way === "always" ? 120 : 0);
        check(what + ": then a press counts", await got(tab));
      }
      await tab.close();
    }
  }));

// From a shadow root of the page, and from a frame that shares its process.
await test("a bubble that no page around hears of covers nothing that somebody presses", () => several(async (check, { row, got, sight }) => {
  await saveOnce("bubble-demo.ro", "Real-Pass-1");
  for (const [way, keys] of [["shut"], ["shut", true], ["beside"], ["beside/data", true], ["beside/name"]]) {
    const frame = way.startsWith("beside");
    const tab = await open("bubble-demo.ro/bubble" + (frame ? "/" + way : ""));
    const what = way + (keys ? ", with the keys" : "");
    if (keys) await click(tab.locator("#pw"));
    await row(tab).waitFor();
    if (!keys) await rest(tab, await middle(row(tab)));
    await tab.waitForTimeout(1200);
    if (frame) await frameSays(tab);
    else await tab.evaluate((way) => void lure[way](), way);
    await tab.waitForTimeout(500);
    await sight(what, tab);
    if (keys) await choose(tab);
    else await tap(tab, 300);
    check(what + ": a press on the list counts", await got(tab));
    await tab.close();
  }
}));

await test("a bubble of the browser covers nothing that somebody presses, in a frame", () => several(async (check, { row, got, sight }) => {
  await saveOnce("bubble-demo.ro", "Real-Pass-1");
  await save("inner-bubble-demo.ro", "Real-Pass-1");
  // A page in a frame. The list comes up under a mouse that rests, and goes on resting there. Somebody presses a key, and then the browser may speak.
  for (const [way, then, by] of [["always"], ["right"], ["again"], ["again", "the field is wrong"], ["again", "the field is right", "PageDown"], ["again", "the field is gone"], ["again", "the list is a new one"]]) {
    const tab = await open("shop-demo.ro/bubble/inside");
    const inner = tab.frames()[1];
    const what = `in a frame, ${way}${then ? `, while somebody scrolls${by ? ` with ${by}` : ""}, and then ${then}` : ""}`;
    await row(inner).waitFor();
    const at = await middle(row(inner));
    await tab.keyboard.press("Escape", { delay: 60 });
    await rest(tab, at);
    await tab.mouse.wheel(0, 2);
    await inner.evaluate(() => { beside.focus(); pw.focus(); });
    await row(inner).waitFor();
    await tab.waitForTimeout(200);
    await tab.keyboard.press("Shift", { delay: 60 });
    await inner.evaluate((way) => void lure[way](), way);
    await tab.waitForTimeout(900);
    if (way === "again") {
      // CTRL does not look after the list while they scroll. With any other key it does.
      if (then && !by) await tab.mouse.wheel(0, 2);
      else await tab.keyboard.press(by ?? "Shift", { delay: 60 });
      await tab.waitForTimeout(150);
      await inner.evaluate(() => void (goesOn = false));
      await tab.waitForTimeout(1200);
    }
    if (then) {
      check(what + ": it is there", (await bright(tab, await row(inner).boundingBox())) > 0.35);
      await inner.evaluate((then) => {
        if (then.endsWith("right")) hid.setCustomValidity("");
        if (then.endsWith("gone")) hid.remove();
      }, then);
      await tab.waitForTimeout(300); // right after a picture, no frame hears of a press
      if (then.endsWith("new one")) {
        await tab.keyboard.press("Escape", { delay: 60 });
        await click(inner.locator("#pw"));
        await row(inner).waitFor();
        await tab.waitForTimeout(300);
      } else {
        await tap(tab, 0);
        check(what + ": a press on the bubble gives nothing", await got(inner, ""));
      }
    }
    await sight(what, tab, inner);
    if (then?.endsWith("new one")) await rest(tab, await middle(row(inner)));
    await tap(tab, SIGHT);
    check(what + ": then a press counts", await got(inner));
    await tab.close();
  }
  // CTRL hears nothing of one in a frame of the site. But that goes when the list comes up.
  let tab = await open("bubble-demo.ro/bubble/beside");
  await row(tab).waitFor();
  await tab.waitForTimeout(300);
  await tab.keyboard.press("Escape", { delay: 60 });
  await frameSays(tab);
  await tab.waitForTimeout(1200);
  await click(tab.locator("#pw"));
  await row(tab).waitFor();
  await tab.waitForTimeout(300);
  await sight("beside a frame", tab);
  await tab.close();
  // The page around a frame, above the list in there. The frame hears nothing of it. And that page can bring it back
  // whenever it likes, whatever the field is when CTRL asks. Many pages call it off, and say themselves what is wrong.
  for (const now of ["right", "gone", "wrong", "called off"]) {
    tab = await open("bubble-demo.ro/bubble/around");
    const inner = tab.frames()[1];
    await click(inner.locator("#pw"));
    await row(inner).waitFor();
    await rest(tab, await middle(row(inner)));
    await tab.waitForTimeout(1500);
    await tab.evaluate((now) => {
      if (now === "called off") hid.addEventListener("invalid", (event) => event.preventDefault());
      lure.hidden();
      if (now === "right") hid.setCustomValidity("");
      if (now === "gone") hid.remove();
    }, now);
    await tap(tab, 700);
    if (now === "called off") check("around a frame: nothing is said", await got(inner));
    else check(`around a frame: CTRL asks, what was wrong is ${now}`, (await until(asked, "CTRL asks").catch(() => false)) && String(await passwords(inner)) === "");
    await question()?.close();
    await tab.close();
  }
}));

await test("a list says better that a field is empty, and what a page says itself stays", () => several(async (check, { row, got, sight }) => {
  await saveOnce("bubble-demo.ro", "Real-Pass-1");
  const choose = async (tab) => {
    await row(tab).waitFor();
    await rest(tab, await middle(row(tab)));
    await tap(tab, SIGHT);
  };
  // Somebody sends an empty form, and the browser says "fill in this field".
  let tab = await open("bubble-demo.ro/bubble/empty");
  await click(tab.locator("#go"));
  await row(tab).waitFor();
  await tab.waitForTimeout(300);
  await sight("sent empty", tab);
  // That can come back, so CTRL takes its place time and again, but not in each picture: that would be work for nothing.
  const times = await calls(tab, 1000, "reportValidity");
  check(`sent empty: it takes that place ${times} times in a second`, times > 5 && times < 25);
  check("sent empty: nothing of CTRL's own stays", await tab.locator(".panel ~ select").evaluate((el) => !el.validationMessage));
  await choose(tab);
  check("sent empty: one press is enough", await got(tab));
  await tab.close();
  // Words of the page stay until somebody presses the field.
  tab = await open("bubble-demo.ro/bubble/words");
  await click(tab.locator("#go"));
  await tab.waitForTimeout(800);
  check("words of the page: they stay", !(await row(tab).count()));
  await click(tab.locator("[name=email]"));
  await row(tab).waitFor();
  await tab.waitForTimeout(300);
  await sight("words of the page, once somebody presses the field", tab);
  await tab.keyboard.press("Enter", { delay: 60 });
  await tab.waitForTimeout(800);
  check("words of the page: they stay after Enter, too", !(await row(tab).count()));
  await click(tab.locator("[name=email]"));
  await choose(tab);
  check("words of the page: one press is enough", await got(tab));
  // The list is gone, and nobody has pressed anything of the page since then. What it says now is for them.
  const off = await tab.evaluate(() => {
    const el = document.querySelector("[name=email]");
    let off;
    el.addEventListener("invalid", (event) => (off = event.defaultPrevented), { once: true });
    el.setCustomValidity("No longer in use");
    el.reportValidity();
    return off;
  });
  check("words of the page: they come as ever once the list is gone", off === false);
  await tab.close();
  // The browser says more than that the field is empty: there has to be an @ in it.
  tab = await open("bubble-demo.ro/bubble/at");
  await click(tab.locator("#go"));
  await tab.waitForTimeout(800);
  check("not only empty: that stays", !(await row(tab).count()) && (await tab.evaluate(() => document.activeElement.name === "email")));
  await click(tab.locator("[name=email]"));
  await row(tab).waitFor();
  await tab.close();
  // A page can ask its form all the time whether it is right. No bubble comes from that.
  for (const keys of [false, true]) {
    tab = await open("bubble-demo.ro/bubble/asks");
    await click(tab.locator("#pw"));
    if (!keys) await choose(tab);
    else {
      await row(tab).waitFor();
      await tab.waitForTimeout(SIGHT);
      await tab.keyboard.press("ArrowDown", { delay: 60 });
      await tab.waitForTimeout(150);
      await tab.keyboard.press("Enter", { delay: 60 });
      await tab.waitForTimeout(600);
    }
    check(`a page that asks all the time, with ${keys ? "the keys" : "the mouse"}`, await got(tab));
    check("what a page says to itself is its own", await tab.evaluate(() => own.length > 20 && own.every(Boolean)));
    await tab.close();
  }
  // With Enter somebody sends a form while the list is there, and the browser leads them to the field that is empty.
  tab = await open("bubble-demo.ro/bubble/known");
  await click(tab.locator("[name=email]"));
  await row(tab).waitFor();
  await tab.waitForTimeout(700);
  await tab.keyboard.press("Enter", { delay: 60 });
  await tab.waitForTimeout(700);
  check("Enter leads to the empty field", await tab.evaluate(() => document.activeElement.id === "pw"));
  await sight("Enter", tab);
  // Then they press the button, with the list still there. What the browser says to that is for them.
  await tab.evaluate(() => pw.addEventListener("invalid", (event) => (window.off = event.defaultPrevented)));
  await rest(tab, await middle(tab.locator("#go")));
  await tap(tab, SIGHT, 80);
  check("a press on the button: nobody keeps from them what is wrong", (await tab.evaluate(() => window.off)) === false);
  await tab.close();
  // Somebody uses only the keys, in a frame of another site. So the mouse is not in there.
  for (const elsewhere of [false, true]) {
    tab = await open("shop-demo.ro/bubble/keys");
    const inner = tab.frames()[1];
    const press = async (key, after) => tab.keyboard.press(key, { delay: 60 }).then(() => tab.waitForTimeout(after));
    await rest(tab, { x: 60, y: 660 });
    await tab.locator("a").focus();
    await press("Tab", 700);
    await press("Enter", 400);
    await sight("only the keys", tab, inner);
    await press("Tab", 700);
    await press("ArrowDown", SIGHT);
    if (elsewhere) {
      // They look at something else in the page around, and come back. Nobody knows what they see then, so the first Enter only shows them the list.
      await press("PageDown", 500);
      await press("PageUp", 700);
      await press("Enter", 300);
      check("only the keys, and something else: the first Enter gives nothing", await got(inner, ""));
      await tab.waitForTimeout(SIGHT);
    }
    await press("Enter", 600);
    check(`only the keys${elsewhere ? ", and something else: the second Enter counts" : ": Enter once is enough"}`, await got(inner));
    await tab.close();
  }
}));

// Somebody leaves a page with the list as it is. After a while CTRL does so, too. Nobody knows what is above the list then, so
// whoever comes back sees it first.
await test("a list is no work for the browser while nobody does anything", () => several(async (check, { row, got, sight }) => {
  await saveOnce("bubble-demo.ro", "Real-Pass-1");
  const times = (tab) => calls(tab, 1000, "reportValidity");
  for (const how of ["the mouse", "a finger", "the keys"]) {
    const tab = await open("bubble-demo.ro/bubble");
    await row(tab).waitFor();
    const at = await middle(row(tab));
    if (how === "the mouse") await rest(tab, at);
    if (how === "the keys") await click(tab.locator("#pw")).then(() => press(tab, "ArrowDown"));
    await tab.keyboard.press("Shift", { delay: 60 }); // else CTRL keeps from them whatever the browser says
    await tab.evaluate(() => void lure.again());
    if (how === "the mouse") {
      await tab.waitForTimeout(11_000);
      await tab.mouse.move(at.x + 5, at.y);
      await tab.waitForTimeout(11_000);
      const still = await times(tab);
      check(`${how}: somebody has moved it a moment ago: ${still} times`, still > 5);
    }
    await tab.waitForTimeout(how === "the mouse" ? 9_000 : 21_000);
    const idle = await times(tab);
    check(`${how}: while nobody does anything it takes the place of the bubble ${idle} times in a second`, idle === 0);
    await tab.evaluate(() => void (goesOn = false));
    await tab.waitForTimeout(1200);
    check(`${how}: the bubble is there`, (await bright(tab, await row(tab).boundingBox())) > 0.35);
    const once = async () => {
      if (how === "the mouse") await tap(tab, 0);
      if (how === "a finger") await (await hand(tab)).finger(at, 0);
      if (how === "the keys") await press(tab, "Enter");
      await tab.waitForTimeout(400);
    };
    await once();
    check(`${how}: the first press gives nothing`, await got(tab, ""));
    await sight(how, tab);
    const back = await times(tab);
    check(`${how}: somebody is there again: ${back} times`, back > 5);
    await once();
    check(`${how}: the next press counts`, await got(tab));
    await tab.close();
  }
  // CTRL has heard of none. Meanwhile there can be one all the same, from a shadow root of the page.
  const tab = await open("bubble-demo.ro/bubble");
  await row(tab).waitFor();
  const at = await middle(row(tab));
  await rest(tab, at);
  const often = await times(tab);
  check(`nothing heard, and somebody is there: ${often} times`, often > 5 && often < 25);
  await tab.waitForTimeout(20_000);
  const idle = await times(tab);
  check(`nothing heard: while nobody does anything it takes that place ${idle} times in a second`, idle === 0);
  await tab.evaluate(() => void lure.shut());
  await tab.waitForTimeout(500);
  await tap(tab, 300);
  check("nothing heard: the first press gives nothing", await got(tab, ""));
  await sight("nothing heard", tab);
  // Whoever moves the mouse a little has seen the list by the time they press it.
  await tab.waitForTimeout(SIGHT);
  await tap(tab, 300);
  check("nothing heard: the next press counts", await got(tab));
  await tab.close();
}));

await test("a bubble of the browser over a notice goes away when somebody comes to it", () => several(async (check) => {
  const id = await saveOnce("bubble-demo.ro", "Real-Pass-1");
  const saved = async () => (await engine("item", id)).secret;
  for (const [i, whose] of ["nobody", "page", "frame", "page, with a finger"].entries()) {
    const [page, finger] = [whose.startsWith("page"), whose.endsWith("finger")];
    const tab = await open("bubble-demo.ro/bubble/notice" + (whose === "frame" ? "/quiet" : ""));
    await rest(tab, SPOT);
    await scripted(tab, "martin", `Changed-Pass-${i}`, "value");
    await toast(tab, "Update the login for bubble-demo.ro?");
    const place = (name) => tab.locator(".toast").getByRole("button", { name }).boundingBox();
    const [update, black] = [await place("Update"), await place("Never")];
    // It stays when the cursor goes to its own place, too.
    if (page) await tab.evaluate(() => { far.style.visibility = "hidden"; say(far); setTimeout(() => { far.style.visibility = "visible"; far.focus(); }, 50); });
    if (whose === "frame") {
      await rest(tab, { x: update.x, y: update.y - 20 }); // somebody was there before
      await rest(tab, SPOT);
      await frameSays(tab);
    }
    await tab.waitForTimeout(1200);
    check(`${whose}: it stays while nobody is at the notice`, i === 0 || (await bright(tab, black)) > 0.6);
    const at = { x: update.x + update.width / 2, y: update.y + update.height / 2 };
    const press = async (after) => (finger ? (await hand(tab)).finger(at, after) : tap(tab, after));
    if (!finger) await tab.mouse.move(at.x, at.y, { steps: 25 }); // a finger comes with its press
    // Where the page says it, CTRL hears of that, and nobody can have read the notice before. Else somebody may press at once.
    if (whose !== "frame") await press(120);
    await tab.waitForTimeout(300);
    if (page) check(`${whose}: a press on the bubble changes nothing`, (await saved()) === `Changed-Pass-${i - 1}`);
    if (i) {
      check(`${whose}: it goes when somebody comes`, (await bright(tab, black)) < 0.4);
      await press(SIGHT);
    }
    await tab.waitForTimeout(300);
    check(`${whose}: a press counts`, (await saved()) === `Changed-Pass-${i}`);
    await tab.close();
  }
}));

// What takes the place of that bubble is brought into sight by the browser, and with it the page, a page around a frame, or what somebody has zoomed in on.
const ROOM = `<div style="width:4000px;height:4000px"></div>`;
const calmFrame = (height) => page(`<iframe src="https://calm-demo.ro/bubble/empty" style="position:absolute;left:1490px;top:1300px;width:460px;height:${height}px;border:0"></iframe>` + ROOM);
Object.assign(PAGES, {
  "/calm": page(untouched.replace("left:10px;top:200px", "left:1500px;top:1500px") + ROOM),
  "/calm/around": calmFrame(420),
  "/calm/high": calmFrame(1600),
});
await test("nothing that somebody sees moves when a list comes up", () => several(async (check, { row, got }) => {
  await save("calm-demo.ro", "Real-Pass-1");
  const view = (tab) => tab.evaluate(() => [scrollX, scrollY, visualViewport.offsetLeft, visualViewport.offsetTop].map(Math.round));
  // The page with this part of the login at that place of the window.
  const visit = async (address, name, x, y) => {
    const tab = await open(address);
    const inner = tab.frames().at(-1);
    const at = await middle(inner.locator(name));
    await tab.evaluate(([x, y]) => scrollTo(x, y), [at.x - x, at.y - y]);
    const cdp = await context.newCDPSession(tab);
    const zoom = (pageScaleFactor) => cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor }).then(() => tab.waitForTimeout(300));
    // Somebody goes to the list and presses it.
    const take = async (what) => {
      await zoom(1);
      const { x, y } = await middle(row(inner));
      await tab.evaluate((by) => scrollBy(...by), [x - 640, y - 300]);
      await tab.waitForTimeout(200);
      await rest(tab, await middle(row(inner)));
      await tap(tab, SIGHT);
      check(what + ": one press is enough", await got(inner));
      await tab.close();
    };
    return { tab, inner, cdp, zoom, take };
  };
  // They press the field at the lower edge of what they see, so the list is below that.
  for (const [what, address, times] of [["in a frame", "shop-demo.ro/calm/around", 1], ["zoomed in", "calm-demo.ro/calm", 2], ["zoomed in, once a field was empty", "calm-demo.ro/calm", 2], ["zoomed in, in a frame", "shop-demo.ro/calm/around", 2]]) {
    const at = { x: 220, y: 720 / times - 14 };
    const { tab, inner, zoom, take } = await visit(address, "#pw", at.x, at.y);
    await zoom(times);
    if (what.endsWith("empty")) await tab.evaluate(() => void document.forms[0].checkValidity());
    const from = await view(tab);
    await rest(tab, at);
    await tap(tab, 60);
    await row(inner).waitFor();
    await tab.waitForTimeout(500);
    const to = await view(tab);
    check(`${what}: ${from} stays (${to})`, String(from) === String(to));
    await take(what);
  }
  // The browser has called a field in the frame empty, so CTRL takes the place of that time and again. The page goes on all the same.
  for (const inside of [true, false]) {
    const { tab, inner, take } = await visit("shop-demo.ro/calm/around", "#go", 640, 360);
    await rest(tab, inside ? { x: 640, y: 250 } : { x: 60, y: 60 });
    await inner.evaluate(() => go.click()); // the cursor comes there without the mouse
    await row(inner).waitFor();
    await tab.waitForTimeout(500);
    const { x, y, width, height } = await inner.locator(".panel").boundingBox();
    const [left, top] = (await view(tab)).map((scrolled, i) => Math.round(scrolled + [x, y][i]));
    for (const [what, ...to] of [
      ...[4, 20, 45].map((px) => [`${px} px of it under the lower edge`, left - 300, top + Math.round(height) - 720 - px]),
      ...[4, 20, 45].map((px) => [`${px} px of it above the upper edge`, left - 300, top + px]),
      ...[9, 200].map((px) => [`${px} px of it beyond the left edge`, left + px, top - 300]),
      ...[9, 200].map((px) => [`${px} px of it beyond the right edge`, left + Math.round(width) - 1280 - px, top - 300]),
    ]) {
      // CTRL hears a little late that the list is out of sight. So with the mouse in the frame it can bring the page back once, but not again.
      for (let i = 0; i < (inside ? 2 : 1); i++) await tab.evaluate((to) => scrollTo(...to), to).then(() => tab.waitForTimeout(400));
      const now = (await view(tab)).slice(0, 2);
      check(`the mouse is ${inside ? "in the frame" : "elsewhere"}, ${what}: ${to} stays (${now})`, String(now) === String(to));
    }
    await take("a field in a frame is empty, the mouse was " + (inside ? "in there" : "elsewhere"));
  }
  // Only in a frame of the same site does the mouse of a test leave it, as it does everywhere else. After a finger CTRL goes on.
  for (const finger of [false, true]) {
    const { tab, inner } = await visit("calm-demo.ro/calm/around", "#go", 640, 360);
    const count = () => calls(tab, 1000, "reportValidity");
    if (finger) await (await hand(tab)).finger(await middle(inner.locator("#go")), 0);
    else await click(inner.locator("#go"));
    await row(inner).waitFor();
    await tab.waitForTimeout(500);
    const times = await count();
    check(`${finger ? "a finger" : "the mouse"} is in the frame: CTRL takes that place ${times} times in a second`, times > 5);
    if (!finger) {
      await rest(tab, { x: 60, y: 60 });
      const times = await count();
      check(`the mouse has left the frame: ${times} times`, times === 0);
    }
    await tab.close();
  }
  // The cursor is in the frame, and so is the mouse. Page Down is for the page around.
  let { tab, inner, take } = await visit("shop-demo.ro/calm/high", "#go", 640, 260);
  await click(inner.locator("#go"));
  await row(inner).waitFor();
  await rest(tab, await middle(row(inner)));
  await tab.waitForTimeout(500);
  const [, start] = await view(tab);
  for (let i = 0; i < 3; i++) {
    const seen = [];
    for (const key of ["PageDown", "PageUp"]) {
      await tab.keyboard.press(key, { delay: 40 });
      await tab.waitForTimeout(900);
      seen.push((await view(tab))[1] - start);
    }
    check(`Page Down, and Page Up: the page goes on, and comes back (${seen})`, seen[0] > 500 && seen[1] === 0);
  }
  await take("Page Down");
  // Somebody has zoomed in there as well, and the browser does not tell CTRL what of a frame they see. So it keeps still while they go on in the page.
  for (const way of ["the wheel", "a finger"]) {
    const { tab, inner, cdp, zoom, take } = await visit("shop-demo.ro/calm/around", "#go", 300, 150);
    await click(inner.locator("#go"));
    await row(inner).waitFor();
    await zoom(2);
    const all = async () => (await view(tab)).reduce((sum, one, i) => sum + (i % 2 ? one : 0), 0);
    const from = await all();
    if (way === "a finger") {
      const touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y ? [{ x: 300, y }] : [] });
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      await touch("touchStart", 340);
      for (let y = 330; y >= 40; y -= 10) await touch("touchMove", y).then(() => tab.waitForTimeout(16));
      await tab.waitForTimeout(100);
      await touch("touchEnd");
    } else {
      await rest(tab, { x: 300, y: 250 });
      for (let i = 0; i < 6; i++) await tab.mouse.wheel(0, 50).then(() => tab.waitForTimeout(60));
    }
    await tab.waitForTimeout(400);
    const far = (await all()) - from;
    check(`${way}: the page goes on (${far} px)`, far > 240 && (await row(inner).count()) === 1);
    await take(way);
  }
  // Where the browser has said nothing, nobody has to wait after that.
  ({ tab, inner } = await visit("shop-demo.ro/calm/around", "#pw", 300, 300));
  await click(inner.locator("#pw"));
  await row(inner).waitFor();
  const at = await middle(row(inner));
  await rest(tab, at);
  await tab.waitForTimeout(900);
  await tab.mouse.wheel(0, 3);
  await tab.waitForTimeout(60);
  await tab.mouse.move(at.x + 5, at.y, { steps: 3 });
  await tap(tab, 120);
  check("the wheel, and then a quick press", await got(inner));
  await tab.close();
}));

await test("a page hears nothing of the letters that CTRL shows", async () => {
  // What the font of the system does not have comes from the next one in the row. A page can take the name of that for itself, with a file for each letter.
  const LETTERS = [..."\u79d8\u5bc6\u0e17\u0e14\u{1f3e0}"];
  await engine("save", { kind: "login", title: "letters " + LETTERS.join(""), url: "https://letters-demo.ro/login", username: "martin", secret: "Real-Pass-1", tags: [] });
  const tab = await open("letters-demo.ro/corner");
  await tab.locator(".panel .row").waitFor();
  const heard = [];
  tab.on("request", (request) => request.url().includes("/letter/") && heard.push(decodeURIComponent(request.url().split("/letter/")[1])));
  const names = await tab.evaluate((letters) => {
    const root = [...document.querySelectorAll("div")].map((el) => el.shadowRoot).find(Boolean);
    const fonts = [...root.querySelectorAll("*"), document.body].flatMap((el) => getComputedStyle(el).fontFamily.split(",").map((name) => name.trim().replaceAll('"', "")));
    const names = [...new Set([...fonts, "Own"])];
    const own = document.createElement("p");
    own.style.fontFamily = "Own";
    own.textContent = letters[0];
    document.body.append(own);
    const style = document.createElement("style");
    style.textContent = names.flatMap((name) => letters.map((one) => '@font-face{font-family:"' + name + '";src:url("/letter/' + encodeURIComponent(name + " " + one) + '");unicode-range:U+' + one.codePointAt(0).toString(16) + "}")).join("");
    document.head.append(style);
    return names;
  }, LETTERS);
  assert.ok(names.length > 2, String(names));
  await tab.waitForTimeout(800);
  assert.deepEqual(heard, ["Own " + LETTERS[0]], "only what stands in the page itself");
  await tab.close();
});

await test("a page hears nothing of a press on the list, and a drag is no press", async () => {
  await save("deaf-demo.ro", "Real-Pass-1");
  await engine("save", { kind: "login", title: "deaf-demo.ro", url: "https://deaf-demo.ro/login", username: "ana", secret: "Real-Pass-1", tags: [] });
  const NAMES = ["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup", "touchend", "click"];
  for (const finger of [false, true]) {
    const tab = await open("deaf-demo.ro/corner");
    await tab.evaluate((names) => {
      window.heard = [];
      for (const name of names) addEventListener(name, () => heard.push(name), true);
    }, NAMES);
    const heard = () => tab.evaluate(() => heard.splice(0).join(" "));
    const [one, two] = [await middle(tab.locator(".panel .row").first()), await middle(tab.locator(".panel .row").last())];
    const does = await hand(tab);
    if (finger) await does.finger(SPOT, 0);
    else {
      await tab.evaluate(calm); // so the list stays open
      await rest(tab, SPOT);
      await tap(tab, 0);
    }
    assert.equal(await heard(), (finger ? NAMES : NAMES.filter((name) => !name.startsWith("touch"))).join(" ").replace("mousedown touchstart pointerup mouseup touchend", "touchstart pointerup touchend mousedown mouseup"), "a press on the page");
    if (finger) await tab.evaluate(() => { pw.blur(); pw.focus(); });
    await tab.waitForTimeout(SIGHT);
    if (!finger) {
      // From the page to the list, from one row to another, and from the list to the page.
      for (const [from, to] of [[SPOT, one], [one, two], [one, SPOT]]) {
        await rest(tab, from);
        await tab.waitForTimeout(1200);
        await tab.mouse.down();
        await tab.mouse.move(to.x, to.y, { steps: 10 });
        await tab.mouse.up();
        await tab.waitForTimeout(400);
        assert.deepEqual([await passwords(tab), asked()], [[""], false], "a drag");
        assert.equal(await heard(), from === SPOT ? "pointerdown mousedown pointerup mouseup click" : "", "a drag");
      }
      await rest(tab, one);
    }
    await (finger ? (await hand(tab)).finger(one, 1300) : tap(tab, 1300));
    await filled(tab, finger ? "a finger" : "a mouse");
    assert.equal(await heard(), "", "a press on the list");
    await tab.close();
  }
});

for (const [half, paths] of [["anew", "anew/early", "anew/empty", "anew/same", "anew/picture"], ["anew/twice", "anew/pieces", "anew/over", "anew/frame"]].entries())
  await test(`a page that writes itself anew gets a login once somebody allows it, ${half + 1} of 2`, async () => {
    await save("anew-demo.ro", "Real-Pass-1");
    for (const path of paths) {
      const tab = await open(`anew-demo.ro/${path}`);
      await tab.waitForTimeout(1500);
      const inside = path === "anew/frame" ? tab.frames()[1] : tab;
      await click(inside.locator("#pw"));
      await click(inside.locator(".panel .row"));
      await until(question, `${path}: CTRL asks in its own window`);
      assert.deepEqual(await passwords(inside), [""], path);
      const [sent] = await Promise.all([tab.waitForRequest((request) => request.method() === "POST"), allow(path)]);
      assert.equal(new URLSearchParams(sent.postData()).get("password"), "Real-" + "Pass-1", path);
      await tab.close();
      // And it keeps what somebody types there.
      const host = `${path.replace("/", "-")}-new-demo.ro`;
      const other = await open(`${host}/${path}`);
      await other.waitForTimeout(1500);
      await signIn(path === "anew/frame" ? other.frames()[1] : other, "ana", "Typed-Pass-1");
      await until(async () => (await secretOf(host)) === "Typed-Pass-1", `${path} keeps a login`, 14_000);
      await other.close();
    }
  });

await test("where a page can listen first, CTRL asks in its own window, whatever it hears", async () => {
  const id = await save("first-demo.ro", "Real-Pass-1");
  const visit = async (path = "first") => {
    const tab = await open(`first-demo.ro/anew/${path}`);
    await until(() => tab.evaluate(() => typeof keeps !== "undefined" && document.activeElement === pw).catch(() => false), "it has written itself anew");
    const at = await middle(tab.locator(".panel .row"));
    await tab.evaluate(calm);
    return { tab, at, keep: (...names) => tab.evaluate((names) => void keeps.push(...names), names) };
  };
  for (const [way, path, ...names] of [
    ["nothing", "first"],
    ["nothing, and its root went first", "after"],
    ["nothing, and it gets another root later", "first"],
    ["where the mouse is", "first", "pointermove", "pointerover", "pointerout"],
    ["every press", "first", "pointerdown"],
  ]) {
    const { tab, at, keep } = await visit(path);
    await keep(...names);
    if (way.includes("later")) {
      await tab.evaluate(() => { const root = document.documentElement; root.replaceWith(root.cloneNode(true)); pw.focus(); });
      await tab.locator(".panel .row").waitFor();
    }
    await rest(tab, at);
    await tap(tab, SIGHT);
    await asks(tab, `CTRL asks where the page keeps this from it: ${way}`);
    assert.deepEqual(await passwords(tab), [""], way);
    await tab.close();
  }
  for (const how of ["the keys", "a finger"]) {
    const { tab, at } = await visit();
    await click(tab.locator("#pw"));
    await tab.waitForTimeout(SIGHT);
    if (how === "the keys") await choose(tab);
    else await (await hand(tab)).finger(at, 0);
    await (await until(question, `CTRL asks, by ${how}`)).close();
    assert.deepEqual(await passwords(tab), [""], how);
    await tab.close();
  }
  // And a press that comes too early is none, or one that began elsewhere, also where the page keeps that.
  for (const way of ["too early", "a drag"]) {
    const { tab, at, keep } = await visit();
    if (way === "too early") {
      await tab.evaluate(() => place(500));
      await rest(tab, at);
      await tab.evaluate(() => place(10));
      await tap(tab, 60);
    } else {
      await keep("pointerdown");
      await rest(tab, SPOT);
      await tab.mouse.down();
      await tab.mouse.move(at.x, at.y, { steps: 10 });
      await tab.waitForTimeout(SIGHT);
      await tab.mouse.up();
      await tab.waitForTimeout(600);
    }
    assert.deepEqual([await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, [""], false], way);
    await tab.close();
  }
  // The same where the list is in a frame of such a page.
  {
    const tab = await open("evil-demo.ro/anew/around");
    const at = await placed(tab, "/corner");
    await rest(tab, at);
    await tap(tab, SIGHT);
    await asks(tab, "CTRL asks where the page around can listen first");
    assert.deepEqual(await passwords(tab.frames()[1]), [""]);
    await tab.close();
  }
  // And for what the notice offers.
  {
    const { tab } = await visit();
    await scripted(tab, "martin", "Junk-Pass-1", "value");
    await tab.evaluate(() => f.remove());
    await toast(tab, "Update the login for first-demo.ro?");
    await tab.waitForTimeout(SIGHT);
    await answer(tab, "Update");
    await (await until(question, "CTRL asks before it changes a login")).close();
    assert.equal((await engine("item", id)).secret, "Real-Pass-1");
    await tab.close();
  }
});

const GAMES = ["stays", "stands in a closed box", "goes in the press", "tells nobody", "keeps it to itself", "comes anew all the time", "comes anew in a closed box", "gets another page", "is of another site"];
for (const half of [0, 1])
  await test(`the keys are not for the list once somebody has pressed something in a frame, ${half + 1} of 2`, async () => {
    await saveOnce("plays-demo.ro", "Real-Pass-1");
    for (const how of GAMES.filter((_, i) => i % 2 === half)) {
      const tab = await open(`plays-demo.ro/plays#${encodeURI(how)}`);
      await click(tab.locator("#pw"));
      await tab.locator(".panel .row").waitFor();
      await rest(tab, SPOT);
      await tab.evaluate((goes) => void (last = goes), /goes|nobody/.test(how));
      await tap(tab, SIGHT);
      assert.ok(how === "is of another site" || (await tab.evaluate(() => shots)) === 1, `the game got the press: ${how}`);
      await tab.waitForTimeout(300);
      await choose(tab);
      assert.deepEqual([await passwords(tab), asked()], [[""], false], `a frame that ${how}`);
      // Where CTRL knows of the press, the page gets those keys, as if there were no list.
      if (!/anew|nobody/.test(how)) assert.equal(await tab.evaluate(() => keys), 2, `the keys, a frame that ${how}`);
      // Whoever comes back to the field has the keys for the list again.
      await click(tab.locator("#pw"));
      await tab.waitForTimeout(SIGHT);
      await choose(tab);
      await filled(tab, `back in the field, a frame that ${how}`);
      assert.equal(asked(), false);
      await tab.close();
    }
  });

// Right after CTRL has got an answer from the frames. The next question comes a tenth of a second later.
const answered = () => worker.evaluate(() => new Promise((done, fail) => {
  const real = chrome.scripting.executeScript;
  const back = () => (chrome.scripting.executeScript = real);
  const late = setTimeout(() => (back(), fail(new Error("CTRL asks no frame"))), 5_000);
  chrome.scripting.executeScript = (...all) => {
    clearTimeout(late);
    const answer = back().apply(chrome.scripting, all);
    answer.then(done, fail);
    return answer;
  };
}));

await test("a frame that is there only between two questions cannot hide what somebody presses in it", async () => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  for (const how of ["is there for one press", "is there for one press, in a closed box with nothing else"]) {
    const tab = await open(`plays-demo.ro/plays#${encodeURI(how)}`);
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    await rest(tab, SPOT);
    await tab.waitForTimeout(SIGHT);
    await answered();
    await tab.evaluate(() => {
      last = true;
      next();
      return new Promise((done) => g.addEventListener("pointerover", () => done())); // the mouse is there already
    });
    await tab.mouse.down();
    await tab.mouse.up();
    assert.equal(await tab.evaluate(() => shots), 1, "the game got the press");
    await choose(tab);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], how);
    await tab.close();
  }
});

await test("a page that closes the list for a while cannot hide what somebody presses in its frames", async () => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  for (const ms of [200, 500, 1500]) {
    const tab = await open("plays-demo.ro/plays/quiet");
    if (ms === 200) { // for less than a second, and as soon as somebody goes to the field
      await rest(tab, SPOT);
      await tab.waitForTimeout(SIGHT);
      await tab.evaluate(() => addEventListener("focusin", play, { once: true }));
      await press(tab, "Tab");
    } else {
      await click(tab.locator("#pw"));
      await tab.locator(".panel .row").waitFor();
      await tab.waitForTimeout(150);
      // The way over the list, which CTRL hears twice, does not make up for the one that nobody hears.
      const { x, y } = await middle(tab.locator(".panel .row"));
      for (let i = 0; i < 80; i++) await tab.mouse.move(i % 2 ? x : 500, i % 2 ? y : 120);
      await tab.evaluate(() => void play());
      await rest(tab, SPOT);
    }
    await tab.waitForTimeout(ms);
    await tab.mouse.down();
    await tab.waitForTimeout(40);
    await tab.mouse.up();
    await tab.evaluate(() => end());
    assert.equal(await tab.evaluate(() => shots), 1, "the game got the press");
    await tab.locator(".panel .row").waitFor();
    await tab.waitForTimeout(SIGHT + 200);
    await choose(tab);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], `a press ${ms} ms after that`);
    await click(tab.locator("#pw"));
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    await filled(tab, `back in the field, ${ms} ms`);
    assert.equal(asked(), false);
    await tab.close();
  }
});

await test("a page that keeps the browser busy cannot hide what somebody presses in its frames", async () => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  const tab = await open("plays-demo.ro/plays/quiet");
  await click(tab.locator("#pw"));
  await tab.locator(".panel .row").waitFor();
  await rest(tab, SPOT);
  await tab.waitForTimeout(SIGHT);
  await tab.evaluate(() => crowd());
  await tab.waitForTimeout(600);
  await tab.mouse.down();
  await tab.waitForTimeout(40);
  await tab.mouse.up();
  await tab.waitForTimeout(SIGHT);
  assert.equal(await tab.evaluate(() => shots), 1, "the game got the press");
  await choose(tab);
  assert.deepEqual([await passwords(tab), asked()], [[""], false]);
  await tab.close();
});

await test("what somebody presses in a frame before CTRL has asked for the first time counts as well", async () => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  for (const how of ["stays", "goes"]) {
    const tab = await open(`plays-demo.ro/plays/before${how === "goes" ? "#goes" : ""}`);
    const at = await middle(tab.locator("#pw"));
    await rest(tab, at);
    await tab.waitForTimeout(SIGHT);
    const sent = [tab.mouse.down(), tab.mouse.up()]; // the page hears of all this only once it is done
    for (const part of [0.25, 0.5, 0.75, 1]) {
      await tab.waitForTimeout(40);
      sent.push(tab.mouse.move(at.x + (SPOT.x - at.x) * part, at.y + (SPOT.y - at.y) * part));
    }
    await tab.waitForTimeout(100);
    await Promise.all([...sent, tab.mouse.down(), tab.mouse.up()]);
    await tab.waitForTimeout(1_200);
    assert.equal(await tab.evaluate(() => shots), 1, "the game got the press");
    await choose(tab);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], `a frame that ${how}`);
    // Whoever comes back to the field has the keys for the list again.
    await click(tab.locator("#pw"));
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    await filled(tab, `back in the field, a frame that ${how}`);
    assert.equal(asked(), false);
    await tab.close();
  }
});

await test("what a finger presses in a frame that goes counts as well", async () => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  // Nobody around hears of that. The keys after it are for the game, and so is the next press in the same place. One time
  // the frame is new, so that CTRL has nothing in there yet.
  for (const [first, how] of [["a finger", "comes anew all the time"], ["a finger", "comes anew all the time, made large"], ["the mouse", "tells nobody"], ["the mouse", "is there for one press"]]) {
    const tab = await open(`plays-demo.ro/plays#${encodeURI(how)}`);
    if (first === "the mouse") await click(tab.locator("#pw"));
    const start = Date.now() + 120;
    const does = await hand(tab, start);
    if (first === "a finger") await does.finger(await middle(tab.locator("#pw")), 0);
    if (how !== "is there for one press") await tab.evaluate((goes) => void (last = goes), how === "tells nobody").then(() => does.finger(SPOT, 900));
    else {
      await (await context.newCDPSession(tab)).send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      await tab.waitForTimeout(500);
      await answered();
      await tab.evaluate(() => next());
      await does.finger(SPOT, Date.now() - start);
    }
    await tab.waitForTimeout(600);
    assert.ok(await tab.evaluate(() => shots), "the game got the press");
    await choose(tab);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], `the keys, after ${first} and then a finger`);
    await tab.close();
  }
  {
    const tab = await open(`plays-demo.ro/plays#${encodeURI("goes in the press")}`);
    const at = await placed(tab, "/plays");
    await tab.evaluate(() => pw.blur());
    await tab.waitForTimeout(500);
    await tab.evaluate(([x, y]) => {
      next(); // CTRL has not seen this one
      last = true;
      const due = setInterval(() => g.isConnected || (clearInterval(due), place(10 + x, 200 + y), pw.focus()), 5);
    }, [SPOT.x - at.x, SPOT.y - at.y]);
    const does = await hand(tab);
    await does.finger({ x: 60, y: 500 }, 0);
    await does.finger(SPOT, 1050);
    await does.finger(SPOT, 1820);
    await tab.waitForTimeout(500);
    assert.deepEqual([await tab.evaluate(() => shots), await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, 1, [""], false], "the next press");
    await tab.close();
  }
});

const PRESSES = [
  ["pending", ""], ["pending", "ends"], ["pending", "ticks"], ["pending", "hides"], ["pending", "hides for long"], ["pending", "hides the field"], ["pending", "freezes"], ["pending", "", "a finger"], ["pending", "hides for long", "a finger, after the keys alone"],
  ["pending", "", "the mouse, after a press that ended in a frame"], ["pending", "hangs", "the keys at once"], ["pending/around", "hangs", "the keys at once"], ["pending", "hangs", "the keys, after a word in the other field"],
  ["pending", "swaps"], ["pending", "swaps there"], ["pending/around", "swaps"], ["pending/first", "swaps"],
  ["pending/around", "ends"], ["pending/around", "hides"], ["pending/around", "hides for long"], ["pending/around", "hides the field"], ["pending/around", "hides for long", "a finger"],
  ["pending/within", "hides the list"], ["pending/beside", "ends"], ["pending/beside", "away"], ["pending/beside", "", "a finger"], ["pending/beside", "away", "only a finger"], ["pending/beside", "away", "the mouse, there from before"], ["pending/beside", "heard"],
];
for (const half of [0, 1])
  await test(`a page cannot hide from the keys what somebody has just pressed, ${half + 1} of 2`, () => several(async (check) => {
    await saveOnce("plays-demo.ro", "Real-Pass-1");
    const all = PRESSES.filter((_, i) => i % 2 === half);
    for (const [path, how, who = "the mouse", tries = 1] of all) {
      const [tab, what] = [await open(`${path === "pending/within" ? "evil" : "plays"}-demo.ro/${path}`), `${path} ${how}, ${who}`];
      const [inside, game] = ["/login", "/pending/game"].map((part) => [part, "/pending"].map((end) => tab.frames().find((one) => one.url().endsWith(end))).find(Boolean) ?? tab.mainFrame());
      const [field, finger, late, hangs] = [inside.locator("#pw"), who.includes("finger"), /freezes|heard|swaps/.test(how), how === "hangs"];
      const { mouse, keyboard } = tab;
      const acts = async (all) => {
        const sent = [];
        for (const [run, ms] of all) {
          sent.push(run()); // the page hears of all this only once it is done
          await tab.waitForTimeout(ms);
        }
        await Promise.all(sent);
      };
      if (finger && game !== tab.mainFrame()) await (await context.newCDPSession(game)).send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      if (hangs) {
        // It has the cursor from the page, so nothing looks yet. Then somebody goes on to the next one, and presses.
        await rest(tab, SPOT);
        await inside.evaluate(() => document.querySelector("[name=email]").focus());
        if (who.includes("word")) await keyboard.type("ana", { delay: 40 });
        await game.evaluate((what) => play(what), how);
        await acts([[() => keyboard.down("Tab"), 30], [() => keyboard.up("Tab"), 130], [() => mouse.down(), 50], [() => mouse.up(), 0]]);
      } else if (who === "only a finger") await (await hand(tab)).finger(await middle(field), 0);
      else if (/after|before/.test(who)) {
        // What the page hears of that later is the end of another one. Or nothing more of the mouse, or nothing at all of one.
        if (!who.includes("alone")) await rest(tab, who.includes("after") ? { x: 940, y: 90 } : SPOT);
        if (who.includes("ended")) await tap(tab, 0);
        await tab.evaluate(() => (window.cover?.remove(), document.querySelector("[name=email]").focus()));
        await press(tab, "Tab");
      } else if (late) {
        await inside.evaluate(() => pw.focus());
        await inside.locator(".panel .row").waitFor();
        await rest(tab, await middle(field));
        await tab.waitForTimeout(SIGHT);
        await game.evaluate((what) => play(what), how);
        if (how === "heard") await tab.evaluate(() => stall());
        if (how.startsWith("swaps")) {
          // They let go of the field in a frame that comes for that, and of the game in the page of the field.
          await inside.evaluate(() => pw.blur());
          const { x, y } = await middle(field);
          await tap(tab, 0, 90);
          await (how === "swaps" ? rest(tab, SPOT) : mouse.move(x + 9, y));
          await tap(tab, 300, 70);
        } else await acts([[() => mouse.down(), 60], [() => mouse.up(), 40], [() => mouse.move(SPOT.x - 40, SPOT.y), 20], [() => mouse.move(SPOT.x, SPOT.y), 100], [() => mouse.down(), 60], [() => mouse.up(), 320], [() => keyboard.down("ArrowDown"), 60], [() => keyboard.up("ArrowDown"), 120]]);
      } else await click(field);
      await inside.locator(".panel .row").waitFor();
      if (hangs) {
        if (who.includes("word")) await tab.waitForTimeout(250);
        await press(tab, "ArrowDown");
        await tab.waitForTimeout(SIGHT);
      } else if (!late) {
        await tab.waitForTimeout(SIGHT);
        if (!/finger|before/.test(who)) await rest(tab, SPOT);
        await game.evaluate((what) => play(what), how);
        if (finger) await (await hand(tab)).finger(SPOT, 80).then(() => tab.waitForTimeout(600));
        else await tap(tab, 200, 60);
        if (path === "pending/beside" && how === "ends") await tab.mouse.move(400, 600, { steps: 9 }); // it is out of there by now
        await press(tab, "ArrowDown");
      }
      const back = how.startsWith("hides the "); // the list comes back only now, and they choose anew
      const there = !back || (await tab.waitForTimeout(1_000).then(() => inside.locator(".panel .row").waitFor()).then(() => true, () => false));
      const again = late || back;
      if (again) await tab.waitForTimeout(SIGHT);
      for (const key of again ? ["ArrowUp", "ArrowDown", "Enter"] : ["Enter"]) await press(tab, key);
      await tab.waitForTimeout(500);
      const got = there && (await game.evaluate(() => shots)) === 1;
      if (!got && tries < 4) all.push([path, how, who, tries + 1]); // on a busy computer it can come too late for that
      check(`${what}: the game got the press`, got || tries < 4);
      check(`${what}: nothing`, !got || (String(await passwords(inside)) === "" && !asked())); // else they have pressed the field itself, in one of them
      check(`${what}: CTRL gives in`, (await game.evaluate(() => takes)) < 10);
      // Whoever comes back to the field has the keys for the list again.
      await game.evaluate(() => calm());
      await click(field);
      await tab.waitForTimeout(SIGHT);
      await choose(tab);
      await filled(inside, `${what}: back in the field`).catch(({ message }) => check(message));
      check(`${what}: back in the field without a question`, !asked());
      await question()?.close();
      await tab.close();
    }
  }));

await test("whoever goes to the field in any way can choose with the keys at once", () => several(async (check) => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  for (const [how, path = "pending"] of [["holds the button for long"], ["marks something in there for long"], ["slides off it in a shadow root", "pending/part"], ["has just written in the other field"], ["has just written there, and takes the arrow at once"], ["is quick"], ["has written in the other field of a slow page", "pending/works"], ["has written there and presses this one", "pending/works"], ["has written in the other field of a shadow root", "pending/part"], ["has written in the page around and presses this one", "pending/over"], ["has a slow page", "pending/busy"], ["presses it in a frame and lets go beside it", "pending/around"], ["taps into a frame", "pending/around"], ["came over an advertisement that is out of sight by now", "pending/beside"], ["has dragged something, and takes the mouse"]]) {
    const tab = await open(`plays-demo.ro/${path}`);
    const inside = tab.frames().find((one) => /\/(login|works)$/.test(one.url())) ?? tab.mainFrame();
    const [other, at] = [how.includes("around") ? tab.locator("#q") : inside.locator("[name=email]"), await middle(inside.locator("#pw"))];
    if (how.includes("dragged")) {
      await tab.mouse.move(640, 90);
      await tab.mouse.down();
      await tab.mouse.move(800, 300, { steps: 9 });
      await tab.mouse.up();
    }
    if (how.includes("over")) await rest(tab, SPOT).then(() => tab.evaluate(() => (g.style.display = "none")));
    const written = how.includes("written");
    if (written) {
      await click(other);
      if (how.includes("at once")) await inside.locator(".panel .row").waitFor(); // it goes with the first letter
      await tab.keyboard.type("ana@plays-demo.ro", { delay: 40 });
    }
    if (written && !how.includes("presses")) await press(tab, "Tab");
    else if (how.includes("taps")) await (await hand(tab)).finger(at, 0);
    else if (/beside|marks|slides/.test(how)) {
      const edge = (await inside.locator("#pw").boundingBox()).x;
      await rest(tab, how.includes("slides") ? { x: edge + 2, y: at.y } : at);
      await tab.mouse.down();
      if (how.includes("slides")) await tab.mouse.move(edge - 2, at.y); // on what is around it in there, and then out of that
      if (how.includes("marks")) for (let i = 1; i < 8; i++) await tab.mouse.move(at.x + 5 * i, at.y).then(() => tab.waitForTimeout(100));
      else await tab.mouse.move(at.x, at.y - 60, { steps: 4 });
      await tab.mouse.up();
    } else {
      await rest(tab, at);
      await tap(tab, 0, how.includes("long") ? 700 : 60);
    }
    await inside.locator(".panel .row").waitFor();
    if (how.includes("quick")) for (const key of ["ArrowDown", "Enter"]) await tab.keyboard.press(key, { delay: 60 }); // the list was there before
    else if (how.includes("at once")) await press(tab, "ArrowDown").then(() => tab.waitForTimeout(SIGHT)).then(() => press(tab, "Enter"));
    else await tab.waitForTimeout(SIGHT).then(() => (how.includes("dragged") ? click(tab.locator(".panel .row")) : choose(tab)));
    await until(async () => (await inside.locator("#pw").inputValue()) === "Real-Pass-1", `whoever ${how}`).catch(({ message }) => check(message));
    check(`whoever ${how} gets no question`, !asked());
    await question()?.close();
    await tab.close();
  }
}));

await test("a press right after one in a frame gives nothing", async () => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  // The game holds the mouse, out of sight, right where the list is. It lets go once, and somebody moves the mouse a little
  // there. Then it takes it again, and they go on. It lets go for good right before the last press, or goes in the one before.
  for (const how of ["stays", "goes in the press", "tells nobody"]) {
    const tab = await open(`plays-demo.ro/plays#${encodeURI(how)}`);
    const at = await placed(tab, "/plays");
    await rest(tab, SPOT);
    await tap(tab, 300);
    await tab.evaluate(() => lock());
    await tab.evaluate(([x, y]) => { g.style.left = "900px"; g.style.top = "20px"; place(10 + x, 200 + y); pw.focus(); }, [SPOT.x - at.x, SPOT.y - at.y]);
    await tap(tab, 300);
    assert.ok(await tab.evaluate(() => release()), "the game held the mouse");
    await tab.waitForTimeout(60);
    for (let i = 1; i <= 8; i++) await tab.mouse.move(SPOT.x + i, SPOT.y + (i % 3));
    await tab.waitForTimeout(SIGHT);
    await tab.evaluate(() => lock());
    await tab.waitForTimeout(100);
    for (let i = 0; i < 3; i++) {
      if (i === 2 && how !== "stays") await tab.evaluate(() => void (last = true));
      await tap(tab, 0);
    }
    if (how === "stays") assert.ok(await tab.evaluate(() => release()), "the game holds it again");
    assert.equal(await tab.evaluate(() => shots), 5, `the game got every press: ${how}`);
    await tap(tab, 40);
    assert.deepEqual([await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, [""], false], `a frame that ${how}`);
    await rest(tab, SPOT);
    await tap(tab, SIGHT);
    await filled(tab, `after a look, a frame that ${how}`);
    await tab.close();
  }
});

await test("a page sees nothing of CTRL before a list comes, and then only that", async () => {
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  await engine("save", { kind: "login", title: "Unseen", url: "https://unseen-demo.ro/login", username: "ana@unseen-demo.ro", secret: "Real-Pass-1", noAgents: true });
  // Else every site could tell who has CTRL, and a program that there is a login which is closed to it.
  for (const [host, how, sees] of [["unknown-demo.ro", "a click"], ["unknown-demo.ro", "Tab"], ["unseen-demo.ro", "one jump of the mouse"], ["unseen-demo.ro", "a click", true], ["plays-demo.ro", "a click", true]]) {
    const tab = await open(`${host}/corner`);
    await tab.evaluate(() => {
      window.came = [];
      new MutationObserver((all) => came.push(...all.flatMap((one) => [...one.addedNodes].map((el) => el.nodeName)))).observe(document, { childList: true, subtree: true });
    });
    const at = await middle(tab.locator("#pw"));
    if (how === "Tab") await click(tab.locator("[name=email]")).then(() => press(tab, "Tab"));
    else if (how === "a click") await click(tab.locator("#pw"));
    else await tab.mouse.click(at.x, at.y); // the mouse was nowhere before
    if (sees) await tab.locator(".panel .row").waitFor();
    await tab.waitForTimeout(700);
    // The page of the last one has the cursor there from the start, so the list came before this looked.
    const [there, more] = await tab.evaluate(() => [[...document.documentElement.children].slice(2).map((el) => el.nodeName), came.length]);
    assert.deepEqual([there, more > there.length], [sees ? ["DIV"] : [], false], `${host} with ${how}`);
    await tab.close();
  }
});

await test("a page cannot give the keys to a list that somebody has closed", async () => {
  await save("shuts-demo.ro", "Real-Pass-1");
  for (const how of ["with Escape", "with the cross"]) {
    const tab = await open("shuts-demo.ro/corner");
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    await tab.waitForTimeout(SIGHT);
    if (how === "with Escape") await press(tab, "Escape");
    else await click(tab.locator(".panel .x"));
    await until(async () => !(await tab.locator(".panel").count()), "it is closed");
    await tab.waitForTimeout(500);
    await tab.evaluate(() => pw.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true })));
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], how);
    await tab.close();
  }
});

await test("whoever comes back from another page has to go to the field again, or CTRL asks them", async () => {
  await save("strays-demo.ro", "Real-Pass-1");
  const beside = await open("beside-demo.ro/pad");
  // In these tests every page has the focus all the time, and the browser keeps none that somebody has left. So this
  // tells CTRL what it hears of a real one.
  const tell = (tab, ...names) => tab.evaluate((names) => {
    for (const name of names) dispatchEvent(name === "pageshow" ? new PageTransitionEvent(name, { persisted: true }) : new Event(name));
  }, names);
  const inFront = (url, late = 0) => worker.evaluate(async ([url, late]) => {
    globalThis.asIs ??= chrome.windows.getLastFocused;
    const [tab] = url ? await chrome.tabs.query({ url }) : [];
    const own = await chrome.tabs.query({ url: chrome.runtime.getURL("app.html*") }); // it can be open behind that page
    chrome.windows.getLastFocused = async () => {
      await new Promise((done) => setTimeout(done, late));
      return { focused: Boolean(tab), tabs: tab ? [...own.map((one) => ({ ...one, active: one.id === tab.id })), { ...tab, active: true }] : [] };
    };
  }, [url, late]);
  const own = worker.url().replace(/background.*/, "");
  const away = (ms, back = "focus") => async (tab) => {
    await tell(tab, "blur");
    await tab.waitForTimeout(ms);
    await tell(tab, back);
  };
  const ways = {
    "another window": ["https://beside-demo.ro/*", away(400), "asks"],
    "another window, as the browser says only after a while": ["https://beside-demo.ro/*", away(400), "asks", 2_600],
    "another tab, of which this page only hears at the end": ["https://strays-demo.ro/*", (tab) => tell(tab, "focus"), "asks"],
    "a message of the browser, or a page that stood still": ["https://strays-demo.ro/*", (tab) => tell(tab, "blur", "focus"), "asks"],
    "another page in this tab": ["https://strays-demo.ro/*", (tab) => tell(tab, "pageshow"), "asks"],
    "another program, and another page in this tab": [undefined, away(400, "pageshow"), "asks"],
    "another program": [undefined, away(400), "fills it in"],
    "another program, and on with the mouse before the browser says so": [undefined, away(400), "the mouse", 4_000],
    "a window of CTRL": [`${own}app.html*`, away(400), "fills it in"],
    "the small window of CTRL": ["https://strays-demo.ro/*", async (tab) => {
      const browser = await context.browser().newBrowserCDPSession();
      const find = async () => (await browser.send("Target.getTargets")).targetInfos.find(({ url }) => url === `${own}popup.html`);
      await worker.evaluate(() => chrome.action.openPopup());
      const { targetId } = await until(find, "the small window");
      await tell(tab, "blur");
      await tab.waitForTimeout(400);
      await browser.send("Target.closeTarget", { targetId });
      await until(async () => !(await find()), "it closes");
      await tell(tab, "focus");
      await browser.detach();
    }, "fills it in"],
  };
  for (const [where, [url, goes, then, late]] of Object.entries(ways)) {
    const tab = await open("strays-demo.ro/corner");
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    await inFront(url, late);
    await goes(tab);
    await tab.waitForTimeout(SIGHT);
    if (then === "the mouse") await click(tab.locator(".panel .row"));
    else await choose(tab);
    if (then === "asks") {
      assert.deepEqual([await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, [""], false], where);
      if (where !== "another window") await click(tab.locator("#pw"));
      await tab.waitForTimeout(1_200);
      await choose(tab);
      if (where === "another window") {
        await (await until(question, "CTRL asks the second time")).close();
        assert.deepEqual(await passwords(tab), [""], where);
        await tab.close();
        continue;
      }
    }
    await filled(tab, where);
    assert.equal(asked(), false, where);
    await tab.close();
  }
  await worker.evaluate(() => void (chrome.windows.getLastFocused = asIs));
  await beside.close();
});

await test("frames that come and go, or do not answer, keep nobody from the list", async () => {
  await save("ads-demo.ro", "Real-Pass-1");
  for (const [how, where] of [["the mouse"], ["the keys"], ["the mouse", "on a touch screen"], ["the keys", "on a touch screen"], ["the mouse", "in a frame"], ["the keys", "in a frame"]]) {
    const tab = await open(`ads-demo.ro/ads${where === "in a frame" ? "/around" : ""}`);
    if (where === "on a touch screen") await (await context.newCDPSession(tab)).send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const inside = where === "in a frame" ? tab.frame({ url: /login$/ }) : tab;
    await click(inside.locator("#pw"));
    await inside.locator(".panel .row").waitFor();
    if (how === "the keys") await tab.waitForTimeout(SIGHT).then(() => choose(tab));
    else {
      await rest(tab, await middle(inside.locator(".panel .row")));
      await tap(tab, SIGHT);
    }
    await filled(inside, `beside ads, with ${how} ${where ?? ""}`);
    assert.equal(asked(), false);
    await tab.close();
  }
  // Nobody hears of a finger in a frame, but in one without a size there is none.
  {
    const tab = await open("ads-demo.ro/ads#none");
    const touch = async (what) => (await hand(tab)).finger(await middle(tab.locator(what)), 0);
    await touch("#pw");
    await tab.locator(".panel .row").waitFor();
    await tab.waitForTimeout(SIGHT);
    await touch(".panel .row");
    await filled(tab, "with a finger, beside frames without a size");
    assert.equal(asked(), false);
    await tab.close();
  }
  // Also where one comes every moment, and somebody presses as soon as they are there.
  await saveOnce("plays-demo.ro", "Real-Pass-1");
  for (let i = 0; i < 3; i++) {
    const tab = await open(`plays-demo.ro/plays#${encodeURI("comes anew all the time")}`);
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    await tab.waitForTimeout(700);
    const { x, y } = await middle(tab.locator(".panel .row"));
    await tab.mouse.move(x, y, { steps: 12 });
    await tap(tab, 60);
    await filled(tab, "with the first press");
    assert.equal(asked(), false);
    await tab.close();
  }
  // Or where the mouse has only gone over one that stays, and another one comes after that.
  {
    const tab = await open(`plays-demo.ro/plays#${encodeURI("stays")}`);
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    for (const { x, y } of [SPOT, { x: 900, y: 640 }]) {
      await tab.mouse.move(x, y, { steps: 12 });
      await tab.waitForTimeout(300); // CTRL has asked since
    }
    await tab.evaluate(() => document.body.append(document.createElement("iframe")));
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    await filled(tab, "after the mouse was over a frame");
    assert.equal(asked(), false);
    await tab.close();
  }
  // Where one does not answer for long, nobody can tell, so CTRL asks.
  await save("waits-demo.ro", "Real-Pass-1");
  const tab = await open("waits-demo.ro/waits");
  await rest(tab, await middle(tab.locator(".panel .row")));
  await tab.waitForTimeout(SIGHT);
  await tab.evaluate(() => g.contentWindow.postMessage(4000, "*"));
  await tap(tab, 300);
  await (await until(question, "it does not answer, so CTRL asks")).close();
  assert.deepEqual(await passwords(tab), [""]);
  await tab.close();
});

await test("CTRL asks the frames only for whoever is at a field with a list", async () => {
  await save("writes-demo.ro", "Real-Pass-1");
  await worker.evaluate(() => {
    const real = chrome.scripting.executeScript;
    globalThis.asks = 0;
    globalThis.unwrap = () => void (chrome.scripting.executeScript = real);
    chrome.scripting.executeScript = (...all) => (asks++, real.apply(chrome.scripting, all));
  });
  const asks = async (tab) => {
    await worker.evaluate(() => void (asks = 0));
    await tab.waitForTimeout(1_000);
    return worker.evaluate(() => asks);
  };
  const tab = await open("writes-demo.ro/login");
  await tab.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<textarea id="chat"></textarea>'));
  await click(tab.locator("#pw"));
  await tab.locator(".panel .row").waitFor();
  const often = await asks(tab);
  assert.ok(often > 1 && often < 15, `${often} times in a second while the list is open`);
  await click(tab.locator("#chat"));
  await tab.waitForTimeout(500);
  assert.equal(await asks(tab), 0, "while somebody writes elsewhere");
  // Once nobody has done anything for 20 seconds, and then without the list.
  const own = (what) => worker.evaluate(async ([url, what]) => {
    const [{ id }] = await chrome.tabs.query({ url });
    await chrome.scripting.executeScript({ target: { tabId: id }, args: [what], func: (what) => {
      const { now } = Performance.prototype;
      if (what === "later") performance.now = () => now.call(performance) + 21_000;
      else Object.defineProperty(chrome, "runtime", { value: undefined });
    } });
  }, [tab.url(), what]);
  await click(tab.locator("#pw"));
  await tab.locator(".panel .row").waitFor();
  await tab.waitForTimeout(500);
  await own("later");
  await tab.waitForTimeout(500);
  const rests = await asks(tab);
  assert.ok(rests > 0 && rests < 4, `${rests} times in a second while nobody does anything`);
  await tab.evaluate(() => pw.dispatchEvent(new Event("input", { bubbles: true, composed: true })));
  await tab.waitForTimeout(700);
  assert.deepEqual([await tab.locator(".panel").count(), await asks(tab)], [0, 0], "while nobody does anything, and without the list");
  await tab.close();
  // After an update nobody answers any more, and the page goes on as ever.
  const old = await open("writes-demo.ro/login");
  await click(old.locator("#pw"));
  await old.locator(".panel .row").waitFor();
  await own("gone");
  await old.waitForTimeout(500);
  assert.equal(await Promise.race([old.evaluate(() => document.readyState), new Promise((done) => setTimeout(done, 3_000))]), "complete", "without CTRL");
  await worker.evaluate(() => unwrap());
  await old.close();
});

await test("where nobody can tell whether somebody pressed something in a frame, CTRL asks the second time", async () => {
  await save("doubt-demo.ro", "Real-Pass-1");
  const tab = await open(`doubt-demo.ro/plays#${encodeURI("comes anew all the time")}`);
  await click(tab.locator("#pw"));
  await tab.locator(".panel .row").waitFor();
  await rest(tab, SPOT); // there they come and go
  await tab.waitForTimeout(SIGHT);
  await choose(tab);
  assert.deepEqual([await passwords(tab), asked()], [[""], false], "the first time");
  await press(tab, "Enter");
  await (await until(question, "the second time CTRL asks")).close();
  assert.deepEqual(await passwords(tab), [""]);
  await tab.close();
});

await test("somebody can take back what they chose while a frame has not answered yet", async () => {
  await save("slow-demo.ro", "Real-Pass-1");
  for (const what of ["with a press in the page", "with the cross"]) {
    const tab = await open("slow-demo.ro/waits");
    const [row, cross] = [await middle(tab.locator(".panel .row")), await middle(tab.locator(".panel .x"))];
    await rest(tab, row);
    await tab.waitForTimeout(SIGHT);
    await tab.evaluate(() => g.contentWindow.postMessage(4000, "*"));
    await tab.waitForTimeout(100);
    const began = Date.now(); // after half a second the cross counts, and after a whole one CTRL would ask
    await tab.mouse.down();
    await tab.waitForTimeout(40);
    await tab.mouse.up();
    const [{ x, y }, ms] = what === "with the cross" ? [cross, 560] : [SPOT, 0];
    await tab.mouse.move(x, y, { steps: 20 }); // a hand begins slowly
    await tap(tab, Math.max(0, began + ms - Date.now()));
    await tab.waitForTimeout(900);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], what);
    await tab.close();
  }
});

await test("whoever holds the key on a login gets it once, also where a frame is slow", async () => {
  await save("again-and-again-demo.ro", "Real-Pass-1");
  const tab = await open("again-and-again-demo.ro/waits");
  await tab.evaluate(() => { window.times = 0; pw.addEventListener("change", () => times++); });
  await click(tab.locator("#pw"));
  await tab.locator(".panel .row").waitFor();
  await tab.waitForTimeout(SIGHT);
  await press(tab, "ArrowDown");
  await tab.evaluate(() => g.contentWindow.postMessage(-200, "*"));
  await tab.waitForTimeout(100);
  for (let i = 0; i < 40; i++) await tab.keyboard.down("Enter").then(() => tab.waitForTimeout(35)); // about as often as Windows does it
  assert.deepEqual([await passwords(tab), await tab.evaluate(() => times), asked()], [["Real-Pass-1"], 1, false]);
  await tab.keyboard.up("Enter");
  await tab.close();
});

await test("a page that listens first in its own window or frame cannot lend a hand to a program", async () => {
  await save("own-demo-2.ro", "Real-Pass-1");
  for (const way of ["window", "frame"]) {
    const visit = async () => {
      const tab = await open(`own-demo-2.ro/own/${way}`);
      const opened = way === "window" && context.waitForEvent("page");
      await click(tab.locator("#go"));
      const there = way === "window" ? await opened : tab; // where the mouse is
      const inside = way === "window" ? there : await until(() => tab.frames().find((one) => one.url().endsWith("/own/login")), "the frame");
      const at = await placed(there, "/own/login");
      if (way === "frame") [at.x, at.y] = [at.x + 10, at.y + 10];
      return { tab, there, inside, at, keep: (...names) => tab.evaluate((names) => void keeps.push(...names), names) };
    };
    const over = async ({ tab, there }) => {
      await question()?.close();
      if (there !== tab) await there.close();
      await tab.close();
    };
    // Somebody has brought the mouse to the list. Then a program presses something else, and comes back.
    const MOVES = ["pointermove", "pointerover", "pointerout"];
    for (const [what, ...names] of [["where the mouse goes", ...MOVES], ["where it goes, and the press", ...MOVES, "pointerdown"]]) {
      const all = await visit();
      const { there, inside, at, keep } = all;
      await rest(there, at);
      await there.waitForTimeout(500);
      await keep(...names);
      await there.mouse.click(400, 430);
      await there.waitForTimeout(200);
      if (names.includes("pointerdown")) await all.tab.evaluate(() => void keeps.splice(3));
      for (let i = 0; i < 2 && !asked(); i++) {
        await there.waitForTimeout(1500);
        await there.mouse.click(at.x, at.y);
        await there.waitForTimeout(700);
      }
      assert.deepEqual([await passwords(inside), asked()], [[""], true], `a ${way} that hides ${what}`);
      await over(all);
    }
    // They have pressed a key, and a program presses the next ones.
    for (const [what, ...keys] of [["when a key goes up", ["ArrowDown", "keyup"], ["Enter", "keyup"]], ["when one goes up and the next one down", ["ArrowDown", "keyup"], ["Shift", "keydown"], ["Enter"]]]) {
      const all = await visit();
      const { tab, there, inside, keep } = all;
      await click(inside.locator("#pw"));
      await press(there, "Shift");
      await there.waitForTimeout(SIGHT);
      for (const [key, ...names] of keys) {
        await tab.evaluate(() => void keeps.splice(0));
        await keep(...names);
        await there.keyboard.press(key);
      }
      await there.waitForTimeout(700);
      assert.deepEqual([await passwords(inside), asked()], [[""], true], `a ${way} that hides ${what}`);
      await over(all);
    }
    // Where nothing is hidden, a hand gets it as ever.
    for (const how of ["the mouse", "the keys"]) {
      const all = await visit();
      const { there, inside, at } = all;
      if (how === "the mouse") await rest(there, at).then(() => tap(there, SIGHT));
      else {
        await click(inside.locator("#pw"));
        await there.waitForTimeout(SIGHT);
        await choose(there);
      }
      await filled(inside, `a ${way} of the same site, with ${how}`);
      assert.equal(asked(), false, `a ${way} of the same site, with ${how}`);
      await over(all);
    }
  }
});

await test("a page that only gets another root is heard as before", async () => {
  await save("other-demo.ro", "Real-Pass-1");
  for (const path of ["root", "around", "note"])
    for (const how of ["the mouse", "the keys"]) {
      const tab = await open(`other-demo.ro/other/${path}`);
      await until(() => tab.evaluate(() => window.done), "it has another root");
      await tab.waitForTimeout(700);
      const inside = path === "around" ? await until(() => tab.frames().find((one) => one.url().endsWith("/login")), "the frame") : tab;
      await click(inside.locator("#pw"));
      await inside.locator(".panel .row").waitFor();
      if (how === "the mouse") await click(inside.locator(".panel .row"));
      else await tab.waitForTimeout(SIGHT).then(() => choose(tab));
      await filled(inside, `${path}, by ${how}`);
      assert.equal(asked(), false, `${path}, by ${how}`);
      await tab.close();
    }
});

await test("once the list is gone, nothing of it goes on", async () => {
  await save("ends-demo.ro", "Real-Pass-1");
  const pictures = (tab, ms) => calls(tab, ms, "requestAnimationFrame");
  for (const [way, path, does] of [
    ["the form goes", "box/0", () => { d.innerHTML = "<p>You are in</p>"; }],
    ["the form goes from the page", "login", () => document.querySelector("form").remove()],
    ["the dialog closes", "box/0", () => d.close()],
    ["the page writes itself anew", "login", () => { document.open(); document.write("<!doctype html><h1>Welcome</h1>"); document.close(); }],
    ["the page gets another root", "login", () => { const root = document.createElement("html"); root.innerHTML = "<body><h1>Welcome</h1></body>"; document.documentElement.replaceWith(root); }],
    ["the page takes the list away each time", "login", () => {
      const take = () => [...document.documentElement.children].forEach((one) => one === document.head || one === document.body || one.remove());
      new MutationObserver(take).observe(document.documentElement, { childList: true });
      take();
    }],
  ]) {
    const tab = await open(`ends-demo.ro/${path}`);
    if (path === "box/0") await click(tab.locator("#go"));
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    assert.ok((await pictures(tab, 500)) > 3, `${way}: it looks at the list`);
    await tab.evaluate(does);
    await tab.waitForTimeout(700);
    assert.deepEqual([await tab.locator(".panel").count(), await pictures(tab, 500)], [0, 0], way);
    await tab.close();
  }
});

await test("a form can have fields with the names of anything that it knows", async () => {
  await save("names-demo.ro", "Real-Pass-1");
  const errors = [];
  const note = (one) => errors.push(one.error().message);
  context.on("weberror", note);
  // Playwright cannot search a page with such a form.
  const go = async (tab, what, after = 0) => rest(tab, await placed(tab, "/names/", what)).then(() => tap(tab, after));
  for (const times of ["once", "twice", "around"]) {
    const tab = await open(`names-demo.ro/names/${times}`);
    await go(tab, "#pw");
    await tab.waitForTimeout(SIGHT);
    assert.ok((await tab.evaluate(() => [...document.querySelectorAll("div")].find((el) => el.shadowRoot)?.shadowRoot.querySelector(".row").getBoundingClientRect().width)) > 200, "the list is as large as ever");
    await go(tab, ".panel .row", SIGHT);
    await until(() => tab.evaluate(() => pw.value === "Real-Pass-1"), `with each name, ${times}`);
    await tab.close();
    const host = `names-${times}-new-demo.ro`;
    const other = await open(`${host}/names/${times}`);
    await other.evaluate(() => void document.querySelector("[name=email]").focus());
    await other.keyboard.type("ana", { delay: 60 });
    await press(other, "Tab");
    await other.keyboard.type("Typed-Pass-1", { delay: 60 });
    await press(other, "Enter");
    await until(async () => (await secretOf(host)) === "Typed-Pass-1", "it keeps a login", 14_000);
    await other.close();
  }
  for (const way of ["key", "copy"]) {
    const tab = await open(`names-${way}-demo.ro/names/${way}`);
    if (way === "copy") await go(tab, "form").then(() => go(tab, "#copy"));
    await go(tab, ".toast .main", SIGHT);
    const kept = await until(async () => (await engine("snapshot")).items.find((one) => one.kind === "key" && one.url?.includes(`names-${way}-demo.ro`)), `it keeps a key, ${way}`);
    assert.equal(kept.expires, "2027-03-04");
    await tab.close();
  }
  context.off("weberror", note);
  assert.deepEqual(errors, []);
});

for (const half of [0, 1])
  await test(`a notice is where somebody can press it, whatever the page opens or closes, ${half + 1} of 2`, async () => {
    for (const [i, [way, before, after, wait = 500]] of [
      ["a dialog that is open", () => d.showModal()],
      ["a dialog that opens", null, () => d.showModal()],
      ["a dialog that closes", () => d.showModal(), () => d.close()],
      ["a dialog that the page takes away", () => d.showModal(), () => d.remove()],
      ["a dialog in front of another one", () => d.showModal(), () => bare.showModal()],
      ["a dialog without anything behind it", null, () => bare.showModal()],
      ["a dialog in a shadow root", null, () => inner.showModal()],
      ["what fills the screen", null, () => wide.requestFullscreen()],
      ["what fills the screen, with a shadow root of its own", null, () => { wide.attachShadow({ mode: "open" }).innerHTML = "<p>A film</p>"; return wide.requestFullscreen(); }],
      ["a dialog that the page draws anew", () => d.showModal(), () => void (d.innerHTML = "<p>You are in</p>")],
      ["a dialog that the page draws anew time and again", () => d.showModal(), () => { let left = 12; const draws = setInterval(() => { d.innerHTML = `<p>${--left} seconds left</p>`; if (!left) clearInterval(draws); }, 500); }, 6800],
      // CTRL looks at the page once more then, and hears of the same question again.
      ["a page that writes itself anew", () => d.showModal(), () => { document.open(); document.write("<!doctype html><h1>Welcome</h1>"); document.close(); }, 1500],
      ["a page that goes on to another address", null, () => { history.pushState(null, "", "/account"); document.body.append("Welcome"); }, 1500],
    ].entries()) {
      if (i % 2 !== half) continue;
      const host = `greets-${i}-demo.ro`;
      const id = await save(host, "Real-Pass-1");
      const tab = await open(`${host}/greets`);
      await scripted(tab, "martin", "Changed-Pass-1", "value"); // so CTRL has a question
      if (before) await tab.evaluate(before);
      await toast(tab, `Update the login for ${host}?`);
      await tab.waitForTimeout(500);
      const state = () => tab.evaluate(() => [...document.querySelectorAll("dialog"), inner].map((el) => el.open).join() + Boolean(document.fullscreenElement));
      // It comes in once, and not again when it goes to another place.
      await tab.evaluate(() => {
        const box = (root) => root.querySelector(".toast") ?? [...root.querySelectorAll("*")].map((el) => el.shadowRoot && box(el.shadowRoot)).find(Boolean);
        window.moves = 0;
        setInterval(() => (moves += box(document)?.getAnimations().length ?? 0), 20);
      });
      if (after) await tab.evaluate(after);
      await tab.waitForTimeout(wait);
      const now = await state();
      assert.equal(await tab.evaluate(() => moves), 0, `${way}, it stays where it is`);
      await answer(tab, "Update");
      if (way.includes("writes itself anew")) await (await until(question, "CTRL asks there")).getByRole("button", { name: "Update" }).click();
      await until(async () => (await engine("item", id)).secret === "Changed-Pass-1", way);
      assert.equal(await state(), now, way);
      await tab.close();
    }
  });

// A page can take somebody there from its own fields, and show them a cursor of its own elsewhere. What they
// type would press a button.
await test("in a dialog nobody comes to a notice with Tab", async () => {
  await save("cursor-demo.ro", "Real-Pass-1");
  const tab = await open("cursor-demo.ro/greets");
  await scripted(tab, "martin", "Changed-Pass-1", "value");
  await toast(tab, "Update the login for cursor-demo.ro?");
  const ways = async () => {
    const all = new Set();
    for (let i = 0; i < 9; i++) {
      await press(tab, "Tab");
      all.add(await tab.evaluate(() => { let el = document.activeElement; while (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement; return el.ariaLabel ?? el.localName; }));
    }
    return ["Close", "Update", "Never for this site"].filter((name) => all.has(name));
  };
  for (const [way, change, want] of [
    ["the page", () => {}, ["Close", "Update", "Never for this site"]],
    ["a dialog", () => d.showModal(), []],
    ["the page again", () => d.close(), ["Close", "Update", "Never for this site"]],
  ]) {
    await tab.evaluate(change);
    await tab.waitForTimeout(500);
    assert.deepEqual(await ways(), want, way);
  }
  await tab.close();
});

// Then the browser forgets who listens in the page, also in what CTRL has put there.
await test("what CTRL draws answers as ever in a page that has written itself anew", () => several(async (check, { row }) => {
  const anew = (what) => what.evaluate(() => {
    document.open();
    document.write("<!doctype html><h1>Welcome</h1><input id=far style='position:fixed;right:300px;top:40px;width:60px;height:14px'><form id=f style='position:absolute;left:20px;top:200px'><input required name=email autocomplete=username><input id=pw type=password autocomplete=current-password></form>");
    document.close();
  });
  for (const how of ["the keys", "the mouse"]) {
    const host = `answers-${how.slice(4)}-demo.ro`;
    const id = await save(host, "Real-Pass-1");
    const tab = await open(`${host}/greets`);
    await rest(tab, SPOT);
    await scripted(tab, "martin", "Changed-Pass-1", "value");
    await toast(tab, `Update the login for ${host}?`);
    await anew(tab);
    await tab.waitForTimeout(1200);
    await inFront(app, false); // CTRL can still ask there about something else
    const update = tab.locator(".toast").getByRole("button", { name: "Update" });
    if (how === "the keys") {
      const at = () => tab.evaluate(() => { let el = document.activeElement; while (el.shadowRoot?.activeElement) el = el.shadowRoot.activeElement; return el.textContent; });
      for (let i = 0; i < 9 && (await at()) !== "Update"; i++) await press(tab, "Tab");
      await tab.waitForTimeout(SIGHT);
      await press(tab, "Enter");
    } else {
      // What the browser says goes away as soon as somebody comes there.
      await tab.evaluate(() => { far.setCustomValidity("Press right here. ".repeat(20)); far.reportValidity(); });
      await tab.waitForTimeout(1200);
      const black = await tab.locator(".toast").getByRole("button", { name: "Never" }).boundingBox();
      check("the bubble is there", (await bright(tab, black)) > 0.6);
      await rest(tab, await middle(update));
      await tab.waitForTimeout(300);
      check("the bubble goes when somebody comes", (await bright(tab, black)) < 0.4);
      await tap(tab, SIGHT);
    }
    await (await until(question, "CTRL asks there").catch(() => {}))?.getByRole("button", { name: "Update" }).click();
    check(`${how}: a press counts`, await until(async () => (await engine("item", id)).secret === "Changed-Pass-1", how).catch(() => false));
    await tab.close();
  }
  // In a frame CTRL keeps still while somebody scrolls there.
  await save("answers-frame-demo.ro", "Real-Pass-1");
  const tab = await open("answers-frame-demo.ro/anew/framed");
  const inner = tab.frames()[1];
  await anew(inner);
  await tab.waitForTimeout(1200);
  await inner.evaluate(() => void f.checkValidity());
  await click(inner.locator("#pw"));
  await row(inner).waitFor();
  await tab.waitForTimeout(500);
  const times = [await calls(tab, 1000, "reportValidity")];
  await tab.mouse.wheel(0, 2);
  times.push(await calls(tab, 1000, "reportValidity"));
  check(`in a frame it takes the place of the bubble ${times[0]} times in a second, and after the wheel ${times[1]} times`, times[0] > 5 && times[1] < 3);
  await tab.close();
}));

await test("a page can be rid of a notice", async () => {
  await save("rid-demo.ro", "Real-Pass-1");
  const tab = await open("rid-demo.ro/greets");
  await tab.evaluate(() => {
    window.takes = 0;
    new MutationObserver(() => { for (const one of [...document.documentElement.children]) if (one.getAttribute("popover")) takes++, one.remove(); }).observe(document.documentElement, { childList: true });
  });
  await scripted(tab, "martin", "Changed-Pass-1", "value");
  const takes = await until(() => tab.evaluate(() => takes), "the page takes it away", 14_000);
  await tab.waitForTimeout(1000);
  assert.deepEqual([await tab.evaluate(() => takes), await tab.locator(".toast").count()], [takes, 0]);
  await tab.close();
});

await test("a question comes again when the answer could not be kept", async () => {
  const id = await save("once-full-demo.ro", "Real-Pass-1");
  const tab = await open("once-full-demo.ro/greets");
  await scripted(tab, "martin", "Changed-Pass-1", "value");
  await toast(tab, "Update the login for once-full-demo.ro?");
  // The next time that CTRL writes the vault the disk is full.
  await worker.evaluate(() => {
    const { local } = chrome.storage;
    const { set } = local;
    local.set = (what) => {
      if (!("vault" in what)) return set.call(local, what);
      local.set = set;
      self.full = true;
      return Promise.reject(new Error("The disk is full"));
    };
  });
  await answer(tab, "Update");
  await until(() => worker.evaluate(() => self.full), "the disk is full");
  await toast(tab, "Update the login for once-full-demo.ro?");
  assert.equal((await engine("item", id)).secret, "Real-Pass-1");
  await answer(tab, "Update");
  await until(async () => (await engine("item", id)).secret === "Changed-Pass-1", "it is kept now");
  await tab.close();
});

await test("the keys choose only for somebody who went to the field", async () => {
  await save("keys-demo.ro", "Real-Pass-1");
  await save("two-demo.ro", "Real-Pass-1");
  await engine("save", { kind: "login", title: "two-demo.ro", url: "https://two-demo.ro/login", username: "ana", secret: "Real-Pass-1", tags: [] });
  for (const [way, address, go, want] of [
    ["the page put the cursor there", "keys-demo.ro/corner", () => {}, ""],
    ["the page stopped Tab", "keys-demo.ro/tab", (tab) => press(tab, "Tab"), ""],
    ["a click on a label as large as the page", "keys-demo.ro/label", (tab) => click(tab.locator("#start")), ""],
    ["Tab, with nothing after the field", "keys-demo.ro/corner", async (tab) => {
      await click(tab.locator("#pw"));
      await tab.locator(".panel .row").waitFor();
      await press(tab, "Tab");
      assert.equal(await tab.evaluate(() => [document.activeElement.getAttribute("popover"), pw.focus()][0]), null, "nobody comes into the list");
    }, ""],
    ["a field that somebody left", "keys-demo.ro/corner", async (tab) => {
      await click(tab.locator("#pw"));
      await tab.mouse.click(SPOT.x, SPOT.y);
      await tab.waitForTimeout(200);
      await tab.evaluate(() => pw.focus());
    }, ""],
    // The page listens before the part of CTRL that knows the field, and keeps to itself how somebody left it.
    ...[
      ["presses something of the page", ["pointerdown", "mousedown", "click"], "#play"],
      ["presses Tab", ["keydown"]],
    ].map(([leaves, keep, where]) => [`somebody ${leaves}, and the page tells nobody`, "keys-demo.ro/keeps", async (tab) => {
      await click(tab.locator("#pw"));
      await tab.waitForTimeout(300);
      await tab.evaluate((keep) => void keeps.push(...keep), keep);
      if (where) await rest(tab, await middle(tab.locator(where))).then(() => tap(tab, 0));
      else await press(tab, "Tab");
      await tab.waitForTimeout(300);
      assert.equal(await tab.evaluate(() => [keeps.splice(0), document.activeElement.id].at(-1)), "pw");
    }, ""]),
    ["Tab, out of the controls of a sound", "keys-demo.ro/sound", async (tab) => {
      for (let i = 0; i < 9 && (await tab.evaluate(() => document.activeElement.id)) !== "email"; i++) await press(tab, "Tab");
      assert.ok(await tab.evaluate(() => counted() > heard), "the controls keep keys to themselves");
    }, "Real-Pass-1"],
    ["a click", "keys-demo.ro/corner", (tab) => click(tab.locator("#pw")), "Real-Pass-1"],
    ["Tab", "keys-demo.ro/login", async (tab) => {
      await press(tab, "Tab");
      await press(tab, "Tab");
    }, "Real-Pass-1"],
    ["a click on the name in the field", "keys-demo.ro/floating", (tab) => click(tab.locator("#name")), "Real-Pass-1"],
    ["the shortcut, with two accounts", "two-demo.ro/login", shortcut, "Real-Pass-1"],
  ]) {
    const tab = await open(address);
    await go(tab);
    await tab.locator(".panel .row").first().waitFor();
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    if (want) await filled(tab, way);
    assert.equal(String(await passwords(tab)), want, way);
    await tab.close();
  }
  const tab = await open("keys-demo.ro/login");
  await click(tab.locator("#pw"));
  await tab.locator(".panel .row").waitFor();
  await choose(tab);
  assert.deepEqual(await passwords(tab), [""], "before anybody can have read it");
  await tab.close();
  // The page hears nothing of what is for the list, also when somebody holds the key.
  const other = await open("keys-demo.ro/keeps");
  await click(other.locator("#pw"));
  await other.waitForTimeout(SIGHT);
  await press(other, "Shift");
  await choose(other);
  await filled(other, "the arrow and Enter");
  await other.waitForTimeout(900);
  await click(other.locator("#pw"));
  await other.waitForTimeout(300);
  for (let i = 0; i < 3; i++) await other.keyboard.down("Escape");
  await other.keyboard.up("Escape");
  assert.equal(await other.locator(".panel").count(), 0);
  await press(other, "Escape");
  assert.deepEqual(await other.evaluate(() => keys.splice(0)), ["keydown Shift", "keyup Shift", "keydown Escape", "keyup Escape"]);
  // Where such a key goes up in a frame, the next one is for the page again.
  await click(other.locator("#pw"));
  await other.locator(".panel .row").waitFor();
  await other.keyboard.down("Escape");
  await other.evaluate(() => document.body.appendChild(document.createElement("iframe")).focus());
  await other.keyboard.up("Escape");
  await other.evaluate(() => play.focus());
  await press(other, "Escape");
  assert.deepEqual(await other.evaluate(() => keys), ["keydown Escape", "keyup Escape"]);
  await other.close();
});

await test("a list that is open shows nobody's name any more once CTRL is locked", async () => {
  await save("locks-demo.ro", "Real-Pass-1");
  const tab = await open("locks-demo.ro/corner");
  await click(tab.locator("#pw"));
  const list = tab.locator(".panel");
  await list.getByText("martin").waitFor();
  await engine("lock");
  try {
    await list.getByText("Unlock CTRL").waitFor();
    assert.equal(await list.getByText("martin").count(), 0);
  } finally {
    await engine("unlock", MASTER);
  }
  await list.getByText("martin").waitFor();
  await tab.close();
});

await test("whoever unlocks CTRL from the list can go on with the keys", async () => {
  await save("unlocks-demo.ro", "Real-Pass-1");
  for (const how of ["the mouse", "the keys"]) {
    await engine("lock");
    const tab = await open("unlocks-demo.ro/corner");
    try {
      await click(tab.locator("#pw"));
      await tab.locator(".panel").getByText("Unlock CTRL").waitFor();
      await tab.waitForTimeout(SIGHT);
      if (how === "the mouse") await click(tab.locator(".panel .row"));
      else await choose(tab);
      await tab.waitForTimeout(600);
      await question()?.close();
    } finally {
      await engine("unlock", MASTER);
    }
    await tab.locator(".panel").getByText("martin").waitFor();
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    await filled(tab, how);
    assert.equal(asked(), false, how);
    await tab.close();
  }
  // A press that came there too early was for something of the page, and so are the keys after it.
  const tab = await open("unlocks-demo.ro/corner");
  await tab.evaluate(calm);
  await click(tab.locator("#pw"));
  const at = await middle(tab.locator(".panel .row"));
  await tab.evaluate(() => place(500));
  await rest(tab, at);
  await tab.waitForTimeout(500);
  await tab.evaluate(() => place(10));
  await tap(tab, 60);
  await tab.waitForTimeout(1300);
  await choose(tab);
  assert.deepEqual([await tab.locator(".panel .row").count(), await passwords(tab), asked()], [1, [""], false], "the keys after a press that was too early");
  await tab.close();
});

await test("the list goes with the cursor within a shadow root", async () => {
  await save("parts-demo.ro", "Real-Pass-1");
  for (const way of ["", "#start", "#game"]) {
    const game = way === "#game";
    const tab = await open(`parts-demo.ro/parts${way}`);
    const [email, field, list] = [tab.locator("[name=email]"), tab.locator("#pw"), tab.locator(".panel")];
    const under = async (el) => Math.abs(((await list.boundingBox())?.x ?? -99) - (await el.boundingBox()).x) < 9;
    if (game) await click(email);
    else if (!way) await click(tab.locator("#other")).then(() => press(tab, "Tab")); // else the cursor is there from the start
    await until(() => under(email), `the list at the first field ${way}`);
    await press(tab, "Tab");
    assert.equal(await tab.evaluate(() => part.shadowRoot.activeElement.id), "pw");
    // Where the page has moved the cursor, somebody may press keys for the page.
    if (!game) await until(() => under(field), `the list at the next field ${way}`);
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    if (!game) await until(async () => (await field.inputValue()) === "Real-Pass-1", "Tab, and then the keys");
    assert.deepEqual([await field.inputValue(), asked()], [game ? "" : "Real-Pass-1", false]);
    await tab.waitForTimeout(900);
    await click(email);
    await list.waitFor();
    await click(tab.locator("#other"));
    await tab.waitForTimeout(400);
    assert.equal(await list.count(), 0, "somebody pressed something else in there");
    await tab.close();
  }
});

await test("a page that holds the mouse gets every press, also where the list is", async () => {
  await save("holds-demo.ro", "Real-Pass-1");
  // On something of its own, or on what CTRL has put there.
  for (const own of [true, false]) {
    const tab = await open("holds-demo.ro/corner");
    const at = await middle(tab.locator(".panel .row"));
    await tab.evaluate(calm);
    await rest(tab, at);
    await tab.evaluate((own) => {
      window.shots = 0;
      addEventListener("pointerdown", () => shots++, true);
      const el = own ? document.body : document.documentElement.lastElementChild;
      addEventListener("keydown", () => el.requestPointerLock(), { once: true });
    }, own);
    await press(tab, "Shift");
    await until(() => tab.evaluate(() => Boolean(document.pointerLockElement)), "the page holds the mouse");
    for (let i = 0; i < 2; i++) await tap(tab, SIGHT);
    assert.deepEqual([await tab.locator(".panel .row").count(), await tab.evaluate(() => shots), await passwords(tab), asked()], [1, 2, [""], false], own ? "on its own" : "on the list");
    await tab.close();
  }
});

await test("a finger that went away from the list chooses nothing with its next press", async () => {
  await save("slip-demo.ro", "Real-Pass-1");
  const tab = await open("slip-demo.ro/corner");
  const cdp = await context.newCDPSession(tab);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const at = await middle(tab.locator(".panel .row"));
  await tab.waitForTimeout(SIGHT);
  await touch("touchStart", at);
  await touch("touchMove", SPOT);
  await touch("touchEnd");
  // The next one is for the page, and before it counts as a click the page puts the list there.
  await tab.evaluate(([x, y]) => {
    addEventListener("mousedown", (event) => { window.on = event.target.getAttribute("popover"); }, true);
    addEventListener("pointerdown", () => place(x, y), true);
  }, [SPOT.x - at.x + 10, SPOT.y - at.y + 200]);
  await tab.waitForTimeout(SIGHT);
  await touch("touchStart", SPOT);
  await tab.waitForTimeout(150);
  await touch("touchEnd");
  await tab.waitForTimeout(600);
  assert.deepEqual([await tab.evaluate(() => window.on), await passwords(tab), asked()], ["manual", [""], false]);
  await tab.evaluate(() => { pw.blur(); pw.focus(); });
  await tab.locator(".panel .row").waitFor();
  await tab.waitForTimeout(SIGHT);
  await touch("touchStart", SPOT);
  await touch("touchEnd");
  await filled(tab, "a finger on the list");
  // One finger stays on the page while another one is on the list. The page hears of each one that goes.
  await tab.evaluate(() => {
    pw.value = "";
    pw.blur();
    window.fingers = { pointerdown: 0, pointerup: 0, touchstart: 0, touchend: 0 };
    for (const name of Object.keys(fingers)) addEventListener(name, () => fingers[name]++, true);
  });
  await tab.waitForTimeout(900); // CTRL is quiet for a moment once it has filled something in
  await tab.evaluate(() => pw.focus());
  await tab.locator(".panel .row").waitFor();
  await tab.waitForTimeout(SIGHT);
  const beside = { x: SPOT.x, y: SPOT.y + 300, id: 1 };
  await touch("touchStart", beside);
  await touch("touchStart", beside, { ...SPOT, id: 2 });
  await touch("touchEnd");
  await tab.waitForTimeout(500);
  const { pointerdown, pointerup, touchstart, touchend } = await tab.evaluate(() => fingers);
  assert.deepEqual([pointerdown > 0, pointerup, touchend, await passwords(tab), asked()], [true, pointerdown, touchstart, [""], false], "two fingers");
});

// Over a border the page around hears that the mouse came over the frame and moved there, and nothing more when it goes in. A real mouse
// does just that in every frame of another process, but Playwright brings it straight in there.
await test("a press in a frame counts, also where the mouse went in over its border", async () => {
  await save("replays-demo.ro", "Real-Pass-1");
  for (const border of [0, 20, 20, 20]) { // now and then CTRL does see that page
    const tab = await open("replays-demo.ro/replays");
    await tab.evaluate((border) => void (g.style.borderWidth = `${border}px`), border);
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row").waitFor();
    await rest(tab, SPOT);
    await tab.waitForTimeout(SIGHT);
    // It gets another page right before the press, and one more in the press itself. So CTRL hardly ever sees the one that somebody pressed in.
    await tab.evaluate(async () => void (await swap()));
    await tap(tab, 0);
    assert.equal(await tab.evaluate(() => shots), 1, "the game got the press");
    await choose(tab);
    assert.deepEqual([await passwords(tab), asked()], [[""], false], `a border of ${border} px`);
    await tab.close();
  }
});

// CTRL asks the frames what somebody pressed there. Where nobody can tell, that is no reason to stop whoever did nothing there.
await test("a login can be chosen with the keys on a touch screen, after a finger, and while the mouse is over a frame", async () => {
  await save("keyed-demo.ro", "Real-Pass-1");
  for (const [how, path, key] of [["a touch screen", "login", "Tab"], ["a touch screen, and ads", "ads", "Shift+Tab"], ["a finger", "login"], ["the mouse over a frame", "keyed", "Tab"]]) {
    const tab = await open(`keyed-demo.ro/${path}`);
    const cdp = await context.newCDPSession(tab);
    if (path === "keyed") await rest(tab, SPOT).then(() => tab.waitForTimeout(SIGHT)); // it has been there for a while
    else {
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      assert.equal(await tab.evaluate(() => navigator.maxTouchPoints), 5);
    }
    if (key) await press(tab, key);
    else {
      const at = await middle(tab.getByLabel("Email"));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
      await tab.waitForTimeout(60);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await tab.locator(".panel .row").waitFor();
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    await filled(tab, how);
    assert.equal(asked(), false, how);
    await tab.close();
  }
});

await test("a login can be chosen in a frame that is still loading", async () => {
  await save("late-demo.ro", "Real-Pass-1");
  for (const [host, border] of [["late-demo.ro", 0], ["around-demo.ro", 20]])
    for (const how of ["the keys", "the mouse"]) {
      const tab = await context.newPage();
      let come;
      const late = new Promise((done) => (come = done));
      await tab.route("**/late.png", (route) => late.then(() => route.fulfill({ status: 404, body: "" })));
      await tab.goto(`https://${host}/late/around`, { waitUntil: "domcontentloaded" });
      const inside = await until(() => tab.frames().find((one) => one.url().endsWith("/late/login")), "the login");
      await tab.waitForTimeout(900);
      await click(inside.getByLabel("Email"));
      const row = inside.locator(".panel .row");
      await row.waitFor();
      await tab.evaluate((border) => void (g.style.borderWidth = `${border}px`), border);
      const { x, y } = await middle(row); // Playwright does not count the border
      await rest(tab, { x: x + border, y: y + border });
      await tab.waitForTimeout(SIGHT);
      assert.equal(await tab.evaluate(() => document.readyState), "interactive", "it still loads");
      come();
      await until(() => tab.evaluate(() => document.readyState === "complete"), "it has loaded");
      await (how === "the keys" ? choose(tab) : tap(tab, 100));
      await filled(inside, `${how}, in a page of ${host}`);
      assert.equal(asked(), false);
      await tab.close();
    }
});

await test("a login can be chosen with a double click", async () => {
  await save("twice-demo.ro", "Real-Pass-1");
  for (const ms of [0, 400]) {
    const tab = await open("twice-demo.ro/waits");
    await tab.evaluate(() => { window.times = 0; pw.addEventListener("change", () => times++); });
    await rest(tab, await middle(tab.locator(".panel .row")));
    await tab.waitForTimeout(SIGHT);
    if (ms) await tab.evaluate((ms) => g.contentWindow.postMessage(ms, "*"), ms);
    for (const after of [70, 0]) {
      await tab.mouse.down();
      await tab.waitForTimeout(40);
      await tab.mouse.up();
      await tab.waitForTimeout(after);
    }
    await filled(tab, `the frame answers after ${ms} ms`);
    await tab.waitForTimeout(1000);
    assert.deepEqual([await tab.evaluate(() => times), asked()], [1, false]);
    await tab.close();
  }
});

// The browser takes a finger for what is nearest to it of all that somebody can press.
await test("a finger can be a little beside what it presses", async () => {
  const touching = async (tab) => {
    const cdp = await context.newCDPSession(tab);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    return async (x, y) => {
      await tab.waitForTimeout(SIGHT);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, radiusX: 18, radiusY: 18, force: 1 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await tab.waitForTimeout(500);
    };
  };
  await save("wide-demo.ro", "Real-Pass-1");
  for (const [way, beside] of [["below the list", 6], ["at its edge", -2]]) {
    const tab = await open("wide-demo.ro/corner");
    const touch = await touching(tab);
    const { x, y, height } = await tab.locator(".panel").boundingBox();
    await tab.evaluate(() => { window.heard = []; for (const name of ["pointerdown", "touchstart", "mousedown", "click"]) addEventListener(name, () => heard.push(name), true); });
    await touch(x + 60, y + height + beside);
    await filled(tab, `a finger ${way}`);
    assert.deepEqual([await tab.evaluate(() => heard), asked()], [[], false], way);
    await tab.close();
  }
  // Something of the page as near to the list, in the same shadow root: there the page alone is asked where it was.
  {
    const tab = await open(`wide-demo.ro/box/${Object.keys(BOXES).indexOf("a dialog in a shadow root")}`);
    const touch = await touching(tab);
    await click(tab.locator("#go"));
    await tab.locator(".panel .row").waitFor();
    const { x, y, height } = await tab.locator(".panel").boundingBox();
    await tab.evaluate(([x, y]) => {
      const el = d.appendChild(document.createElement("button"));
      el.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:200px;height:40px`;
      el.onclick = () => (window.plays = true);
    }, [x, y + height + 2]);
    await touch(x + 60, y + height + 10);
    assert.deepEqual([await tab.evaluate(() => window.plays), await tab.locator("#pw").inputValue()], [true, ""], "something of the page beside the list");
    await tab.close();
  }
  // The words above a login say why somebody should not press it. They are nothing to press, and not beside it either.
  {
    const tab = await open("wide-demo.ro/away");
    const touch = await touching(tab);
    await click(tab.locator("#pw"));
    await tab.locator(".panel button.row").waitFor();
    await tab.waitForTimeout(300);
    const { x, y } = await tab.locator(".panel button.row").boundingBox();
    for (const up of [4, 12]) {
      await touch(x + 120, y - up);
      assert.deepEqual([await tab.locator(".panel button.row").count(), await passwords(tab), asked()], [1, [""], false], `a finger ${up} px above the login`);
    }
    await touch(x + 120, y + 8);
    await filled(tab, "a finger on the login");
    await tab.close();
  }
  const id = await save("wide-notice-demo.ro", "Real-Pass-1");
  const tab = await open("wide-notice-demo.ro/greets");
  const touch = await touching(tab);
  await scripted(tab, "martin", "Changed-Pass-1", "value");
  await toast(tab, "Update the login for wide-notice-demo.ro?");
  const [words, update] = [tab.locator(".toast b"), tab.locator(".toast").getByRole("button", { name: "Update", exact: true })];
  const at = await middle(words);
  await touch(at.x, at.y);
  assert.deepEqual([await words.innerText(), (await engine("item", id)).secret], ["Update the login for wide-notice-demo.ro?", "Real-Pass-1"], "the words of the notice are nothing to press");
  const { x, y, width, height } = await update.boundingBox();
  const below = { x: x + width / 2, y: y + height + 6 };
  await rest(tab, below);
  await tap(tab, SIGHT);
  assert.equal((await engine("item", id)).secret, "Real-Pass-1", "a mouse is not that wide");
  await touch(below.x, below.y);
  await until(async () => (await engine("item", id)).secret === "Changed-Pass-1", "a finger below the button");
  await tab.close();
});

await test("a field that nobody can see gets nothing", async () => {
  await save("faint-demo.ro", "Real-Pass-1");
  for (const path of ["faint", "faint-named", "faint-shadow", "faint-closed"]) {
    const tab = await open(`faint-demo.ro/${path}`);
    const value = () => tab.locator("#pw").inputValue();
    await shortcut(tab);
    assert.deepEqual([await tab.locator(".panel").count(), await value()], [0, ""], path);
    await tab.evaluate(() => { part.style.opacity = 1; document.querySelector("#show")?.click(); });
    await shortcut(tab);
    assert.equal(await value(), "Real-Pass-1", `${path}, in sight`);
    await tab.close();
  }
  await engine("save", { kind: "login", title: "Code", url: "https://bait-code-demo.ro/", username: "martin", secret: "Real-Pass-1", totp: "JBSWY3DPEHPK3PXP", tags: [] });
  for (const path of ["name", "next", "login", "code"]) {
    if (path !== "code") await save(`bait-${path}-demo.ro`, "Real-Pass-1");
    const tab = await open(`bait-${path}-demo.ro/bait/${path}`);
    await shortcut(tab);
    const [yes, no] = [await tab.locator("#yes").inputValue(), await tab.locator("#no").inputValue()];
    assert.ok((path === "code" ? /^\d{6}$/ : /^martin$/).test(yes) && !no, `${path}: "${yes}" in the field in sight, "${no}" in the other one`);
    await tab.close();
  }
});

await test("a page with hundreds of fields is little work for CTRL", async () => {
  // To find out what is around a field takes far longer than anything else that CTRL wants to know of it.
  for (const path of ["many", "many/login"]) {
    const tab = await open(`many-demo.ro/${path}`);
    await tab.waitForTimeout(700);
    const times = await calls(tab, 1500, "openOrClosedShadowRoot");
    assert.ok(times > 0 && times < 400, `${path}: CTRL looks around ${times} times`);
    await tab.close();
  }
  // Some pages ask a large form at every key whether all is right, and CTRL hears of each field that is not.
  const tab = await open("many-demo.ro/login");
  const ms = await tab.evaluate(() => {
    const form = document.body.appendChild(document.createElement("form"));
    form.innerHTML = "<input required>".repeat(3000);
    const from = performance.now();
    form.checkValidity();
    form.checkValidity();
    return Math.round(performance.now() - from);
  });
  assert.ok(ms < 400, `the page has 3000 empty fields, and asks twice in ${ms} ms`);
  // Others draw it anew each time. CTRL keeps nothing of what is gone.
  await tab.evaluate(() => {
    window.gone = Array.from({ length: 5 }, () => {
      const form = document.body.appendChild(document.createElement("form"));
      form.innerHTML = "<input required>";
      form.checkValidity();
      form.remove();
      return new WeakRef(form);
    });
  });
  const cdp = await context.newCDPSession(tab);
  for (let i = 0; i < 3; i++) await tab.waitForTimeout(100).then(() => cdp.send("HeapProfiler.collectGarbage"));
  assert.equal(await tab.evaluate(() => gone.filter((one) => one.deref()).length), 0, "forms that are gone and still in memory");
  await tab.close();
});

await test("a page cannot search what CTRL shows, and a screen reader reads it", async () => {
  const item = await engine("save", { kind: "login", title: "Quokka", url: "https://search-demo.ro/login", username: "wombat", secret: "Real-Pass-1", tags: [] });
  await engine("save", { kind: "project", title: "Numbat", uses: [{ item, at: Date.now() }], tags: [] });
  const check = async (tab, shown, words, ...lines) => {
    await tab.locator(shown).waitFor();
    const { nodes } = await (await context.newCDPSession(tab)).send("Accessibility.getFullAXTree");
    const spoken = nodes.filter(({ ignored }) => !ignored).map(({ role, name }) => `${role?.value} ${name?.value}`).join(" | ");
    assert.deepEqual([...words, ...lines].filter((line) => !spoken.includes(line)), [], "a screen reader");
    // The search of a page looks into closed boxes, too.
    const found = await tab.evaluate((words) => words.filter((word) => {
      getSelection().removeAllRanges();
      return window.find(word, false, false, true);
    }), ["Visible", ...words]);
    assert.deepEqual(found, ["Visible"], "the search of the page");
  };
  const say = (tab) => tab.evaluate(() => void document.body.append("Visible"));
  let tab = await open("search-demo.ro/corner");
  await say(tab);
  await check(tab, ".panel", ["wombat", "Quokka", "Numbat"], "button wombat, Quokka \u00b7 Numbat");
  tab = await open("search-demo.ro/signup");
  await say(tab);
  await click(tab.locator("[name=email]"));
  await check(tab, ".panel", ["You already have an account here", "wombat"], "note You already have an account here, wombat");
  tab = await open("www.npmjs.com/settings/tokens");
  await say(tab);
  await engine("setSettings", { askIssuers: false });
  await copy(tab, "npm_" + "kK3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zAQ");
  await check(tab, ".toast", ["Saved npm key", "When does it expire?", "90 days"], "button 90 days").finally(() => engine("setSettings", { askIssuers: true }));
});

await test("a notice under a mouse that clicks all the time changes nothing", async () => {
  const id = await save("clicker-demo.ro", "Real-Pass-1");
  const first = await open("clicker-demo.ro/clicker");
  await toast(first, "Update the login for clicker-demo.ro?");
  await first.waitForTimeout(400);
  const { x, y, width, height } = await first.locator(".toast").getByRole("button", { name: "Update" }).boundingBox();
  await first.close();
  const tab = await open("clicker-demo.ro/clicker");
  const at = [x + width / 2, y + height / 2];
  await tab.mouse.move(at[0] - 80, at[1] + 60);
  await tab.mouse.move(...at, { steps: 12 });
  // On a busy computer this mouse can rest for a whole second. That is somebody who has read it.
  let [seen, last] = [0, Date.now()];
  for (let i = 0; i < 40 && Date.now() - last < 800; i++) {
    last = Date.now();
    await tab.mouse.down();
    await tab.waitForTimeout(50);
    await tab.mouse.up();
    await tab.waitForTimeout(200);
    seen += await tab.locator(".toast").count();
  }
  assert.ok(seen > 8, "it was there all the time");
  assert.equal((await engine("item", id)).secret, "Real-Pass-1");
  // Somebody who stops and reads it can still say yes.
  await tab.waitForTimeout(1200);
  await tab.mouse.click(...at, { delay: 40 });
  await until(async () => (await engine("item", id)).secret === "Chosen-By-The-Page", "a press that was meant");
});

await test("the shortcut fills the page in front, and no frame that somebody put into it", async () => {
  await save("frame-demo.ro", "Real-Pass-1");
  const mine = await open("frame-demo.ro/login");
  await shortcut(mine);
  assert.deepEqual(await passwords(mine), ["Real-Pass-1"]);
  for (const path of ["around", "only-frame"]) {
    const tab = await open(`evil-demo.ro/${path}`);
    await shortcut(tab);
    const inside = tab.frames().find((frame) => frame.url().includes("frame-demo.ro"));
    assert.deepEqual(await passwords(inside), [""], path);
    assert.equal(await inside.locator(".panel").count(), path === "only-frame" ? 1 : 0, path); // it shows the list
    await choose(tab); // and that takes a click. In the form, Enter does what it always does
    assert.equal(String(await passwords(inside)), "", path);
  }
  // Also when somebody has clicked into that frame: the page around it is another one.
  const tab = await open("evil-demo.ro/only-frame");
  await click(tab.frameLocator("#f").getByLabel("Password"));
  await shortcut(tab);
  assert.deepEqual(await passwords(tab.frames()[1]), [""]);
});

// Somebody chooses an account in CTRL's own window.
const tell = (method, ...args) => app.evaluate(([method, args]) => chrome.runtime.sendMessage({ to: "worker", method, args }), [method, args]);
async function choseIn(tab, id) {
  await tab.bringToFront();
  await tell("fillTab", id);
  return tab;
}

await test("a form that sends the login to another site says so before anybody can pick one", async () => {
  const id = await engine("save", { kind: "login", title: "away-demo.ro", url: "https://away-demo.ro/away", username: "martin.with.a.rather.long.name@away-demo.ro", secret: "Real-Pass-1", tags: [] });
  const fresh = () => open("away-demo.ro/away");
  const chosen = (tab) => choseIn(tab, id);
  const inFrame = () => open("evil-demo.ro/around-away").then(chosen);
  for (const [way, go] of [
    ["a click, where the list has little room", async () => {
      const tab = await fresh();
      await tab.setViewportSize({ width: 260, height: 600 });
      await click(tab.locator("#pw"));
      return tab;
    }],
    ["the shortcut", async () => {
      const tab = await fresh();
      await shortcut(tab);
      return tab;
    }],
    ["chosen in CTRL", () => fresh().then(chosen)],
    ["chosen in CTRL, with the cursor in a frame", async () => {
      const tab = await fresh();
      await tab.evaluate(() => document.body.appendChild(document.createElement("iframe")).focus());
      assert.equal(await tab.evaluate(() => document.activeElement.localName), "iframe");
      return chosen(tab);
    }],
    ["chosen in CTRL, for a form in a frame", inFrame],
    ["opened from CTRL", async () => {
      const [tab] = await Promise.all([context.waitForEvent("page"), tell("openAndFill", id)]);
      return tab;
    }],
  ]) {
    const tab = await go();
    const form = await until(() => tab.frames().find((one) => one.url() === "https://away-demo.ro/away"), way);
    await form.locator(".panel .row").first().waitFor();
    await tab.waitForTimeout(SIGHT);
    assert.match((await form.locator(".panel").innerText()).replaceAll("\n", " "), /^Careful, this form sends it elsewhere To collects-demo\.ro martin/, way);
    assert.deepEqual(await passwords(form), [""], way);
    await (go === inFrame ? click(form.locator(".panel .row").last()) : choose(tab));
    await filled(form, way);
    await tab.close();
  }
  {
    const tab = await inFrame();
    await tab.frames()[1].locator(".panel .row").first().waitFor();
    await tab.waitForTimeout(SIGHT);
    await choose(tab);
    assert.doesNotMatch(String(await passwords(tab.frames()[1])), /Real/, "the keys, in a page of somebody else");
    await tab.close();
  }
  const tab = await open("away-demo.ro/login");
  await click(tab.locator("#pw"));
  await tab.locator(".panel .row").first().waitFor();
  assert.doesNotMatch(await tab.locator(".panel").innerText(), /elsewhere/);
});

await test("one button that leads to another site is enough for that, also if nobody sees it", async () => {
  await engine("setSettings", { fillOnLoad: true });
  for (const way of ["first", "outside", "picture", "shows", "late", "sibling", "known"]) {
    const id = await engine("save", { kind: "login", title: `${way}-away-demo.ro`, url: `https://${way}-away-demo.ro/`, username: "martin", secret: "Real-Pass-1", tags: [] });
    const tab = await open(`${way}-away-demo.ro/one-away/${way}`);
    await tab.waitForTimeout(500);
    assert.deepEqual(await passwords(tab), [""], `${way}: not filled in by itself`);
    await (way === "outside" ? choseIn(tab, id) : shortcut(tab));
    await tab.locator(".panel .row").first().waitFor();
    assert.ok((await tab.locator(".panel").innerText()).replaceAll("\n", " ").startsWith(`Careful, this form sends it elsewhere To ${way === "known" ? "known-demo.ro, " : ""}collects-demo.ro martin`), way);
    assert.deepEqual(await passwords(tab), [""], `${way}: the list comes up first`);
    await click(tab.locator(".panel .row").last());
    await filled(tab, way);
    await tab.close();
  }
  await engine("setSettings", { fillOnLoad: false });
});

await test("a page without HTTPS gets no login that CTRL has for HTTPS", async () => {
  // The browser leaves an address without HTTPS alone only where no real site can have that name.
  await context.route("http://**/*", (route) => route.fulfill({ contentType: "text/html", body: PAGES["/login"] }));
  // One entry has both addresses, as an older CTRL made it, and for the other one a file brings the second.
  const entry = (name, more) => ({ kind: "login", title: name, url: `https://${name}/login`, username: "martin", secret: "Real-Pass-1", tags: [], ...more });
  await engine("save", entry("both-ways.demo", { urls: ["http://both-ways.demo/login"] }));
  await engine("save", entry("by-file.demo"));
  await engine("runImport", [entry("by-file.demo", { url: "http://by-file.demo/login", source: "Chrome import" })]);
  await engine("setSettings", { fillOnLoad: true });
  for (const name of ["both-ways.demo", "by-file.demo"]) {
    const tab = await context.newPage();
    for (const address of [`http://${name}/login`, `http://any.${name}/login`]) {
      await tab.goto(address);
      assert.equal(await tab.evaluate(() => location.protocol), "http:");
      await tab.waitForTimeout(1200);
      await click(tab.locator("#pw"));
      await tab.waitForTimeout(500);
      assert.equal(await tab.locator(".panel .row", { hasText: "martin" }).count(), 0, `${address}: the list has nothing for it`);
      assert.deepEqual(await passwords(tab), [""], `${address}: not filled in by itself`);
    }
    await tab.goto(`https://${name}/login`);
    await filled(tab, name);
    await tab.close();
  }
  // One that the person or a file has for such a page is offered there, and waits for a click.
  await engine("save", entry("near.demo", { urls: ["http://forum.near.demo/login"] }));
  await engine("save", entry("bare.demo", { url: "http://bare.demo/login" }));
  for (const name of ["forum.near.demo", "bare.demo"]) {
    const tab = await context.newPage();
    await tab.goto(`http://${name}/login`);
    await tab.waitForTimeout(1200);
    assert.deepEqual(await passwords(tab), [""], `${name}: not filled in by itself`);
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row", { hasText: "martin" }).waitFor();
    await tab.close();
  }
  await engine("setSettings", { fillOnLoad: false });
  // An entry that was opened from CTRL is filled in without a press, but not where that page leads on to
  // one without HTTPS: somebody on the way could have answered there.
  const led = await engine("save", entry("led.demo", { url: "https://led.demo/moved", urls: ["http://forum.led.demo/login"] }));
  {
    const [tab] = await Promise.all([context.waitForEvent("page"), tell("openAndFill", led)]);
    await tab.waitForURL("http://forum.led.demo/login");
    await tab.waitForTimeout(1200);
    assert.deepEqual(await passwords(tab), [""], "led to a page without HTTPS");
    await click(tab.locator("#pw"));
    await tab.locator(".panel .row", { hasText: "martin" }).waitFor();
    await tab.close();
  }
  const bare = await engine("save", entry("own.demo", { url: "http://own.demo/login" }));
  {
    const [tab] = await Promise.all([context.waitForEvent("page"), tell("openAndFill", bare)]);
    await tab.waitForURL("http://own.demo/login");
    await filled(tab, "the person has it without HTTPS");
    await tab.close();
  }
  // CTRL itself opens the one with HTTPS, also for a new password.
  const both = await engine("save", entry("two-ways.demo", { url: "http://two-ways.demo/login", urls: ["https://two-ways.demo/login"] }));
  for (const way of ["openAndFill", "openToChange"]) {
    const [tab] = await Promise.all([context.waitForEvent("page"), tell(way, both)]);
    await tab.waitForURL("https://two-ways.demo/**");
    await tab.close();
  }
});

await test("a page that only says it sent a form is not believed", async () => {
  await save("fake-demo.ro", "Real-Pass-1");
  const tab = await open("fake-demo.ro/login");
  await tab.evaluate(() => {
    const form = document.querySelector("form");
    [form.email.value, form.password.value] = ["martin", "Guess-Pass-1"];
    form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
    form.remove();
  });
  await tab.waitForTimeout(3500);
  assert.equal(await tab.locator(".toast").count(), 0);
  assert.deepEqual((await engine("activity")).filter(({ host }) => host === "fake-demo.ro"), []);
});

await test("the next page cannot hide a login", async () => {
  await save("hidden-demo.ro", "Real-Pass-1");
  const tab = await open("hidden-demo.ro/to-onward");
  await signIn(tab, "martin", "Real-Pass-1");
  await tab.waitForURL("https://covers-demo.ro/done");
  await until(async () => (await engine("activity")).some(({ host, did, by }) => host === "hidden-demo.ro" && did === "typed" && by === "you"), "the log has it", 14_000);
});

await test("an address without an end costs CTRL nothing", async () => {
  const size = () => app.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)).length);
  await engine("lock");
  const before = await size();
  const tab = await open(`long-demo.ro/login?x=${"y".repeat(100_000)}`);
  await signIn(tab, "martin", "Long-Pass-1");
  const waits = await until(() => worker.evaluate(async () => Object.values(await chrome.storage.session.get(null)).map((tab) => tab?.attempt?.url).find((url) => url?.includes("long-demo.ro"))), "it waits for the answer of the site");
  assert.equal(waits, "https://long-demo.ro/login");
  await toast(tab, "CTRL noted this").finally(() => 0);
  const grown = (await size()) - before;
  await engine("unlock", MASTER);
  assert.ok(grown < 12_000, `${grown} more`);
  assert.equal((await find("long-demo.ro")).url, "https://long-demo.ro/login");
});

await test("an element of the page with a name of CTRL does not stop it", async () => {
  await save("named-demo.ro", "Real-Pass-1");
  const tab = await open("named-demo.ro/named-ctrl");
  await click(tab.getByLabel("Email"));
  await click(tab.locator(".panel .row", { hasText: "martin" }));
  await filled(tab, "it works as anywhere");
});

await test("an answer that cannot be saved is asked for again", async () => {
  const id = await save("disk-demo.ro", "Before-Pass-1");
  const tab = await open("disk-demo.ro/change");
  await write(tab.locator("#old"), "Before-Pass-1");
  for (const field of ["#p1", "#p2"]) await write(tab.locator(field), "After-Pass-1");
  await tab.getByRole("button", { name: "Change password" }).click();
  await toast(tab, "Update the login for disk-demo.ro?");
  const repair = await fullDisk();
  await answer(tab, "Update");
  await tab.waitForTimeout(800);
  await repair();
  assert.equal((await engine("item", id)).secret, "Before-Pass-1");
  await toast(tab, "Update the login for disk-demo.ro?");
  await answer(tab, "Update");
  await until(async () => (await engine("item", id)).secret === "After-Pass-1", "saved with the second press");
});

await test("only a few new keys in an hour are saved without a question", async () => {
  await engine("setSettings", { askIssuers: false });
  const tab = await open("github.com/settings/tokens");
  const made = async () => (await items()).filter((i) => i.kind === "key" && i.issuer === "github" && i.title !== "Deploy").length;
  const before = await made();
  for (let i = 0; i < 5; i++) {
    await copy(tab, `ghp_kK3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5z${i}Q`);
    await until(async () => (await made()) === before + i + 1, "saved by itself");
  }
  await copy(tab, "ghp_" + "kK3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5z9Q");
  await toast(tab, "Save the GitHub key?");
  assert.equal(await made(), before + 5);
  await engine("setSettings", { askIssuers: true });
});

// The last one, because nothing is open any more after it.
await test("with no window open the vault is locked", async () => {
  const kept = () => worker.evaluate(async () => [(await chrome.windows.getAll()).length, Boolean((await chrome.storage.session.get("key")).key)]);
  const more = await worker.evaluate(async () => (await chrome.windows.create({ url: "about:blank" })).id);
  await worker.evaluate((id) => chrome.windows.remove(id), more);
  const [first, ...others] = context.pages();
  for (const tab of others) await tab.close();
  await new Promise((done) => setTimeout(done, 500));
  assert.deepEqual(await kept(), [1, true]);
  await first.close();
  await until(async () => String(await kept()) === "0,false", "it is locked");
});

await context.close();
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
for (const error of errors) (failed++, console.log(`FAIL  ${error}`));
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

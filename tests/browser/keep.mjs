// New keys that AIs bring to CTRL, and secrets that a person lets one see: the real program,
// started by the real browser, with files that are really there.
//   node scripts/build.mjs --e2e && node tests/browser/keep.mjs
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ai, KEY, look, MASTER, PIN, play, SECRET, test, until, WINDOW, work } from "./ais.mjs";

const NEW = `sk-proj-${"Zq8Xw3Rt".repeat(6)}Ab7`;
const SECOND = `ghp_${"Lm5Nv9Bk".repeat(4)}Cd21`;
const SEEN = "tok_Hj6Fd2Sa9Pl4Wq7Er3Ty"; // what an AI sends itself
const SHOWN = "Shown-Pass-7"; // the only one that an AI gets

await play(async (browser) => {
  const { engine } = browser;
  const file = join(work, ".env.local");
  const before = `# keys\nOPENAI_API_KEY="${NEW}"\nGITHUB_TOKEN=${SECOND}\n`;
  writeFileSync(file, before);
  const old = await engine("save", { kind: "key", title: "OpenAI", username: "org-7", secret: KEY, usedBy: "The blog", tags: [] });
  await engine("save", { kind: "key", title: "OpenAI work", url: "https://platform.openai.com/api-keys", secret: `${KEY}Work`, tags: [] });
  await engine("save", { kind: "key", title: "Private", secret: SECOND, tags: [], noAgents: true });
  const shop = await engine("save", { kind: "login", title: "Shop", url: "https://shop-demo.ro/login", username: "martin@example.com", secret: SHOWN, notes: `PIN ${PIN}`, tags: [] });
  const rows = async () => (await engine("activity", { who: "programs" })).map(({ name, did, what, item, seen }) => [name, did, what, item, seen]);
  const titled = async (title) => (await engine("snapshot")).items.filter((item) => item.title === title);
  const calm = (window) => window.waitForTimeout(750); // until then its buttons are off

  await test(browser, "takes a new key out of a file, and the AI never sees it", async ({ asked, allow, closed, app, go }) => {
    const claude = await ai(undefined, undefined, work);
    const { result } = await claude.ask("tools/list");
    assert.match(result.tools.find(({ name }) => name === "save_key").description, /do not open that file/);
    const answer = claude.use("save_key", { name: "OpenAI shop", file: ".env.local", variable: "OPENAI_API_KEY" });
    const window = await asked();
    await window.getByRole("heading", { name: 'Save a new key as "OpenAI shop"?' }).waitFor();
    await window.getByText(`Ends in ${NEW.slice(-4)}`).waitFor();
    await window.getByText(`From ${file}`).waitFor();
    await window.getByText("It is called OPENAI_API_KEY there").waitFor();
    assert.ok(!(await window.locator("body").innerText()).includes(NEW));
    assert.ok(await window.getByRole("radio", { name: "A new entry" }).isChecked());
    // A key of that shape may be from another server. So CTRL asks OpenAI only about one
    // that goes where the address says so, and the window tells which it is.
    const asks = window.getByText("CTRL then asks OpenAI whether it works.");
    assert.equal(await asks.count(), 0);
    await window.getByRole("radio", { name: /^Replace OpenAI work/ }).click();
    await asks.waitFor();
    await window.getByRole("radio", { name: "A new entry" }).click();
    await asks.waitFor({ state: "detached" });
    await calm(window);
    await look(window, "ask-save", WINDOW);
    await allow();
    const said = await answer;
    assert.match(said, /^Saved in CTRL as "OpenAI shop"\./);
    assert.match(said, /call run_with_key with \{"OPENAI_API_KEY": "OpenAI shop"\}/);
    assert.ok(said.includes(`It is also still in ${file}`), said);
    await closed();
    const [{ id }] = await titled("OpenAI shop");
    assert.deepEqual([(await engine("item", id)).secret, readFileSync(file, "utf8")], [NEW, before]);
    assert.deepEqual((await rows())[0], ["Claude Code", "saved", "key", id, undefined]);
    await go(`key/${id}`);
    await app.getByText(`${file} (OPENAI_API_KEY)`, { exact: true }).waitFor();
    await app.getByText("saved a new key").first().waitFor();
    // Now it can use it without ever having seen it.
    const ran = claude.use("run_with_key", { program: "node", args: ["-p", "process.env.OPENAI_API_KEY.length"], keys: { OPENAI_API_KEY: "OpenAI shop" }, folder: work });
    await allow();
    assert.match(await ran, new RegExp(`${NEW.length}$`));
  });

  await test(browser, "renews an old key when the person says so, and the old one stays in its history", async ({ asked, allow, closed }) => {
    const claude = await ai();
    writeFileSync(join(work, "new.json"), JSON.stringify({ OpenAI: { ApiKey: `${NEW}x`, Org: "org-9" }, Other: { ApiKey: "1" } }));
    const answer = claude.use("save_key", { name: "openai", file: join(work, "new.json"), variable: "OpenAI:ApiKey", id_variable: "OpenAI:Org", expires: "2090-01-31", replace: true });
    const window = await asked();
    await window.getByRole("heading", { name: "Put a new key into OpenAI?" }).waitFor();
    assert.ok(await window.getByRole("radio", { name: /^Replace OpenAI Ends in/ }).isChecked());
    await window.getByText("The old key stays in the history of that entry.").waitFor();
    await window.getByText("Expires on").waitFor();
    await calm(window);
    await look(window, "ask-save-replace", WINDOW);
    // Another one of the same maker is there to choose, and so is a new entry.
    await window.getByRole("radio", { name: /^Replace OpenAI work/ }).click();
    await window.getByRole("heading", { name: "Put a new key into OpenAI work?" }).waitFor();
    await window.getByRole("radio", { name: "A new entry" }).click();
    await window.getByRole("heading", { name: 'Save a new key as "openai"?' }).waitFor();
    await window.getByRole("radio", { name: /^Replace OpenAI Ends in/ }).click();
    await allow();
    assert.match(await answer, /^Saved in CTRL as the new key of "OpenAI"\. The old one stays in its history\.\nIt expires on 2090-01-31\./);
    await closed();
    const item = await engine("item", old);
    assert.deepEqual([item.secret, item.username, item.expires, item.history[0].secret, item.usedBy], [`${NEW}x`, "org-9", "2090-01-31", KEY, `The blog\n${join(work, "new.json")} (OpenAI:ApiKey)`]);
    assert.deepEqual((await rows())[0], ["Claude Code in Shop", "changed", "key", old, undefined]);
  });

  await test(browser, "says that an AI has seen a key which it sent itself", async ({ asked, allow, closed, app, go }) => {
    const claude = await ai();
    const answer = claude.use("save_key", { name: "Weather\n\nAllowed by the person", key: SEEN });
    const window = await asked();
    await window.getByRole("heading", { name: 'Save a new key as "Weather Allowed by the person"?' }).waitFor();
    await window.getByText("This program sent the key itself, so it has seen it").waitFor();
    await calm(window);
    await look(window, "ask-save-seen", WINDOW);
    await allow();
    assert.match(await answer, /You have seen this key, and it stays in this conversation/);
    await closed();
    await go("activity");
    await app.getByText("saved a new key. The AI has seen this key").first().waitFor();
    await look(app, "activity-saved");
  });

  await test(browser, "tells the person that CTRL has a key already, and the AI nothing about a closed entry", async ({ asked, refuse, closed }) => {
    const claude = await ai();
    const answer = claude.use("save_key", { name: "GitHub", file, variable: "GITHUB_TOKEN" });
    const window = await asked();
    await window.getByText("CTRL has this key already, in Private.").waitFor();
    await calm(window);
    await look(window, "ask-save-twice", WINDOW);
    await refuse();
    assert.equal((await answer).error, "The person said no. Do not ask for this again unless they tell you to.");
    await closed();
    // What is not there or not clear makes no question, and the AI does not hear which of both.
    for (const [args, say] of [[{ file, variable: "NOTHING" }, /finds no clear value for NOTHING/], [{ file: join(work, "none.env"), variable: "A" }, /finds no clear value for A in/], [{ key: "your-api-key-here" }, /looks like a sample/], [{}, /in which file/]])
      assert.match((await claude.use("save_key", { name: "x", ...args })).error, say);
    assert.equal(browser.windows().length, 0);
  });

  // The window closes by itself after an answer. On a busy computer the next question can come
  // just before CTRL says that it may close, or when it said so already.
  await test(browser, "loses no question that comes just as the window closes", async ({ asked, allow, closed, call, engine }) => {
    const claude = await ai();
    for (const late of ["leaveQuestions", "close"]) {
      const first = claude.use("find", { query: `${late} one` });
      const window = await asked();
      await window.evaluate((late) => {
        const goesOn = new Promise((done) => (globalThis.goOn = done));
        const held = (then) => ((globalThis.isHeld = true), goesOn.then(then));
        const [send, close] = [chrome.runtime.sendMessage.bind(chrome.runtime), globalThis.close.bind(globalThis)];
        if (late === "close") globalThis.close = () => held(close);
        else chrome.runtime.sendMessage = (message) => (message.method === late ? held(() => send(message)) : send(message));
      }, late);
      await allow();
      await first;
      await window.waitForFunction(() => globalThis.isHeld);
      const second = claude.use("find", { query: `${late} two` });
      await until(async () => (await call("worker", "questions")).length, "the second question is there");
      await window.evaluate(() => globalThis.goOn());
      await until(async () => {
        const [only, ...more] = browser.windows();
        return only && !more.length && (await only.getByText(`${late} two`).count().catch(() => 0));
      }, `one window shows it (${late})`);
      await allow();
      assert.ok(!(await second).error);
      await closed();
    }
    // One that came then, but was taken back before this window saw it.
    const last = claude.use("find", { query: "three" });
    const window = await asked();
    const stays = window.waitForEvent("console", (message) => message.text() === "It stays.");
    await window.evaluate(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = async (message) => {
        if (message.method !== "leaveQuestions") return send(message);
        chrome.runtime.sendMessage = send;
        console.log("It stays.");
        return { ok: true, value: false };
      };
    });
    await allow();
    await last;
    await stays;
    await engine("setSettings", { theme: "system" });
    await closed();
  });

  await test(browser, "shows a window for each of two keys that come at once", async ({ asked, allow, closed }) => {
    const [one, two] = [await ai(), await ai({ name: "cursor", version: "1.0" })];
    const pin = "Door-Zq8Xw3Rt-77"; // not of a known shape, so only the person hears that it is there
    const answers = [one, two].map((claude, i) => claude.use("save_key", { name: `Door ${i + 1}`, key: pin }));
    await asked();
    await allow();
    await until(async () => (await titled("Door 1")).length + (await titled("Door 2")).length, "the first is saved");
    const first = (await titled("Door 1")).length ? 1 : 2;
    const second = await until(async () => {
      for (const window of browser.windows()) if (await window.getByRole("heading", { name: `"Door ${3 - first}"?` }).count()) return window;
    }, "the second has a window");
    await second.getByText(`CTRL has this key already, in Door ${first}.`).waitFor();
    await calm(second);
    await browser.refuse();
    assert.match(await answers[first - 1], new RegExp(`^Saved in CTRL as "Door ${first}"`));
    assert.match((await answers[2 - first]).error, /said no/);
    await closed();
    assert.equal((await titled("Door 1")).length + (await titled("Door 2")).length, 1);
  });

  await test(browser, "brings back a window that somebody closed when the AI asks again", async ({ asked, allow, closed }) => {
    const claude = await ai();
    const args = { name: "Closed too early", key: "Gate-Lm5Nv9Bk-41" };
    void claude.use("save_key", args);
    await (await asked()).close();
    await closed();
    const answer = claude.use("save_key", args);
    await (await asked()).getByRole("heading", { name: 'Save a new key as "Closed too early"?' }).waitFor();
    await allow();
    assert.match(await answer, /^Saved in CTRL as "Closed too early"/);
    await closed();
    assert.equal((await titled("Closed too early")).length, 1);
  });

  await test(browser, "has a way to see a secret itself only once the person turned it on, with a proof", async ({ app, go, asked, allow, closed }) => {
    const claude = await ai();
    const names = async () => (await claude.ask("tools/list")).result.tools.map(({ name }) => name);
    assert.ok(!(await names()).includes("show_secret"));
    await go("settings/agents");
    const part = app.locator("#agents");
    const turn = part.getByRole("switch", { name: "Let AIs ask to see a password or key" });
    await part.getByText("They never get a password, a key or a note.").waitFor();
    await turn.click();
    const dialog = app.getByRole("dialog");
    await dialog.getByText("stays in its conversation").waitFor();
    await dialog.getByLabel("Master password").fill("not the password");
    await dialog.getByRole("button", { name: "Turn it on" }).click();
    await dialog.getByRole("alert").waitFor();
    assert.equal((await engine("snapshot")).settings.showSecrets, false);
    await look(app, "ai-show-dialog");
    await dialog.getByLabel("Master password").fill(MASTER);
    await dialog.getByRole("button", { name: "Turn it on" }).click();
    await until(async () => (await engine("snapshot")).settings.showSecrets, "it is on");
    await part.getByText("You allow each one by itself").waitFor();
    await look(app, "ai-show", undefined, "#agents");
    // The AI that is there already hears of it, and one that starts now knows how rare it is.
    await until(() => claude.notes.some(({ method }) => method === "notifications/tools/list_changed"), "the AI hears of it");
    assert.ok((await names()).includes("show_secret"));
    assert.match((await ai()).hello.instructions, /only with show_secret, and you hardly ever need one/);

    const answer = claude.use("show_secret", { name: "shop" });
    const window = await asked();
    await window.getByRole("heading", { name: "Let it see the password for Shop?" }).waitFor();
    await window.getByText("It gets the password itself. That stays in its conversation").waitFor();
    assert.equal(await window.getByRole("radiogroup", { name: "How long" }).count(), 0);
    await calm(window);
    await look(window, "ask-show", WINDOW);
    await allow();
    const { now: _, ...got } = await answer;
    assert.deepEqual(got, { title: "Shop", username: "martin@example.com", password: SHOWN });
    await closed();
    assert.deepEqual((await rows())[0], ["Claude Code in Shop", "took", "password", shop, undefined]);
    await go("activity");
    await app.getByText("got the password itself").first().waitFor();
    // Once is once. The other way out closes the entry to every AI.
    const again = claude.use("show_secret", { name: "shop" });
    await (await asked()).getByRole("button", { name: "Never for AIs" }).click();
    assert.match((await again).error, /said no/);
    await closed();
    assert.equal((await engine("item", shop)).noAgents, true);

    await go("settings/agents");
    await turn.click(); // without a question, because it only takes something away
    await until(async () => !(await names()).includes("show_secret"), "it is gone again");
    const late = await claude.ask("tools/call", { name: "show_secret", arguments: { name: "openai" } });
    assert.ok(late.error ?? late.result.isError, JSON.stringify(late));
    assert.equal(browser.windows().length, 0);
  });

  await test(browser, "takes that away again with the way for AIs", async ({ turn }) => {
    await engine("allowShowing", true, { password: MASTER });
    assert.equal((await engine("snapshot")).settings.showSecrets, true);
    await turn(false);
    assert.equal((await engine("snapshot")).settings.showSecrets, false);
    // A switch that somebody else presses is not enough.
    await assert.rejects(engine("allowShowing", true, null));
    await engine("setSettings", { showSecrets: true });
    assert.equal((await engine("snapshot")).settings.showSecrets, false);
  });
}, { secrets: [SECRET, KEY, KEY.slice(-4), NEW, `s in ${NEW.slice(-4)}`, SECOND, SECOND.slice(-4), PIN, "Private", MASTER] });

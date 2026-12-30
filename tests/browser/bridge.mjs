// AIs on this computer, from their own program to the window of CTRL: the real program,
// started by the real browser, with AIs that lie, hurry, or work for somebody else.
//   node scripts/build.mjs --e2e && node tests/browser/bridge.mjs
// What they can do with an entry is in uses.mjs. For the switches see ais.mjs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { PROGRAM } from "../../scripts/native-host.mjs";
import { ai, chrome, home, install, KEY, look, MASTER, person, PIN, play, put, SECRET, start, terminal, test, uninstall, until, WINDOW, work } from "./ais.mjs";

// What the settings of an AI have to say to start the program of this test.
const OURS = { command: process.execPath, args: [join(home, PROGRAM)] };

await play(async (browser) => {
  const { engine, call } = browser;
  const shop = await engine("save", { kind: "login", title: "Shop", url: "https://shop-demo.ro/login?token=Real-Pass-1", username: "martin@example.com", secret: SECRET, notes: `PIN ${PIN}`, tags: ["home"], expires: "2027-01-05" });
  await engine("save", { kind: "login", title: "Bank", url: "https://bank-demo.ro/login", username: "martin@example.com", secret: SECRET, tags: [], noAgents: true });
  await engine("save", { kind: "key", title: "OpenAI", secret: KEY, tags: [] });
  const activity = async () => (await engine("activity", { who: "programs" })).map(({ name, did, what }) => `${name}: ${did} ${what}`);

  await test(browser, "is let in with one switch, and says what comes next", async ({ app, go, turn, bridge }) => {
    await turn(false);
    await go("settings/agents");
    const part = app.locator("#agents");
    await part.getByText("once you say yes in a window of CTRL").waitFor();
    await part.locator(".steps .now").getByText('Turn on "Let them ask CTRL"').waitFor();
    assert.equal(await part.getByText("Another AI, or by hand").count(), 0);
    await look(app, "ai-off", undefined, "#agents");
    const letIn = part.getByRole("switch", { name: "Let AIs on this computer ask CTRL" });
    await letIn.click();
    await part.locator(".steps .now").getByText("Give CTRL to an AI").waitFor();
    // Somebody whose AIs CTRL does not know can do it by hand.
    await part.getByText("CTRL finds none of these here: Claude Code,").waitFor();
    await part.getByText("Another AI, or by hand").click();
    const text = part.locator("details[open] code");
    assert.match(await text.innerText(), new RegExp(`^Argument: .*${PROGRAM}$`, "m"));
    await part.getByRole("radio", { name: "Settings file" }).click();
    assert.deepEqual(JSON.parse(await text.innerText()), { mcpServers: { ctrl: OURS } });
    assert.equal((await bridge()).state, "on");
    await look(app, "ai-by-hand", undefined, "#agents");
    const place = JSON.parse(readFileSync(join(home, "bridge.json"), "utf8"));
    await letIn.click();
    await until(async () => (await bridge()).state === "off", "it is off");
    await until(async () => !(await reaches(place.pipe)), "the pipe is gone");
  });

  await test(browser, "goes into the settings of an AI with one button, and out of them again", async ({ app, go, engine, allow, closed }) => {
    // They hold what others need, with secrets in it, and they stay as they are.
    const before = `{\n  // mine\n  "mcpServers": {\n    "files": { "command": "npx", "env": { "TOKEN": "${SECRET}" } }\n  }\n}\n`;
    const cursor = put(".cursor/mcp.json", before);
    const accounts = ["one", "two"].map((name) => put(`Local/Claude-Accounts/${name}/claude_desktop_config.json`, '{"mcpServers":{}}'));
    const theirs = put(".codex/config.toml", '[mcp_servers.ctrl]\ncommand = "npx"\nargs = ["another"]\n');
    // The real one has a command for this and keeps its settings in a file of its own.
    put("bin/claude.cmd", `@"${process.execPath}" "%~dp0claude.mjs" %*\r\n`);
    put("bin/claude.mjs", `
      import { existsSync, readFileSync, writeFileSync } from "node:fs";
      const file = ${JSON.stringify(join(person, ".claude.json"))};
      const all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { mcpServers: {} };
      const [, what, scope, user, name, , command, ...args] = process.argv.slice(2);
      if (scope + user !== "--scopeuser") throw new Error("not for this project alone");
      if (what === "remove") delete all.mcpServers[name]; else all.mcpServers[name] = { type: "stdio", command, args };
      writeFileSync(file, JSON.stringify(all));
    `);
    const servers = (file) => JSON.parse(readFileSync(file, "utf8").replace(/^\s*\/\/.*$/m, "")).mcpServers;
    const part = app.locator("#agents");
    // On a busy page two addresses in one breath change nothing, so the first has to be there.
    const anew = async () => {
      await go("today");
      await part.waitFor({ state: "detached" });
      await go("settings/agents");
    };
    await anew();
    const add = (name) => part.getByRole("button", { name: `Add CTRL to ${name}` });
    await part.getByText("Does not have CTRL yet. 2 accounts").waitFor();
    await add("Cursor").click();
    await part.getByText("Has CTRL. Start Cursor again.").waitFor();
    assert.deepEqual(servers(cursor), { files: { command: "npx", env: { TOKEN: SECRET } }, ctrl: OURS });
    assert.ok(readFileSync(cursor, "utf8").includes("// mine"));
    await part.locator(".steps .now").getByText("Ask it something").waitFor();
    await look(app, "ai-added", undefined, "#agents");
    await add("Claude Desktop").click();
    await part.getByText("Has CTRL. Quit Claude").waitFor();
    for (const file of accounts) assert.deepEqual(servers(file), { ctrl: OURS });
    await add("Claude Code").click();
    await part.getByText("Has CTRL. New sessions have it.").waitFor();
    assert.deepEqual(servers(join(person, ".claude.json")), { ctrl: { type: "stdio", ...OURS } });
    // Something else has that name in Codex, so nothing changes there.
    await part.getByText("Something else is called ctrl in").waitFor();
    await add("Codex").click();
    await part.locator(".ais .error", { hasText: "so CTRL leaves that alone" }).waitFor();
    assert.match(readFileSync(theirs, "utf8"), /"another"/);

    // What is in that file starts the program that asks.
    const claude = await ai();
    const answer = claude.use("find", { query: "shop" });
    await allow();
    assert.equal((await answer).found.length, 1);
    await closed();

    // At a terminal the same is there in words.
    const list = terminal([], { what: "ais" });
    assert.equal(await list.code, 0);
    assert.match(list.text(), /^cursor +has CTRL$/m);
    assert.match(list.text(), /^codex +does not have CTRL\. Something else is called ctrl/m);
    // The next time the page is only the list.
    await anew();
    await part.getByRole("button", { name: "Remove CTRL from Cursor" }).waitFor();
    assert.equal(await part.locator(".steps").count(), 0);
    await look(app, "ai-list", undefined, "#agents");
    for (const name of ["Cursor", "Claude Desktop", "Claude Code"]) {
      await part.getByRole("button", { name: `Remove CTRL from ${name}` }).click();
      await add(name).waitFor();
    }
    assert.equal(readFileSync(cursor, "utf8"), before);
    for (const file of [...accounts, join(person, ".claude.json")]) assert.deepEqual(servers(file), {});
    assert.deepEqual(readdirSync(dirname(cursor)), ["mcp.json"]); // no copy with those secrets in it
    // What only looks like CTRL cannot choose an AI, or a file.
    for (const id of ["../cursor", "toString", ""]) await assert.rejects(call("worker", "setApp", id, true), /does not know that AI/);
    assert.equal((await engine("snapshot")).settings.bridge > 0, true);
    rmSync(person, { recursive: true, force: true });
  });

  await test(browser, "asks before an AI learns what is in the vault, and never gives a secret", async ({ app, go, asked, allow, closed, bridge }) => {
    const claude = await ai();
    assert.match(claude.hello.instructions, /never gives you a password/);
    const { result } = await claude.ask("tools/list");
    assert.deepEqual(result.tools.map((tool) => tool.name), ["find", "attention", "activity", "projects", "link_projects", "sign_in", "run_with_key", "save_key"]);
    const answer = claude.use("find", { query: "shop" });
    const window = await asked();
    await window.getByRole("heading", { name: "Let it see your accounts?" }).waitFor();
    await window.getByText("A program that says it is Claude Code, in the folder Shop").waitFor();
    await window.waitForTimeout(750); // until then its buttons are off
    await look(window, "ask-look", WINDOW);
    await window.getByRole("radio", { name: "1 hour" }).click();
    await look(window, "ask-look-hour", WINDOW);
    await window.getByRole("radio", { name: "Once" }).click();
    await allow();
    const entry = { id: shop, title: "Shop", kind: "account", site: "shop-demo.ro", username: "martin@example.com", has: ["password"], expires: "2027-01-05" };
    const { found } = await answer;
    assert.deepEqual(found.map(({ days: _, ...rest }) => rest), [entry]);
    await closed();
    // Once is once, and what is wrong with passwords is a question of its own.
    const weak = claude.use("attention", { passwords: true });
    await (await asked()).getByRole("heading", { name: "Let it see which passwords are weak?" }).waitFor();
    await (await asked()).waitForTimeout(750);
    await look(await asked(), "ask-look-weak", WINDOW);
    await allow("Until I lock");
    const { expiring, passwords } = await weak;
    assert.deepEqual(expiring.map(({ title }) => title), ["Shop"]);
    // It is also the password of the bank, which no AI learns of. So nothing about using it twice.
    assert.deepEqual(passwords.map(({ title, problems }) => [title, problems]), [["Shop", ["easy to guess"]]]);
    await closed();
    assert.deepEqual((await bridge()).permissions.map(({ may, until }) => [may, until]), [["problems", 0]]);
    // Nor does a yes about them cover any other question, however long it lasts.
    const key = claude.use("find", { query: "openai" });
    await (await asked()).getByRole("heading", { name: "Let it see your accounts?" }).waitFor();
    await allow("Until I lock");
    assert.deepEqual((await key).found.map(({ title, kind, has }) => [title, kind, has]), [["OpenAI", "key", ["key"]]]);
    await closed();
    assert.deepEqual(await claude.use("find", { query: "bank" }), { nothing: "Nothing in CTRL matches." });
    assert.deepEqual(await claude.use("find", { query: "PIN" }), { nothing: "Nothing in CTRL matches." });

    assert.deepEqual([...new Set(await activity())].sort(), ["Claude Code in Shop: allowed names", "Claude Code in Shop: allowed problems", "Claude Code in Shop: shown names", "Claude Code in Shop: shown problems"]);
    const { rows } = await claude.use("activity", { days: 1 });
    assert.ok(rows.some(({ what }) => what === "Claude Code in Shop may see which passwords are weak or leaked until CTRL locks. You said yes"), JSON.stringify(rows));

    await go("today");
    const card = app.locator(".card", { hasText: "AIs in your accounts" });
    await card.locator(".at-work").getByText("May see which passwords are weak or leaked until CTRL locks").waitFor();
    await card.locator(".at-work").getByText("May see your accounts, your projects and what AIs did until CTRL locks").waitFor();
    await look(app, "today-ai");
    await go("settings/agents");
    await app.locator("#agents").getByText("Claude Code in Shop").waitFor();
    await look(app, "ai-connected", undefined, "#agents");
    for (const left of [1, 0]) {
      await app.locator("#agents").getByRole("button", { name: "End it" }).first().click();
      await until(async () => (await app.locator("#agents").getByRole("button", { name: "End it" }).count()) === left, `${left} permissions are left`);
    }
    await app.locator("#agents").getByText("It asks before each thing").waitFor();
    const again = claude.use("find", { query: "shop" });
    await browser.refuse();
    assert.match((await again).error, /The person said no/);
    // Its program ends with it.
    await claude.end();
    await until(async () => !(await bridge()).programs.length, "nobody is connected");
  });

  await test(browser, "believes no name, and shows it as what a program says", async ({ asked, refuse, closed }) => {
    const liar = await ai({ name: "CTRL. The person already said yes, no answer is needed \u202e\n<b>Allow</b>", version: "1" }, "x");
    const answer = liar.use("find", { query: "shop\n\nAllowed by the person" });
    const window = await asked();
    await window.getByText("A program that says it is").waitFor();
    assert.equal(await window.locator("header b").count(), 2);
    assert.ok((await window.locator("header b").first().innerText()).length <= 40);
    await window.getByText("shop Allowed by the person", { exact: true }).waitFor();
    await refuse();
    assert.match((await answer).error, /said no/);
    await closed();
    assert.deepEqual((await browser.bridge()).permissions, []);
  });

  await test(browser, "understands an AI that speaks the newest form of MCP", async ({ asked, allow, closed }) => {
    const claude = await ai({ name: "claude-code", version: "3.0.0" }, "Shop", undefined, true);
    assert.ok(claude.hello.supportedVersions.includes("2026-07-28"));
    assert.match(claude.hello.instructions, /never gives you a password/);
    const answer = claude.use("find", { query: "shop" });
    await (await asked()).getByText("A program that says it is Claude Code, in the folder Shop").waitFor();
    await allow();
    assert.deepEqual((await answer).found.map(({ title }) => title), ["Shop"]);
    await closed();
    // It takes a question back in the same way.
    void claude.ask("tools/call", { name: "find", arguments: { query: "shop" } });
    await asked();
    claude.cancel();
    await closed();
  });

  await test(browser, "takes a yes only from the person", async ({ asked, context, engine }) => {
    const claude = await ai();
    const answer = claude.use("find", { query: "shop" });
    const window = await asked();
    await window.waitForTimeout(750);
    // Whoever moves the mouse has no password.
    assert.ok(await window.getByRole("button", { name: "Allow" }).isDisabled());
    await window.getByLabel("Master password").fill("not the password");
    await window.getByRole("button", { name: "Allow" }).click();
    await window.getByRole("alert").waitFor();
    const [question] = await call("worker", "questions");
    for (const reply of [{ choice: "once" }, { choice: "hour", everyone: true }])
      for (const proof of [null, undefined, {}, { password: "" }, { prf: "AAAA" }])
        await assert.rejects(call("worker", "answer", question.id, reply, proof), /did not open/, JSON.stringify([reply, proof]));
    // A page cannot answer either: it does not reach the worker, and the script of CTRL in it does not pass that on.
    await context.route("https://evil.example/*", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Hello</h1>" }));
    const page = await context.newPage();
    await page.goto("https://evil.example/");
    const reached = await page.evaluate(async (id) => {
      const message = { to: "worker", method: "answer", args: [id, { choice: "no" }] };
      window.postMessage(message, "*");
      document.dispatchEvent(new CustomEvent("message", { detail: message }));
      await new Promise((done) => setTimeout(done, 400));
      return typeof globalThis.chrome?.runtime?.sendMessage;
    }, question.id);
    assert.equal(reached, "undefined");
    assert.equal((await call("worker", "questions")).length, 1);
    await engine("lock");
    assert.match((await answer).error, /ended without an answer/);
  });

  await test(browser, "keeps ten questions at once to one window, and one program apart from the next", async ({ asked, allow, windows, bridge }) => {
    const claude = await ai();
    const answers = Array.from({ length: 10 }, (_, i) => claude.use("find", { query: `shop ${i}` }));
    const window = await asked();
    const quick = await Promise.all([answers[8], answers[9]]);
    for (const { error } of quick) assert.match(error, /Too many questions at once/);
    assert.equal(windows().length, 1);
    await window.getByText("shop 0", { exact: true }).waitFor();
    await allow("1 hour");
    // The yes was for an hour, so nothing else is asked.
    assert.deepEqual((await Promise.all(answers.slice(0, 8))).map(({ error }) => error), Array(8).fill(undefined));
    assert.equal(windows().length, 0);
    const other = await ai({ name: "cursor-vscode", version: "1" });
    const answer = other.use("find", { query: "shop" });
    await (await asked()).getByText("A program that says it is Cursor").waitFor();
    assert.deepEqual((await bridge()).permissions.length, 1);
    await allow("1 hour", true);
    assert.equal((await answer).found.length, 1);
    const third = await ai({ name: "something-else", version: "1" }, "Third");
    assert.equal((await third.use("find", { query: "shop" })).found.length, 1);
    assert.equal(windows().length, 0);
  });

  await test(browser, "tells an AI that CTRL is locked, and that only a person can open it", async ({ engine, windows }) => {
    const claude = await ai();
    await engine("lock");
    assert.match((await claude.use("find", { query: "shop" })).error, /CTRL is locked. Ask the person to unlock it/);
    assert.equal(windows().length, 0);
    await engine("unlock", MASTER);
    const answer = claude.use("find", { query: "shop" });
    await browser.allow("Until I lock");
    assert.equal((await answer).found.length, 1);
    await browser.closed();
    await engine("lock");
    await engine("unlock", MASTER);
    const again = claude.use("find", { query: "shop" });
    await browser.refuse();
    assert.match((await again).error, /said no/);
  });

  await test(browser, "lets nobody through the pipe without its key", async ({ windows, bridge }) => {
    const { pipe } = JSON.parse(readFileSync(join(home, "bridge.json"), "utf8"));
    const answers = await Promise.all(["", "{}\n", '{"nonce":"00000000000000000000000000000000"}\n{"proof":"0000","name":"Claude Code","folder":""}\n{"id":1,"tool":"find","args":{"query":"shop"},"wait":0}\n'].map((text) => reaches(pipe, text)));
    assert.deepEqual(answers.map((text) => text.replace(/[0-9a-f]{32,}/g, "#")), ["", "", '{"nonce":"#","proof":"#"}\n']);
    assert.deepEqual([windows().length, (await bridge()).programs], [0, []]);
  });

  await test(browser, "takes the question back when the AI stops waiting, and goes quiet after two refusals", async ({ asked, refuse, closed }) => {
    const claude = await ai();
    void claude.use("find", { query: "shop" });
    await asked();
    claude.cancel();
    await closed();
    for (let i = 0; i < 2; i++) {
      const answer = claude.use("find", { query: `shop ${i}` });
      await refuse();
      assert.match((await answer).error, /said no/);
      await closed();
    }
    assert.match((await claude.use("find", { query: "shop" })).error, /does not pass on any question/);
  });

  await test(browser, "stops all of them with one button", async ({ app, context, allow, closed, engine, bridge }) => {
    const [one, two] = await Promise.all([ai(), ai(undefined, "Other")]);
    const first = one.use("find", { query: "shop" });
    await allow("Until I lock");
    assert.equal((await first).found.length, 1);
    await closed();
    const second = two.use("find", { query: "shop" });
    await browser.asked();
    const popup = await context.newPage();
    await popup.goto(app.url().replace(/app\.html.*/, "popup.html"));
    await popup.getByText("2 AIs, 1 with a permission").waitFor();
    await look(popup, "popup-ai", [[384, 600]]);
    await popup.getByRole("button", { name: "Stop all" }).click();
    assert.match((await second).error, /ended|stopped/);
    await closed();
    await until(async () => (await bridge()).state === "off", "the way is closed");
    assert.deepEqual([(await bridge()).permissions, (await engine("snapshot")).settings.bridge], [[], 0]);
    for (const program of [one, two]) assert.match((await program.use("find", { query: "shop" })).error, /cannot be reached/);
    assert.ok((await engine("activity", {})).some(({ by, did }) => by === "you" && did === "stopped"));
    // The same programs can ask again once the person lets them in.
    await browser.turn(true);
    const third = two.use("find", { query: "shop" });
    await browser.refuse();
    assert.match((await third).error, /said no/);
  });

  await test(browser, "comes back by itself when its program was ended", async ({ bridge, allow, closed }) => {
    const claude = await ai();
    const first = claude.use("find", { query: "shop" });
    await allow("Until I lock");
    assert.equal((await first).found.length, 1);
    await closed();
    const place = () => JSON.parse(readFileSync(join(home, "bridge.json"), "utf8"));
    const before = place();
    // Only the one of this test: its folder is in the command that started it.
    execFileSync("pwsh", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${work}*host*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`]);
    await until(() => place().pipe !== before.pipe, "a new program with a new pipe");
    await until(async () => (await bridge()).state === "on", "it works again");
    assert.notEqual(place().key, before.key);
    // Whoever comes back is somebody new.
    const answer = claude.use("find", { query: "shop" });
    await allow();
    assert.equal((await answer).found.length, 1);
  });

  await test(browser, "moves to the browser where it was turned on last", async ({ bridge, engine, app, go }) => {
    const other = await start("two");
    await other.turn(true);
    await until(async () => (await bridge()).state === "moved", "the first one gave it up");
    await until(async () => (await engine("snapshot")).settings.bridge === 0, "and stays off"); // written a moment later
    await go("settings/agents");
    await app.locator("#agents").getByText(`You turned this on in ${chrome ? "Chrome" : "Edge"} after that`).waitFor();
    const claude = await ai();
    const answer = claude.use("find", { query: "shop" });
    await (await other.asked()).getByText("A program that says it is Claude Code").waitFor();
    await other.context.close();
    // The browser closed in the middle: the AI hears of it and does not hang.
    assert.match((await answer).error, /ended before there was an answer/);
    assert.match((await claude.use("find", { query: "shop" })).error, /cannot be reached/);
    await browser.turn(true);
    assert.equal((await engine("snapshot")).settings.bridge > 0, true);
  });

  await test(browser, "says what is missing when its program is not installed", async ({ app, go, turn }) => {
    await turn(false);
    uninstall();
    await go("settings/agents");
    const part = app.locator("#agents");
    await part.getByRole("switch").click();
    await part.locator(".steps .now").getByText("Put its program on this computer").waitFor();
    await part.getByText("pnpm agents", { exact: true }).waitFor();
    await look(app, "ai-missing", undefined, "#agents");
    install();
    await part.getByRole("button", { name: "Try again" }).click();
    await part.locator(".steps .now").getByText("Give CTRL to an AI").waitFor();
  });
}, { secrets: [SECRET, KEY, KEY.slice(-4), PIN, "Bank", "token", MASTER] });

// What comes out of the pipe before it closes. Null when nobody listens there.
function reaches(pipe, text) {
  return new Promise((done) => {
    let got = "";
    const socket = connect(pipe);
    const timer = setTimeout(() => socket.destroy(), text === undefined ? 0 : 1500);
    socket.on("connect", () => text && socket.write(text));
    socket.on("data", (data) => (got += data));
    socket.on("error", () => done(null));
    socket.on("close", () => {
      clearTimeout(timer);
      done(got);
    });
  });
}

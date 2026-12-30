// Commands that AIs on this computer start with a key of the person, and `ctrl run` for a
// person at a terminal. The programs are real ones, started by the real browser.
//   node scripts/build.mjs --e2e && node tests/browser/commands.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ai, KEY, look, MASTER, play, terminal, test, until, WINDOW, work } from "./ais.mjs";

const SECOND = `sk-ant-${"Zq8Xw3Rt".repeat(5)}`;
const script = (code) => ({ program: "node", args: ["-e", code], folder: work });

await play(async (browser) => {
  const { engine, bridge } = browser;
  const openai = await engine("save", { kind: "key", title: "OpenAI", secret: KEY, issuer: "openai", tags: [] });
  await engine("save", { kind: "key", title: "AWS", username: "AKIAIOSFODNN7EXAMPLE", secret: SECOND, tags: [] });
  await engine("save", { kind: "key", title: "Bank", secret: SECOND, tags: [], noAgents: true });
  const rows = async () => (await engine("activity", { who: "programs" })).map(({ name, did, command, item }) => [name, did, command, item]);
  const yes = (window) => window.getByRole("button", { name: "Allow" });

  await test(browser, "starts a command with a key, and the AI gets everything but the key", async ({ app, go, asked, allow, closed }) => {
    const claude = await ai();
    const { result } = await claude.ask("tools/list");
    assert.match(result.tools.find(({ name }) => name === "run_with_key").description, /There is no shell/);
    const code = "console.log('Used', process.env.OPENAI_API_KEY); process.exit(3)";
    const answer = claude.use("run_with_key", { ...script(code), keys: { OPENAI_API_KEY: "openai" } });
    const window = await asked();
    await window.getByRole("heading", { name: "Run a command with OpenAI?" }).waitFor();
    await window.getByText("A program that says it is Claude Code, in the folder Shop").waitFor();
    await window.getByText(`node -e "${code}"`).waitFor();
    await window.getByText(`In ${work}`).waitFor();
    await window.getByText(/^Starts .*node\.exe$/i).waitFor();
    await window.getByText("As OPENAI_API_KEY", { exact: true }).waitFor();
    await window.waitForTimeout(750);
    await look(window, "ask-run", WINDOW);
    await window.getByRole("radio", { name: "1 hour" }).click();
    await window.getByText("Only for exactly this command").waitFor();
    await look(window, "ask-run-hour", WINDOW);
    await window.getByRole("radio", { name: "Once" }).click();
    await allow();
    assert.match(await answer, /^It ended with exit code 3 after \d+ s\.\nWhere the key was, it says \[hidden by CTRL\]\.\n\nUsed \[hidden by CTRL\]$/);
    await closed();
    assert.deepEqual((await rows())[0], ["Claude Code in Shop", "ran", `node -e "${code}"`, openai]);
    await go("activity");
    await app.getByText("ran node -e").first().waitFor();
    await look(app, "activity-run");
    // Once was once, and an account has no key for a command.
    const again = claude.use("run_with_key", { ...script(code), keys: { OPENAI_API_KEY: "openai" } });
    await browser.refuse();
    assert.match((await again).error, /The person said no/);
  });

  await test(browser, "lets nobody say yes before all of a command was in sight", async ({ asked, allow }) => {
    const claude = await ai();
    const code = `${Array.from({ length: 40 }, (_, i) => `console.log("step ${i}");`).join("\n")}\n// and at the end\nconsole.log("the end");`;
    const answer = claude.use("run_with_key", { ...script(code), keys: { KEY: "openai" } });
    const window = await asked();
    await window.getByLabel("Master password").fill(MASTER);
    await window.waitForTimeout(900);
    assert.ok(await yes(window).isDisabled());
    await window.getByText("There is more of it").waitFor();
    await look(window, "ask-run-long", WINDOW);
    await window.setViewportSize({ width: 424, height: 680 });
    assert.ok(await yes(window).isDisabled());
    await window.getByLabel("The command").hover();
    await window.mouse.wheel(0, 3000);
    await until(() => yes(window).isEnabled(), "now it was seen");
    assert.equal(await window.getByText("There is more of it").count(), 0);
    await allow();
    assert.match(await answer, /the end$/);
  });

  await test(browser, "shows each sign of a command where it stands, also those that are read from the right", async ({ asked, refuse }) => {
    const claude = await ai();
    const signs = "\u05d0\u05d1\u05d2\u05d3"; // of two folders. The first stays the first
    const answer = claude.use("run_with_key", { ...script(`"C:/Work/${signs.slice(0, 2)}/${signs.slice(2)}/build.exe"`), keys: { KEY: "openai" } });
    const window = await asked();
    const places = await window.getByLabel("The command").locator("code").evaluate((code, all) => [...all].map((sign) => {
      const [text, range] = [code.firstChild, document.createRange()];
      range.setStart(text, text.data.indexOf(sign));
      range.setEnd(text, text.data.indexOf(sign) + 1);
      return Math.round(range.getBoundingClientRect().x);
    }), signs);
    assert.deepEqual(places, [...new Set(places)].sort((a, b) => a - b));
    await look(window, "ask-run-signs", WINDOW);
    await refuse();
    assert.match((await answer).error, /The person said no/);
  });

  await test(browser, "takes a key and its ID, and never one that is closed to AIs", async ({ asked, allow, closed, refuse }) => {
    const claude = await ai();
    const answer = claude.use("run_with_key", { ...script("console.log(process.env.AWS_ACCESS_KEY_ID, process.env.AWS_SECRET_ACCESS_KEY.length, process.env.OPENAI_API_KEY.length)"), keys: { AWS_ACCESS_KEY_ID: "aws#id", AWS_SECRET_ACCESS_KEY: "aws", OPENAI_API_KEY: "openai" } });
    const window = await asked();
    await window.getByRole("heading", { name: "Run a command with 2 of your keys?" }).waitFor();
    await window.getByText("Its ID as AWS_ACCESS_KEY_ID").waitFor();
    assert.equal(await window.getByRole("button", { name: "Never for AIs" }).count(), 0);
    await window.waitForTimeout(750);
    await look(window, "ask-run-two", WINDOW);
    await allow();
    assert.match(await answer, new RegExp(`AKIAIOSFODNN7EXAMPLE ${SECOND.length} ${KEY.length}$`));
    await closed();
    // What does not exist and what is closed sound the same.
    const said = [];
    for (const key of ["bank", "nobody"]) {
      const none = claude.use("run_with_key", { ...script("1"), keys: { KEY: key } });
      await (await asked()).getByRole("heading", { name: "Let it see your accounts?" }).waitFor();
      await allow();
      said.push((await none).error.replace(key, "#"));
      await closed();
    }
    assert.match(said[0], /CTRL has no key "#" that you may use/);
    assert.equal(said[0], said[1]);
    const no = claude.use("run_with_key", { ...script("1"), keys: { KEY: "bank" } });
    await refuse();
    assert.match((await no).error, /The person said no/);
  });

  await test(browser, "lets the person choose between two keys, and close one to AIs", async ({ asked, allow, closed }) => {
    const second = await engine("save", { kind: "key", title: "OpenAI", secret: `sk-proj-${"Zz9Yy8Xx".repeat(6)}`, issuer: "openai", usedBy: "The blog", tags: [] });
    const claude = await ai();
    const keys = { OPENAI_API_KEY: "OpenAI" };
    const answer = claude.use("run_with_key", { ...script("console.log(process.env.OPENAI_API_KEY.length)"), keys });
    const window = await asked();
    await window.getByRole("radio", { name: "Ends in y8Xx" }).click();
    assert.equal(await window.getByRole("radio", { name: /Ends in/ }).count(), 2);
    await window.waitForTimeout(750);
    await look(window, "ask-run-which", WINDOW);
    await window.getByRole("button", { name: "Never for AIs" }).click();
    assert.match((await answer).error, /The person said no/);
    assert.equal((await engine("item", second)).noAgents, true);
    await closed();
    const next = claude.use("run_with_key", { ...script("console.log('fine')"), keys });
    await (await asked()).getByRole("radio", { name: "Ends in c3D4" }).waitFor();
    assert.equal(await (await asked()).getByRole("radio", { name: /Ends in/ }).count(), 1);
    await allow();
    assert.match(await next, /fine$/);
    await engine("trash", second);
  });

  await test(browser, "runs exactly the same again for an hour, and shows what runs", async ({ app, go, allow, closed, windows, asked }) => {
    const claude = await ai();
    const same = { ...script("console.log('again')"), keys: { KEY: "openai" } };
    const first = claude.use("run_with_key", same);
    await allow("1 hour");
    assert.match(await first, /again$/);
    await closed();
    assert.match(await claude.use("run_with_key", same), /again$/);
    assert.equal(windows().length, 0);
    await go("settings/agents");
    await app.locator("#agents li", { hasText: "Claude Code in Shop" }).getByText(/^May run node -e console\.log\('again'\) with OpenAI until \d/).waitFor();
    // Another one is another question. While it runs, the person sees it and can end it.
    const long = claude.use("run_with_key", { ...script("setInterval(() => {}, 1000)"), keys: { KEY: "openai" } });
    await (await asked()).getByText("setInterval").waitFor();
    await allow();
    await app.locator("#agents li", { hasText: "Claude Code in Shop" }).getByText(/^Runs node -e "setInterval.*now, with your key$/).waitFor();
    await look(app, "ai-runs", undefined, "#agents");
    await app.locator("#agents").getByRole("button", { name: "Stop all AIs" }).click();
    assert.match((await long).error, /ended before there was an answer/);
  });

  await test(browser, "stops a command that nobody waits for any more", async ({ allow, asked, closed }) => {
    const claude = await ai();
    const mark = join(work, "beats.txt");
    void claude.use("run_with_key", { ...script(`setInterval(() => require("fs").appendFileSync("beats.txt", "."), 40)`), keys: { KEY: "openai" } });
    await asked();
    await allow();
    await until(() => existsSync(mark), "it runs");
    claude.cancel();
    await until(async () => !(await bridge()).programs[0].runs.length, "it is over");
    const size = readFileSync(mark, "utf8").length;
    await new Promise((done) => setTimeout(done, 300));
    assert.equal(readFileSync(mark, "utf8").length, size);
    await closed();
  });

  // --- A person at a terminal ---

  await test(browser, "gives a key to a terminal for the number that it shows", async ({ asked, allow, closed, app, go }) => {
    const code = "console.log('length', process.env.OPENAI_API_KEY.length); process.exit(5)";
    const run = terminal(["OPENAI_API_KEY=OpenAI", "--", "node", "-e", code]);
    const window = await asked();
    await window.getByRole("heading", { name: "Give OpenAI to a terminal?" }).waitFor();
    await window.getByText("Somebody started ctrl run").waitFor();
    await window.getByText("The terminal gets the key itself").waitFor();
    assert.equal(await window.getByRole("radio", { name: "1 hour" }).count(), 0);
    await window.waitForTimeout(750);
    await look(window, "ask-terminal", WINDOW);
    const number = await run.number();
    const field = window.getByLabel("Number that the terminal shows");
    await window.getByLabel("Master password").fill(MASTER);
    assert.ok(await yes(window).isDisabled());
    await field.fill(String(number === 99 ? 10 : number + 1));
    await yes(window).click();
    await window.getByRole("alert").getByText("The terminal that asks shows another number").waitFor();
    assert.deepEqual([await run.over(), run.text()], [false, ""]);
    await field.fill(String(number));
    await allow();
    assert.equal(await run.code, 5);
    assert.equal(run.text().trim(), `length ${KEY.length}`);
    await closed();
    assert.match((await rows())[0].slice(0, 2).join(), /^A terminal in ctrl-bridge-\w+,took$/);
    await go("activity");
    await app.getByText("got the key itself, to run node -e").first().waitFor();
  });

  await test(browser, "says in the window that there is no such key, and closes it when the terminal is gone", async ({ asked, closed, refuse }) => {
    const first = terminal(["KEY=Bank", "node", "-v"]);
    const window = await asked();
    await window.getByRole("heading", { name: "There is no such key" }).waitFor();
    await window.waitForTimeout(750);
    await look(window, "ask-terminal-none", WINDOW);
    await refuse();
    assert.equal(await first.code, 1);
    assert.match(first.errors(), /The answer in CTRL's window was no/);
    await closed();
    const second = terminal(["KEY=OpenAI", "node", "-v"]);
    await asked();
    second.child.kill();
    await closed();
  });

  await test(browser, "does not hand a key to a program that no person sees", async ({ windows, engine }) => {
    const hidden = terminal(["KEY=OpenAI", "node", "-v"], { seen: false });
    assert.equal(await hidden.code, 2);
    assert.match(hidden.errors(), /An AI uses the tool run_with_key of CTRL instead/);
    await engine("lock");
    const locked = terminal(["KEY=OpenAI", "node", "-v"]);
    assert.equal(await locked.code, 1);
    assert.match(locked.errors(), /CTRL is locked\. Unlock it, then try again\./);
    assert.equal(windows().length, 0);
  });
}, { secrets: [KEY, KEY.slice(-9), SECOND, SECOND.slice(-9), MASTER] });

// Projects: what CTRL notices on the pages of platforms, what it finds in folders, and what an
// AI may say about them.
//   node scripts/build.mjs --e2e && node tests/browser/projects.mjs
// For the switches see ais.mjs.
import assert from "node:assert/strict";
import { dirname } from "node:path";
import { ai, KEY, look, MASTER, play, put, SECRET, test, until, WINDOW, work } from "./ais.mjs";
import { click } from "./hand.mjs";

const ref = (name) => name.padEnd(20, "abcdefghijklmnopqrst").slice(0, 20);
const supabase = (name) => `https://supabase.com/dashboard/project/${ref(name)}`;
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const github = (path, body = "") => page(`GitHub - ${path}`, `<header>GitHub</header><h1>${path}</h1>${body}`).replace("<title>", `<meta name="user-login" content="anapop"><title>`);
const table = (name) => page(`Table Editor | ${name} | Ana's Org | Supabase`, "<h1>Tables</h1>");
const PAGES = {
  [`supabase.com/dashboard/project/${ref("harbor")}`]: table("Harbor"),
  [`supabase.com/dashboard/project/${ref("chess")}`]: table("Chess"),
  [`supabase.com/dashboard/project/${ref("tennis")}`]: table("Tennis"),
  [`supabase.com/dashboard/project/${ref("secretly")}`]: table("Secretly"),
  "supabase.com/dashboard/sign-in": page("Supabase", `<h1>Welcome back</h1><button onclick="location='https://github.com/login/oauth/authorize?client_id=1'">Continue with GitHub</button>`),
  "supabase.com/dashboard/projects": page("Projects | Supabase", `<h1>Your projects</h1><button>Sign out</button>`),
  "github.com/login/oauth/authorize": github("Authorize Supabase", `<button onclick="location='https://supabase.com/dashboard/projects'">Authorize</button>`),
  "github.com/anapop/harbor-app": github("anapop/harbor-app"),
  "github.com/somebody/library": github("somebody/library"),
  "app.netlify.com/projects/harbor": page("Overview | harbor | Netlify", "<h1>harbor</h1>"),
  "news-demo.ro/project/harbor": page("Harbor in the news", "<h1>Harbor</h1>"),
};
const answer = ({ url, headers: { host } }, send) => {
  const html = PAGES[host + new URL(url, "https://x").pathname];
  return html ? send(html) : send("", 404);
};

// Each test makes the projects that it needs, so that any of them can run alone.
await play(async (browser) => {
  const { engine, context, app, go } = browser;
  const login = (title, url, username, more = {}) => engine("save", { kind: "login", title, url, username, secret: SECRET, tags: [], ...more });
  const hub = await login("GitHub", "https://github.com/login", "anapop");
  const base = await login("Supabase", "https://supabase.com/dashboard/sign-in", "anapop");
  const key = await engine("save", { kind: "key", title: "OpenAI for Harbor", secret: KEY, tags: [] });
  const snapshot = () => engine("snapshot");
  const projects = async () => (await snapshot()).items.filter(({ kind, deletedAt }) => kind === "project" && !deletedAt);
  const titled = async (title) => (await projects()).find((one) => one.title === title);
  const make = async (title, uses, more) => (await engine("keepProjects", [{ title, uses: uses.map((use) => ({ at: Date.now(), ...use })), ...more }]))[0];
  const sorted = (uses) => uses.map(([item = "", place = ""]) => `${item} ${place}`).sort();
  const usesOf = ({ uses }) => sorted(uses.map(({ item, place }) => [item, place]));
  const noticed = async () => ((await snapshot()).places ?? []).map(({ place }) => place).sort();
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const NOTED = 1900; // a page counts once it was open for a moment
  const visit = async (address) => {
    const tab = await context.newPage();
    await tab.goto(address.includes("://") ? address : `https://${address}`);
    return tab;
  };
  // The popup asks for the tab in front. Here it is one itself, so it hears of the other one.
  const popupOn = async (address) => {
    await visit(address);
    const popup = await context.newPage();
    await popup.addInitScript((address) => {
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async (what) => (what.active ? (await query({})).filter(({ url }) => url === address) : query(what));
    }, address);
    await popup.goto(app.url().replace(/app\.html.*/, "popup.html"));
    return popup;
  };

  await test(browser, "notices a project on the pages of platforms, and makes one of it after a click", async () => {
    // A repository of somebody else, and a page that is no platform, are no project of this person.
    const three = ["https://app.netlify.com/projects/harbor", "https://github.com/anapop/harbor-app", supabase("harbor")];
    await visit("github.com/somebody/library");
    await visit("news-demo.ro/project/harbor");
    for (const address of three) await visit(address);
    await until(async () => (await noticed()).length >= 3, "three places are noticed");
    await pause(NOTED);
    assert.deepEqual(await noticed(), three);
    assert.equal(await titled("Harbor"), undefined); // it links nothing by itself
    await go("project");
    const idea = app.locator(".idea", { hasText: "Harbor" });
    await idea.getByText("Supabase, GitHub and Netlify").waitFor(); // the last one first
    await look(app, "projects-noticed");
    await idea.getByRole("button", { name: "Make a project" }).click();
    await app.getByRole("heading", { name: "What it runs on" }).waitFor();
    // The accounts that are in CTRL came with their places.
    assert.deepEqual(usesOf(await titled("Harbor")), sorted([[undefined, three[0]], [hub, three[1]], [base, three[2]]]));
    assert.deepEqual(await noticed(), []);
    await look(app, "project");
  });

  await test(browser, "knows which account signs in to another one, and shows it", async () => {
    const id = await make("Door", [{ item: base }]);
    const tab = await visit("supabase.com/dashboard/sign-in");
    await click(tab.getByRole("button", { name: "Continue with GitHub" }));
    await click(tab.getByRole("button", { name: "Authorize" }));
    await tab.waitForURL("**/dashboard/projects");
    await until(async () => (await engine("item", base)).via?.includes("github"), "it is known how one signs in there", 14_000);
    await go(`project/${id}`);
    const above = app.locator(".branch.opens", { hasText: "signs in to" });
    await above.locator(".branch", { hasText: "Supabase" }).waitFor();
    assert.equal(await above.locator("> .row b").innerText(), "GitHub");
    // The account of GitHub says so as well.
    await go(`all/${hub}`);
    await app.getByText("Signs in to").first().waitFor();
    await look(app, "project-account");
  });

  await test(browser, "says in the popup which project a page belongs to, or puts it into one", async () => {
    await make("Tennis", [{ item: base, place: supabase("tennis") }]);
    await (await popupOn(supabase("tennis"))).getByRole("button", { name: "Part of Tennis" }).waitFor();
    const popup = await popupOn(supabase("chess"));
    await popup.getByRole("button", { name: "Add Chess to a project" }).click();
    const name = popup.getByLabel("Or a new project");
    await name.waitFor();
    await look(popup, "popup-project", [[384, 600]]);
    assert.equal(await name.inputValue(), "Chess");
    await popup.getByRole("button", { name: "Make the project" }).click();
    await until(() => titled("Chess"), "it is a project");
    assert.deepEqual((await titled("Chess")).uses.map(({ item, place, name }) => [item, place, name]), [[base, supabase("chess"), "Chess"]]);
  });

  await test(browser, "takes a no for a place, and notes nothing while it is locked or told not to", async () => {
    const here = async () => (await noticed()).includes(supabase("secretly"));
    await engine("lock");
    const tab = await visit(supabase("secretly"));
    await pause(NOTED);
    await engine("unlock", MASTER);
    assert.equal(await here(), false);
    await engine("setSettings", { capture: "off" });
    await tab.reload();
    await pause(NOTED);
    assert.equal(await here(), false);
    await engine("setSettings", { capture: "auto" });
    await tab.reload();
    await until(here, "now it is noticed");
    await go("project");
    await app.getByRole("button", { name: "Not a project: Secretly" }).click();
    await until(async () => !(await here()), "it is gone");
    await tab.reload();
    await pause(NOTED);
    assert.equal(await here(), false);
  });

  await test(browser, "finds projects in a folder, and reads no more than their settings", async () => {
    // A folder that only this page has. The browser would show its own window for choosing one.
    await app.evaluate(async ([ref, KEY]) => {
      const root = await navigator.storage.getDirectory();
      const files = {
        "Projects/Fridge list/.git/config": '[remote "origin"]\n\turl = https://github.com/anapop/fridge-list.git\n',
        "Projects/Fridge list/.env": `SUPABASE_URL=https://${ref}.supabase.co\nOPENAI_API_KEY=${KEY}\n`,
        "Projects/Fridge list/app.json": '{ "expo": { "name": "Fridge list", "slug": "fridge-list", "owner": "anapop" } }',
        "Projects/Fridge list/node_modules/other/.env": "SUPABASE_URL=https://aaaaaaaaaaaaaaaaaaaa.supabase.co\n",
        "Projects/Notes/readme.txt": "nothing",
      };
      for (const [path, text] of Object.entries(files)) {
        const parts = path.split("/");
        let folder = root;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create: true });
        const writer = await (await folder.getFileHandle(parts.at(-1), { create: true })).createWritable();
        await writer.write(text);
        await writer.close();
      }
      window.showDirectoryPicker = () => root.getDirectoryHandle("Projects");
    }, [ref("fridge"), KEY]);
    await go("project/find");
    await app.getByText("Nothing is sent anywhere").waitFor();
    await app.getByRole("button", { name: "Choose a folder" }).click();
    const name = app.getByRole("textbox", { name: "Name of the project" });
    await name.waitFor();
    assert.deepEqual([await app.locator(".find").count(), await name.inputValue()], [1, "Fridge list"]);
    await look(app, "projects-found");
    assert.ok(!(await app.locator("body").innerText()).includes(KEY.slice(-6)));
    assert.equal(await titled("Fridge list"), undefined); // nothing is kept yet
    await app.getByRole("button", { name: "Keep this project" }).click();
    await until(() => titled("Fridge list"), "it is kept");
    const fridge = await titled("Fridge list");
    assert.deepEqual(fridge.folders, ["Projects/Fridge list"]);
    // Whose key it is nobody knows, so the platform is there without an account.
    assert.deepEqual(usesOf(fridge), sorted([[base, supabase("fridge")], [hub, "https://github.com/anapop/fridge-list"], [key], [undefined, "https://openai.com/"], [undefined, "https://expo.dev/accounts/anapop/projects/fridge-list"]]));
    await app.locator(".plate", { hasText: "Fridge list" }).waitFor();
    await look(app, "projects-all");
  });

  await test(browser, "lets an AI say what projects run on, and the person decide about each line", async ({ asked, allow, closed }) => {
    const other = await login("GitHub for clients", "https://github.com/login", "ana-client");
    const claude = await ai(undefined, "City map");
    const answer = claude.use("link_projects", {
      projects: [{
        name: "City map", website: "https://citymap-demo.ro",
        uses: [{ address: "https://github.com/citymap/citymap" }, { address: supabase("citymap") }, { address: "https://railway.com" }, { entry: "openai" }, { entry: "RevenueCat key" }],
      }],
    });
    const window = await asked();
    await window.getByRole("heading", { name: "Make City map a project?" }).waitFor();
    await window.getByText("In C:\\Work\\City map").waitFor();
    await window.getByText('CTRL has nothing called "RevenueCat key".').waitFor();
    await window.getByText("the program gets no right to use them").waitFor();
    assert.equal(await window.getByRole("radiogroup", { name: "How long" }).count(), 0); // each time anew
    await window.waitForTimeout(750);
    await look(window, "ask-link", WINDOW);
    // Two accounts could own that repository.
    await window.getByRole("combobox", { name: "Account for GitHub" }).selectOption({ label: "ana-client" });
    await window.locator("label", { hasText: "Railway" }).click();
    await allow();
    const said = await answer;
    assert.match(said, /^Saved in CTRL/);
    assert.ok(!said.includes("ana-client"), "it hears that it is done, not with which account");
    await closed();
    const map = await titled("City map");
    assert.deepEqual([map.url, map.folders], ["https://citymap-demo.ro/", ["C:\\Work\\City map"]]);
    assert.deepEqual(usesOf(map), sorted([[other, "https://github.com/citymap/citymap"], [base, supabase("citymap")], [key]]));
    // That it is there already says something about the vault, so only that is asked.
    const again = claude.use("link_projects", { projects: [{ name: "City map", uses: [{ address: "https://github.com/citymap/citymap" }] }] });
    await (await asked()).getByRole("heading", { name: "Let it see your accounts?" }).waitFor();
    await allow();
    assert.equal(await again, "CTRL has all of that already.");
    await closed();
    // No key goes this way, and no address that is none.
    assert.match((await claude.use("link_projects", { projects: [{ name: "X", uses: [{ entry: KEY }] }] })).error, /Never give a password or a key/);
    assert.match((await claude.use("link_projects", { projects: [{ name: "X", uses: [{ address: "javascript:alert(1)" }] }] })).error, /is not the address/);
    assert.equal(browser.windows().length, 0);
    await engine("trash", other);
  });

  await test(browser, "tells an AI what the project in its folder runs on, once it may look", async ({ asked, allow, closed }) => {
    await engine("patch", base, { via: ["github"] });
    await make("Shopping", [{ item: base, place: supabase("shopping") }, { place: "https://expo.dev/accounts/anapop/projects/shopping" }, { item: key }], { folders: ["Projects/Shopping"] });
    const claude = await ai(undefined, "Shopping", "D:\\Code\\Shopping");
    const answer = claude.use("projects");
    const window = await asked();
    await window.getByRole("heading", { name: "Let it see your accounts?" }).waitFor();
    await window.getByText("It asks what your projects run on").waitFor();
    await window.waitForTimeout(750);
    await look(window, "ask-projects", WINDOW);
    await allow("Until I lock");
    const { projects: [shopping] } = await answer;
    await closed();
    assert.equal(shopping.name, "Shopping");
    const on = (platform) => shopping.runsOn.find((one) => one.platform === platform);
    assert.deepEqual([on("Supabase").account.username, on("Supabase").signsInWith, on("Supabase").has[0].address], ["anapop", "GitHub, anapop", supabase("shopping")]);
    assert.equal(on("Expo").account, undefined);
    assert.deepEqual(shopping.keysAndMore.map(({ title }) => title), ["OpenAI for Harbor"]);
    // An account that is closed to AIs does not exist there either.
    await engine("patch", base, { noAgents: true });
    const { projects: [after] } = await claude.use("projects", { name: "Shopping" });
    assert.ok(!JSON.stringify(after).includes("upabase"), JSON.stringify(after));
    await engine("patch", base, { noAgents: undefined });
  });

  await test(browser, "takes the key of the project in that folder, and warns about one of another", async ({ asked, refuse, closed }) => {
    const second = await engine("save", { kind: "key", title: "OpenAI for Cinema", secret: `sk-proj-${"z9Y8x7W6".repeat(6)}`, tags: [] });
    await make("Cinema", [{ item: second }], { folders: ["C:\\Work\\Cinema"] });
    await make("Theatre", [{ item: key }], { folders: ["C:\\Work\\Theatre"] });
    const run = async (which, folder, copy) => {
      const claude = await ai(undefined, folder, copy);
      const answer = claude.use("run_with_key", { program: "node", args: ["-v"], keys: { OPENAI_API_KEY: which }, ...(!copy && { folder: work }) });
      const window = await asked();
      await window.getByText("As OPENAI_API_KEY").first().waitFor();
      const text = await window.locator("body").innerText();
      await refuse();
      await answer;
      await closed();
      await claude.end();
      return text;
    };
    assert.match(await run("OpenAI", "Cinema"), /with OpenAI for Cinema\?/);
    assert.match(await run("OpenAI", "Theatre"), /with OpenAI for Harbor\?/);
    // A second copy of a repository has another name. Git says in there what it is a copy of.
    const copy = dirname(put("new-menu-ab42de/.git", "gitdir: C:/Work/Theatre/.git/worktrees/new-menu-ab42de\n"));
    const said = await run("OpenAI for Cinema", "Theatre", copy);
    assert.match(said, /in the folder Theatre/);
    assert.match(said, /OpenAI for Cinema belongs to Cinema, but Theatre is in that folder/);
    await engine("trash", second);
  });
}, { answer, secrets: [SECRET, KEY, KEY.slice(-6), "z9Y8x7W6", MASTER] });

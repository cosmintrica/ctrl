import { describe, expect, it } from "vitest";
import { ideasFromFolders, keyDraft, readFolders, tellingFile, type Dir } from "../src/core/folders";
import type { Entry } from "../src/core/projects";

type Tree = { [name: string]: string | Tree };
const dir = (name: string, tree: Tree): Dir => ({
  name,
  list: async () => Object.entries(tree).map(([name, inside]) => (typeof inside === "string" ? { name, read: async () => inside } : { name, dir: dir(name, inside) })),
});
const read = (tree: Tree, name = "Projects") => readFolders(dir(name, tree));
const REF = "abcdefghijklmnopqrst";
const OTHER = "tsrqponmlkjihgfedcba";
const HEX = "0123456789abcdef0123456789abcdef";
const git = (url: string): Tree => ({ config: `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`, objects: { "package.json": "{}" } });
const places = async (tree: Tree) => (await read(tree, "Shop demo"))[0]?.places.map(({ place }) => place).sort();
const entry = (id: string, more: Partial<Entry>): Entry => ({ id, kind: "login", title: id, tags: [], ...more });

describe("what files tell", () => {
  it("knows a repository however it is written, and never with what is secret in it", async () => {
    for (const url of ["https://github.com/martin/shop-demo.git", "git@github.com:martin/shop-demo.git", "git@github.com-work:martin/shop-demo", "ssh://git@github.com/martin/shop-demo.git", "https://martin:" + "ghp_secret@github.com/martin/shop-demo.git"])
      expect(await places({ ".git": git(url) }), url).toEqual(["https://github.com/martin/shop-demo"]);
    expect(await places({ ".git": git("https://acme@dev.azure.com/acme/Shop/_git/app") })).toEqual(["https://dev.azure.com/acme/Shop"]);
    expect(await places({ ".git": git("https://git.example.com/a/b.git") })).toEqual([]);
  });
  it("knows a Supabase project by its address, by its database and by its link", async () => {
    const same = [`https://supabase.com/dashboard/project/${REF}`];
    expect(await places({ ".env": `SUPABASE_URL="https://${REF}.supabase.co"\n` })).toEqual(same);
    expect(await places({ ".env.local": `export DATABASE_URL=postgres://postgres.${REF}:secret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres` })).toEqual(same);
    expect(await places({ supabase: { ".temp": { "project-ref": `${REF}\n` }, "config.toml": 'project_id = "shop"\n' } })).toEqual(same);
    expect(await places({ supabase: { "config.toml": 'project_id = "shop"\n' } })).toEqual(["https://supabase.com/"]);
  });
  it("knows the settings of other platforms", async () => {
    expect(
      await places({
        ".vercel": { "project.json": "{}" },
        "netlify.toml": "[build]",
        "wrangler.jsonc": `{\n  // the worker\n  "name": "shop-api",\n  "account_id": "${HEX}",\n}`,
        ".firebaserc": '{"projects":{"default":"shop-demo-1a2b"}}',
        "firebase.json": "{}",
        app: { "app.json": '{"expo":{"slug":"shop","owner":"martin"}}', "eas.json": '{"submit":{"production":{"ios":{"ascAppId":"6443123456"}}}}' },
        server: { "fly.toml": 'app = "shop-api"\n', "sentry.properties": "defaults.org=acme\ndefaults.project=shop\n" },
      }),
    ).toEqual(
      [
        "https://vercel.com/", "https://netlify.com/", `https://dash.cloudflare.com/${HEX}/workers/services/view/shop-api`, "https://console.firebase.google.com/project/shop-demo-1a2b",
        "https://expo.dev/accounts/martin/projects/shop", "https://appstoreconnect.apple.com/apps/6443123456", "https://fly.io/apps/shop-api", "https://acme.sentry.io/projects/shop/",
      ].sort(),
    );
  });
  it("knows a platform by the name of a key, but no program on the own computer", async () => {
    const [folder] = await read({ ".env": 'OPENAI_API_KEY=sk-' + 'abcdefghijkl\nEXPO_PUBLIC_REVENUECAT_IOS_KEY=appl_abcdefgh\nR2_SECRET_ACCESS_KEY=01234567' + '89abcdef\nREDIS_URL=redis://localhost\nPOSTGRES_PASSWORD=abcdefghijklmnop\nNODE_ENV=production\nSTRIPE_KEY=\n# RESEND_API_KEY=re_x\n' }, "Shop demo");
    expect(folder!.places.map(({ place }) => place)).toEqual(["https://openai.com/", "https://revenuecat.com/", "https://cloudflare.com/"]);
    expect(folder!.keys.map(({ name }) => name)).toEqual(["OPENAI_API_KEY", "EXPO_PUBLIC_REVENUECAT_IOS_KEY", "R2_SECRET_ACCESS_KEY", "POSTGRES_PASSWORD"].filter((name) => !/PUBLIC/.test(name)));
  });
  it("leaves out samples, what is over, and folders of other people's code", async () => {
    const old = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ exp: 1_600_000_000 }))}.c2lnbmF0dXJl`;
    expect(["a/.env.example", "a/.env.sample", "a/.env.local.example", "a/env"].map((file) => tellingFile(file))).toEqual([false, false, false, false]);
    expect(["a/.env", "a/.env.local", "a/.env.production.local", "a/.dev.vars"].map((file) => tellingFile(file))).toEqual([true, true, true, true]);
    const [folder] = await read({ "package.json": "{}", ".env": `SESSION_TOKEN=${old}\n`, node_modules: { x: { ".env": "OPENAI_API_KEY=sk-" + "abcdefghijkl" } } }, "Shop demo");
    expect(folder).toEqual({ path: "Shop demo", name: "Shop demo", places: [], keys: [] });
  });
  it("knows the website, where the settings say it", async () => {
    expect((await read({ "package.json": '{"homepage":"https://shop-demo.ro"}' }, "x"))[0]!.url).toBe("https://shop-demo.ro/");
    expect((await read({ "package.json": '{"homepage":"https://github.com/martin/shop#readme"}' }, "x"))[0]).not.toHaveProperty("url");
    expect((await read({ "index.html": "", CNAME: "shop-demo.ro\n" }, "x"))[0]!.url).toBe("https://shop-demo.ro/");
  });
});

describe("a folder of projects", () => {
  const repo = (name: string) => ({ ".git": git(`https://github.com/martin/${name}.git`), "package.json": "{}" });
  it("is told from a project, also with a file of code next to them", async () => {
    const found = await read({ "index.html": "", "Shop demo": repo("shop"), Blog: repo("blog"), Photos: { "a.jpg": "" }, Clients: { Baker: repo("baker") } });
    expect(found.map(({ path }) => path)).toEqual(["Projects/Shop demo", "Projects/Blog", "Projects/Clients/Baker"]);
  });
  it("gives a name where the one of the folder says nothing", async () => {
    const found = await read({ "Shop demo": { app: { "package.json": "{}" }, firebase: { "google-services.json": '{"project_info":{"project_id":"shop-1"}}' } } });
    expect(found.map(({ name }) => name)).toEqual(["Shop demo", "Shop demo"]);
  });
  it("takes a repository inside of another one for something else", async () => {
    const found = await read({ "package.json": "{}", ".git": git("https://github.com/martin/shop.git"), tools: { helper: repo("helper") } }, "Shop demo");
    expect(found.map(({ name, places }) => [name, places.map(({ name }) => name)])).toEqual([["helper", ["helper"]], ["Shop demo", ["shop"]]]);
  });
  it("can be left in the middle", async () => {
    let seen = 0;
    expect(await readFolders(dir("Projects", { A: repo("a"), B: repo("b"), C: repo("c") }), () => ++seen < 4)).toHaveLength(1);
  });
});

describe("projects out of folders", () => {
  const env = (ref: string, key = "") => ({ ".env": `SUPABASE_URL=https://${ref}.supabase.co\n${key}` });
  it("are one when they share a place or a name", async () => {
    const found = await read({
      "Corner Bakery App": { ...env(REF), "eas.json": "{}" },
      "Corner Bakery Orders": { ".git": git("https://github.com/martin/Corner-Bakery-Orders.git") },
      "menu-review-mock": env(REF),
      ChessClub: env(OTHER),
    });
    const ideas = ideasFromFolders([], found, new Map());
    expect(ideas.map(({ title, folders }) => [title, folders.length])).toEqual([["Corner Bakery", 3], ["ChessClub", 1]]);
    expect(ideas[0]!.uses.map(({ place }) => place)).toEqual([`https://supabase.com/dashboard/project/${REF}`, "https://expo.dev/", "https://github.com/martin/Corner-Bakery-Orders"]);
  });
  it("get the accounts and the keys that are in the vault", async () => {
    const found = await read({ "Shop demo": { ...env(REF, "OPENAI_API_KEY=sk-" + "abcdefghijkl\nMAPS_API_KEY=abcdefghijklmnop\n"), ".git": git("https://github.com/martin/shop.git"), "vercel.json": "{}", "netlify.toml": "" } });
    const entries = [
      entry("github", { url: "https://github.com/", username: "Martin" }), entry("work", { url: "https://github.com/", username: "martin-work" }),
      entry("vercel", { url: "https://vercel.com/" }), entry("one", { url: "https://supabase.com/" }), entry("two", { url: "https://supabase.com/" }), entry("openai", { kind: "key" }),
    ];
    const [idea] = ideasFromFolders(entries, found, new Map([["sk-" + "abcdefghijkl", "openai"]]), 7);
    expect(idea).toMatchObject({ title: "Shop demo", sure: true, loose: [{ name: "MAPS_API_KEY" }] });
    expect(idea!.uses).toEqual(expect.arrayContaining([
      { item: "github", place: "https://github.com/martin/shop", name: "shop", at: 7 },
      { place: `https://supabase.com/dashboard/project/${REF}`, at: 7 }, // two accounts: nobody can tell from here
      { item: "vercel", at: 7 },
      { place: "https://netlify.com/", at: 7 },
      { item: "openai", at: 7 },
    ]));
  });
  it("go to the project that is there, and leave a stranger's code open", async () => {
    const found = await read({ "Shop demo": env(REF), react: { ".git": git("https://github.com/facebook/react.git") }, Empty: { "package.json": "{}" } });
    const entries = [entry("p", { kind: "project", title: "The shop", uses: [{ place: `https://supabase.com/dashboard/project/${REF}`, at: 1 }] }), entry("github", { url: "https://github.com/", username: "martin" })];
    expect(ideasFromFolders(entries, found, new Map()).map(({ id, title, sure }) => [id, title, sure])).toEqual([["p", "The shop", true], [undefined, "React", false]]);
  });
  it("become one where two groups are about the same project of the vault", async () => {
    const found = await read({ Backend: { ...env(REF), ".git": git("https://github.com/martin/orders.git") }, Storefront: { ".git": git("https://github.com/martin/storefront.git"), "netlify.toml": "" } });
    const uses = [{ place: `https://supabase.com/dashboard/project/${REF}`, at: 1 }, { place: "https://github.com/martin/storefront", at: 1 }];
    const ideas = ideasFromFolders([entry("p", { kind: "project", title: "Bakery", uses })], found, new Map());
    expect(ideas.map(({ id, title, folders }) => [id, title, folders])).toEqual([["p", "Bakery", ["Projects/Backend", "Projects/Storefront"]]]);
  });
  it("keep the name of a platform that is opened with the account of another site", async () => {
    const [idea] = ideasFromFolders([entry("google", { url: "https://accounts.google.com/" })], await read({ "Shop demo": { ".env": "GEMINI_API_KEY=AIzaSyAbcdefghijklmnop" } }), new Map());
    expect(idea!.uses).toEqual([expect.objectContaining({ item: "google", place: "https://aistudio.google.com/" })]);
  });
});

describe("a key of a settings file", () => {
  it("is called what its variable says, with the name of the company as it writes it", () => {
    const title = (name: string, value = "abcdefghijklmnop") => keyDraft({ name, value }, "Shop").title;
    expect(["SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "REVENUECAT_API_KEY", "JWT_SECRET", "NEXTAUTH_SECRET", "GEMINI_API_KEY", "R2_SECRET_ACCESS_KEY", "telegramBotToken"].map((name) => title(name))).toEqual([
      "Supabase service role key", "OpenAI API key", "RevenueCat API key", "JWT secret", "Nextauth secret", "Gemini API key", "R2 secret access key", "Telegram bot token",
    ]);
  });
  it("leads to where it was made, and says which project uses it", () => {
    expect(keyDraft({ name: "SUPABASE_SERVICE_ROLE_KEY", value: "abcdefghijklmnop" }, "Shop")).toEqual({
      kind: "key", title: "Supabase service role key", secret: "abcdefghijklmnop", url: "https://supabase.com/", usedBy: "Shop", tags: [], source: "Settings file",
    });
    expect(keyDraft({ name: "WHATEVER_KEY", value: "abcdefghijklmnop" }, "Shop")).not.toHaveProperty("url");
  });
});

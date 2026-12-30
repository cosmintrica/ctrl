import { describe, expect, it } from "vitest";
import { draftsOf, fitsOffers, LEFT_OUT, offersFor, projectsFor, projectsIn, readLinks, type Linked } from "../src/core/links";
import { findFor, keysFor } from "../src/core/tools";
import type { Draft } from "../src/core/vault";
import { device, login, MASTER } from "./helpers";

const REF = "abcdefghijklmnopqrst";
const OTHER = "tsrqponmlkjihgfedcba";
const supabase = (ref: string) => `https://supabase.com/dashboard/project/${ref}`;
const HIDDEN = "zebra";

// Two projects, with a Supabase account each, and one account that is closed to AIs.
async function world() {
  const { engine } = device();
  await engine.create(MASTER);
  const save = (draft: Partial<Draft>) => engine.save(login({ secret: undefined, ...draft }));
  const github = await save({ title: "GitHub", username: "martin" });
  const shop = await save({ title: "Supabase", url: "https://supabase.com/", username: "martin", via: ["github"] });
  const chess = await save({ title: "Supabase", url: "https://supabase.com/", username: "chess@example.com" });
  const closed = await save({ title: `Netlify ${HIDDEN}`, url: "https://app.netlify.com/", username: HIDDEN, noAgents: true });
  const key = (title: string, more: Partial<Draft> = {}) => engine.save({ kind: "key", title, secret: `${title}-abcdefghijklmnop`, tags: [], ...more });
  const [openai, old] = [await key("OpenAI"), await key("OpenAI")];
  const [one, two] = await engine.keepProjects([
    { title: "Shop demo", url: "https://shop-demo.ro/", folders: ["Projects/Shop demo"], uses: [{ item: shop, place: supabase(REF), name: "Shop", at: 1 }, { item: closed, place: `https://app.netlify.com/projects/${HIDDEN}`, at: 1 }, { item: openai, at: 1 }, { place: "https://expo.dev/", at: 1 }] },
    { title: "ChessClub", folders: ["C:\\Projects\\ChessClub"], uses: [{ item: chess, place: supabase(OTHER), at: 1 }, { item: old, at: 1 }] },
  ]);
  await engine.save({ kind: "project", title: `Secret ${HIDDEN}`, noAgents: true, tags: [] });
  return { engine, github, shop, chess, closed, openai, old, one: one!, two: two!, items: async () => (await engine.snapshot()).items };
}

describe("what an AI learns about a project", () => {
  it("is where it runs, with which account, and which account opens it", async () => {
    const { items, one, shop, github, openai } = await world();
    const answer = projectsFor(await items(), "", "Shop demo");
    expect(answer).toEqual({
      projects: [{
        id: one, name: "Shop demo", website: "https://shop-demo.ro/",
        runsOn: [
          { platform: "GitHub", account: { id: github, title: "GitHub", username: "martin" } },
          { platform: "Supabase", account: { id: shop, title: "Supabase", username: "martin" }, signsInWith: "GitHub, martin", has: [{ what: "Project", name: "Shop", address: supabase(REF) }] },
          { platform: "Expo" },
        ],
        keysAndMore: [{ id: openai, title: "OpenAI", kind: "key", has: ["key"] }],
      }],
      others: ["ChessClub"],
    });
    expect(projectsFor(await items(), "shop", "")).toMatchObject({ projects: [{ name: "Shop demo" }] });
  });
  it("leaves out what is closed to AIs, with its place, and says nothing about it", async () => {
    const { items } = await world();
    const all = await items();
    for (const answer of [projectsFor(all, "", ""), projectsFor(all, "Shop demo", ""), projectsFor(all, `Secret ${HIDDEN}`, ""), findFor(all, "shop demo")]) expect(JSON.stringify(answer)).not.toContain(HIDDEN);
    expect(projectsFor(all, "Something else", "")).toMatchObject({ others: ["ChessClub", "Shop demo"], nothing: expect.stringContaining("no project with that name") });
    expect(projectsFor([], "", "Shop demo")).toEqual({ nothing: expect.stringContaining("knows no projects yet") });
  });
  it("finds what a project uses by its name, and says of each entry where it is used", async () => {
    const { items, shop, chess } = await world();
    const all = await items();
    expect(findFor(all, "supabase").found).toEqual(expect.arrayContaining([expect.objectContaining({ id: shop, projects: ["Shop demo"] }), expect.objectContaining({ id: chess, projects: ["ChessClub"] })]));
    expect(findFor(all, "chessclub").found!.map(({ title }) => title).sort()).toEqual(["ChessClub", "OpenAI", "Supabase"]);
  });
  it("gives the key of the project in its folder first", async () => {
    const { items, openai, old } = await world();
    const all = await items();
    const wanted = { which: "OpenAI", variables: [{ name: "OPENAI_API_KEY", part: "key" as const }] };
    expect(keysFor(all, wanted, projectsIn(all, "Shop demo"))).toEqual([openai, old]);
    expect(keysFor(all, wanted, projectsIn(all, "chessclub"))).toEqual([old, openai]);
    expect(projectsIn(all, "")).toEqual([]);
    // The folder of the command says more than the one the program was started in, and of a path
    // the innermost folder.
    const names = (...places: (string | undefined)[]) => projectsIn(all, ...places).map(({ title }) => title);
    expect(names("C:\\Work\\Shop demo\\client", "ChessClub")).toEqual(["Shop demo"]);
    expect(names("C:\\ChessClub\\Shop demo")).toEqual(["Shop demo"]);
    expect(names("C:\\Work", "ChessClub")).toEqual(["ChessClub"]);
    expect(names("C:/ChessClub/.claude/worktrees/new-menu-ab42de")).toEqual(["ChessClub"]);
    expect(names(undefined, "Other")).toEqual([]);
  });
});

describe("what a program wants to add to projects", () => {
  const ask = (name: string, uses: Linked["uses"], more: Partial<Linked> = {}): Linked => ({ name, uses, ...more });
  it("has to make sense, and never holds a key", () => {
    const read = (uses: unknown, name: unknown = "Shop") => readLinks({ projects: [{ name, uses }] });
    expect(readLinks({})).toBe("Say at least one project.");
    expect(read([], "")).toContain("name of each");
    expect(read([{}])).toContain("Say of each thing");
    expect(read([{ address: "http://github.com/a/b" }])).toContain("not the address");
    expect(read([{ address: "javascript:alert(1)" }])).toContain("not the address");
    expect(read([{ entry: `sk-proj-${"a1B2c3D4".repeat(6)}` }])).toContain("Never give a password or a key");
    expect(readLinks({ projects: [{ name: " Shop\n demo ", website: "shop-demo.ro", folder: "C:\\Shop", uses: [{ address: "https://github.com/a/b", entry: "GitHub", more: 1 }, null] }] })).toEqual([
      { name: "Shop demo", website: "https://shop-demo.ro/", folder: "C:\\Shop", uses: [{ address: "https://github.com/a/b", entry: "GitHub" }] },
    ]);
  });
  it("is offered with the account that is meant, or with all that could be", async () => {
    const { items, github, shop, chess, openai, old } = await world();
    const [offer] = offersFor(await items(), [ask("New one", [
      { address: "https://github.com/martin/new-one/tree/main" }, { address: supabase("a".repeat(20)) }, { address: supabase("b".repeat(20)), entry: chess }, { address: "https://expo.dev/signup" }, { entry: "OpenAI" }, { entry: "Nobody" }, { entry: `Netlify ${HIDDEN}` },
    ], { folder: "C:\\Projects\\New one", website: "https://new-one.ro/" })]);
    expect(offer).toEqual({
      title: "New one", url: "https://new-one.ro/", folder: "C:\\Projects\\New one", unknown: ["Nobody", `Netlify ${HIDDEN}`],
      uses: [
        { place: "https://github.com/martin/new-one", name: "new-one", items: [github], guess: github },
        { place: supabase("a".repeat(20)), items: expect.arrayContaining([shop, chess]) },
        { place: supabase("b".repeat(20)), items: [chess, shop], guess: chess },
        { place: "https://expo.dev/", items: [] },
        { items: expect.arrayContaining([openai, old]), guess: expect.any(String) },
      ],
    });
  });
  it("goes to the project that is there, by its name or its folder, and only what is new", async () => {
    const { items, one, two, chess } = await world();
    const all = await items();
    expect(offersFor(all, [ask("shop-demo", [{ address: `${supabase(REF)}/editor` }, { address: "https://expo.dev/" }]), ask("chess", [{ entry: chess }], { folder: "D:/Work/ChessClub" })])).toEqual([]);
    expect(offersFor(all, [ask("whatever", [{ address: "https://github.com/martin/chess" }], { folder: "D:/Work/ChessClub", website: "chess.ro" })])).toMatchObject([{ id: two, title: "ChessClub", url: "chess.ro", uses: [{ name: "chess" }] }]);
    const [closed] = offersFor(all, [ask(`Secret ${HIDDEN}`, [])]);
    expect(closed).toEqual({ title: `Secret ${HIDDEN}`, uses: [], unknown: [] }); // as if it were not there
    expect(offersFor(all, [ask("Shop demo", [{ address: "https://github.com/martin/shop" }])])[0]!.id).toBe(one);
  });
  it("does not tell of a closed account by what is not offered, and brings nothing twice", async () => {
    const { engine, items, one, closed } = await world();
    const place = `https://app.netlify.com/projects/${HIDDEN}`;
    const offered = offersFor(await items(), [ask("Shop demo", [{ address: place }])]);
    expect(offered).toMatchObject([{ id: one, uses: [{ place, items: [] }] }]);
    await engine.keepProjects(draftsOf(offered, [""]));
    const { uses } = (await items()).find(({ id }) => id === one)!;
    expect(uses!.filter((use) => use.place === place)).toMatchObject([{ item: closed }]);
  });
  it("becomes what the person left ticked", () => {
    const offered = [
      { title: "Shop", folder: "C:\\Shop", unknown: [], uses: [{ place: supabase(REF), name: "Shop", items: ["a", "b"] }, { items: ["k"], guess: "k" }] },
      { id: "p", title: "Chess", unknown: [], uses: [{ place: "https://expo.dev/", items: [] }] },
    ];
    expect([["a", "k", ""], ["", LEFT_OUT, LEFT_OUT]].map((picks) => fitsOffers(offered, picks))).toEqual([true, true]);
    expect([undefined, ["a", "k"], ["c", "k", ""], ["a", "", ""], ["a", "k", "x"]].map((picks) => fitsOffers(offered, picks))).toEqual([false, false, false, false, false]);
    expect(draftsOf(offered, ["b", LEFT_OUT, ""], 5)).toEqual([
      { title: "Shop", url: undefined, folders: ["C:\\Shop"], uses: [{ item: "b", place: supabase(REF), name: "Shop", at: 5 }] },
      { id: "p", title: "Chess", url: undefined, uses: [{ place: "https://expo.dev/", at: 5 }] },
    ]);
    expect(draftsOf(offered, [LEFT_OUT, LEFT_OUT, LEFT_OUT])).toEqual([]);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { alike, cleanFolders, cleanUses, doorFinder, guessesFor, ideasFrom, likelyAccount, nameFor, openedBy, projectsOf, sayPlace, treeOf, type Branch } from "../src/core/projects";
import * as V from "../src/core/vault";

const REF = "abcdefghijklmnopqrst";
const OTHER = "tsrqponmlkjihgfedcba";
const supabase = (ref = REF) => `https://supabase.com/dashboard/project/${ref}`;
const repo = (name: string, owner = "martin") => `https://github.com/${owner}/${name}`;
const day = 86_400_000;

let v: V.Vault;
let now = 1_000 * day;
beforeEach(() => {
  v = V.emptyVault({} as JsonWebKey);
  now = 1_000 * day;
});
const add = (draft: Partial<V.Draft> & { title: string }, vault = v) => V.saveItem(vault, { kind: "login", tags: [], ...draft }, undefined, now).id;
const uses = (id: string, vault = v) => (vault.items[id]!.uses ?? []).map(({ at: _, ...used }) => used);
const visit = (url: string, more: Partial<Parameters<typeof V.notePlace>[1]> = {}) => V.notePlace(v, { url, title: "", mine: true, at: now, ...more });

describe("what a project uses", () => {
  it("is kept once, and an account with its place says more than either alone", () => {
    expect(cleanUses([{ item: "a", at: 1 }, { item: "a", at: 2 }, { place: supabase(), at: 1 }, { place: `${supabase()}/editor`, name: "Shop", at: 2 }])).toEqual([{ item: "a", at: 1 }, { place: supabase(), name: "Shop", at: 1 }]);
    expect(cleanUses([{ item: "a", at: 1 }, { place: supabase(), name: "Shop", at: 1 }, { item: "a", place: supabase(), at: 3 }])).toEqual([{ item: "a", place: supabase(), name: "Shop", at: 3 }]);
    // The same account can have two projects, and two accounts the same place.
    expect(cleanUses([{ item: "a", place: supabase(), at: 1 }, { item: "a", place: supabase(OTHER), at: 1 }, { item: "b", place: supabase(), at: 1 }])).toHaveLength(3);
  });
  it("leaves out what is nothing or could run", () => {
    expect(cleanUses([{ at: 1 }, { place: "javascript:alert(1)", at: 1 }, { place: "http://supabase.com/x", at: 1 }, { item: "", at: 1 }, { item: 5 as never, at: 1 }])).toEqual([]);
    expect(cleanUses([{ item: "a", name: "alone", at: Number.NaN }], 7)).toEqual([{ item: "a", at: 7 }]);
  });
  it("has folders, each once", () => {
    expect(cleanFolders(["C:\\Projects\\shop\\", "C:\\Projects\\shop", " ", "/home/me/shop/"])).toEqual(["C:\\Projects\\shop", "/home/me/shop"]);
  });
});

describe("names", () => {
  it("are alike when one is the other or begins with all of it", () => {
    for (const [a, b] of [["Corner Bakery", "corner-bakery"], ["cornerbakery", "Corner-Bakery-Orders"], ["CornerBakery", "cornerbakery.ro"], ["citymap", "citymap-prod"], ["Farmácia Lua", "farmacia-lua-4f2a"]] as const) {
      expect(alike(a, b), `${a} ${b}`).toBe(true);
      expect(alike(b, a), `${b} ${a}`).toBe(true);
    }
    for (const [a, b] of [["Corner Bakery", "Corner Shop"], ["chess", "chessclub"], ["my-app", "my-app-2"], ["website", "website"], ["shop", "shopping"], ["", ""], [undefined, "x"], ["ab", "ab"]] as const) expect(alike(a, b), `${a} ${b}`).toBe(false);
  });
  it("become one that a person would write", () => {
    expect(nameFor(["Corner-Bakery-Orders", "corner-bakery", "cornerbakery"])).toBe("Corner Bakery");
    expect(nameFor(["shop-demo.ro"])).toBe("Shop Demo");
    expect(nameFor(["shop-demo", "Shop demo"])).toBe("Shop demo");
    expect(nameFor([])).toBe("");
  });
});

describe("which account opens which", () => {
  it("is known when there is one, when one has that name, or when somebody said it", () => {
    const github = add({ title: "GitHub", url: "https://github.com", username: "martin" });
    const shop = add({ title: "Supabase", url: "https://supabase.com", username: "martin", via: ["github"] });
    const door = (id: string) => doorFinder(Object.values(v.items))(v.items[id]!)[0]!;
    expect(door(shop).door?.id).toBe(github);
    const second = add({ title: "GitHub work", url: "https://github.com", username: "martin-work" });
    expect(door(shop).door?.id).toBe(github);
    const chess = add({ title: "Supabase", url: "https://supabase.com", username: "somebody@example.com", via: ["github"] });
    expect(door(chess)).toMatchObject({ via: "github", choices: [{ id: github }, { id: second }] });
    expect(door(chess).door).toBeUndefined();
    V.saveItem(v, { ...v.items[chess]!, doors: [second] }, chess);
    expect(door(chess).door?.id).toBe(second);
    expect(openedBy(Object.values(v.items), github).map(({ id }) => id)).toEqual([shop]);
    expect(openedBy(Object.values(v.items), second).map(({ id }) => id)).toEqual([chess]);
    V.trashItem(v, second);
    expect(door(chess).door?.id).toBe(github); // the only one left
  });
  it("asks nothing about passkeys, and an account does not open itself", () => {
    const google = add({ title: "Google", url: "https://accounts.google.com", via: ["google", "passkey"] });
    expect(doorFinder(Object.values(v.items))(v.items[google]!)).toEqual([{ via: "google", choices: [] }]);
  });
  it("forgets them with the way of signing in", () => {
    const id = add({ title: "X", url: "https://x.ro", via: ["github"], doors: ["a", "a"] });
    expect(v.items[id]!.doors).toEqual(["a"]);
    V.saveItem(v, { ...v.items[id]!, via: [] }, id);
    expect(v.items[id]).not.toHaveProperty("doors");
  });
});

describe("the account behind a place", () => {
  it("is the one with that name, or the one used last", () => {
    const a = add({ title: "Supabase", url: "https://supabase.com", username: "a@example.com", usedAt: 5 });
    const b = add({ title: "Supabase", url: "https://supabase.com/dashboard", username: "b@example.com", usedAt: 9 });
    expect(likelyAccount(Object.values(v.items), supabase())?.id).toBe(b);
    expect(likelyAccount(Object.values(v.items), supabase(), "A@example.com")?.id).toBe(a);
    expect(likelyAccount(Object.values(v.items), "https://fly.io/apps/x")).toBeUndefined();
    const microsoft = add({ title: "Microsoft", url: "https://login.microsoftonline.com" });
    expect(likelyAccount(Object.values(v.items), "https://dev.azure.com/acme/Shop")?.id).toBe(microsoft);
  });
});

describe("places noticed in the browser", () => {
  it("are kept once, with a name and an account when those are known", () => {
    const github = add({ title: "GitHub", url: "https://github.com", username: "martin" });
    expect(visit(`${repo("shop-demo")}/issues`, { username: "martin" })).toBe(true);
    expect(visit(repo("shop-demo"), { username: "martin" })).toBe(false);
    expect(visit(supabase())).toBe(true);
    expect(visit(`${supabase()}/editor`, { title: "users | Table Editor | Shop demo | Me | Supabase" })).toBe(true);
    expect(V.openPlaces(v)).toEqual(expect.arrayContaining([{ place: repo("shop-demo"), what: "Repository", name: "shop-demo", item: github, at: now }, { place: supabase(), what: "Project", name: "Shop demo", at: now }]));
  });
  it("leave out other people's pages, sites that CTRL stays away from, and all else", () => {
    expect(visit(repo("react", "facebook"), { mine: false })).toBe(false);
    V.setNever(v, "https://supabase.com");
    expect(visit(supabase())).toBe(false);
    expect(visit("https://example.com/project/1")).toBe(false);
    expect(v.places).toBeUndefined();
  });
  it("do not come back once waved away, or once in a project", () => {
    visit(supabase());
    V.dismissPlaces(v, [supabase()]);
    expect(visit(supabase(), { title: "Shop | Me | Supabase" })).toBe(false);
    expect(V.openPlaces(v)).toEqual([]);
    visit(repo("shop"));
    const id = add({ title: "Shop", kind: "project", uses: [{ place: repo("shop"), at: now }] });
    expect(V.openPlaces(v)).toEqual([]);
    V.dropUse(v, id, { place: repo("shop") });
    expect(uses(id)).toEqual([]);
    expect(V.openPlaces(v)).toEqual([]);
  });
  it("are not proposed again when their project goes to the trash", () => {
    visit(repo("shop"));
    const id = add({ title: "Shop", kind: "project", uses: [{ place: repo("shop"), at: now }] });
    V.trashItem(v, id);
    expect(V.openPlaces(v)).toEqual([]);
    V.restoreItem(v, id);
    expect(uses(id)).toEqual([{ place: repo("shop") }]);
  });
  it("give a project that only knows an address its name", () => {
    const id = add({ title: "Shop", kind: "project", uses: [{ place: supabase(), at: 1 }] });
    expect(visit(supabase(), { title: "Shop demo | Me | Supabase" })).toBe(true);
    expect(uses(id)).toEqual([{ place: supabase(), name: "Shop demo" }]);
    expect(visit(supabase(), { title: "Renamed | Me | Supabase" })).toBe(false);
  });
  it("stay few", () => {
    for (let i = 0; i < 230; i++) visit(`https://fly.io/apps/a${i}`, { at: now + i });
    V.dismissPlaces(v, ["https://fly.io/apps/a0"]);
    V.tidy(v, now + day);
    expect(V.openPlaces(v)).toHaveLength(200);
    expect(v.places!["https://fly.io/apps/a0"]!.dismissed).toBe(true);
    expect(v.places!["https://fly.io/apps/a1"]).toBeUndefined();
  });
});

describe("ideas for projects", () => {
  const ideas = () => ideasFrom(Object.values(v.items), V.openPlaces(v)).map(({ name, project, url, places }) => ({ name, project, url, places: places.map(({ place }) => place).sort() }));
  it("put together what has the same name", () => {
    visit(repo("Corner-Bakery-Orders"));
    visit("https://app.netlify.com/sites/cornerbakery");
    visit(supabase(), { title: "Corner Bakery | Me | Supabase" });
    visit("https://dash.cloudflare.com/0123456789abcdef0123456789abcdef/cornerbakery.ro");
    visit(supabase(OTHER), { title: "ChessClub | Me | Supabase" });
    visit("https://appstoreconnect.apple.com/apps/6443");
    expect(ideas()).toEqual([
      { name: "Corner Bakery", project: undefined, url: "https://cornerbakery.ro/", places: expect.arrayContaining([repo("Corner-Bakery-Orders"), supabase()]) },
      { name: "ChessClub", project: undefined, url: undefined, places: [supabase(OTHER)] },
      { name: "", project: undefined, url: undefined, places: ["https://appstoreconnect.apple.com/apps/6443"] },
    ]);
    expect(ideas()[0]!.places).toHaveLength(4);
  });
  it("go to the project that is there already", () => {
    const id = add({ title: "Shop demo", kind: "project" });
    visit(repo("shop-demo-api"));
    expect(ideas()).toEqual([{ name: "Shop demo", project: id, url: undefined, places: [repo("shop-demo-api")] }]);
  });
  it("know a project by the names of its places too", () => {
    const id = add({ title: "The big one", kind: "project", uses: [{ place: repo("corner-bakery"), at: 1 }] });
    visit("https://app.netlify.com/projects/cornerbakery");
    expect(ideas()[0]!.project).toBe(id);
  });
});

describe("entries that are probably about a project", () => {
  it("are on its site, carry its name, or say so", () => {
    const site = add({ title: "Admin", url: "https://admin.shopdemo.ro" });
    const named = add({ title: "Shop Demo newsletter", url: "https://mail.example" });
    const used = add({ title: "OpenAI", kind: "key", secret: "sk-x", usedBy: "The chat of shop-demo\nn8n" });
    const tagged = add({ title: "Stripe", tags: ["shop demo"] });
    const linked = add({ title: "Shop Demo stats" });
    add({ title: "Something else", usedBy: "the workshop demonstration" });
    add({ title: "Shop Demo old", kind: "project" });
    const found = guessesFor(Object.values(v.items), { title: "Shop demo", url: "https://shopdemo.ro", uses: [{ item: linked, at: 1 }] }).map(({ id }) => id);
    expect(found.sort()).toEqual([site, named, used, tagged].sort());
  });
});

describe("projects in the vault", () => {
  it("hold links and no secrets", () => {
    const account = add({ title: "Supabase", url: "https://supabase.com" });
    const id = add({ kind: "project", title: " Shop ", url: "shop.ro", secret: "never", username: "never", uses: [{ item: account, place: `${supabase()}/sql`, at: now }], folders: ["C:\\Projects\\shop\\"] });
    expect(v.items[id]).toMatchObject({ kind: "project", title: "Shop", url: "https://shop.ro/", folders: ["C:\\Projects\\shop"] });
    expect(v.items[id]).not.toHaveProperty("secret");
    expect(v.items[id]).not.toHaveProperty("username");
    expect(uses(id)).toEqual([{ item: account, place: supabase() }]);
    expect(projectsOf(V.viewItems(v), account).map(({ title }) => title)).toEqual(["Shop"]);
    expect(V.viewItems(v).find((i) => i.id === id)).toMatchObject({ issues: [], hasSecret: false });
    expect(() => add({ kind: "project", title: "" })).toThrow("Give it a name.");
  });
  it("grow and shrink one link at a time", () => {
    const account = add({ title: "Supabase", url: "https://supabase.com" });
    const id = add({ kind: "project", title: "Shop" });
    V.keepProject(v, { id: id, uses: [{ item: account, at: 1 }] });
    V.keepProject(v, { id: id, uses: [{ item: account, place: supabase(), at: 2 }, { place: repo("shop"), at: 2 }] });
    expect(uses(id)).toEqual([{ item: account, place: supabase() }, { place: repo("shop") }]);
    V.dropUse(v, id, { item: account, place: supabase() });
    expect(uses(id)).toEqual([{ place: repo("shop") }]);
    expect(() => V.keepProject(v, { id: account, uses: [] })).toThrow("This project no longer exists.");
    V.trashItem(v, id);
    expect(() => V.keepProject(v, { id: id, uses: [] })).toThrow("This project no longer exists.");
  });
  it("keep a key when a new one takes its place", () => {
    const old = add({ kind: "key", title: "OpenAI", secret: "sk-old" });
    const fresh = add({ kind: "key", title: "OpenAI key", secret: "sk-new" });
    const id = add({ kind: "project", title: "Shop", uses: [{ item: fresh, at: 1 }] });
    V.replaceKey(v, old, fresh);
    expect(uses(id)).toEqual([{ item: old }]);
  });
  it("ask for a newer CTRL in the shared file", () => {
    const account = add({ title: "Supabase", url: "https://supabase.com" });
    expect(V.formatOf(v)).toBe(1);
    visit(supabase());
    expect(V.formatOf(v)).toBe(3);
    delete v.places;
    expect(V.formatOf(v)).toBe(1);
    const id = add({ kind: "project", title: "Shop", uses: [{ item: account, at: 1 }] });
    expect(V.formatOf(v)).toBe(3);
    V.purgeItem(v, id);
    V.saveItem(v, { ...v.items[account]!, via: ["github"], doors: ["x"] }, account);
    expect(V.formatOf(v)).toBe(3);
  });
  it("become a project again after an older CTRL made an account of one", () => {
    const id = add({ kind: "project", title: "Shop", uses: [{ place: supabase(), at: 1 }] });
    v.items[id]!.kind = "login";
    V.tidy(v, now + 1);
    expect(v.items[id]!.kind).toBe("project");
  });
});

describe("a project as a tree", () => {
  const drawn = (branches: Branch<V.ItemView>[]): unknown[] =>
    branches.map(({ item, url, places, opens, isUsed, doors, choices }) => [
      item?.title ?? url, places.length, ...(isUsed ? [] : ["only opens"]), ...(doors.length ? [doors.map(({ via, choices }) => `${via} ${choices.length}`).join()] : []), ...(choices.length ? [`${choices.length} choices`] : []), ...(opens.length ? [drawn(opens)] : []),
    ]);
  const tree = (id: string) => {
    const items = V.viewItems(v);
    const { tree, rest } = treeOf(items, items.find((item) => item.id === id)!);
    return { tree: drawn(tree), rest: rest.map(({ title }) => title) };
  };
  it("puts what an account opens under it, also when that one is behind another", () => {
    const google = add({ title: "Google", url: "https://accounts.google.com", username: "me@example.com" });
    const github = add({ title: "GitHub", url: "https://github.com", username: "martin", via: ["google"] });
    const supa = add({ title: "Supabase", url: "https://supabase.com", username: "martin", via: ["github"] });
    const cloudflare = add({ title: "Cloudflare", url: "https://dash.cloudflare.com", username: "me@example.com", secret: "x" });
    const key = add({ kind: "key", title: "OpenAI", secret: "sk-1" });
    const id = add({ kind: "project", title: "Shop", uses: [{ item: supa, place: supabase(), at: 1 }, { item: supa, place: supabase(OTHER), at: 1 }, { item: cloudflare, at: 1 }, { item: key, at: 1 }, { item: github, place: repo("shop"), at: 1 }, { place: "https://expo.dev/", at: 1 }] });
    expect(tree(id)).toEqual({ tree: [["Google", 0, "only opens", [["GitHub", 1, [["Supabase", 2]]]]], ["Cloudflare", 0], ["https://expo.dev/", 0]], rest: ["OpenAI"] });
    expect(google).toBeTruthy();
  });
  it("says when it cannot tell which account it is", () => {
    add({ title: "GitHub", url: "https://github.com", username: "one" });
    add({ title: "GitHub", url: "https://github.com", username: "two" });
    const supa = add({ title: "Supabase", url: "https://supabase.com", via: ["github"] });
    add({ title: "Supabase work", url: "https://supabase.com" });
    const id = add({ kind: "project", title: "Shop", uses: [{ item: supa, at: 1 }, { place: supabase(OTHER), name: "Shop", at: 1 }] });
    expect(tree(id).tree).toEqual([["Supabase", 0, "github 2"], [supabase(OTHER), 1, "2 choices"]]);
  });
  it("survives accounts that open each other, and what is gone", () => {
    const google = add({ title: "Google", url: "https://accounts.google.com", via: ["github"] });
    const github = add({ title: "GitHub", url: "https://github.com", via: ["google"] });
    const gone = add({ title: "Old", url: "https://old.example" });
    const id = add({ kind: "project", title: "Shop", uses: [{ item: google, at: 1 }, { item: github, at: 1 }, { item: gone, at: 1 }, { item: "nobody", place: supabase(), at: 1 }] });
    V.trashItem(v, gone);
    expect(tree(id).tree).toEqual([["GitHub", 0, "google 1", [["Google", 0]]], [supabase(), 1]]);
  });
});

describe("two devices", () => {
  const copy = () => structuredClone(v);
  it("keep the links that each of them added", () => {
    const account = add({ title: "Supabase", url: "https://supabase.com" });
    const id = add({ kind: "project", title: "Shop", folders: ["C:\\a"] });
    const [a, b] = [copy(), copy()];
    V.keepProject(a, { id: id, uses: [{ item: account, at: 1 }] }, now + 10);
    V.keepProject(b, { id: id, uses: [{ item: account, place: supabase(), at: 2 }] }, now + 20);
    V.saveItem(b, { ...b.items[id]!, folders: ["C:\\a", "C:\\b"] }, id, now + 30);
    const [ab, ba] = [V.mergeVaults(a, b), V.mergeVaults(b, a)];
    expect(uses(id, ab)).toEqual([{ item: account, place: supabase() }]);
    expect(ab.items[id]!.folders).toEqual(["C:\\a", "C:\\b"]);
    expect(V.fingerprint(ab)).toBe(V.fingerprint(ba));
  });
  it("let a link go that one of them took out", () => {
    const id = add({ kind: "project", title: "Shop", uses: [{ place: supabase(), at: 1 }, { place: repo("shop"), at: 1 }] });
    const [a, b] = [copy(), copy()];
    V.dropUse(a, id, { place: supabase() }, now + 10);
    b.items[id]!.usedAt = now + 99;
    expect(uses(id, V.mergeVaults(a, b))).toEqual([{ place: repo("shop") }]);
    expect(uses(id, V.mergeVaults(b, a))).toEqual([{ place: repo("shop") }]);
  });
  it("agree about places, and a no is a no", () => {
    visit(supabase());
    const [a, b] = [copy(), copy()];
    V.dismissPlaces(a, [supabase()]);
    V.notePlace(b, { url: repo("shop"), title: "", mine: true, at: now + 5 });
    const merged = V.mergeVaults(a, b);
    expect(V.openPlaces(merged).map(({ place }) => place)).toEqual([repo("shop")]);
    expect(V.fingerprint(merged)).toBe(V.fingerprint(V.mergeVaults(b, a)));
  });
});

it("says what a place is called", () => {
  expect([sayPlace({ place: supabase(), name: "Shop" }), sayPlace({ place: repo("shop") }), sayPlace({ place: supabase() })]).toEqual(["Shop", "shop", "abcdefghijkl\u2026"]);
});

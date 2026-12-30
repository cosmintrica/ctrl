import { describe, expect, it } from "vitest";
import { DAY } from "../src/core/dates";
import { applyImport, planImport } from "../src/core/importers";
import * as V from "../src/core/vault";
import { asStored, login } from "./helpers";

const vault = () => V.emptyVault({});
const event = (extra: Partial<V.LoginEvent> = {}): V.LoginEvent => ({
  type: "login",
  url: "https://github.com/session",
  username: "martin",
  secret: "Xy7!kLm2@pQr9",
  at: Date.now(),
  ...extra,
});

describe("saving", () => {
  it("names an entry after its site and keeps old passwords", () => {
    const v = vault();
    const item = V.saveItem(v, login({ title: "" }));
    expect(item.title).toBe("GitHub");
    const next = V.saveItem(v, { ...item, secret: "new-secret" }, item.id);
    expect(next.history?.map((h) => h.secret)).toEqual(["Xy7!kLm2@pQr9"]);
    expect(next.updatedAt).toBeGreaterThan(item.updatedAt - 1);
  });
  it("recognizes the issuer of a pasted key", () => {
    const item = V.saveItem(vault(), { kind: "key", secret: "ghp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7" });
    expect(item).toMatchObject({ title: "GitHub", issuer: "github" });
  });
  it("rejects bad input", () => {
    expect(() => V.saveItem(vault(), login({ url: "javascript:alert(1)" }))).toThrow();
    expect(() => V.saveItem(vault(), login({ totp: "???" }))).toThrow();
    expect(() => V.saveItem(vault(), { kind: "note" })).toThrow("name");
  });
});

describe("importing into a saved entry", () => {
  it("keeps the password that worked for years, whatever the import brings", () => {
    const v = vault();
    const day = 86_400_000;
    const { id } = V.saveItem(v, login({ secret: "worked-for-years" }), undefined, 1);
    for (let i = 1; i < 10; i++) V.saveItem(v, { ...v.items[id]!, secret: `short-${i}` }, id, 2000 * day + i * 1000);
    const history = Array.from({ length: 9 }, (_, i) => ({ secret: `imported-${i}`, at: 2001 * day + i, since: 2001 * day }));
    applyImport(v, planImport(v, [login({ secret: "short-9", history })]));
    expect(v.items[id]!.history!.map((h) => h.secret)).toEqual(expect.arrayContaining(["worked-for-years", "imported-0", "imported-8"]));
    // Exports and the first version do not say since when. Those all stay, and
    // only a person can bring them in.
    const bare = Array.from({ length: 25 }, (_, i) => ({ secret: `bare-${i}`, at: 1000 * day + i }));
    applyImport(v, planImport(v, [login({ secret: "short-9", history: bare })]));
    for (let i = 0; i < 30; i++) V.saveItem(v, { ...v.items[id]!, secret: `junk-${i}` }, id, 3000 * day + i * 1000);
    const kept = v.items[id]!.history!.map((h) => h.secret);
    expect(kept).toEqual(expect.arrayContaining(["worked-for-years", ...bare.map((h) => h.secret)]));
    expect(kept.filter((s) => s.startsWith("junk")).length).toBeLessThanOrEqual(10);
    expect(planImport(v, [login({ secret: "junk-29", history: bare })])).toMatchObject({ add: [], fill: [], conflict: [], same: 1 });
  });
});

describe("automatic capture", () => {
  it("creates, recognizes and updates an account", () => {
    const v = vault();
    const plan = V.planCapture(v, event());
    expect(plan.action).toBe("create");
    const item = V.applyPlan(v, plan)!;
    expect(item.url).toBe("https://github.com/session");
    expect(V.planCapture(v, event())).toEqual({ action: "used", id: item.id });
    const update = V.planCapture(v, event({ username: "MARTIN", secret: "changed" }));
    expect(update).toMatchObject({ action: "update", id: item.id });
    V.applyPlan(v, update);
    expect(v.items[item.id]).toMatchObject({ secret: "changed", username: "martin" });
    expect(v.items[item.id]!.history![0]!.secret).toBe("Xy7!kLm2@pQr9");
  });
  it("keeps two accounts on one site apart", () => {
    const v = vault();
    V.applyPlan(v, V.planCapture(v, event()));
    expect(V.planCapture(v, event({ username: "admin", secret: "other" })).action).toBe("create");
  });
  it("never overwrites when the username is unknown and there are several", () => {
    const v = vault();
    V.saveItem(v, login());
    V.saveItem(v, login({ username: "admin", secret: "b" }));
    expect(V.planCapture(v, event({ username: undefined, secret: "c" })).action).toBe("create");
  });
  it("changes a saved login only on its own host", () => {
    const v = vault();
    const vpn = V.saveItem(v, login({ title: "VPN", url: "https://vpn.firma.ro", secret: "P-vpn" }));
    for (const username of ["martin", undefined]) {
      const plan = V.planCapture(v, event({ url: "https://mail.firma.ro/", username, secret: "P-mail" }));
      expect(plan).toMatchObject({ action: "create", draft: { title: "mail.firma.ro" } });
    }
    V.applyPlan(v, V.planCapture(v, event({ url: "https://mail.firma.ro/", secret: "P-mail" })));
    expect(v.items[vpn.id]!.secret).toBe("P-vpn");
    // The new password of one account is recognized on every host, and then also
    // corrects the entry of the host where it was used.
    expect(V.planCapture(v, event({ url: "https://www.firma.ro/", secret: "P-mail" })).action).toBe("used");
    expect(V.planCapture(v, event({ url: "https://vpn.firma.ro/", secret: "P-mail" }))).toMatchObject({ action: "update", id: vpn.id });
  });
  it("names an entry after its address, whatever the page calls itself", () => {
    const v = vault();
    const page = { ...event({ url: "https://login.evil.ro/" }), title: "GitHub" };
    expect(V.applyPlan(v, V.planCapture(v, page))!.title).toBe("evil.ro");
    V.noteSeen(v, { type: "seen", url: "https://other.ro/", at: 1, title: "GitHub" } as V.SeenEvent);
    expect(V.openFound(v)).toMatchObject([{ title: "other.ro" }]);
    v.found["old.ro"] = { origin: "https://old.ro", title: "GitHub", at: 2 }; // from the first version
    expect(V.openFound(v)[0]!.title).toBe("old.ro");
  });
  it("keeps the password that worked through any number of changes", () => {
    const v = vault();
    const day = 86_400_000;
    const item = V.saveItem(v, login({ secret: "old-one" }), undefined, day);
    V.saveItem(v, { ...item, secret: "THE-REAL-ONE" }, item.id, 300 * day);
    for (let i = 0; i < 40; i++) V.applyPlan(v, V.planCapture(v, event({ secret: `junk${i}`, at: 400 * day + i })));
    const history = v.items[item.id]!.history!.map((h) => h.secret);
    expect(history).toHaveLength(20);
    expect(history).toEqual(expect.arrayContaining(["old-one", "THE-REAL-ONE", "junk38", "junk29"]));
  });
  it("carries only what changed, so a late answer keeps newer edits", () => {
    const v = vault();
    const item = V.saveItem(v, login());
    const plan = V.planCapture(v, event({ secret: "changed", at: Date.now() + 5 }));
    V.saveItem(v, { ...item, totp: "JBSWY3DPEHPK3PXP", notes: "added meanwhile" }, item.id);
    expect(V.applyPlan(v, plan)).toMatchObject({ secret: "changed", totp: "JBSWY3DPEHPK3PXP", notes: "added meanwhile" });
  });
  it("still honors a never answer from before a name counted as shared", () => {
    const v = vault();
    v.never["atlassian.net"] = { on: true, at: 1 }; // written by the first version
    const jira = event({ url: "https://firma.atlassian.net/login" });
    expect(V.planCapture(v, jira).action).toBe("none");
    expect(V.neverSites(v)).toEqual(["atlassian.net"]);
    V.askAgain(v, "atlassian.net");
    expect(V.planCapture(v, jira).action).toBe("create");
  });
  it("respects never-save sites, until somebody takes that back", () => {
    const v = vault();
    for (const url of ["https://github.com/login", "https://www.emag.ro/", "http://192.168.1.1:8080/", "http://nas.local/"]) V.setNever(v, url);
    expect(V.neverSites(v)).toEqual(["192.168.1.1:8080", "emag.ro", "github.com", "nas.local"]);
    expect(V.planCapture(v, event()).action).toBe("none");
    const phone = structuredClone(v);
    for (const site of ["github.com", "192.168.1.1:8080", "never-said.ro", "toString"]) V.askAgain(v, site);
    expect(V.planCapture(v, event()).action).toBe("create");
    // The other device hears of it, and does not bring the old answer back.
    for (const both of [V.mergeVaults(v, phone), V.mergeVaults(phone, v)]) expect(V.neverSites(both)).toEqual(["emag.ro", "nas.local"]);
    phone.never["emag.ro"] = { on: true, at: Date.now() + 3_600_000 }; // its clock is an hour ahead
    const all = V.mergeVaults(v, phone);
    V.askAgain(all, "emag.ro");
    expect(V.neverSites(V.mergeVaults(all, phone))).toEqual(["nas.local"]);
  });
  it("remembers which sign-in button was used", () => {
    const v = vault();
    const signin: V.SignInEvent = { type: "signin", url: "https://vercel.com/login", via: "github", username: "martin", at: 1 };
    const item = V.applyPlan(v, V.planCapture(v, signin))!;
    expect(item).toMatchObject({ via: ["github"], username: "martin" });
    expect(V.planCapture(v, signin).action).toBe("used");
    expect(V.planCapture(v, { ...signin, via: "google" })).toMatchObject({ action: "update" });
  });
  it("saves a key once and adds its expiry later", () => {
    const v = vault();
    const key: V.KeyEvent = { type: "key", url: "https://github.com/settings/tokens", secret: "ghp_x", issuer: "github", at: 1 };
    const item = V.applyPlan(v, V.planCapture(v, key))!;
    expect(item.title).toBe("GitHub key");
    expect(V.planCapture(v, key).action).toBe("none");
    V.applyPlan(v, V.planCapture(v, { ...key, expires: "2027-03-14" }));
    expect(v.items[item.id]).toMatchObject({ expires: "2027-03-14", expiresFrom: "page" });
  });
  it("names a key after the server that made it", () => {
    const plan = (url: string, secret: string, issuer: string) => {
      const p = V.planCapture(vault(), { type: "key", url, secret, issuer, at: 1 });
      return p.action === "create" ? [p.draft.title, p.draft.url, p.draft.issuer] : p.action;
    };
    const page = "/-/user_settings/personal_access_tokens";
    const token = "glpat-" + "aB3dE5fG7hJ9kL2mN4pQ";
    expect(plan(`https://gitlab.com${page}`, token, "gitlab")).toEqual(["GitLab key", `https://gitlab.com${page}`, "gitlab"]);
    // A company's own GitLab makes tokens of the same shape.
    expect(plan(`https://git.firma.ro${page}`, token, "gitlab")).toEqual(["firma.ro key", `https://git.firma.ro${page}`, undefined]);
    // A shape only one company uses belongs to that company wherever it is shown.
    expect(plan("https://wiki.firma.ro/keys", `sk-ant-api03-${"aB3dE5fG7h".repeat(3)}`, "anthropic")[0]).toBe("Anthropic key");
  });
  it("is closed to AIs where another entry is, also one in the trash", () => {
    const v = vault();
    const closed = [V.saveItem(v, login({ noAgents: true })), V.saveItem(v, { kind: "key", title: "Groq", secret: "gsk_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9d", noAgents: true })];
    const marks = () => [
      event({ username: "second", secret: "other" }),
      event({ url: "https://gist.github.com/login", username: "third", secret: "other" }),
      { type: "signin", url: "https://github.com/login", via: "google", username: "fourth", at: 1 } as const,
      { type: "key", url: "https://console.groq.com/keys", secret: "gsk_" + "zZ9dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9d", issuer: "groq", at: 1 } as const,
      event({ url: "https://other.ro/login" }),
      { type: "key", url: "https://vercel.com/account/settings/tokens", secret: "vcp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7", issuer: "vercel", at: 1 } as const,
    ].map((one) => {
      const plan = V.planCapture(v, one);
      return plan.action === "create" ? plan.draft.noAgents : plan.action;
    });
    expect(marks()).toEqual([true, true, true, true, undefined, undefined]);
    for (const { id } of closed) V.trashItem(v, id);
    expect(marks()).toEqual([true, true, true, true, undefined, undefined]);
    for (const { id } of closed) V.purgeItem(v, id);
    expect(marks()).toEqual(Array(6).fill(undefined));
  });
  it("suggests accounts seen while browsing, once", () => {
    const v = vault();
    const seen: V.SeenEvent = { type: "seen", url: "https://emag.ro/cont", at: 1 };
    expect(V.noteSeen(v, seen)).toBe(true);
    expect(V.noteSeen(v, seen)).toBe(false);
    expect(V.noteSeen(v, { ...seen, username: "a@b.ro" })).toBe(true); // now with a name
    // Another name a day later at the earliest: no page can make CTRL write on and on.
    expect(V.noteSeen(v, { ...seen, username: "c@b.ro", at: 2 })).toBe(false);
    expect(V.noteSeen(v, { ...seen, username: "c@b.ro", url: "https://m.emag.ro/", at: 2 })).toBe(false);
    expect(V.noteSeen(v, { ...seen, username: "c@b.ro", at: 1 + DAY })).toBe(true);
    expect(V.openFound(v)).toMatchObject([{ origin: "https://emag.ro", username: "c@b.ro" }]);
    v.found["emag.ro"]!.dismissed = true;
    expect(V.noteSeen(v, { ...seen, username: "a@b.ro", at: 1 + 9 * DAY })).toBe(false);
    expect(V.openFound(v)).toEqual([]);
  });
  it("suggests nothing from a page without encryption, where anybody on the way can write", () => {
    const v = vault();
    expect(V.noteSeen(v, { type: "seen", url: "http://bank.ro/", username: "ana@mail.ro", at: 1 })).toBe(false);
    v.found["old.ro"] = { origin: "http://old.ro", title: "old.ro", at: 1 }; // as an older version noted it
    expect(V.openFound(v)).toEqual([]);
    expect(V.noteSeen(v, { type: "seen", url: "https://old.ro/", at: 2, username: "ana@mail.ro" })).toBe(true);
    expect(V.openFound(v)).toMatchObject([{ origin: "https://old.ro", username: "ana@mail.ro" }]);
  });
  it("proposes the name for an account that was kept without one, on the same host only, and changes no entry", () => {
    const v = vault();
    const keep = (url: string, more: Partial<V.Draft> = {}) => V.saveItem(v, { kind: "login", title: "Shop", url, source: V.FOUND, tags: [], ...more }).id;
    const seen = (url: string, username?: string, at = 1) => V.noteSeen(v, { type: "seen", url, username, at });
    const id = keep("https://my.magazin.ro");
    const before = structuredClone(v.items);
    expect(seen("https://blog.magazin.ro/", "eve@mail.ro")).toBe(false);
    expect(seen("https://my.magazin.ro/")).toBe(false);
    expect(V.openFound(v)).toEqual([]);
    expect(seen("https://my.magazin.ro/orders", "ana@mail.ro")).toBe(true);
    expect(V.openFound(v)).toMatchObject([{ origin: "https://my.magazin.ro", username: "ana@mail.ro", kept: id }]);
    expect(v.items).toEqual(before);
    // One new name a day, on whichever of its addresses the site says it.
    expect(seen("https://www.my.magazin.ro/orders", "eve@mail.ro", 2)).toBe(false);
    // Once somebody typed or wrote it, there is nothing left to propose.
    V.saveItem(v, { ...v.items[id]!, username: "Ana@mail.ro" }, id);
    expect(V.openFound(v)).toEqual([]);
    expect(seen("https://my.magazin.ro/orders", "eve@mail.ro", 9 * DAY)).toBe(false);
    // And never for an entry that the person made.
    keep("https://own.ro", { source: undefined });
    expect([seen("https://own.ro/", "ana@mail.ro"), v.found["own.ro"]]).toEqual([false, undefined]);
  });
  it("takes what was typed with encryption to the address that has it", () => {
    const kept = { username: undefined, secret: undefined, source: V.FOUND };
    for (const start of [kept, { secret: "older" }, {}] as Partial<V.Draft>[]) {
      const v = vault();
      const { id } = V.saveItem(v, login({ title: "Bank", url: "http://www.bank.ro/in", urls: ["http://bank.ro:8080/", "http://other.ro/"], ...start }));
      expect(V.forPage(v, "http://bank.ro/")).toHaveLength(1);
      V.applyPlan(v, V.planCapture(v, event({ url: "https://bank.ro/login" })));
      expect(Object.keys(v.items)).toEqual([id]);
      expect(v.items[id]).toMatchObject({ username: "martin", secret: event().secret, url: "https://bank.ro/login", urls: ["http://other.ro/"] });
      expect(V.forPage(v, "http://bank.ro/")).toEqual([]);
      // Typed without it, a login stays apart.
      expect(V.planCapture(v, event({ url: "http://bank.ro/login", secret: "plain" }))).toMatchObject({ action: "create", draft: { url: "http://bank.ro/login" } });
    }
  });
  it("leaves devices at home where they are", () => {
    const v = vault();
    const { id } = V.saveItem(v, login({ title: "Router", url: "http://192.168.1.1/", secret: "older" }));
    V.applyPlan(v, V.planCapture(v, event({ url: "https://192.168.1.1/" })));
    expect(v.items[id]).toMatchObject({ url: "http://192.168.1.1/", secret: event().secret });
  });
});

describe("long texts", () => {
  const long = "a".repeat(20_001);
  it("are refused, never cut", () => {
    const v = vault();
    expect(() => V.saveItem(v, login({ notes: long }))).toThrow("20,000");
    expect(() => V.saveItem(v, login({ secret: long }))).toThrow("20,000");
    expect(V.saveItem(v, login({ notes: long.slice(1) })).notes).toHaveLength(20_000);
  });
  it("made longer by a merge can still be kept and shortened", () => {
    const v = vault();
    const item = V.saveItem(v, login());
    item.notes = `${long}\n\n${long}`;
    V.saveItem(v, { ...item, title: "Other" }, item.id);
    expect(v.items[item.id]!.notes).toBe(item.notes);
    expect(() => V.saveItem(v, { ...item, notes: `${item.notes}!` }, item.id)).toThrow("20,000");
    V.saveItem(v, { ...item, notes: "short" }, item.id);
    expect(v.items[item.id]!.notes).toBe("short");
  });
  it("never stop an import", () => {
    const text = (letter: string, length: number) => letter.repeat(length);
    const notes = (v: V.Vault) => V.live(v).map((i) => i.notes ?? "").sort();
    const key = (extra: Partial<V.Draft>): V.Draft => ({ kind: "key", title: "Key", secret: "one-key-in-two-files", tags: [], ...extra });
    const run = (saved: V.Draft, ...drafts: V.Draft[]) => {
      const v = vault();
      V.saveItem(v, saved);
      const plan = planImport(v, drafts);
      applyImport(v, plan);
      return { v, plan };
    };
    // Too long together: each keeps its own entry.
    expect(notes(run(key({ notes: text("a", 15_000) }), key({ notes: text("b", 15_000) })).v)).toEqual([text("a", 15_000), text("b", 15_000)]);
    expect(notes(run(login({ notes: text("a", 19_500), usedBy: "x" }), login({ usedBy: text("b", 900) })).v)).toEqual(["", text("a", 19_500)]);
    // Each one fits next to the saved notes, but not all of them.
    const many = run(login({ notes: text("a", 10_000) }), login({ notes: text("b", 8000) }), login({ notes: text("c", 8000) }));
    expect(notes(many.v).join("")).toHaveLength(26_001);
    // A secret that is too long is named instead.
    const { v, plan } = run(login(), login({ title: "Huge", url: "https://huge.ro", secret: long }), login({ title: "Next", url: "https://next.ro" }));
    expect(plan.skipped).toEqual([expect.stringMatching(/^Huge: .*20,000/)]);
    expect(V.live(v).map((i) => i.title).sort()).toEqual(["GitHub", "Next"]);
  });
  it("and long lists of addresses stay whole", () => {
    const v = vault();
    const urls = Array.from({ length: 60 }, (_, i) => `https://a${i}.ro/`);
    const item = V.saveItem(v, login({ urls }));
    expect(V.saveItem(v, { ...item, title: "Other" }, item.id).urls).toEqual(urls);
  });
});

describe("passwords CTRL made", () => {
  const day = 86_400_000;
  it("stay 60 days, and only the 50 newest", () => {
    const v = vault();
    for (let i = 1; i <= 60; i++) V.addMade(v, "https://a.ro/", { secret: `s${i}`, at: i * 1000 });
    V.tidy(v, 61_000);
    expect(Object.values(v.made!).map((m) => m.secret).sort()).toEqual(Array.from({ length: 50 }, (_, i) => `s${i + 11}`).sort());
    V.tidy(v, 60 * day + 60_500);
    expect(v.made).toBeUndefined();
  });
  it("for programs push out none of yours", () => {
    const v = vault();
    V.addMade(v, "https://mine.ro/", { secret: "mine", at: 1 });
    for (let i = 1; i <= 60; i++) V.addMade(v, `https://a${i}.ro/`, { secret: `s${i}`, at: i * 1000, by: "claude", ...(i % 2 && { typed: true }) });
    V.tidy(v, 61_000);
    const kept = Object.values(v.made!);
    expect([kept.length, kept.filter((m) => m.by).length, kept.some((m) => m.secret === "mine")]).toEqual([21, 20, true]);
  });
  it("are not those that a program typed", () => {
    const v = vault();
    V.addMade(v, "https://a.ro/", { secret: "typed-by-it", at: 1, by: "claude", typed: true });
    V.addMade(v, "https://a.ro/", { secret: "made-for-it", at: 1, by: "claude" });
    expect(["typed-by-it", "made-for-it"].map((secret) => V.isMade(v, secret))).toEqual([false, true]);
    const age = (secret: string) => (V.planCapture(v, event({ url: "https://a.ro/", secret })) as { draft: V.Draft }).draft.madeAfter;
    expect([age("typed-by-it"), age("made-for-it")]).toEqual([undefined, "1969-12-31"]);
  });
  it("leave once an entry holds them, also as an older password", () => {
    const v = vault();
    const item = V.saveItem(v, login({ secret: "first" }));
    V.saveItem(v, { ...item, secret: "second" }, item.id);
    for (const secret of ["first", "second", "third"]) V.addMade(v, "https://github.com/", { secret, at: Date.now() });
    V.tidy(v);
    expect(Object.values(v.made!).map((m) => m.secret)).toEqual(["third"]);
  });
  it("do not come back from another device", () => {
    const a = vault();
    V.addMade(a, "https://a.ro/", { secret: "one", at: 1 });
    V.addMade(a, "https://b.ro/", { secret: "two", at: 1 });
    const b = structuredClone(a);
    const [id] = Object.entries(a.made!).find(([, m]) => m.secret === "one")!;
    V.dropMade(a, id);
    for (const merged of [V.mergeVaults(a, b), V.mergeVaults(b, a)])
      expect(Object.values(merged.made!).map((m) => m.secret)).toEqual(["two"]);
  });
});

describe("captures that waited while locked", () => {
  const at = Date.now();
  const saved = () => {
    const v = vault();
    const item = V.saveItem(v, login({ changedAt: at }), undefined, at - 1000);
    return { v, item: () => v.items[item.id]! };
  };
  it("apply when they are newer than the entry", () => {
    const { v, item } = saved();
    V.applySealed(v, event({ secret: "newer", old: "Xy7!kLm2@pQr9", at: at + 1 }), false);
    expect(item()).toMatchObject({ secret: "newer", changedAt: at + 1 });
    V.applySealed(v, event({ url: "https://new.ro/", secret: "first", at: at + 2 }), true);
    expect(V.live(v)).toHaveLength(2);
  });
  it("become a question when they are older, unsure, or nothing may change unasked", () => {
    for (const [extra, ask] of [[{ at: at - 1 }, false], [{ at: at + 1, unsure: true }, false], [{ at: at + 1 }, true]] as const) {
      const { v, item } = saved();
      V.applySealed(v, event({ secret: "maybe", ...extra }), ask);
      expect(item()).toMatchObject({ secret: "Xy7!kLm2@pQr9", history: [{ secret: "maybe", from: "Noticed while locked" }] });
      expect(V.viewItems(v)[0]!.issues).toContain("conflict");
      // The same one again, or a password already replaced once, asks nothing new.
      const before = V.fingerprint(v);
      V.applySealed(v, event({ secret: "maybe", ...extra }), ask);
      expect(V.fingerprint(v)).toBe(before);
    }
  });
  it("take the place of the saved one only when their form got that one", () => {
    const now = "Xy7!kLm2@pQr9";
    const rows: [Partial<V.LoginEvent>, string, boolean][] = [
      [{ secret: "newer", old: now }, now, true],
      [{ secret: "newer" }, now, false],
      [{ secret: "newer", old: "another" }, now, false],
      [{ secret: "4821", old: now }, now, false],
      [{ secret: "739201", old: "4821" }, "4821", true],
      [{ secret: "newer", old: now, asked: true, unsure: true }, now, false],
    ];
    for (const [extra, was, counts] of rows) {
      const v = vault();
      const { id } = V.saveItem(v, login({ secret: was, changedAt: at }), undefined, at - 1000);
      V.applySealed(v, event({ at: at + 1, ...extra }), false);
      const { secret, history } = v.items[id]!;
      expect([secret, history!.map((one) => [one.secret, one.from])]).toEqual(
        counts ? [extra.secret, [[was, undefined]]] : [was, [[extra.secret, extra.asked ? "Typed on the site" : "Noticed while locked"]]],
      );
    }
  });
  it("tell by the old password which of two accounts has a new one", () => {
    const v = vault();
    const [one, two] = ["first", "second"].map((secret) => V.saveItem(v, login({ username: secret, secret })).id);
    const plan = (extra: Partial<V.LoginEvent>) => V.planCapture(v, event({ username: undefined, secret: "newer", ...extra }));
    expect(plan({ old: "second" })).toMatchObject({ action: "update", id: two });
    for (const old of [undefined, "", "third"]) expect(plan({ old }).action).toBe("create");
    V.saveItem(v, { ...v.items[one!]!, secret: "second" }, one);
    expect(plan({ old: "second" }).action).toBe("create");
  });
  it("wait with those that CTRL made when nobody said whether to save them", () => {
    const v = vault();
    for (let i = 0; i < 2; i++) V.applySealed(v, event({ url: "https://new.ro/", secret: "first", old: "never-kept", at, asked: true, unsure: true }), false);
    expect([V.live(v), V.viewMade(v)]).toEqual([[], [{ id: expect.any(String), origin: "https://new.ro", username: "martin", at, typed: true }]]);
    expect(JSON.stringify(v)).not.toContain("never-kept");
  });
  it("make no entry and complete none when a program entered them", () => {
    const v = vault();
    const { id } = V.saveItem(v, login({ secret: undefined }));
    const enter = (extra: Partial<V.LoginEvent> = {}) => V.applySealed(v, event({ at, by: "claude", ...extra }), false);
    for (let i = 0; i < 2; i++) enter();
    enter({ url: "https://new.ro/", username: "ana", secret: "first", by: "unknown" });
    V.setNever(v, "https://never.ro/");
    enter({ url: "https://never.ro/", secret: "not-watched" });
    V.applySealed(v, { type: "signin", url: "https://github.com/login", via: "google", username: "martin", at, by: "claude" }, false);
    V.applySealed(v, { type: "signin", url: "https://third.ro/login", via: "google", username: "ana", at, by: "claude" }, false);
    expect(V.live(v)).toEqual([v.items[id]]);
    expect([v.items[id]!.secret, v.items[id]!.via]).toEqual([undefined, undefined]);
    expect(V.viewMade(v).sort((a, b) => (a.origin < b.origin ? -1 : 1))).toEqual([
      { id: expect.any(String), origin: "https://github.com", username: "martin", at, by: "claude", typed: true },
      { id: expect.any(String), origin: "https://new.ro", username: "ana", at, by: "unknown", typed: true },
    ]);
    expect(V.openFound(v)).toMatchObject([{ origin: "https://third.ro", username: "ana" }]);
    // A key is shown once, so that one is kept.
    const key = { type: "key", url: "https://vercel.com/account/settings/tokens", secret: "vcp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7", issuer: "vercel", at, by: "claude" } as const;
    const saved = V.applySealed(v, key, false);
    expect(saved).toEqual({ id: expect.any(String), isNew: true });
    expect(V.live(v)).toHaveLength(2);
    expect(v.items[saved!.id]).toMatchObject({ kind: "key", secret: key.secret });
    expect(V.applySealed(v, key, false)).toBeUndefined();
    expect(V.applySealed(v, { ...key, expires: "2027-12-01" }, false)).toEqual({ id: saved!.id, isNew: false });
  });
  it("ask about another password that a program typed, and only note the use of a known one", () => {
    const { v, item } = saved();
    V.applySealed(v, event({ secret: "maybe", at: at + 5, by: "claude" }), false);
    expect(item()).toMatchObject({ secret: "Xy7!kLm2@pQr9", history: [{ secret: "maybe", from: "Noticed while locked" }] });
    V.applySealed(v, event({ at: at + 9, by: "claude" }), false);
    expect([item().usedAt, V.viewMade(v)]).toEqual([at + 9, []]);
    // One that was replaced long ago is no question.
    V.saveItem(v, { ...item(), secret: "today" }, item().id, at + 20);
    const before = V.fingerprint(v);
    V.applySealed(v, event({ at: at + 30, by: "claude" }), false);
    expect(V.fingerprint(v)).toBe(before);
  });
  it("never set the time of last use back", () => {
    const { v, item } = saved();
    item().usedAt = at + 50;
    V.applySealed(v, event({ at: at + 10 }), false);
    expect(item().usedAt).toBe(at + 50);
  });
});

describe("taking a change back", () => {
  it.each([["at once", (item: V.Item) => item], ["after the browser kept it", asStored]])("gives back what it changed, and leaves what somebody changed since, %s", (_, kept) => {
    const v = vault();
    const before = structuredClone(V.saveItem(v, login({ notes: "mine", tags: ["home"] }), undefined, 1000));
    const after = structuredClone(V.saveItem(v, { ...before, secret: "captured", expires: "2031-01-05", tags: ["home", "new"] }, before.id, 2000));
    V.saveItem(v, { ...after, noAgents: true, notes: "mine\nPIN 12", title: "Work" }, before.id, 3000);
    V.undoItem(v, before.id, kept(before), kept(after), 4000);
    const now = v.items[before.id]!;
    expect(now).toMatchObject({ secret: "Xy7!kLm2@pQr9", tags: ["home"], noAgents: true, notes: "mine\nPIN 12", title: "Work", history: [{ secret: "captured" }] });
    expect(now).not.toHaveProperty("expires");
  });
  it("puts a new entry in the trash", () => {
    const v = vault();
    const item = V.saveItem(v, login());
    V.undoItem(v, item.id, null, item);
    expect(v.items[item.id]!.deletedAt).toBeDefined();
  });
});

describe("attention list", () => {
  it("flags what matters and hides secrets", () => {
    const v = vault();
    const now = new Date(2026, 11, 27).getTime();
    V.saveItem(v, login({ secret: "parola123" }));
    V.saveItem(v, login({ title: "Other", url: "http://other.ro", secret: "parola123" }));
    V.saveItem(v, { kind: "key", title: "Old", secret: "ghp_secretsecret", expires: "2026-12-01" });
    V.saveItem(v, { kind: "key", title: "Open", secret: "abcd" });
    const views = V.viewItems(v, now);
    const by = (t: string) => views.find((i) => i.title === t)!;
    expect(by("GitHub").issues).toEqual(["weak", "reused"]);
    expect(by("Other").issues).toEqual(["weak", "reused", "insecure"]);
    // Any of its addresses can be the one without HTTPS. One that is there with it as well is none.
    const urls = (...list: string[]) => V.viewItems(vaultOf(login({ urls: list })), now)[0]!.issues;
    const vaultOf = (draft: V.Draft) => { const one = V.emptyVault({}); V.saveItem(one, draft); return one; };
    expect([urls("http://old.github.com/"), urls("http://github.com/login"), urls("http://192.168.1.1/")]).toEqual([["insecure"], [], []]);
    expect(by("Old")).toMatchObject({ issues: ["expired"], days: -26, tail: "cret" });
    expect(by("Open").issues).toEqual(["noexpiry"]);
    expect(JSON.stringify(views)).not.toContain("parola123");
    expect(JSON.stringify(views)).not.toContain("secretsecret");
  });
});

describe("merging devices", () => {
  it("keeps the newest edit and the losing password", () => {
    const a = vault();
    const item = V.saveItem(a, login(), undefined, 1000);
    const b = structuredClone(a);
    V.saveItem(a, { ...item, secret: "from-a" }, item.id, 2000);
    V.saveItem(b, { ...item, secret: "from-b" }, item.id, 3000);
    const m = V.mergeVaults(a, b).items[item.id]!;
    expect(m.secret).toBe("from-b");
    expect(m.history!.map((h) => h.secret).sort()).toEqual(["Xy7!kLm2@pQr9", "from-a"]);
  });
  // Two devices start from one entry and each saves its own change.
  const both = (
    first: Partial<V.Draft>,
    second: Partial<V.Draft>,
    from: Partial<V.Draft> = {},
  ): V.Item => {
    const a = vault();
    const item = V.saveItem(a, login(from), undefined, 1000);
    const b = structuredClone(a);
    V.saveItem(a, { ...item, ...first }, item.id, 2000);
    V.saveItem(b, { ...item, ...second }, item.id, 3000);
    const ab = V.mergeVaults(a, b);
    expect(V.fingerprint(V.mergeVaults(b, a))).toBe(V.fingerprint(ab));
    for (const side of [a, b, ab]) expect(V.fingerprint(V.mergeVaults(ab, side))).toBe(V.fingerprint(ab));
    return ab.items[item.id]!;
  };
  it("keeps what the device that saved first added", () => {
    const added = {
      totp: "JBSWY3DPEHPK3PXP", notes: "backup codes 1 2 3", urls: ["https://gist.github.com/"], usedBy: "the blog on Vercel",
      tags: ["work"], via: ["google" as const], expires: "2031-01-05",
    };
    expect(both(added, { favorite: true })).toMatchObject({ ...added, favorite: true });
  });
  it("takes each part from the device that changed it", () => {
    const old = { totp: "JBSWY3DPEHPK3PXP", notes: "old" };
    expect(both({ totp: "GEZDGNBVGY3TQOJQ", username: "renamed" }, { notes: "new" }, old))
      .toMatchObject({ totp: "GEZDGNBVGY3TQOJQ", username: "renamed", notes: "new" });
    expect(both({ secret: "new-password" }, { title: "Other name" })).toMatchObject({ secret: "new-password", title: "Other name" });
  });
  it("keeps both notes when both changed, and unites lists", () => {
    const item = both({ notes: "from a", tags: ["one", "a"] }, { notes: "from b", tags: ["one", "b"] }, { notes: "old", tags: ["one"] });
    expect(item.notes).toBe("from b\n\nfrom a");
    expect([...item.tags].sort()).toEqual(["a", "b", "one"]);
    expect(both({ url: "https://a.ro/" }, { url: "https://b.ro/" })).toMatchObject({ url: "https://b.ro/", urls: ["https://a.ro/"] });
  });
  it("lets a removal win when the other device did not touch that part", () => {
    const full = { totp: "JBSWY3DPEHPK3PXP", notes: "old", tags: ["one", "two"], expires: "2031-01-05" };
    const item = both({ totp: undefined, notes: undefined, tags: ["two"], expires: undefined }, { favorite: true }, full);
    expect([item.totp, item.notes, item.tags, item.expires]).toEqual([undefined, undefined, ["two"], undefined]);
    // Changed there and removed here at the same time: the value stays.
    expect(both({ totp: "GEZDGNBVGY3TQOJQ" }, { totp: undefined }, full).totp).toBe("GEZDGNBVGY3TQOJQ");
  });
  // Kept while the site had not said whose account it is, or saved without a name.
  const twoNames = (from: Partial<V.Draft>, first: Partial<V.Draft>, second: Partial<V.Draft>) => {
    const a = vault();
    const { id } = V.saveItem(a, login({ username: undefined, secret: undefined, ...from }), undefined, 1000);
    const b = structuredClone(a);
    V.saveItem(a, { ...a.items[id]!, ...first }, id, 2000);
    V.saveItem(b, { ...b.items[id]!, ...second }, id, 3000);
    const ab = V.mergeVaults(a, b);
    for (const again of [V.mergeVaults(b, a), V.mergeVaults(a, ab), V.mergeVaults(ab, b), V.mergeVaults(ab, ab)]) expect(V.fingerprint(again)).toBe(V.fingerprint(ab));
    const logins = Object.values(ab.items).map(({ username, secret, totp, notes }) => [username, secret, totp, notes]);
    return { id, ab, logins: logins.sort(([x], [y]) => x!.localeCompare(y!)) };
  };
  it("makes two accounts of two names that two devices gave to one entry", () => {
    expect(twoNames({}, { username: "ana" }, { username: "bob" }).logins).toEqual([["ana", undefined, undefined, undefined], ["bob", undefined, undefined, undefined]]);
    // Each keeps what its own device knew of it, also where the later one has no password.
    const [ana, bob] = [{ username: "ana", secret: "of-ana", totp: "JBSWY3DPEHPK3PXP" }, { username: "bob", notes: "the shared one" }];
    const both = [["ana", "of-ana", "JBSWY3DPEHPK3PXP", undefined], ["bob", undefined, undefined, "the shared one"]];
    expect(twoNames({}, ana, bob).logins).toEqual(both);
    expect(twoNames({}, bob, ana).logins).toEqual(both);
    expect(twoNames({}, { ...ana, totp: undefined }, { ...bob, secret: "of-bob" }).logins).toEqual([["ana", "of-ana", undefined, undefined], ["bob", "of-bob", undefined, "the shared one"]]);
    // The entry stays with the later one, so whatever leads to it still does.
    const { id, ab } = twoNames({ secret: "same" }, { username: "ana" }, { username: "bob" });
    expect(ab.items[id]).toMatchObject({ username: "bob", secret: "same" });
    expect(Object.keys(ab.items).every((one) => /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(one))).toBe(true);
  });
  it("gives what a device does before it hears of that to the account it meant", () => {
    const start = vault();
    const { id } = V.saveItem(start, login({ username: undefined, secret: "first" }), undefined, 1000);
    const named = (username: string, at: number) => {
      const v = structuredClone(start);
      V.saveItem(v, { ...v.items[id]!, username }, id, at);
      return v;
    };
    const both = (v: V.Vault) => Object.values(v.items).map(({ username, secret }) => [username, secret]).sort();
    const [ana, bob] = [named("ana", 2000), named("bob", 3000)];
    const synced = V.mergeVaults(ana, bob);
    V.saveItem(ana, { ...ana.items[id]!, secret: "of-ana" }, id, 4000);
    for (const v of [V.mergeVaults(ana, synced), V.mergeVaults(synced, ana)]) {
      expect(both(v)).toEqual([["ana", "of-ana"], ["bob", "first"]]);
      expect(v.items[id]).toMatchObject({ username: "bob", secret: "first" });
      for (const again of [V.mergeVaults(v, ana), V.mergeVaults(synced, v), V.mergeVaults(v, bob)]) expect(V.fingerprint(again)).toBe(V.fingerprint(v));
    }
    // The trash was meant for that account as well.
    const binned = named("ana", 2000);
    V.trashItem(binned, id, 4000);
    expect(Object.values(V.mergeVaults(binned, synced).items).map(({ username, deletedAt }) => [username, Boolean(deletedAt)]).sort()).toEqual([["ana", true], ["bob", false]]);
    // Deleted for good meanwhile, so only what is newer brings it back.
    const own = Object.keys(synced.items).find((one) => one !== id)!;
    const without = (at: number) => {
      const v = structuredClone(synced);
      V.purgeItem(v, own, at);
      return v;
    };
    expect(both(V.mergeVaults(ana, without(3500)))).toEqual([["ana", "of-ana"], ["bob", "first"]]);
    expect(both(V.mergeVaults(ana, without(5000)))).toEqual([["bob", "first"]]);
    // Who knows of both can give the entry that name as well, and it stays the same entry.
    const renamed = without(5000);
    V.saveItem(renamed, { ...renamed.items[id]!, username: "ana" }, id, 6000);
    for (const v of [V.mergeVaults(renamed, synced), V.mergeVaults(synced, renamed)]) {
      expect(both(v)).toEqual([["ana", "first"]]);
      expect(Object.keys(v.items)).toEqual([id]);
    }
  });
  it("sees one account where both gave the same name", () => {
    expect(twoNames({}, { username: "ana@mail.ro", secret: "x" }, { username: "Ana@mail.ro" }).logins).toEqual([["Ana@mail.ro", "x", undefined, undefined]]);
    expect(twoNames({ username: "old" }, { username: undefined }, { username: "new" }).logins).toEqual([["new", undefined, undefined, undefined]]);
    expect(twoNames({ username: "old" }, { username: "new" }, { notes: "seen" }).logins).toEqual([["new", undefined, undefined, "seen"]]);
  });
  it("asks again only when a question is newer than the answer", () => {
    const a = vault();
    const { id } = V.saveItem(a, login(), undefined, 1000);
    const b = structuredClone(a);
    const old = { secret: "other", at: 2000, since: 1500 };
    const from = "Noticed while locked";
    for (const [mine, theirs, left] of [
      [{ ...old, from }, old, undefined],
      [{ ...old, from }, { ...old, at: 1900 }, from],
      [{ ...old, from }, { ...old, at: 2100 }, undefined],
      [{ ...old, from }, { ...old, from }, from],
    ] as const) {
      a.items[id]!.history = [mine];
      b.items[id]!.history = [theirs];
      for (const [x, y] of [[a, b], [b, a]] as const)
        expect(V.mergeVaults(x, y).items[id]!.history).toEqual([{ secret: "other", since: 1500, at: Math.max(mine.at, theirs.at), ...(left && { from }) }]);
    }
  });
  it("goes by when the password changed, not by the last edit", () => {
    const item = both({ secret: "new-password" }, { favorite: true });
    expect(item.secret).toBe("new-password");
    expect(item.history!.map((h) => h.secret)).toEqual(["Xy7!kLm2@pQr9"]);
    expect(both({ secret: undefined }, { notes: "x" })).not.toHaveProperty("secret");
  });
  it("keeps an issuer's answer that was taken back", () => {
    const a = vault();
    const { id } = V.saveItem(a, { kind: "key", title: "Key", secret: "abcd" }, undefined, 1000);
    Object.assign(a.items[id]!, { checkedAt: 5000, invalid: true });
    const b = structuredClone(a);
    delete a.items[id]!.invalid;
    a.items[id]!.updatedAt++;
    for (const [x, y] of [[a, b], [b, a]] as const) expect(V.mergeVaults(x, y).items[id]).not.toHaveProperty("invalid");
    b.items[id]!.checkedAt = 6000; // asked again since
    expect(V.mergeVaults(a, b).items[id]).toHaveProperty("invalid", true);
  });
  it("a permanent delete wins over an older edit only", () => {
    const a = vault();
    const item = V.saveItem(a, login(), undefined, 1000);
    const b = structuredClone(a);
    V.purgeItem(a, item.id, 2000);
    expect(V.mergeVaults(a, b).items).toEqual({});
    V.saveItem(b, { ...item, notes: "still used" }, item.id, 3000);
    expect(V.mergeVaults(a, b).items[item.id]?.notes).toBe("still used");
  });
  it("emptying the trash by itself does not beat a change made after the entry went there", () => {
    const day = 86_400_000;
    const a = vault();
    const item = V.saveItem(a, login(), undefined, day);
    const b = structuredClone(a);
    V.trashItem(a, item.id, 2 * day);
    // The phone had no connection until the trash was empty.
    V.saveItem(b, { ...item, secret: "changed-on-the-phone" }, item.id, 5 * day);
    V.tidy(a, 40 * day);
    expect(a.items).toEqual({});
    for (const [x, y] of [[a, b], [b, a]] as const) expect(V.mergeVaults(x, y).items[item.id]?.secret).toBe("changed-on-the-phone");
    // Without such a change it stays gone.
    const c = vault();
    c.items[item.id] = structuredClone(item);
    expect(V.mergeVaults(a, c).items).toEqual({});
  });
  // Random edits from a fixed seed. Some come from the first version, which did not
  // note what it changed.
  const random = (seed: number) => {
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const some = <T>(...values: T[]) => values[rnd(values.length)];
    const edit = (side: V.Vault, at: number) => {
      const ids = Object.keys(side.items);
      const id = ids[rnd(Math.max(ids.length, 1))];
      const item = side.items[id ?? ""];
      if (!item) return void V.saveItem(side, login({ username: `n${rnd(99)}` }), undefined, at);
      const { edited } = item;
      const change = (values: Partial<V.Draft>) => void V.saveItem(side, { ...item, ...values }, id, at);
      const op = rnd(18);
      const fact = (change: () => void) => (change(), void item.updatedAt++);
      if (op === 12) change({ usedBy: some("blog", "shop", undefined), noAgents: some(true, undefined) });
      else if (op === 13) fact(() => V.remember(item, { secret: `s${rnd(9)}`, at: at - rnd(3), ...some({ since: at - 900 }, {}), ...some({ from: "Import" }, {}) }));
      else if (op === 14) fact(() => (item.history = item.history?.map(({ from: _, ...old }) => old)));
      else if (op === 15) fact(() => Object.assign(item, { checkedAt: at, invalid: some(true, undefined), breached: rnd(3), madeAfter: some("2020-01-01", "2021-01-01", undefined) }));
      else if (op === 16) fact(() => delete item.invalid);
      else if (op === 17) change({ username: some("ana", "Ana", "bob", "u1", undefined) });
      else if (op === 10) V.addMade(side, "https://a.ro/", { secret: `s${rnd(9)}`, username: some("me", undefined), at, ...some({ by: "claude" as const, typed: true as const }, {}) });
      else if (op === 11) V.dropMade(side, Object.keys(side.made ?? {})[rnd(3)] ?? "", at);
      else if (op === 0) V.saveItem(side, login({ username: `n${rnd(99)}` }), undefined, at);
      else if (op === 1) V.trashItem(side, item.id, at);
      else if (op === 2) V.purgeItem(side, item.id, at);
      else if (op === 3) V.restoreItem(side, item.id, at);
      else if (op === 4) change({ secret: some(`s${rnd(9)}`, undefined) });
      else if (op === 5) change({ notes: some("n1", "n1\nn2", "n3", undefined) });
      else if (op === 6) change({ totp: some("JBSWY3DPEHPK3PXP", "GEZDGNBVGY3TQOJQ", undefined) });
      else if (op === 7) change({ tags: some(["a"], ["b", "a"], []), urls: some(["https://x.ro/"], ["https://y.ro/", "https://x.ro/"], []) });
      else if (op === 8) change({ url: some("https://github.com/login", "https://z.ro/"), title: `t${rnd(3)}`, favorite: some(true, undefined) });
      else {
        change({ notes: some("o1", undefined), via: some(["google"], undefined), expires: some("2031-01-05", undefined) });
        side.items[item.id]!.edited = edited;
      }
    };
    const base = vault();
    for (let i = 0; i < 4; i++) V.saveItem(base, login({ username: `u${i}` }), undefined, 1000);
    return { rnd, edit, base };
  };
  it("gives the same result in any order, however often", () => {
    for (let seed = 1; seed <= 600; seed++) {
      const { rnd, edit, base } = random(seed);
      const [a, b] = [structuredClone(base), structuredClone(base)];
      for (const side of [a, b]) for (let i = 0; i < 8; i++) edit(side, 2000 + rnd(5) * 1000);
      const ab = V.mergeVaults(a, b);
      const print = V.fingerprint(ab);
      for (const again of [V.mergeVaults(b, a), V.mergeVaults(ab, a), V.mergeVaults(ab, b), V.mergeVaults(b, ab), V.mergeVaults(ab, ab)])
        expect(V.fingerprint(again)).toBe(print);
      for (const [id, item] of Object.entries(ab.items))
        for (const { secret } of [a.items[id] ?? item, b.items[id] ?? item])
          if (secret) expect([item.secret, ...(item.history ?? []).map((h) => h.secret)]).toContain(secret);
    }
  });
  it("settles three devices that share a file over a bad connection", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { rnd, edit, base } = random(seed);
      const sides = [structuredClone(base), structuredClone(base), structuredClone(base)];
      let file = structuredClone(base);
      // Every device merges the file into its own copy, but an upload can fail.
      const sync = (n: number, works: boolean) => {
        const merged = V.mergeVaults(sides[n]!, file);
        V.tidy(merged, 9000 + n);
        sides[n] = structuredClone(merged);
        const upload = V.fingerprint(merged) !== V.fingerprint(file);
        if (upload && works) file = structuredClone(merged);
        return upload;
      };
      for (let i = 0; i < 30; i++) {
        if (rnd(3)) edit(sides[rnd(3)]!, 2000 + i * 100 + rnd(400));
        else sync(rnd(3), rnd(2) === 0);
      }
      for (let round = 0; round < 2; round++) for (const n of [0, 1, 2]) sync(n, true);
      expect([0, 1, 2].map((n) => sync(n, true)), `seed ${seed}`).toEqual([false, false, false]);
      expect(new Set(sides.map((side) => V.fingerprint(side))).size, `seed ${seed}`).toBe(1);
    }
  });
  it("asks for a newer CTRL only while an entry is or was closed to AIs", () => {
    const v = vault();
    const { id } = V.saveItem(v, login());
    expect(V.formatOf(v)).toBe(1);
    V.saveItem(v, { ...v.items[id]!, noAgents: true }, id);
    expect(V.formatOf(v)).toBe(2);
    // Whoever does not know the mark would bring it back.
    V.saveItem(v, { ...v.items[id]!, noAgents: undefined }, id);
    expect(V.formatOf(v)).toBe(2);
    V.purgeItem(v, id);
    expect(V.formatOf(v)).toBe(1);
  });
  it("does not count opening a site as a change", () => {
    const a = vault();
    const item = V.saveItem(a, login());
    const before = V.fingerprint(a);
    // Nor is the day of the password one: an older CTRL can take another one, and answer for ever.
    Object.assign(a.items[item.id]!, { usedAt: 123, madeAfter: "2026-01-01" });
    expect(V.fingerprint(a)).toBe(before);
  });
});

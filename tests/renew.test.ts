import { describe, expect, it } from "vitest";
import { nameOf } from "../src/core/brands";
import { addDays } from "../src/core/dates";
import { keepIcons, MAX_ICONS, wantsIcon } from "../src/core/icons";
import { applyImport, planImport } from "../src/core/importers";
import * as V from "../src/core/vault";
import { device, login, MASTER } from "./helpers";

const vault = () => V.emptyVault({});
const DAY = 86_400_000;
const OLD = "ghp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7";
const NEW = "ghp_" + "zZ9dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zB8";
const made = (extra: Partial<V.KeyEvent> = {}): V.KeyEvent => ({ type: "key", url: "https://github.com/settings/tokens", secret: NEW, issuer: "github", at: Date.now(), ...extra });
const key = (v: V.Vault, extra: Partial<V.Draft> = {}) =>
  V.saveItem(v, { kind: "key", title: "Deploy", secret: OLD, url: "https://github.com/settings/tokens", usedBy: "The backup script", expires: addDays(5), expiresFrom: "you", ...extra });

describe("renewing a key", () => {
  it("puts the new key where the old one was, with its own date", () => {
    const v = vault();
    const { id } = key(v);
    V.applyPlan(v, V.planRenewal(v, made({ expires: addDays(90) }), id)!);
    const now = v.items[id]!;
    expect(now).toMatchObject({ title: "Deploy", secret: NEW, usedBy: "The backup script", expires: addDays(90), expiresFrom: "page" });
    expect(now.history!.map((h) => h.secret)).toEqual([OLD]);
    expect(Object.keys(v.items)).toHaveLength(1);
  });

  it("never keeps the date of the old key", () => {
    const v = vault();
    const [dated, forever] = [key(v), key(v, { secret: `${OLD.slice(0, -1)}9`, expires: undefined, neverExpires: true })];
    V.applyPlan(v, V.planRenewal(v, made(), dated.id)!);
    V.applyPlan(v, V.planRenewal(v, made({ secret: `${NEW.slice(0, -1)}9` }), forever.id)!);
    for (const { id } of [dated, forever]) {
      expect(v.items[id]).not.toHaveProperty("expires");
      expect(v.items[id]).not.toHaveProperty("neverExpires");
    }
  });

  it("takes only a key of the same maker", () => {
    const v = vault();
    const { id } = key(v);
    const other = { secret: "vcp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7", issuer: "vercel", url: "https://vercel.com/account/settings/tokens" };
    expect(V.planRenewal(v, made(other), id)).toBeNull();
    // A company's own server hands out keys of the same shape.
    expect(V.planRenewal(v, made({ url: "https://git.company.ro/tokens" }), id)).toBeNull();
    const own = key(v, { secret: "glpat-" + "aB3dE5fG7hJ9kL2mN4pQ", url: "https://git.company.ro/tokens" });
    expect(V.planRenewal(v, made({ secret: "glpat-" + "zZ9dE5fG7hJ9kL2mN4pQ", issuer: "gitlab", url: "https://git.company.ro/tokens" }), own.id)).toMatchObject({ action: "update", id: own.id });
    // And a key without any known shape goes by its address.
    const plain = key(v, { secret: "Zx81-kk20-" + "aa93-77fe", url: "https://console.example.com/keys" });
    expect(V.planRenewal(v, made({ secret: "Zx82-kk21-" + "aa94-78fe", issuer: undefined, url: "https://console.example.com/keys/new" }), plain.id)).toMatchObject({ id: plain.id });
  });

  it("does not take a token of one company for that of another", () => {
    const v = vault();
    const jwt = (n: string) => `eyJhbGciOiJIUzI1NiJ9.eyJ${n.repeat(12)}.abcdefghijklmnop`;
    const { id } = key(v, { secret: jwt("a"), url: "https://a-demo.ro/api" });
    const token = (url: string) => made({ url, secret: jwt("b"), issuer: "jwt" });
    expect(V.planRenewal(v, token("https://b-demo.ro/api"), id)).toBeNull();
    expect(V.outworn(v, token("https://b-demo.ro/api"))).toBeUndefined();
    expect(V.planRenewal(v, token("https://a-demo.ro/api/new"), id)).toMatchObject({ id });
  });

  it("knows where keys for an entry are made, and where strangers write", () => {
    const v = vault();
    const at = (item: V.Item, url: string, issuer: string) => V.isDesk(item, made({ url, issuer, secret: item.secret! }));
    const github = key(v);
    expect(["settings/tokens", "settings/personal-access-tokens", "stranger/api-keys", ""].map((path) => at(github, `https://github.com/${path}`, "github"))).toEqual([true, true, false, false]);
    expect(at(github, "https://gist.github.com/stranger/1", "github")).toBe(false);
    const token = "glpat-" + "aB3dE5fG7hJ9kL2mN4pQ";
    const gitlab = key(v, { secret: token, url: undefined });
    expect(["-/user_settings/personal_access_tokens", "-/snippets/1", "stranger/project"].map((path) => at(gitlab, `https://gitlab.com/${path}`, "gitlab"))).toEqual([true, false, false]);
    const own = key(v, { secret: `${token}2`, url: "https://git.company.ro/-/user_settings/personal_access_tokens" });
    expect(["git.company.ro/-/user_settings/x", "git.company.ro/team/project", "git.other.ro/-/user_settings/x"].map((url) => at(own, `https://${url}`, "gitlab"))).toEqual([true, false, false]);
    // A console shows only what belongs to the account.
    const openai = key(v, { secret: "sk-proj-" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9d", url: undefined });
    expect(["platform.openai.com/settings/organization/api-keys", "help.openai.com/articles/keys"].map((url) => at(openai, `https://${url}`, "openai"))).toEqual([true, false]);
  });

  it("knows where makers show their keys", () => {
    const at = (url: string, issuer: string) => V.isMakers(made({ url: `https://${url}`, issuer }));
    for (const [url, issuer] of [
      ["github.com/settings/tokens/new", "github"], ["gitlab.com/-/user_settings/personal_access_tokens", "gitlab"], ["platform.openai.com/api-keys", "openai"],
      ["aistudio.google.com/app/apikey", "google"], ["console.cloud.google.com/apis/credentials?project=x", "google"], ["us-east-1.console.aws.amazon.com/iam/home", "aws"],
      ["dash.cloudflare.com/abc/api-tokens", "cloudflare"], ["admin.shopify.com/store/x/settings/apps", "shopify"], ["www.npmjs.com/settings/me/tokens", "npm"],
    ] as const) expect([url, at(url, issuer)]).toEqual([url, true]);
    // Strangers write here, or it belongs to another company.
    for (const [url, issuer] of [
      ["github.com/stranger/token-guide", "github"], ["gist.github.com/stranger/1", "github"], ["gitlab.com/stranger/settings", "gitlab"], ["docs.google.com/document/d/1", "google"],
      ["sites.google.com/view/keys", "google"], ["community.openai.com/t/1", "openai"], ["console.evil.ro/keys", "openai"], ["console.evil.ro/keys", "vercel"], ["github.com/stranger/console.md", "github"], ["platform.openai.com.evil.ro/api-keys", "openai"],
      ["git.company.ro/-/user_settings/personal_access_tokens", "gitlab"], ["console.example.com/keys", "jwt"], ["console.example.com/keys", ""],
    ] as const) expect([url, at(url, issuer)]).toEqual([url, false]);
  });

  it("leaves a key alone that is in the vault already", () => {
    const v = vault();
    const { id } = key(v);
    key(v, { title: "Second", secret: NEW });
    expect(V.planRenewal(v, made(), id)).toBeNull();
    expect(V.planRenewal(v, made({ secret: OLD }), id)).toBeNull();
    expect(V.planCapture(v, made()).action).toBe("none");
  });

  it("knows which key a new one most likely replaces", () => {
    const v = vault();
    expect(V.outworn(v, made())).toBeUndefined();
    key(v, { title: "Good for long", secret: `${OLD.slice(0, -1)}1`, expires: addDays(200) });
    expect(V.outworn(v, made())).toBeUndefined();
    key(v, { title: "Soon", secret: `${OLD.slice(0, -1)}2`, expires: addDays(12) });
    expect(V.outworn(v, made())?.title).toBe("Soon");
    key(v, { title: "Over", secret: `${OLD.slice(0, -1)}3`, expires: addDays(-3) });
    expect(V.outworn(v, made())?.title).toBe("Over");
    const refused = key(v, { title: "Refused", secret: `${OLD.slice(0, -1)}4`, expires: addDays(300) });
    refused.invalid = true;
    expect(V.outworn(v, made())?.title).toBe("Refused");
    expect(V.outworn(v, made({ secret: "gsk_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9d", issuer: "groq", url: "https://console.groq.com/keys" }))).toBeUndefined();
  });

  it("lets a key that was saved on its own take the place of an older one", async () => {
    const { engine } = device();
    await engine.create(MASTER);
    const old = await engine.save({ kind: "key", title: "Deploy", secret: OLD, expires: addDays(-1), usedBy: "The backup script", tags: [] });
    const fresh = (await engine.apply(await engine.plan(made({ expires: addDays(30) }))))!;
    expect((await engine.snapshot()).items).toHaveLength(2);
    const { before, after } = await engine.replaceKey(old, fresh.id);
    const [only, ...more] = (await engine.snapshot()).items;
    expect(more).toEqual([]);
    expect(only).toMatchObject({ id: old, title: "Deploy", usedBy: "The backup script", expires: addDays(30) });
    expect((await engine.item(old)).secret).toBe(NEW);
    // Taking it back leaves both keys within reach.
    await engine.patch(old, { noAgents: true });
    await engine.undo(old, before, after);
    const back = await engine.item(old);
    expect([back.secret, back.expires, back.noAgents, back.history?.map((h) => h.secret)]).toEqual([OLD, addDays(-1), true, [NEW]]);
    await expect(engine.replaceKey(old, "gone")).rejects.toThrow("no longer exists");
  });

  it("brings along what was written about the new one, and that it is closed to AIs", () => {
    const v = vault();
    const old = key(v, { notes: "first line", tags: ["ci"], totp: "JBSWY3DPEHPK3PXP" });
    const fresh = key(v, { secret: NEW, title: "GitHub key", notes: "PIN 12", tags: ["ci", "new"], usedBy: "The shop", totp: "GEZDGNBV" + "GY3TQOJQ", favorite: true, noAgents: true });
    expect(V.replaceKey(v, old.id, fresh.id)).toMatchObject({
      title: "Deploy", secret: NEW, usedBy: "The backup script\nThe shop", tags: ["ci", "new"], favorite: true, noAgents: true,
      totp: "JBSWY3DPEHPK3PXP", notes: "first line\n\nPIN 12\n\nAnother two-factor code: GEZDGNBV" + "GY3TQOJQ",
    });
    expect(Object.keys(v.items)).toEqual([old.id]);
    // The same said twice stays once, and what has no room goes into the notes.
    const [next, last] = [key(v, { secret: `${NEW}1`, notes: "PIN 12", usedBy: "The shop" }), key(v, { secret: `${NEW}2`, notes: undefined, usedBy: "x".repeat(980) })];
    expect(V.replaceKey(v, old.id, next.id)).toMatchObject({ usedBy: "The backup script\nThe shop", notes: expect.not.stringMatching(/PIN 12[^]*PIN 12/), noAgents: true });
    expect(V.replaceKey(v, old.id, last.id)).toMatchObject({ usedBy: "The backup script\nThe shop", notes: expect.stringContaining(`Used by: ${"x".repeat(980)}`) });
  });

  it("goes into the entry that is being renewed, else into one of its own", async () => {
    const { engine } = device();
    await engine.create(MASTER);
    const id = await engine.save({ kind: "key", title: "Deploy", secret: OLD, tags: [] });
    expect(await engine.plan(made(), id)).toMatchObject({ action: "update", id });
    expect(await engine.plan(made())).toMatchObject({ action: "create", draft: { title: "GitHub key", secret: NEW } });
    expect(await engine.plan(made(), "gone")).toMatchObject({ action: "create" });
  });

  it("keeps both halves of an AWS key", () => {
    const v = vault();
    const event = made({ url: "https://us-east-1.console.aws.amazon.com/iam/home", issuer: "aws", username: "AKIA" + "Q7XWZ3JKLM2NPR5T", secret: "wJ4lrXUtnFEMI" + "bK7MDENGbPxRfiCYzz9QpLmNo8t" });
    const item = V.applyPlan(v, V.planCapture(v, event))!;
    expect(item).toMatchObject({ title: "AWS key", issuer: "aws", username: event.username, secret: event.secret });
    const next = { ...event, username: "AKIA" + "ZZXWZ3JKLM2NPR5T", secret: "zZ4lrXUtnFEMI" + "bK7MDENGbPxRfiCYzz9QpLmNo8t" };
    V.applyPlan(v, V.planRenewal(v, next, item.id)!);
    expect(v.items[item.id]).toMatchObject({ username: next.username, secret: next.secret });
  });

  it("remembers how long keys usually last", () => {
    const start = Date.now() - 80 * DAY;
    expect(V.usualDays({ expires: addDays(90, start), createdAt: start })).toBe(90);
    expect(V.usualDays({ expires: addDays(364, start), createdAt: 5, changedAt: start })).toBe(365);
    expect(V.usualDays({ expires: addDays(17, start), createdAt: start })).toBeUndefined();
    expect(V.usualDays({ createdAt: start })).toBeUndefined();
  });
});

describe("one password on several sites", () => {
  it("says where else it is used", () => {
    const v = vault();
    const [a, b, own, gone] = ["https://github.com", "https://emag.ro", "https://gist.github.com", "https://olx.ro"].map((url) => V.saveItem(v, login({ url, title: "" }))) as [V.Item, V.Item, V.Item, V.Item];
    V.trashItem(v, gone.id);
    const seen = Object.fromEntries(V.viewItems(v).map((i) => [i.id, i]));
    expect(seen[a.id]).toMatchObject({ twins: [b.id], issues: ["reused"] });
    expect(new Set(seen[b.id]!.twins)).toEqual(new Set([a.id, own.id]));
    expect(seen[gone.id]).not.toHaveProperty("twins");
  });
});

describe("names", () => {
  it("calls well-known sites by their name", () => {
    expect(nameOf("https://www.emag.ro/user/login")).toBe("eMAG");
    expect(nameOf("https://accounts.google.com/v3/signin")).toBe("Google");
    expect(nameOf("https://my-company.atlassian.net/")).toBe("my-company.atlassian.net");
    expect(nameOf("https://emag.ro.shop-demo.ro/")).toBe("shop-demo.ro");
    expect(nameOf("http://192.168.1.1/")).toBe("192.168.1.1");
    expect(nameOf(undefined)).toBe("");
  });
  it("names imported entries too, unless somebody chose a name", () => {
    const v = vault();
    const from = (title: string, url: string) => login({ title, url, username: title });
    applyImport(v, planImport(v, [from("www.emag.ro", "https://www.emag.ro/"), from("github.com", "https://github.com/login"), from("Shop account", "https://altex.ro/"), from("team.slack.com", "https://team.slack.com/"), from("demo-shop.ro", "https://demo-shop.ro/")]));
    expect(V.live(v).map((i) => i.title)).toEqual(["eMAG", "GitHub", "Shop account", "team.slack.com", "demo-shop.ro"]);
    // The next browser calls it by the address again. It is still the same account.
    expect(planImport(v, [from("www.emag.ro", "https://www.emag.ro/"), { ...from("github.com", "https://github.com/"), title: "github.com" }])).toMatchObject({ add: [], same: 2 });
  });
});

describe("icons of small sites", () => {
  const icon = (n = 1) => `data:image/webp;base64,${"A".repeat(n)}`;
  const shop = "https://login.demo-shop.ro/start";

  it("are kept only for sites in the vault that have no logo", () => {
    const v = vault();
    expect(wantsIcon(v, shop)).toBe(false);
    V.saveItem(v, login({ url: shop }));
    V.saveItem(v, login({ url: "https://github.com" }));
    expect([shop, "https://demo-shop.ro/", "https://www.demo-shop.ro/"].map((url) => wantsIcon(v, url))).toEqual([true, true, true]);
    expect([wantsIcon(v, "https://github.com"), wantsIcon(v, "https://other.ro")]).toEqual([false, false]);
    expect(keepIcons(v, { "login.demo-shop.ro": icon(), "other.ro": icon(), "github.com": icon() })).toBe(true);
    expect(Object.keys(v.icons!)).toEqual(["login.demo-shop.ro"]);
    expect(wantsIcon(v, shop)).toBe(false);
    expect(keepIcons(v, { "login.demo-shop.ro": icon(2) })).toBe(false); // fresh enough
    expect(wantsIcon(v, shop, Date.now() + 40 * DAY)).toBe(true);
  });

  it("refuses anything that is not a small picture", () => {
    const v = vault();
    V.saveItem(v, login({ url: shop }));
    for (const bad of ["https://evil.ro/x.png", "data:image/svg+xml;base64,AAAA", `${icon()}") url("https://evil.ro`, icon(5000), ""]) expect(keepIcons(v, { "login.demo-shop.ro": bad })).toBe(false);
  });

  it("reach other devices with the next change and leave with the entry", () => {
    const a = vault();
    const { id } = V.saveItem(a, login({ url: shop }));
    const b = structuredClone(a);
    const before = V.fingerprint(a);
    keepIcons(a, { "login.demo-shop.ro": icon() });
    expect(V.fingerprint(a)).toBe(before); // no upload for a picture alone
    for (const both of [V.mergeVaults(a, b), V.mergeVaults(b, a)]) expect(both.icons).toEqual(a.icons);
    V.purgeItem(a, id);
    V.tidy(a);
    expect(a).not.toHaveProperty("icons");
  });

  it("never grow without end", () => {
    const v = vault();
    const found: Record<string, string> = {};
    for (let i = 0; i < MAX_ICONS + 20; i++) {
      V.saveItem(v, login({ url: `https://shop-${i}.ro`, username: `u${i}` }));
      found[`shop-${i}.ro`] = icon();
    }
    keepIcons(v, found);
    V.tidy(v);
    expect(Object.keys(v.icons!)).toHaveLength(MAX_ICONS);
  });
});

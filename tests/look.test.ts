import { describe, expect, it } from "vitest";
import { healthScore, healthWord } from "../src/core/health";
import { nearly, searchItems } from "../src/core/search";
import type { ItemView } from "../src/core/vault";
import { angleOf, toneOf } from "../src/ui/dial";

let n = 0;
const view = (extra: Partial<ItemView>): ItemView => ({ id: String(++n), kind: "login", title: "Site", tags: [], createdAt: 0, updatedAt: 0, hasSecret: true, hasTotp: false, hasNotes: false, issues: [], ...extra });
const titles = (items: ItemView[], query: string) => searchItems(items, query).map((i) => i.title);

describe("health score", () => {
  it("is 100 only when nothing is left to do", () => {
    expect(healthScore([])).toBeNull();
    expect(healthScore([view({})])).toBe(100);
    const many = Array.from({ length: 999 }, () => view({}));
    expect(healthScore([...many, view({ issues: ["insecure"] })])).toBe(99);
  });
  it("counts the worst problem of an entry, once", () => {
    expect(healthScore([view({}), view({ issues: ["weak", "breached"] })])).toBe(50);
    expect(healthScore([view({ issues: ["weak", "reused"] })])).toBe(33);
  });
  it("leaves out notes, addresses without a password and the trash", () => {
    expect(healthScore([view({}), view({ hasSecret: false, issues: ["noexpiry"] }), view({ deletedAt: 1, issues: ["breached"] })])).toBe(100);
  });
  it("has a word for every score", () => {
    expect([100, 95, 80, 50, 10].map(healthWord)).toEqual(["Nothing to fix", "Nearly there", "Good, with gaps", "Needs work", "At risk"]);
  });
});

describe("search", () => {
  const vault = [
    view({ title: "GitHub", url: "https://github.com", username: "martin", usedAt: 5 }),
    view({ title: "Logitech", url: "https://logitech.com" }),
    view({ title: "Confluence", url: "https://atlassian.net", tags: ["work"] }),
    view({ title: "OpenAI", kind: "key", days: 5, issues: ["expiring"], tail: "bC9d" }),
    view({ title: "Cloudflare", kind: "key", days: -3, issues: ["expired"] }),
    view({ title: "Primăria", issues: ["weak"], via: ["google"] }),
  ];
  it("finds by name, site, user, tag, end of key and sign-in", () => {
    expect(titles(vault, "github")).toEqual(["GitHub"]);
    expect(titles(vault, "martin")).toEqual(["GitHub"]);
    expect(titles(vault, "work")).toEqual(["Confluence"]);
    expect(titles(vault, "bc9d")).toEqual(["OpenAI"]);
    expect(titles(vault, "google")).toEqual(["Primăria"]);
    expect(titles(vault, "primaria")).toEqual(["Primăria"]);
  });
  it("understands words about an entry, in English and Romanian", () => {
    expect(titles(vault, "weak")).toEqual(["Primăria"]);
    expect(titles(vault, "slabă")).toEqual(["Primăria"]);
    expect(titles(vault, "expired")).toEqual(["Cloudflare"]);
    expect(titles(vault, "expirate")).toEqual(["Cloudflare"]);
    expect(titles(vault, "chei").sort()).toEqual(["Cloudflare", "OpenAI"]);
    expect(titles(vault, "key expired")).toEqual(["Cloudflare"]);
  });
  it("does not drown a name in those words while it is typed", () => {
    expect(titles(vault, "log")).toEqual(["Logitech"]);
    expect(titles(vault, "con")).toEqual(["Confluence"]);
    expect(titles(vault, "expir").sort()).toEqual(["Cloudflare", "OpenAI"]);
  });
  it("forgives one slip, and only when nothing matches as written", () => {
    expect(titles(vault, "gihtub")).toEqual(["GitHub"]);
    expect(titles(vault, "clodflare")).toEqual(["Cloudflare"]);
    expect(titles(vault, "opemai")).toEqual(["OpenAI"]);
    expect(titles(vault, "zzzz")).toEqual([]);
    expect(nearly("abc", "abd")).toBe(false);
  });
  it("puts the names that begin with the words first", () => {
    expect(titles([view({ title: "My GitHub mirror" }), view({ title: "GitHub" })], "git")).toEqual(["GitHub", "My GitHub mirror"]);
  });
});

describe("dial", () => {
  it("runs one way, from the past through today to two years", () => {
    const days = [-400, -30, -1, 0, 1, 7, 30, 90, 365, 730];
    const angles = days.map(angleOf);
    expect(angles).toEqual([...angles].sort((a, b) => a - b));
    expect(angleOf(0)).toBe(0);
    expect(angleOf(5000)).toBe(angleOf(730));
    // The past keeps to the hatched part and never meets the far future.
    expect(angleOf(-100000)).toBeGreaterThan(angleOf(730) - 360);
  });
  it("changes color a week and a month ahead", () => {
    expect([-1, 7, 8, 30, 31].map(toneOf)).toEqual(["late", "late", "near", "near", "calm"]);
  });
});

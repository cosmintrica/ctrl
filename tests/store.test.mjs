import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";
import { forStore, packageOf, textsOf } from "../scripts/store.mjs";
import { makeZip } from "../scripts/zip.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const texts = textsOf(read("store/texts.md"));
const manifest = JSON.parse(read("src/extension/manifest.json"));

describe("the texts for the store", () => {
  it("are as long as the store takes them", () => {
    expect(texts.Name.length).toBeLessThanOrEqual(75);
    expect(texts.Summary.length).toBeLessThanOrEqual(132);
    expect(texts.Description.length).toBeGreaterThan(500);
    expect(texts.Description.length).toBeLessThanOrEqual(16_000);
    expect(texts["Single purpose"].length).toBeLessThanOrEqual(1_000);
  });

  it("have a reason for every permission, and for none that CTRL does not ask for", () => {
    const asked = [...manifest.permissions, ...manifest.optional_permissions];
    const permissions = Object.keys(texts).filter((heading) => /^[a-z]/.test(heading));
    expect(permissions.sort()).toEqual(asked.sort());
    for (const reason of [...permissions, "Host permissions"].map((name) => texts[name])) {
      expect(reason.length).toBeGreaterThan(80);
      expect(reason.length).toBeLessThanOrEqual(1_000);
    }
  });
});

describe("the privacy policy", () => {
  it("names everybody whom CTRL may ask", () => {
    const makers = { "api.github.com": "GitHub", "api.pwnedpasswords.com": "Have I Been Pwned", "haveibeenpwned.com": "Have I Been Pwned", "gitlab.com": "GitLab", "api.cloudflare.com": "Cloudflare", "api.openai.com": "OpenAI", "api.anthropic.com": "Anthropic", "huggingface.co": "Hugging Face" };
    const hosts = manifest.content_security_policy.extension_pages.match(/connect-src ([^;]+)/)[1].split(" ").filter((from) => from !== "'self'").map((from) => new URL(from).host);
    expect(Object.keys(makers).sort()).toEqual(hosts.sort()); // whoever adds one here writes it into PRIVACY.md, too
    const table = read("PRIVACY.md").split("\n").filter((line) => line.startsWith("|")).join("\n");
    for (const host of hosts) expect(table).toContain(makers[host]);
  });
});

describe("the package for the store", () => {
  const built = mkdtempSync(join(tmpdir(), "ctrl-store-"));
  afterAll(() => rmSync(built, { recursive: true, force: true }));
  mkdirSync(join(built, "icons"));
  writeFileSync(join(built, "manifest.json"), JSON.stringify({ ...manifest, version: "3.1.4" }));
  writeFileSync(join(built, "background.js"), "export {};");
  writeFileSync(join(built, "icons", "icon-16.png"), "a picture");

  it("is the build, with another name and without the key", () => {
    const files = unzipSync(makeZip(packageOf(built, texts, "3.1.4")));
    expect(Object.keys(files)).toEqual(["background.js", "icons/icon-16.png", "manifest.json"]);
    const { key, name, description, ...rest } = manifest;
    expect(JSON.parse(strFromU8(files["manifest.json"]))).toEqual({ ...rest, version: "3.1.4", name: texts.Name, short_name: "CTRL", description: texts.Summary });
    expect(strFromU8(files["background.js"])).toBe("export {};");
  });

  it("is not made of an older build, or with a text that the store refuses", () => {
    expect(() => packageOf(built, texts, "3.1.5")).toThrow("In dist/extension is CTRL 3.1.4, and this is 3.1.5. Run pnpm build first.");
    expect(() => forStore(manifest, { ...texts, Name: "" })).toThrow("a name of 1 to 75 characters");
    expect(() => forStore(manifest, { ...texts, Summary: "x".repeat(133) })).toThrow("a summary of 1 to 132 characters");
  });
});

// Anybody can check that the extension they have comes from this code: they build it again
// and compare. So the same sources have to give the same files on every computer.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";
import { makeZip } from "../scripts/zip.mjs";

const root = resolve(import.meta.dirname, "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const out = mkdtempSync(join(tmpdir(), "ctrl-build-"));
// The second place finds the packages of the first one above it. Git leaves `work` out.
const work = join(root, "work");
mkdirSync(work, { recursive: true });
const copy = mkdtempSync(join(work, "apple-512-")); // some icons are called that
afterAll(() => {
  for (const folder of [out, copy]) rmSync(folder, { recursive: true, force: true });
  if (!readdirSync(work).length) rmdirSync(work);
});

const run = promisify(execFile);
const make = async (from, name, env) => {
  await run(process.execPath, [join(from, "scripts/build.mjs"), `--out=${join(out, name)}`], { cwd: from, env: { ...process.env, ...env } });
  const files = readdirSync(join(out, name), { recursive: true }).map(String).filter((file) => statSync(join(out, name, file)).isFile());
  return Object.fromEntries(files.sort().map((file) => [file.replaceAll("\\", "/"), createHash("sha256").update(readFileSync(join(out, name, file))).digest("hex")]));
};
// Which build a part of the extension says it is from.
const stampOf = (name, file) => [...new Set(readFileSync(join(out, name, "extension", file), "utf8").match(new RegExp(`${version.replaceAll(".", "\\.")}-\\w+`, "g")))];

describe("a build", { timeout: 60_000 }, () => {
  it("is the same in another folder, at another time, on the other side of the world and by somebody else", async () => {
    for (const part of ["src", "public", "scripts", "package.json", "tsconfig.json", "LICENSE"]) cpSync(join(root, part), join(copy, part), { recursive: true });
    const [here, there] = await Promise.all([
      make(root, "here", { TZ: "Pacific/Honolulu" }),
      make(copy, "there", { TZ: "Asia/Tokyo", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "White" }),
    ]);
    expect(Object.keys(here)).toEqual(expect.arrayContaining([`ctrl-extension-${version}.zip`, `ctrl-web-${version}.zip`, "extension/background.js", "extension/licenses.txt", "web/sw.js", "web/licenses.txt", "agent/ctrl-agent.mjs"]));
    expect(there).toEqual(here);
  });
  it("comes as two ZIPs that hold exactly what is in their folders", () => {
    for (const part of ["extension", "web"]) {
      const folder = join(out, "here", part);
      const files = readdirSync(folder, { recursive: true }).map(String).filter((file) => statSync(join(folder, file)).isFile());
      const inside = unzipSync(readFileSync(join(out, "here", `ctrl-${part}-${version}.zip`)));
      expect(Object.keys(inside).sort()).toEqual(files.map((file) => file.replaceAll("\\", "/")).sort());
      for (const file of files) expect(Buffer.from(inside[file.replaceAll("\\", "/")]).equals(readFileSync(join(folder, file))), file).toBe(true);
    }
  });
  it("tells its screens and its worker that something is new, and only then", async () => {
    const before = stampOf("here", "background.js");
    expect(before).toEqual([expect.stringMatching(/-[\da-f]{12}$/)]);
    expect(stampOf("here", "assets/fresh.js")).toEqual(before);

    const change = (name, edit) => writeFileSync(join(copy, name), edit(readFileSync(join(copy, name), "utf8")));
    change("src/extension/popup.tsx", (code) => `// A note for whoever writes it\n${code}`);
    await make(copy, "note");
    expect(stampOf("note", "background.js")).toEqual(before);
    change("src/extension/popup.html", (page) => page.replace("<title>", "<title>New "));
    await make(copy, "changed");
    const after = stampOf("changed", "background.js");
    expect(after).toHaveLength(1);
    expect(after).not.toEqual(before);
    expect(stampOf("changed", "assets/fresh.js")).toEqual(after);
  });
  it("goes only into a folder that is new or empty, because it clears it first", async () => {
    mkdirSync(join(out, "mine"));
    writeFileSync(join(out, "mine", "letter.txt"), "Dear Ana");
    await expect(make(root, "mine")).rejects.toThrow("is not empty");
    expect(readFileSync(join(out, "mine", "letter.txt"), "utf8")).toBe("Dear Ana");
  });
});

describe("the workflow that makes a release", () => {
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  it("runs only actions of GitHub, each at one commit that nobody can change", () => {
    const used = workflow.split("\n").filter((line) => /\buses:/.test(line));
    expect(used.length).toBeGreaterThan(5);
    for (const line of used) expect(line).toMatch(/^ +- uses: actions\/[\w-]+@[\da-f]{40} # v\d+\.\d+\.\d+$/);
  });
  it("starts for a tag, for a pull request and by hand, and not for a commit", () => {
    expect(workflow).toContain('\non:\n  push:\n    tags: ["v*"]\n  pull_request:\n  workflow_dispatch:\n\npermissions: {}\n');
    expect(workflow.match(/: write\b/g)).toHaveLength(3);
    expect(workflow.slice(workflow.indexOf("\n  release:")).match(/: write\b/g)).toHaveLength(3);
  });
  it("finds in the changelog what is new in this version", () => {
    const [, part = ""] = readFileSync(join(root, "CHANGELOG.md"), "utf8").split(`\n## ${version}, `);
    expect(part.split("\n## ")[0]).toMatch(/\n- \S/);
  });
});

describe("the ZIP", () => {
  it("does not depend on the order in which it gets its files", () => {
    const [a, b] = [new Uint8Array([1, 2, 3]), new Uint8Array([4])];
    expect(makeZip({ "b/c.js": b, "a.js": a })).toEqual(makeZip({ "a.js": a, "b/c.js": b }));
  });
});

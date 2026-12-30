// Programs that CTRL starts with a key. They are real ones: node, and .cmd files made here.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { folderName, repositoryOf } from "../src/agent/folder";
import { findProgram, prepare, runQuietly, type Job } from "../src/agent/run";
import { HIDDEN, type Ended } from "../src/core/commands";

const KEY = "sk-proj-" + "Zq8Xw3Rt7Yp2Lm5N/vB+k9=cD";
let work = "";
const put = (name: string, text = "") => {
  const file = join(work, name);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
  return file;
};
beforeAll(() => void (work = mkdtempSync(join(tmpdir(), "ctrl run & "))));
afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const run = (command: string[], extra: { keys?: Record<string, string>; seconds?: number; folder?: string; started?: (stop: () => void) => void } = {}) => {
  const { keys = { KEY }, seconds = 20, folder = work, started } = extra;
  const job = prepare(command, folder);
  if (typeof job === "string") throw new Error(job);
  return new Promise<Ended>((done) => {
    const stop = runQuietly(job, { keys, secrets: Object.values(keys), seconds }, done);
    started?.(stop);
  });
};
const script = (code: string) => ["node", "-e", code];

describe("the folder that a program works in", () => {
  it("is the repository, also in a second copy of it that has another name", () => {
    const copy = (name: string, text: string) => join(put(`${name}/.git`, text), "..");
    expect(repositoryOf(copy("new-menu-ab42de", "gitdir: C:/Work/Corner Bakery/.git/worktrees/new-menu-ab42de\n"))).toBe("C:\\Work\\Corner Bakery");
    expect(folderName(copy("old-menu", "gitdir: C:/Work/Corner Bakery/.git/worktrees/old-menu\r\n"))).toBe("Corner Bakery");
    expect(repositoryOf(copy("Corner Bakery/copies/deep", "gitdir: ../../.git/worktrees/deep\n"))).toBe(join(work, "Corner Bakery"));
    // A part with a repository of its own, a first copy, and no repository at all.
    const part = copy("part", "gitdir: ../.git/modules/part\n");
    mkdirSync(join(work, "first", ".git"), { recursive: true });
    for (const folder of [part, join(work, "first"), join(work, "nothing")]) expect(repositoryOf(folder)).toBe(folder);
  });
  it("is not looked at when it is on another computer", () => {
    // Windows would tell that one who is asking. This path starts like one of those, but leads here.
    const folder = `\\\\?\\${join(put("best-menu/.git", "gitdir: C:/Work/Corner Bakery/.git/worktrees/best-menu\n"), "..")}`;
    expect(repositoryOf(folder.slice(4))).toBe("C:\\Work\\Corner Bakery");
    for (const one of [folder, "\\\\evil.example\\share", "//evil.example/share"]) expect(repositoryOf(one)).toBe(one);
  });
  it("says nothing when Windows owns it", () => {
    for (const folder of [homedir(), join(process.env.SystemRoot!, "System32"), join(process.env.LOCALAPPDATA!, "Programs", "Something")]) expect(folderName(folder)).toBe("");
    expect(folderName("C:\\Work\\Corner Bakery")).toBe("Corner Bakery");
  });
});

describe("the program behind a name", () => {
  it("is found as in a terminal, but not in the folder where it starts", () => {
    const [one, two] = [join(work, "one"), join(work, "two")];
    for (const name of ["one/tool.cmd", "two/tool.exe", "two/tool.cmd", "two/only", "two/notes.txt", "here/tool.exe", "here/sub/deep.cmd"]) put(name);
    mkdirSync(join(one, "folder.exe"));
    const path = `;.;"${one}";relative;\\\\evil.example\\share;${two}`;
    const here = join(work, "here");
    const find = (name: string) => findProgram(name, here, path);
    expect(find("tool")).toBe(join(one, "tool.cmd"));
    expect(find("tool.exe")).toBe(join(two, "tool.exe"));
    expect(find("TOOL")).toBe(join(one, "TOOL.cmd"));
    for (const name of ["only", "notes.txt", "folder", "nothing", "", "..", "C:tool", "tool.cmd:x", "to*l", "deep"]) expect([name, find(name)]).toEqual([name, undefined]);
    // With a folder in its name it is that file and no other.
    expect(find(".\\tool")).toBe(join(here, "tool.exe"));
    expect(find("sub/deep.cmd")).toBe(join(here, "sub", "deep.cmd"));
    expect(find(join(two, "tool"))).toBe(join(two, "tool.exe"));
    expect([find("\\\\evil.example\\share\\tool.exe"), find("//evil.example/share/tool")]).toEqual([undefined, undefined]);
  });
  it("has to be there, and so does the folder", () => {
    expect(prepare(["node", "x"], work)).toMatchObject({ args: ["x"], folder: work, file: expect.stringMatching(/node\.exe$/i) });
    expect(prepare(["no-such-program"], work)).toContain('There is no program "no-such-program"');
    expect(prepare(["pnpm test"], work)).toContain("each argument by itself");
    for (const folder of [join(work, "nowhere"), put("file.txt"), "\\\\evil.example\\share", "relative"]) expect(prepare(["node"], folder)).toContain("There is no folder");
  });
  it("starts nowhere that a person would take for another place", () => {
    for (const folder of ["two  spaces", "to\u043ells", "no\u200bbreak"]) {
      put(`${folder}/tool.exe`);
      vi.stubEnv("PATH", join(work, folder));
      expect([folder, prepare(["tool"], work)]).toEqual([folder, expect.stringContaining("for another path")]);
    }
    vi.unstubAllEnvs();
  });
});

describe("a program with a key", { timeout: 30_000 }, () => {
  it("gets the key in its variable, and what it writes comes back without it", async () => {
    const ended = await run(script("console.log('got', process.env.KEY.length, process.env.KEY); console.error(Buffer.from('me:' + process.env.KEY).toString('base64')); process.exit(3)"));
    expect(ended).toMatchObject({ how: "ended", code: 3 });
    expect(ended.output).toContain(`got ${KEY.length} ${HIDDEN}`);
    expect(ended.output.split(HIDDEN)).toHaveLength(3);
  });
  it("runs in its folder, with the variables of the person, and without a word to read", async () => {
    vi.stubEnv("ctrl_test_other", "stays");
    vi.stubEnv("CTRL_TEST_KEY", "an older key"); // for Windows the same variable, also in small letters
    const { output } = await run(script("process.stdin.on('data', (d) => console.log('input', d)).on('end', () => console.log(JSON.stringify([process.cwd(), process.env.ctrl_test_other, process.env.CTRL_TEST_KEY.length, Object.keys(process.env).filter((n) => /ctrl_test_key/i.test(n))])))"), { keys: { ctrl_test_key: KEY } });
    vi.unstubAllEnvs();
    expect(JSON.parse(output)).toEqual([work, "stays", KEY.length, ["ctrl_test_key"]]);
  });
  it("gets each argument as it is, and no shell reads them", async () => {
    const args = ["a b", "", 'say "hi"', "&", "| more", "%PATH%", "$HOME", "C:\\dir\\", "one\ntwo", "ș", "^", "!x!", "'", "> out.txt"];
    const { output } = await run(["node", "-e", "console.log(JSON.stringify(process.argv.slice(1)))", "--", ...args]);
    expect(JSON.parse(output)).toEqual(args);
  });
  it("can be a .cmd file, which gets no argument that Windows would read as an order", async () => {
    // As npm makes them, and in a folder whose own name is fine only because it is not theirs.
    const folder = mkdtempSync(join(tmpdir(), "ctrl (run) "));
    const show = put("show.mjs", "console.log(JSON.stringify([process.argv.slice(2), process.env.KEY.length]))");
    writeFileSync(join(folder, "show.cmd"), `@ECHO off\r\nSETLOCAL\r\nnode "${show}" %*\r\n`);
    const job = (args: string[]) => prepare([join(folder, "show"), ...args], work);
    const args = ["test", "--filter=a b", "", "C:\\dir\\", "C:\\with space\\\\", "a,b;c=d", "(x)", "@scope/name@1.0", "~", "'", "ăîș", "*", "/c"];
    const { output, code } = await run([join(folder, "show"), ...args]);
    expect([JSON.parse(output), code]).toEqual([[args, KEY.length], 0]);
    for (const bad of ['a"b', "%PATH%", "!x!", "a^b", "a&b", "a|b", "a<b", "a>b", "a\nb"]) expect([bad, job([bad])]).toEqual([bad, expect.stringContaining("is a .cmd file")]);
    // The folder of these tests has a sign in its name that is an order as well.
    put("local.cmd");
    expect(prepare([".\\local"], work)).toContain("is a .cmd file");
    rmSync(folder, { recursive: true, force: true });
  });
  it("takes no program from its folder that has the name of another one", async () => {
    const [folder, bin] = [join(work, "project"), mkdtempSync(join(tmpdir(), "ctrl-bin-"))];
    vi.stubEnv("NoDefaultCurrentDirectoryInExePath", undefined); // whoever runs these tests may have it already
    put("project/node.cmd", "@echo planted %KEY%\r\n");
    writeFileSync(join(bin, "tool.cmd"), "@node -p 1+1\r\n"); // as many of them start node
    for (const command of [[join(bin, "tool")], ["node", "-p", "1+1"]]) expect(await run(command, { folder })).toMatchObject({ code: 0, output: "2" });
    vi.unstubAllEnvs();
    rmSync(bin, { recursive: true, force: true });
  });
  it("is stopped after its time, with all that it started", async () => {
    // A .cmd file starts it, as with pnpm, and it writes until somebody stops it.
    const folder = mkdtempSync(join(tmpdir(), "ctrl-tree-"));
    const mark = join(folder, "beat.txt");
    writeFileSync(join(folder, "child.mjs"), `import { appendFileSync } from "node:fs"; console.log("started"); setInterval(() => appendFileSync(${JSON.stringify(mark)}, "."), 50);`);
    writeFileSync(join(folder, "parent.cmd"), "@node child.mjs\r\n");
    const ended = await run([".\\parent"], { seconds: 2, folder });
    expect(ended).toMatchObject({ how: "time", code: null, output: "started" });
    await new Promise((done) => setTimeout(done, 300));
    const beats = readFileSync(mark, "utf8").length;
    expect(beats).toBeGreaterThan(0);
    await new Promise((done) => setTimeout(done, 400));
    expect(readFileSync(mark, "utf8").length).toBe(beats);
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  it("can be stopped before that, also twice", async () => {
    const started = Date.now();
    const ended = await run(script("setInterval(() => {}, 1000)"), { started: (stop) => void setTimeout(() => (stop(), stop()), 300) });
    expect(ended).toMatchObject({ how: "stopped", code: null });
    expect(Date.now() - started).toBeLessThan(5_000);
  });
  it("does not make anybody wait for what it leaves behind", async () => {
    const started = Date.now();
    const ended = await run(script(`require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 6000)"], { stdio: "inherit", detached: true, cwd: "C:/" }).unref(); console.log("done")`));
    expect(ended).toMatchObject({ how: "ended", code: 0, output: "done" });
    expect(Date.now() - started).toBeLessThan(5_000);
  });
  it("tells the beginning and the end of much, and never half a key", async () => {
    const { output } = await run(script("let t = 'first\\n'; for (let i = 0; i < 40000; i++) t += i % 7 ? 'line ' + i + '\\n' : process.env.KEY + '\\n'; process.stdout.write(t + 'last')"));
    expect(output.length).toBeLessThan(31_000);
    expect(output).toMatch(/^first\n[\s\S]*\[CTRL left out the middle\][\s\S]*last$/);
    for (let i = 0; i + 8 <= KEY.length; i++) expect(output).not.toContain(KEY.slice(i, i + 8));
    const short = await run(script("process.stdout.write((process.env.KEY + ' ').repeat(1200))"));
    expect(short.output.replaceAll(HIDDEN, "").replaceAll(" ", "")).toBe("");
  });
  it("says so when Windows cannot start it", async () => {
    const file = put("broken.exe", "this is no program");
    const ended = await new Promise<Ended>((done) => runQuietly({ file, args: [], folder: work } satisfies Job, { keys: {}, secrets: [], seconds: 5 }, done));
    expect(ended).toMatchObject({ how: "failed", code: null, output: "" });
  });
});

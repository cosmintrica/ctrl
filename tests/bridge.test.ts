// AIs on this computer, from the pipe to the vault. The pipes are real ones. Only the
// browser between the extension and its program is played here.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runHost } from "../src/agent/host";
import { Line } from "../src/agent/line";
import { listen, prove, random, readPlace, say, type Message, type Place } from "../src/agent/pipe";
import { runInTerminal } from "../src/agent/terminal";
import type { Happening } from "../src/core/activity";
import type { SaveQuestion } from "../src/core/agents";
import { HIDDEN } from "../src/core/commands";
import type { Engine } from "../src/core/engine";
import { GUESTS, sayNotFound, WIRE, type Answer, type FromProgram, type ToProgram } from "../src/core/wire";
import { asQuestion, Asks } from "../src/extension/asks";
import { Bridge } from "../src/extension/bridge";
import { device, login, MASTER, MemoryStore } from "./helpers";

const soon = <T>(find: () => T | Promise<T>) =>
  vi.waitFor(async () => (await find()) || Promise.reject(new Error("Not yet.")), { interval: 5 }) as Promise<NonNullable<T>>;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

let home = "";
let file = ""; // the program itself
const ends: (() => unknown)[] = [];
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "ctrl-bridge-"));
  writeFileSync((file = join(home, "ctrl-agent.mjs")), "");
});
afterEach(async () => {
  for (const end of ends.splice(0)) await end();
  vi.unstubAllGlobals();
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
});

// The browser: it starts the program and carries messages, each with its length first.
function start(hear: (message: FromProgram) => void, every = 30) {
  const [input, output] = [new PassThrough(), new PassThrough()];
  const done = vi.fn();
  const person = { home, env: { PATH: "" } }; // whose AIs are in the same made up folder
  const stop = runHost({ home, input, output, setup: { node: "node.exe", file }, version: "2.4.0", person, every, done });
  let held = Buffer.alloc(0);
  output.on("data", (data: Buffer) => {
    held = Buffer.concat([held, data]);
    while (held.length >= 4 && held.length >= 4 + held.readUInt32LE()) {
      const end = 4 + held.readUInt32LE();
      hear(JSON.parse(held.toString("utf8", 4, end)) as FromProgram);
      held = held.subarray(end);
    }
  });
  const tell = (message: ToProgram) => {
    const body = Buffer.from(JSON.stringify(message));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(body.length);
    // In pieces, as a pipe may bring it.
    for (const part of [size.subarray(0, 3), size.subarray(3), body.subarray(0, 5), body.subarray(5)]) input.write(part);
  };
  ends.push(stop);
  return { tell, stop, done, close: () => input.end() };
}

// A connection without the program's own end.
async function raw(pipe = readPlace(home)!.pipe) {
  const socket = connect(pipe);
  ends.push(() => socket.destroy());
  const got: Message[] = [];
  let closed = false;
  socket.on("error", () => undefined);
  socket.on("close", () => (closed = true));
  listen(socket, (message) => got.push(message));
  await new Promise((done) => socket.on("connect", done));
  return { socket, got, say: (message: object) => say(socket, message), closed: () => closed };
}
// A program that knows the key of the pipe, and says there what it likes.
async function member() {
  const place = readPlace(home)!;
  const one = await raw();
  const mine = random(16);
  one.say({ nonce: mine });
  const { nonce } = await soon(() => one.got[0]);
  one.say({ proof: prove(place.key, "agent", mine, String(nonce)), name: "x", folder: "" });
  return one;
}

describe("the program between the browser and AIs", () => {
  // An extension that answers every question with the question.
  async function up(since = 1, browser = "Edge", every?: number) {
    const heard: FromProgram[] = [];
    const host = start((message) => {
      heard.push(message);
      if (message.type === "call" && message.tool !== "wait") host.tell({ type: "answer", who: message.who, id: message.id, ok: true, data: [message.tool, message.args, message.wait] });
    }, every);
    host.tell({ type: "start", wire: WIRE, since, browser, shows: false });
    await soon(() => heard.some(({ type }) => type === "ready" || type === "moved"));
    return { ...host, heard, types: () => heard.map(({ type }) => type) };
  }
  const line = () => {
    const one = new Line(home);
    return { end: one.end, call: (tool: string, extra: { args?: object; signal?: AbortSignal } = {}) => one.call({ name: "Claude Code", folder: "Shop" }, { tool, args: { a: 1 }, wait: 500, ...extra }) };
  };

  it("carries questions and answers, and says who asks", async () => {
    const { heard } = await up();
    const one = line();
    expect(await Promise.all([one.call("find"), one.call("activity")])).toEqual([{ ok: true, data: ["find", { a: 1 }, 500] }, { ok: true, data: ["activity", { a: 1 }, 500] }]);
    expect(await line().call("find")).toMatchObject({ ok: true });
    const opened = heard.filter((message) => message.type === "open");
    expect(opened).toMatchObject([{ name: "Claude Code", folder: "Shop" }, { name: "Claude Code", folder: "Shop" }]);
    expect(new Set(opened.map(({ who }) => who)).size).toBe(2);
  });
  it("has a name and a key that are new each time, and leaves no file behind", async () => {
    const first = await up();
    const place = readPlace(home)!;
    expect(place).toMatchObject({ wire: WIRE, browser: "Edge", since: 1 });
    first.close();
    await soon(() => first.done.mock.calls.length);
    expect(readPlace(home)).toBeUndefined();
    await up();
    const next = readPlace(home)!;
    expect([next.pipe, next.key]).not.toContainEqual(expect.stringMatching(new RegExp(`${place.key}|${place.pipe.slice(-32)}`)));
    expect(next.key).toMatch(/^[0-9a-f]{64}$/);
  });

  it("says nothing to a stranger, and passes nothing on for one", async () => {
    const { types } = await up();
    const quiet = await raw();
    const wrong = await raw();
    wrong.say({ nonce: random(16) });
    const { nonce } = await soon(() => wrong.got[0]);
    expect(quiet.got).toEqual([]);
    wrong.say({ proof: prove(random(32), "agent", random(16), String(nonce)), name: "Claude Code", folder: "" });
    wrong.say({ id: 1, tool: "find", args: {}, wait: 0 });
    await soon(wrong.closed);
    expect(types()).toEqual(["ready"]);
  });
  it("does not take its own proof back as the proof of a program", async () => {
    const { types } = await up();
    const one = await raw();
    const mine = random(16);
    one.say({ nonce: mine });
    const { proof } = await soon(() => one.got[0]);
    one.say({ proof, name: "x", folder: "" });
    await soon(one.closed);
    expect(types()).toEqual(["ready"]);
  });
  it("has room for a program, however many say nothing", async () => {
    const { types } = await up();
    const silent = await Promise.all(Array.from({ length: 75 }, () => raw()));
    const one = line();
    for (let i = 0; i < 3; i++) expect(await one.call("find")).toMatchObject({ ok: true });
    for (let i = 0; i < 10; i++) expect(await line().call("find")).toMatchObject({ ok: true });
    // The first ones are gone, and those that know the key stay.
    await soon(() => silent.filter(({ closed }) => !closed()).length <= 20);
    expect(await one.call("find")).toMatchObject({ ok: true });
    expect(types()).not.toContain("close");
  });
  it("cuts off what makes no sense or is too long", async () => {
    const { types } = await up();
    for (const text of ["hello\n", "7\n", "null\n", '{"nonce":"short"}\n', '{"id":1,"tool":"find"}\n', "x".repeat(100_001)]) {
      const one = await raw();
      one.socket.write(text);
      await soon(one.closed);
    }
    const known = await member();
    known.say({ id: "1", tool: "find" });
    await soon(known.closed);
    expect(types()).toEqual(["ready", "open", "close"]);
  });
  it("tells a program what is too long before that is sent, so that it stays connected", async () => {
    const { types } = await up();
    const one = line();
    const words = async (length: number) => (await one.call("find", { args: { query: "x".repeat(length) } })) as { say?: string };
    expect([await words(99_000), await words(99_999), await words(9)]).toMatchObject([{ ok: true }, { ok: false, say: expect.stringContaining("too long") }, { ok: true }]);
    expect(types()).toEqual(["ready", "open", "call", "call"]);
  });
  it("tells a program when there are too many, and takes the next one once another has left", async () => {
    await up();
    const all = Array.from({ length: GUESTS }, line);
    for (const one of all) expect(await one.call("find")).toMatchObject({ ok: true });
    expect(await line().call("find")).toMatchObject({ ok: false, say: expect.stringContaining("Too many programs are connected") });
    all[7]!.end();
    await soon(async () => (await line().call("find")).ok);
  });
  it("holds eight open questions of one program, and no more", async () => {
    const { heard, tell } = await up();
    const one = await member();
    for (let id = 1; id <= 10; id++) one.say({ id, tool: "wait", args: {}, wait: 1 });
    await soon(() => one.got.length === 3);
    expect(one.got.slice(1)).toMatchObject([{ id: 9, ok: false }, { id: 10, ok: false }]);
    const calls = heard.filter((message) => message.type === "call");
    expect(calls).toHaveLength(8);
    // An answer that nobody waits for goes nowhere.
    const { who, id: first } = calls[0]!;
    for (const id of [first, first, 99]) tell({ type: "answer", who, id, ok: true, data: id });
    tell({ type: "answer", who: "somebody", id: calls[1]!.id, ok: true, data: 2 });
    one.say({ id: 11, tool: "find", args: {}, wait: 1 });
    await soon(() => one.got.some(({ id }) => id === 11));
    expect(one.got.slice(3).map(({ id }) => id)).toEqual([1, 11]);
  });
  it("ends with a program that has two open questions under one number", async () => {
    const { types } = await up();
    const one = await member();
    for (let i = 0; i < 2; i++) one.say({ id: 7, tool: "wait", args: {}, wait: 1 });
    await soon(one.closed);
    await soon(() => types().includes("close"));
    expect(types().filter((type) => type === "call")).toHaveLength(1);
  });
  it("tells the browser when a program stops waiting", async () => {
    const { heard } = await up();
    const stop = new AbortController();
    const answer = line().call("wait", { signal: stop.signal });
    await soon(() => heard.some(({ type }) => type === "call"));
    stop.abort();
    expect(await answer).toEqual({ ok: false, say: "Stopped." });
    await soon(() => heard.some(({ type }) => type === "cancel"));
  });

  // What it is asked to start waits there until the browser brings the key.
  it("starts only what was asked for there, and only once", async () => {
    const { heard, tell } = await up();
    const mark = join(home, "mark.txt");
    const asks = (code: string) => ({ command: ["node", "-e", code], folder: home, keys: { KEY: "OpenAI" }, seconds: 5 });
    const ran = () => heard.filter((message) => message.type === "ran");
    const one = await member();
    const nothing = { how: "failed", output: "" };
    one.say({ id: 1, tool: "find", args: {}, wait: 1 });
    one.say({ id: 2, tool: "run_with_key", args: asks(`require("fs").writeFileSync(${JSON.stringify(mark)}, JSON.stringify([process.env.KEY, process.env.OTHER, process.env.NODE_OPTIONS])); console.log(process.env.KEY)`), wait: 1 });
    await soon(() => one.got.some(({ id }) => id === 1));
    const calls = () => heard.filter((message) => message.type === "call");
    await soon(() => calls().length === 2);
    const [, call] = calls();
    // It says where the program is, for the person who reads it.
    expect(call).toMatchObject({ args: { command: ["node", "-e", expect.any(String)], folder: home, seconds: 5, file: expect.stringMatching(/node\.exe$/i) } });
    const { who, id: number } = call!;
    await soon(() => one.got.some(({ id }) => id === 2)); // answered, so nobody waits for it
    for (const [name, id] of [[who, number - 1], [who, number], [who, number + 1], ["somebody", number]] as const) tell({ type: "run", who: name, id, keys: { KEY: "k" }, secrets: [] });
    await soon(() => ran().length === 4);
    expect([ran(), existsSync(mark)]).toMatchObject([[nothing, nothing, nothing, nothing], false]);
  });
  it("adds the keys that the command asked for, and no other variable", async () => {
    const heard: FromProgram[] = [];
    const host = start((message) => heard.push(message));
    host.tell({ type: "start", wire: WIRE, since: 1, browser: "Edge", shows: false });
    await soon(() => readPlace(home));
    const one = await member();
    const code = "console.log(JSON.stringify([process.env.KEY, process.env.OTHER, process.env.NODE_OPTIONS]))";
    one.say({ id: 1, tool: "run_with_key", args: { command: ["node", "-e", code], folder: home, keys: { KEY: "OpenAI" } }, wait: 1 });
    const { who, id } = (await soon(() => heard.find((message) => message.type === "call"))) as { who: string; id: number };
    for (let i = 0; i < 2; i++) host.tell({ type: "run", who, id, keys: { KEY: "the-whole-key", OTHER: "x", NODE_OPTIONS: "--inspect" }, secrets: [] });
    const ran = () => heard.filter((message) => message.type === "ran");
    await soon(() => ran().length === 2);
    expect(ran().map(({ how }) => how).sort()).toEqual(["ended", "failed"]);
    expect(JSON.parse(ran().find(({ how }) => how === "ended")!.output)).toEqual(["the-whole-key", null, null]);
  });
  it("starts nothing under the number of another call, whatever numbers a program gives them", async () => {
    const heard: FromProgram[] = [];
    const host = start((message) => heard.push(message));
    host.tell({ type: "start", wire: WIRE, since: 1, browser: "Edge", shows: false });
    await soon(() => readPlace(home));
    const calls = () => heard.filter((message) => message.type === "call");
    const ran = () => heard.filter((message) => message.type === "ran");
    const one = await member();
    const asks = (word: string) => ({ id: 1, tool: "run_with_key", args: { command: ["node", "-e", `console.log("${word}")`], folder: home, keys: { KEY: "OpenAI" } }, wait: 1 });
    one.say(asks("allowed"));
    one.say({ cancel: 1 });
    one.say(asks("other"));
    await soon(() => calls().length === 2);
    const [first, second] = calls();
    expect(second!.id).not.toBe(first!.id);
    host.tell({ type: "run", who: first!.who, id: first!.id, keys: { KEY: "k" }, secrets: [] });
    expect(await soon(() => ran()[0])).toMatchObject({ id: first!.id, how: "failed" });
    // The other one has a number and an answer of its own, under the number that the program knows.
    host.tell({ type: "run", who: second!.who, id: second!.id, keys: { KEY: "k" }, secrets: [] });
    expect(await soon(() => ran()[1])).toMatchObject({ id: second!.id, output: "other" });
    host.tell({ type: "answer", who: second!.who, id: second!.id, ok: true, data: "fine" });
    expect(await soon(() => one.got[1])).toEqual({ id: 1, ok: true, data: "fine" });
  });
  it("can stop a command also when the program has used its number again", async () => {
    const heard: FromProgram[] = [];
    const host = start((message) => heard.push(message));
    host.tell({ type: "start", wire: WIRE, since: 1, browser: "Edge", shows: false });
    await soon(() => readPlace(home));
    const calls = () => heard.filter((message) => message.type === "call");
    const one = await member();
    const asks = (code: string) => ({ id: 1, tool: "run_with_key", args: { command: ["node", "-e", code], folder: home, keys: { KEY: "OpenAI" } }, wait: 1 });
    one.say(asks("setInterval(() => undefined, 1000)"));
    const { who, id } = (await soon(() => calls()[0]))!;
    host.tell({ type: "run", who, id, keys: { KEY: "k" }, secrets: [] });
    host.tell({ type: "answer", who, id, ok: false, say: "It is still running." });
    await soon(() => one.got.length === 2);
    one.say(asks("1"));
    await soon(() => calls().length === 2);
    host.tell({ type: "stop", who, id });
    expect(await soon(() => heard.find((message) => message.type === "ran"))).toMatchObject({ id, how: "stopped" });
  });
  it("says at once what is wrong with a command, and does not bother the browser", async () => {
    const { heard } = await up();
    const one = await member();
    // Two that lead to each other, so that nobody can say what they are.
    const [round, about] = [join(home, "round"), join(home, "about")];
    symlinkSync(about, round, "junction");
    symlinkSync(round, about, "junction");
    const good = { command: ["node", "x.js"], folder: home, keys: { KEY: "OpenAI" } };
    const wrong = [{}, { ...good, command: ["no-such-program"] }, { ...good, folder: join(home, "nowhere") }, { ...good, folder: round }, { ...good, folder: "\\\\evil.example\\share" }, { ...good, keys: {} }, { ...good, command: ["node", "\u202e"] }];
    wrong.forEach((args, id) => one.say({ id, tool: "run_with_key", args, wait: 1 }));
    await soon(() => one.got.length === 1 + wrong.length);
    expect(one.got.slice(1).map(({ say }) => say)).toEqual(["Say which program", "There is no program", "There is no folder", "There is no folder", "Say in which folder", "Say which key", "a person cannot see"].map((words) => expect.stringContaining(words)));
    expect([one.closed(), heard.some(({ type }) => type === "call")]).toEqual([false, false]);
  });

  it("belongs to the browser where it was turned on last", async () => {
    const edge = await up(100, "Edge");
    const chrome = await up(200, "Chrome");
    await soon(() => edge.done.mock.calls.length);
    expect(edge.heard.at(-1)).toEqual({ type: "moved", to: "Chrome" });
    expect(readPlace(home)?.browser).toBe("Chrome");
    // One that comes later, but was turned on earlier, leaves too.
    const late = await up(150, "Edge");
    expect(late.types()).toEqual(["moved"]);
    expect(chrome.types()).toEqual(["ready"]);
    expect(readPlace(home)?.browser).toBe("Chrome");
  });
  it("goes on with the last start in the same browser, also while the one before it is still there", async () => {
    const before = await up(100);
    const { types } = await up(100);
    await soon(() => before.done.mock.calls.length);
    expect(await line().call("find")).toMatchObject({ ok: true });
    expect([before.types(), types()]).toEqual([["ready", "moved"], ["ready", "open", "call"]]);
  });
  it("tries again while somebody has its file open, and leaves nothing of its own when that does not end", async () => {
    const place = join(home, "bridge.json");
    mkdirSync(place); // Windows does not let anybody replace this one either
    const first = up();
    await pause(150);
    rmSync(place, { recursive: true });
    const { types, close, done } = await first;
    expect([types(), readPlace(home)]).toMatchObject([["ready"], { browser: "Edge" }]);
    close();
    await soon(() => done.mock.calls.length);
    mkdirSync(place);
    const second = start(() => undefined);
    second.tell({ type: "start", wire: WIRE, since: 1, browser: "Edge", shows: false });
    await soon(() => second.done.mock.calls.length);
    expect(readdirSync(home).sort()).toEqual(["bridge.json", "ctrl-agent.mjs"]);
  });
  it("says in its file whether AIs can ask for a secret, and only in its own", async () => {
    const edge = await up(100, "Edge", 60_000); // neither of them looks again soon who came after it
    expect(readPlace(home)).toMatchObject({ browser: "Edge", shows: false });
    edge.tell({ type: "shows", on: true });
    await soon(() => readPlace(home)?.shows);
    await up(200, "Chrome", 60_000);
    edge.tell({ type: "shows", on: true });
    await pause(50);
    expect(readPlace(home)).toMatchObject({ browser: "Chrome", shows: false });
  });
  it("does not mind what a crash left behind", async () => {
    writeFileSync(join(home, "bridge.json"), JSON.stringify({ wire: WIRE, pipe: "\\\\.\\pipe\\ctrl-gone", key: random(32), since: 9e15, browser: "Chrome" } satisfies Place));
    expect(await line().call("find")).toMatchObject({ ok: false, say: expect.stringContaining("open the browser") });
    expect((await up()).types()).toEqual(["ready"]);
    expect(await line().call("find")).toMatchObject({ ok: true });
  });
  it("ends when it was removed from the computer, whatever else is in its folder", async () => {
    const first = await up();
    writeFileSync(join(home, "notes.txt"), "");
    rmSync(file);
    await soon(() => first.done.mock.calls.length);
    expect(readdirSync(home)).toEqual(["notes.txt"]);
    writeFileSync(file, "");
    const { done } = await up();
    rmSync(home, { recursive: true });
    await soon(() => done.mock.calls.length);
  });
});

describe("the program that an AI starts", () => {
  const ask = (one = new Line(home), wait = 300) => one.call({ name: "Claude Code", folder: "Secret project" }, { tool: "find", args: { query: "bank" }, wait });
  const place = (extra: Partial<Place> = {}): Place => {
    const all = { wire: WIRE, pipe: `\\\\.\\pipe\\ctrl-${random(16)}`, key: random(32), since: 1, browser: "Edge", ...extra };
    writeFileSync(join(home, "bridge.json"), JSON.stringify(all));
    return all;
  };
  async function listenAt(pipe: string, meet: (socket: Socket) => void) {
    const server = createServer(meet);
    ends.push(() => new Promise((done) => server.close(done)));
    await new Promise<void>((done) => server.listen(pipe, done));
  }

  it("says what to do when the browser is closed, and tries again the next time", async () => {
    const one = new Line(home);
    expect(await ask(one)).toMatchObject({ ok: false, say: expect.stringContaining("open the browser") });
    const host = start((message) => message.type === "call" && host.tell({ type: "answer", who: message.who, id: message.id, ok: true, data: "here" }));
    host.tell({ type: "start", wire: WIRE, since: 1, browser: "Edge", shows: false });
    await soon(() => readPlace(home));
    expect(await ask(one)).toEqual({ ok: true, data: "here" });
  });
  it("tells nothing to somebody who took the name of the pipe", async () => {
    const { pipe } = place();
    const got: string[] = [];
    await listenAt(pipe, (socket) => {
      socket.on("error", () => undefined);
      socket.on("data", (data) => got.push(String(data)));
      say(socket, { nonce: random(16), proof: random(32) });
    });
    expect(await ask()).toMatchObject({ ok: false, say: expect.stringContaining("cannot be reached") });
    expect(got.join("")).toMatch(/^(\{"nonce":"[0-9a-f]{32}"\}\n)?$/);
  });
  it("asks for a new start when CTRL is newer", async () => {
    place({ wire: WIRE + 1 });
    expect(await ask()).toMatchObject({ ok: false, say: expect.stringContaining("restart this AI session") });
  });
  it("does not hang when the browser closes in the middle", async () => {
    const heard: FromProgram[] = [];
    const host = start((message) => heard.push(message));
    host.tell({ type: "start", wire: WIRE, since: 1, browser: "Edge", shows: false });
    await soon(() => readPlace(home));
    const answer = ask(undefined, 60_000);
    await soon(() => heard.some(({ type }) => type === "call"));
    host.close();
    expect(await answer).toMatchObject({ ok: false, say: expect.stringContaining("ended before there was an answer") });
  });
});

describe("AIs and the vault", () => {
  // The extension with all its parts, up to the program and the pipe.
  async function chain({ locked = false, installed = true, grace = 200 } = {}) {
    const { engine } = device();
    await engine.create(MASTER);
    const id = await engine.save(login());
    const noted: Happening[] = [];
    const session = new MemoryStore();
    const windows = { get: async () => ({}), update: async () => ({}), create: vi.fn(async () => ({ id: 1 })), getLastFocused: async () => ({}) };
    let hears = { message: (_: FromProgram) => undefined as void, end: () => undefined as void };
    const runtime = {
      lastError: undefined as { message: string } | undefined,
      getURL: (path: string) => path,
      getManifest: () => ({ version: "2.4.0" }),
      connectNative: () => {
        const listeners = (hears = { message: (_: FromProgram) => undefined as void, end: () => undefined as void });
        let open = true;
        const host = installed ? start((message) => open && listeners.message(message)) : undefined;
        host?.done.mockImplementation(() => open && listeners.end());
        if (!host) setTimeout(() => ((runtime.lastError = { message: "Specified native messaging host not found." }), listeners.end()));
        return {
          postMessage: (message: ToProgram) => (told.push(message), host?.tell(message)),
          disconnect: () => ((open = false), host?.close()),
          onMessage: { addListener: (hear: (message: FromProgram) => void) => void (listeners.message = hear) },
          onDisconnect: { addListener: (hear: () => void) => void (listeners.end = hear) },
        };
      },
    };
    // What the program between them could say if it were another one.
    const told: ToProgram[] = [];
    const between = { told, say: (message: FromProgram) => hears.message(message) };
    vi.stubGlobal("chrome", { windows, runtime, permissions: { contains: async () => true, remove: async () => true } });
    vi.stubGlobal("navigator", { userAgent: "Chrome/140 Edg/140" });
    const asks: Asks = new Asks(engine, session, { changed: () => undefined, tell: () => undefined, isHere: (who) => bridge.has(who) });
    const bridge: Bridge = new Bridge(engine, asks, session, { changed: () => undefined, note: async (event) => (noted.push(event), engine.note(event)) }, grace);
    await engine.setSettings({ bridge: 5 });
    await bridge.follow();
    ends.push(async () => {
      await engine.setSettings({ bridge: 0 });
      await bridge.follow();
    });
    const is = (state: string) => soon(async () => (await bridge.view()).state === state);
    await is(installed ? "on" : "missing");
    if (locked) await engine.lock();
    const program = (name = "Claude Code", folder = "Shop") => {
      const line = new Line(home);
      return (tool: string, args: object = {}, extra: { wait?: number; signal?: AbortSignal } = {}): Promise<Answer> => line.call({ name, folder }, { tool, args, wait: 4_000, ...extra });
    };
    const question = async () => soon(async () => (await asks.open())[0]);
    const yes = async (choice: "once" | "hour" | "unlocked" = "once", everyone = false) => asks.answer((await question()).id, { choice, everyone }, { password: MASTER });
    const no = async (item?: string) => asks.answer((await question()).id, { choice: "no", item });
    return { engine, asks, bridge, id, noted, windows, session, program, question, yes, no, is, between };
  }

  it("asks the person first, then gives names and no secret", async () => {
    const { program, question, yes, noted, id, windows, asks } = await chain();
    const ask = program();
    const answer = ask("find", { query: "github" });
    expect(await question()).toMatchObject({ kind: "look", tool: "find", may: "names", words: "github", from: { name: "Claude Code", folder: "Shop" } });
    expect(windows.create).toHaveBeenCalledTimes(1);
    await yes();
    expect(await answer).toEqual({ ok: true, data: { found: [{ id, title: "GitHub", kind: "account", site: "github.com", username: "martin", has: ["password"] }] } });
    expect(noted).toEqual([{ by: "program", name: "Claude Code in Shop", did: "shown", what: "names" }]);
    // Once is once.
    const again = ask("find", { query: "github" });
    expect((await question()).kind).toBe("look");
    await asks.clear();
    expect(await again).toMatchObject({ ok: false, say: expect.stringContaining("ended without an answer") });
  });
  it("does not ask while CTRL is locked", async () => {
    const { program, asks, windows } = await chain({ locked: true });
    expect(await program()("find", { query: "github" })).toMatchObject({ ok: false, say: expect.stringContaining("CTRL is locked") });
    expect([await asks.open(), windows.create.mock.calls.length]).toEqual([[], 0]);
  });
  it("takes no part in tools it does not have, or in questions without a point", async () => {
    const { program, asks } = await chain();
    const ask = program();
    for (const tool of ["export", "constructor", "__proto__", "toString"]) expect(await ask(tool)).toMatchObject({ ok: false, say: "CTRL has no such tool." });
    for (const query of [undefined, "", "  \u0000\u200b ", 7, {}, ["github"]]) expect(await ask("find", { query })).toMatchObject({ ok: false, say: "Say what to look for." });
    expect(await asks.open()).toEqual([]);
  });
  it("takes each number once, so that no yes counts for another question", async () => {
    const { between: { say, told }, asks, question, yes } = await chain();
    const who = "somebody-else";
    say({ type: "open", who, name: "x", folder: "" });
    const call = (id: number, query = "github") => say({ type: "call", who, id, tool: "find", args: { query }, wait: 4_000 });
    const answers = () => told.flatMap((message) => (message.type === "answer" ? [[message.id, message.ok]] : []));
    call(5);
    await yes();
    await soon(() => answers().length);
    for (const old of [5, 4, 5]) call(old, "other");
    call(6, "last");
    expect(await question()).toMatchObject({ words: "last" });
    await yes();
    await soon(() => answers().length > 1);
    expect([answers(), await asks.open()]).toEqual([[[5, true], [6, true]], []]);
  });
  it("lets go of a question when the AI stops waiting for it, and of no other one", async () => {
    const { program, question, asks } = await chain();
    const ask = program();
    const [first, second] = [new AbortController(), new AbortController()];
    const answer = ask("find", { query: "a" }, { signal: first.signal });
    const { id } = await question();
    const inLine = ask("find", { query: "b" }, { signal: second.signal });
    const last = ask("find", { query: "c" });
    await pause(100); // until those have arrived
    second.abort();
    expect(await inLine).toMatchObject({ ok: false });
    await pause(50);
    expect((await asks.open()).map((one) => one.id)).toEqual([id]);
    first.abort();
    expect(await answer).toMatchObject({ ok: false });
    // What waited behind it comes next.
    await soon(async () => (await asks.open()).some((one) => one.kind === "look" && one.words === "c"));
    await asks.clear();
    await last;
  });
  it("lets no other program pass for a person's terminal", async () => {
    const { program, question, no } = await chain();
    const answer = program("A terminal")("find", { query: "github" });
    expect((await question()).from).toEqual({ name: "a terminal", folder: "Shop" });
    await no();
    await answer;
  });
  it("says later while nobody answers, and the answer counts for the next try", async () => {
    const { program, yes } = await chain();
    const ask = program();
    expect(await ask("find", { query: "github" }, { wait: 60 })).toMatchObject({ ok: false, say: expect.stringContaining("has not answered yet") });
    // Another one comes meanwhile, waits behind that question and gives up.
    const stop = new AbortController();
    const other = ask("find", { query: "other" }, { signal: stop.signal });
    await pause(100);
    stop.abort();
    expect(await other).toMatchObject({ ok: false });
    await pause(50);
    await yes();
    expect(await ask("find", { query: "github" }, { wait: 0 })).toMatchObject({ ok: true });
  });
  it("lets no program wait for longer than five minutes", async () => {
    const { program, question, asks } = await chain();
    const allows = vi.spyOn(asks, "allows");
    const answer = program()("find", { query: "github" }, { wait: 2e9 });
    await question();
    expect(allows.mock.calls[0]![2].wait).toBeLessThanOrEqual(5 * 60_000);
    await asks.clear();
    await answer;
  });
  it("keeps what one program may from another with the same name", async () => {
    const { program, yes, question, no, bridge } = await chain();
    const mine = program();
    const first = mine("find", { query: "github" });
    await yes("unlocked");
    expect(await first).toMatchObject({ ok: true });
    expect(await mine("find", { query: "other" })).toMatchObject({ ok: true });
    expect(await mine("attention")).toMatchObject({ ok: true });
    const other = program()("find", { query: "github" });
    await question();
    await no();
    expect(await other).toMatchObject({ ok: false, say: expect.stringContaining("said no") });
    const { programs, permissions } = await bridge.view();
    expect(programs).toMatchObject([{ name: "Claude Code" }, { name: "Claude Code" }]);
    expect(permissions).toMatchObject([{ may: "names", until: 0, program: programs[0]!.id }]);
  });
  it("can let every AI see names, but not what is weak", async () => {
    const { program, yes, question, no } = await chain();
    const first = program()("find", { query: "github" });
    await yes("hour", true);
    expect(await first).toMatchObject({ ok: true });
    const other = program("Cursor", "");
    expect(await other("find", { query: "git" })).toMatchObject({ ok: true });
    const wrong = other("attention", { passwords: true });
    expect(await question()).toMatchObject({ may: "problems", from: { name: "Cursor", folder: "" } });
    await no();
    expect(await wrong).toMatchObject({ ok: false });
  });
  it("ends every connection, question and permission when the switch goes off", async () => {
    const { program, question, yes, engine, bridge, asks, is } = await chain();
    const first = program("Cursor")("find", { query: "github" });
    await yes("unlocked", true);
    expect(await first).toMatchObject({ ok: true });
    const answer = program()("attention", { passwords: true });
    await question();
    await engine.setSettings({ bridge: 0 });
    await bridge.follow();
    expect(await bridge.view()).toMatchObject({ state: "off", programs: [], permissions: [] });
    expect(await asks.open()).toEqual([]);
    expect(await answer).toMatchObject({ ok: false });
    expect(await program()("find", { query: "github" })).toMatchObject({ ok: false, say: expect.stringContaining("cannot be reached") });
    // Whoever comes after it is on again has to ask, also for what every AI could see.
    await engine.setSettings({ bridge: 6 });
    await bridge.follow();
    await is("on");
    expect(await program()("find", { query: "github" }, { wait: 0 })).toMatchObject({ ok: false, why: "later" });
  });
  it("says that nobody answered once the question has run out, and not that it is still open", async () => {
    const { program, asks } = await chain();
    const ask = program();
    const now = Date.now.bind(Date);
    let later = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now() + later);
    expect(await ask("find", { query: "github" }, { wait: 0 })).toMatchObject({ ok: false, why: "later", say: expect.stringContaining("still open") });
    later += 5 * 60_000 - 300;
    expect([await ask("find", { query: "github" }, { wait: 2_000 }), await asks.open()]).toMatchObject([{ ok: false, why: "late", say: expect.stringContaining("Nobody answered") }, []]);
    // What is to be saved is not, and the next call hears that also when this one had left.
    let ends = (): void => undefined;
    vi.spyOn(asks, "saves").mockReturnValueOnce(new Promise((done) => (ends = () => done({ heard: "late", into: undefined }))));
    const args = { name: "x", key: "key-1-Zq8Xw3Rt7Yp2" };
    expect(await ask("save_key", args, { wait: 0 })).toMatchObject({ ok: false, say: expect.stringContaining("still open") });
    ends();
    expect(await ask("save_key", args)).toMatchObject({ ok: false, why: "late", say: expect.stringContaining("so the key is not saved") });
    // Then it begins anew.
    expect([(await ask("save_key", args, { wait: 60 })).ok, (await asks.open()).map(({ kind }) => kind)]).toEqual([false, ["save"]]);
  });
  it("keeps for the next call only what the person has answered, and not that they had not yet", async () => {
    const all = await chain();
    await all.engine.save(login({ kind: "key", title: "Mine", secret: NEW, url: undefined }));
    const ask = all.program();
    const stop = new AbortController();
    const first = ask("save_key", save(), { wait: 300, signal: stop.signal });
    const { id, kind } = await all.question();
    stop.abort();
    await first;
    await pause(600); // so long that call would have waited
    await all.asks.answer(id, { choice: "once" }, { password: MASTER });
    expect([kind, await ask("save_key", save())]).toEqual(["look", { ok: true, data: 'CTRL has this key already, as "Mine". Give that name to run_with_key.' }]);
  });
  it("says that CTRL is locked, whatever broke while it locked", async () => {
    const { program, engine, yes } = await chain();
    const ask = program();
    const first = ask("activity");
    await yes("unlocked");
    expect(await first).toMatchObject({ ok: true });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const broken = vi.spyOn(engine, "activity").mockRejectedValue(new Error("Something broke."));
    expect(await ask("activity")).toEqual({ ok: false, say: "Something went wrong in CTRL. Try again." });
    broken.mockImplementation(async () => (await engine.lock(), Promise.reject(new Error("The vault is locked."))));
    expect(await ask("activity")).toMatchObject({ ok: false, why: "locked", say: expect.stringContaining("CTRL is locked") });
  });
  it("tells an AI about a no that came when it did not wait any more, and asks no second time", async () => {
    const { program, no, asks, id } = await withKey();
    const calls = [["find", { query: "github" }], ["sign_in", { site: "github.com" }], ["run_with_key", run("1")]] as const;
    for (const [tool, args] of calls) {
      const ask = program();
      expect(await ask(tool, args, { wait: 60 }), tool).toMatchObject({ ok: false, why: "later" });
      await no(id);
      expect([await ask(tool, args, { wait: 60 }), await asks.open()], tool).toMatchObject([{ ok: false, why: "no" }, []]);
      // It has heard it now. When it asks once more, the person sees that.
      expect(await ask(tool, args, { wait: 60 }), tool).toMatchObject({ ok: false, why: "later" });
      await asks.clear();
    }
  });
  // --- Commands with keys, with programs that really start ---

  const KEY = "sk-proj-" + "Zq8Xw3Rt7Yp2Lm5N/vB+k9=cD";
  const work = () => {
    const folder = join(home, "Shop");
    mkdirSync(folder, { recursive: true });
    return folder;
  };
  const run = (code: string, extra: object = {}) => ({ command: ["node", "-e", code], folder: work(), keys: { OPENAI_API_KEY: "OpenAI" }, ...extra });
  async function withKey() {
    const all = await chain();
    const key = await all.engine.save(login({ kind: "key", title: "OpenAI", secret: KEY, username: "org-7", url: undefined }));
    const allow = async (picks = [key], choice: "once" | "hour" = "once", number?: number) => all.asks.answer((await all.question()).id, { choice, picks, number }, { password: MASTER });
    const log = async () => (await all.engine.activity({ who: "programs" })).map(({ name, did, command, item, lasts }) => ({ name, did, command, item, lasts }));
    return { ...all, key, allow, log };
  }

  it("starts a command with the key, and the AI gets all but the key", async () => {
    const { program, question, allow, key, log, bridge } = await withKey();
    const ask = program();
    const command = run("console.log('used', process.env.OPENAI_API_KEY); process.exit(4)");
    const answer = ask("run_with_key", command);
    expect(await question()).toMatchObject({ kind: "run", from: { name: "Claude Code", folder: "Shop" }, terminal: false, command: command.command, folder: command.folder, file: expect.stringMatching(/node\.exe$/i), wanted: [{ which: "OpenAI", items: [key], variables: [{ name: "OPENAI_API_KEY", part: "key" }] }] });
    await allow();
    expect(await answer).toEqual({ ok: true, data: expect.stringMatching(/^It ended with exit code 4 after \d+ s\./) });
    expect(((await answer) as { data: string }).data.endsWith(`\n\nused ${HIDDEN}`)).toBe(true);
    expect((await log())[0]).toMatchObject({ name: "Claude Code in Shop", did: "ran", item: key, command: expect.stringContaining("node -e") });
    expect((await bridge.view()).programs).toMatchObject([{ runs: [] }]);
    // Once is once.
    void ask("run_with_key", command);
    expect(await question()).toMatchObject({ kind: "run" });
  });
  it("asks nothing about a program that stands where nobody would look for it", async () => {
    const { between: { say, told }, asks } = await withKey();
    const who = "somebody-else";
    say({ type: "open", who, name: "x", folder: "" });
    const files = ["C:\\Tools\\g\u0456t.exe", "C:\\Tools\\two  spaces\\git.exe", "\\\\evil.example\\share\\git.exe", undefined];
    files.forEach((file, i) => say({ type: "call", who, id: i + 1, tool: "run_with_key", args: { ...run("1"), file }, wait: 50 }));
    await soon(() => told.filter(({ type }) => type === "answer").length === files.length);
    expect(told.flatMap((message) => (message.type === "answer" ? [message.ok || message.say] : []))).toEqual(files.map(() => expect.stringContaining("for another path")));
    expect(await asks.open()).toEqual([]);
  });
  it("gives the ID as well where a command wants it, and lets the person choose the key", async () => {
    const { engine, program, question, allow, key } = await withKey();
    const second = await engine.save(login({ kind: "key", title: "OpenAI", secret: "sk-second-" + "Zq8Xw3Rt7Yp2", username: "org-8", url: undefined }));
    await engine.save(login({ kind: "login", title: "OpenAI", username: "me@example.com", secret: "my-own-password" }));
    const closed = await engine.save(login({ kind: "key", title: "OpenAI", secret: "sk-closed-" + "Zq8Xw3Rt7Yp2", url: undefined, noAgents: true }));
    const answer = program()("run_with_key", run("console.log(process.env.ID, process.env.KEY.length)", { keys: { ID: "openai#id", KEY: "openai" } }));
    const asked = (await question()) as { wanted: { items: string[] }[] };
    expect(asked.wanted).toHaveLength(1);
    expect(asked.wanted[0]!.items.toSorted()).toEqual([key, second].sort());
    await expect(allow([closed])).rejects.toThrow("This question is over.");
    await allow([second]);
    expect(await answer).toMatchObject({ ok: true, data: expect.stringMatching(/\norg-8 22$/) });
  });
  it("does it again after a longer yes, but only exactly that", async () => {
    const { program, question, allow, key, engine, no, asks } = await withKey();
    const ask = program();
    const command = run("console.log('fine')");
    const first = ask("run_with_key", command);
    await question();
    await allow([key], "hour");
    expect(await first).toMatchObject({ ok: true });
    expect(await ask("run_with_key", { ...command, seconds: 9 })).toMatchObject({ ok: true });
    for (const other of [run("console.log('fine') "), { ...command, folder: home }, { ...command, keys: { OTHER: "OpenAI" } }]) {
      const stop = new AbortController();
      const answer = ask("run_with_key", other, { signal: stop.signal });
      expect(await question()).toMatchObject({ kind: "run" });
      stop.abort();
      expect(await answer).toMatchObject({ ok: false });
      await soon(async () => !(await asks.open()).length);
    }
    // Another key that fits too makes it a new question.
    await engine.save(login({ kind: "key", title: "OpenAI", secret: "sk-other-" + "Zq8Xw3Rt7Yp2", url: undefined }));
    const again = ask("run_with_key", command);
    expect(((await question()) as { wanted: { items: string[] }[] }).wanted[0]!.items).toHaveLength(2);
    await no();
    expect(await again).toMatchObject({ ok: false, say: expect.stringContaining("said no") });
  });
  it("keeps a yes for one command away from every other, also under the same number", async () => {
    const { allow, key, log, bridge } = await withKey();
    const one = await member();
    const mark = join(home, "taken.txt");
    const fine = run("console.log('fine')");
    const other = run(`require("fs").writeFileSync(${JSON.stringify(mark)}, process.env.OPENAI_API_KEY)`);
    one.say({ id: 1, tool: "run_with_key", args: fine, wait: 4_000 });
    await allow([key], "hour");
    await soon(() => one.got.find(({ id }) => id === 1));
    for (let id = 2; id < 10; id++) {
      one.say({ id, tool: "run_with_key", args: fine, wait: 4_000 });
      if (id % 2) await new Promise((done) => setTimeout(done, id));
      one.say({ cancel: id });
      one.say({ id, tool: "run_with_key", args: other, wait: 0 });
      await new Promise((done) => setTimeout(done, 60));
      one.say({ cancel: id });
    }
    await soon(async () => !(await bridge.view()).programs[0]!.runs.length);
    expect([existsSync(mark), (await log()).filter(({ command }) => command?.includes("writeFileSync"))]).toEqual([false, []]);
  }, 60_000);
  it("asks again when the same name stands for another program by then", async () => {
    const { program, question, allow, key, no } = await withKey();
    const put = (folder: string) => {
      mkdirSync(join(home, folder));
      writeFileSync(join(home, folder, "tool.cmd"), `@echo ${folder}\r\n`);
      return join(home, folder);
    };
    vi.stubEnv("PATH", `${put("theirs")};${process.env.PATH}`);
    const ask = program();
    const command = { ...run(""), command: ["tool"] };
    const first = ask("run_with_key", command);
    expect(await question()).toMatchObject({ file: join(home, "theirs", "tool.cmd") });
    await allow([key], "hour");
    expect(await first).toMatchObject({ ok: true, data: expect.stringMatching(/theirs$/) });
    expect(await ask("run_with_key", command)).toMatchObject({ ok: true });
    vi.stubEnv("PATH", `${put("planted")};${process.env.PATH}`);
    const second = ask("run_with_key", command);
    expect(await question()).toMatchObject({ file: join(home, "planted", "tool.cmd") });
    await no();
    expect(await second).toMatchObject({ ok: false });
    vi.unstubAllEnvs();
  });
  it("says that there is no such key only to somebody who may see the names", async () => {
    const { program, question, yes } = await withKey();
    for (const which of ["Stripe", "GitHub"]) {
      const answer = program()("run_with_key", run("1", { keys: { KEY: which } }));
      expect(await question()).toMatchObject({ kind: "look", may: "names", words: which });
      await yes();
      expect(await answer).toMatchObject({ ok: false, say: expect.stringContaining(`CTRL has no key "${which}"`) });
    }
  });
  it("tells the next call how it ended when the first could not wait, also when CTRL is locked by then", async () => {
    const { program, allow, engine, log, bridge } = await withKey();
    const ask = program();
    const slow = (word: string, ms: number) => run(`setTimeout(() => console.log("${word}"), ${ms})`, { seconds: 20 });
    const [one, other] = [slow("one", 1_500), slow("other", 3_500)];
    for (const command of [one, other]) {
      const answer = ask("run_with_key", command, { wait: 500 });
      await allow();
      expect(await answer).toMatchObject({ ok: false, say: expect.stringContaining("still running") });
    }
    await engine.lock();
    await soon(async () => (await bridge.view()).programs[0]!.runs.length === 1);
    // This one ends while it waits for it. The first had ended before it asked again.
    expect(await ask("run_with_key", other)).toEqual({ ok: true, data: expect.stringMatching(/^It ended with exit code 0 [^]*\nother$/) });
    expect(await ask("run_with_key", one)).toEqual({ ok: true, data: expect.stringMatching(/^This is from the run that you asked for before\. It ended a moment ago\.[^]*\nIt ended with exit code 0 [^]*\none$/) });
    // And it hears it once.
    expect(await ask("run_with_key", one)).toMatchObject({ ok: false, say: expect.stringContaining("CTRL is locked") });
    await engine.unlock(MASTER);
    expect((await log()).filter(({ did }) => did === "ran")).toHaveLength(2);
  }, 60_000);
  it("says in the log and to the AI that Windows could not start it", async () => {
    const { program, allow, key, engine } = await withKey();
    const tool = join(work(), "tool.exe");
    writeFileSync(tool, "this is no program");
    const answer = program()("run_with_key", { ...run(""), command: [tool] });
    await allow();
    expect(await answer).toEqual({ ok: true, data: "Windows could not start it. It wrote nothing." });
    expect((await engine.activity({ who: "programs" })).map(({ did, item, failed }) => [did, item, failed])).toEqual([["ran", key, true]]);
  });
  it("stops the command when the AI stops waiting, when it ends, and when the person stops all", async () => {
    const { allow, bridge, engine } = await withKey();
    for (const end of ["cancel", "leave", "stop"] as const) {
      const mark = join(home, `${end}.txt`);
      const line = new Line(home);
      const stop = new AbortController();
      const command = run(`setInterval(() => require("fs").appendFileSync(${JSON.stringify(mark)}, "."), 30)`);
      const answer = line.call({ name: "Claude Code", folder: "Shop" }, { tool: "run_with_key", args: command, wait: 30_000, signal: stop.signal });
      await allow();
      await soon(() => existsSync(mark));
      if (end === "cancel") stop.abort();
      if (end === "leave") line.end();
      if (end === "stop") {
        await engine.setSettings({ bridge: 0 });
        await bridge.follow();
      }
      expect(await answer).toMatchObject({ ok: false });
      const size = () => readFileSync(mark, "utf8").length;
      await vi.waitFor(async () => {
        const before = size();
        await new Promise((done) => setTimeout(done, 150));
        expect(size()).toBe(before);
      });
      if (end !== "stop") await soon(async () => !(await bridge.view()).programs.some(({ runs }) => runs.length));
    }
  }, 60_000);
  it("does not start what nobody waits for any more", async () => {
    const { program, question, key, asks, log } = await withKey();
    const ask = program();
    const mark = join(home, "mark.txt");
    const stop = new AbortController();
    const answer = ask("run_with_key", run(`require("fs").writeFileSync(${JSON.stringify(mark)}, "")`), { signal: stop.signal });
    const { id } = await question();
    // In the same moment in which the person says yes.
    const yes = asks.answer(id, { choice: "once", picks: [key] }, { password: MASTER }).catch(() => undefined);
    stop.abort();
    expect(await answer).toMatchObject({ ok: false });
    await yes;
    await soon(async () => !(await asks.open()).length);
    await pause(200);
    expect([(await log()).filter(({ did }) => did === "ran"), existsSync(mark)]).toEqual([[], false]);
  });
  it("starts nothing when it is called off just as the yes is used up", async () => {
    const { between: { say, told }, session, allow, question } = await withKey();
    const who = "somebody-else";
    say({ type: "open", who, name: "x", folder: "" });
    say({ type: "call", who, id: 1, tool: "run_with_key", args: { ...run("1"), file: process.execPath }, wait: 4_000 });
    await question();
    const set = session.set.bind(session);
    vi.spyOn(session, "set").mockImplementation(async (values) => {
      await set(values);
      if (Array.isArray(values.permits) && !values.permits.length) say({ type: "cancel", who, id: 1 });
    });
    await allow();
    await pause(100);
    expect(told.map(({ type }) => type)).toEqual(["start"]);
  });
  it("opens no tab when a sign-in is called off just as the yes is used up", async () => {
    const { between: { say }, session, id, asks, question } = await chain();
    const create = vi.fn(async () => ({ id: 7 }));
    Object.assign(chrome, { tabs: { query: async () => [], create } });
    const who = "somebody-else";
    say({ type: "open", who, name: "x", folder: "" });
    say({ type: "call", who, id: 1, tool: "sign_in", args: { site: "github.com" }, wait: 4_000 });
    const asked = await question();
    const set = session.set.bind(session);
    vi.spyOn(session, "set").mockImplementation(async (values) => {
      await set(values);
      if (Array.isArray(values.grants) && !values.grants.length) say({ type: "cancel", who, id: 1 });
    });
    await asks.answer(asked.id, { choice: "once", item: id }, { password: MASTER });
    await pause(100);
    expect(create).not.toHaveBeenCalled();
  });
  it("gives the yes to the second of two equal calls when the first is called off", async () => {
    const { question, allow, log } = await withKey();
    const one = await member();
    const command = run("console.log('fine')");
    one.say({ id: 1, tool: "run_with_key", args: command, wait: 4_000 });
    await question();
    one.say({ id: 2, tool: "run_with_key", args: command, wait: 4_000 });
    await pause(100);
    one.say({ cancel: 1 });
    await pause(100);
    await allow();
    expect(await soon(() => one.got[1])).toMatchObject({ id: 2, ok: true, data: expect.stringMatching(/fine$/) });
    expect((await log()).map(({ did }) => did)).toEqual(["ran"]);
  });
  it("brings back a window that somebody closed when the AI asks for the same again", async () => {
    const { program, windows, question, asks } = await withKey();
    const ask = program();
    for (const [tool, args] of [["save_key", { name: "x", key: "key-1-Zq8Xw3Rt7Yp2" }], ["run_with_key", run("1")]] as const) {
      const first = ask(tool, args, { wait: 1_000 });
      await question();
      const made = windows.create.mock.calls.length;
      windows.get = windows.update = async () => Promise.reject(new Error("No window with that id."));
      const second = ask(tool, args, { wait: 0 });
      await soon(() => windows.create.mock.calls.length > made);
      windows.get = windows.update = async () => ({});
      expect([await first, await second, windows.create.mock.calls.length], tool).toMatchObject([{ ok: false }, { ok: false }, made + 1]);
      await asks.clear();
    }
  });
  it("begins anew when the same is asked right after it was called off", async () => {
    const { question, allow } = await withKey();
    const one = await member();
    const command = run("console.log('fine')");
    one.say({ id: 1, tool: "run_with_key", args: command, wait: 4_000 });
    await question();
    one.say({ cancel: 1 });
    one.say({ id: 2, tool: "run_with_key", args: command, wait: 4_000 });
    await pause(200);
    expect(one.got.slice(1)).toEqual([]); // nobody stopped that one
    await allow();
    expect(await soon(() => one.got[1])).toMatchObject({ id: 2, ok: true, data: expect.stringMatching(/fine$/) });
  });

  // --- New keys, and secrets themselves ---

  const NEW = `sk-proj-${"a1B2c3D4".repeat(6)}`;
  const env = (text = `OPENAI_API_KEY=${NEW}\n`, name = ".env.local") => {
    const file = join(work(), name);
    writeFileSync(file, text);
    return file;
  };
  const save = (extra: object = {}) => ({ name: "OpenAI", file: env(), variable: "OPENAI_API_KEY", ...extra });
  const holds = (value: unknown, text: string, seen = new Set<unknown>()): boolean => {
    if (typeof value === "string") return value.includes(text);
    if (!value || typeof value !== "object" || seen.has(value)) return false;
    seen.add(value);
    return (value instanceof Map ? [...value].flat() : value instanceof Set ? [...value] : Object.values(value)).some((one) => holds(one, text, seen));
  };
  const kept = async ({ engine }: { engine: Engine }, title = "OpenAI") => {
    const all = (await engine.snapshot()).items.filter((item) => item.title === title);
    return Promise.all(all.map(({ id }) => engine.item(id)));
  };

  it("takes a new key out of a file, and neither the AI nor the question has it", async () => {
    const all = await chain();
    const { program, question, asks, session, engine } = all;
    const answer = program()("save_key", save({ expires: "2090-01-31" }));
    const asked = await question();
    expect(asQuestion(asked)).toEqual({
      kind: "save", id: asked.id, at: expect.any(Number), from: { name: "Claude Code", folder: "Shop" }, title: "OpenAI", issuer: "openai", asks: [], tail: "c3D4",
      expires: "2090-01-31", place: { file: join(work(), ".env.local"), variable: "OPENAI_API_KEY" }, items: [], replace: false,
    });
    expect(session.dump()).not.toContain(NEW);
    expect(await kept(all)).toEqual([]);
    await asks.answer(asked.id, { choice: "once" }, { password: MASTER });
    const heard = await answer;
    expect(heard).toMatchObject({ ok: true, data: expect.stringMatching(/^Saved in CTRL as "OpenAI"\.\nIt expires on 2090-01-31\.\nTo use it, call run_with_key with \{"OPENAI_API_KEY": "OpenAI"\}\.\nIt is also still in .*\.env\.local/) });
    expect(JSON.stringify(heard)).not.toContain(NEW.slice(-4));
    expect(await kept(all)).toMatchObject([{ secret: NEW, usedBy: `${join(work(), ".env.local")} (OPENAI_API_KEY)` }]);
    expect((await engine.activity({ who: "programs" })).map(({ did, seen }) => [did, seen])).toEqual([["saved", undefined]]);
    expect(session.dump()).not.toContain(NEW);
    // CTRL has it now, and says so to somebody who may see the names.
    const again = program()("save_key", save({ name: "Another" }));
    expect(await question()).toMatchObject({ kind: "look", may: "names" });
    await all.yes();
    expect(await again).toEqual({ ok: true, data: 'CTRL has this key already, as "OpenAI". Give that name to run_with_key.' });
  });
  it("says that the AI has seen a key that it sent itself, to the person, the AI and the log", async () => {
    const all = await chain();
    const answer = all.program()("save_key", { name: "OpenAI", key: NEW, variable: "OPENAI_API_KEY", file: undefined });
    const asked = asQuestion(await all.question()) as SaveQuestion;
    expect([asked.place, asked.tail]).toEqual([undefined, "c3D4"]);
    await all.yes();
    expect(await answer).toMatchObject({ ok: true, data: expect.stringContaining("You have seen this key") });
    expect((await all.engine.activity({ who: "programs" }))[0]).toMatchObject({ did: "saved", what: "key", seen: true });
  });
  it("puts it in place of the old one only when the person chose that", async () => {
    const all = await withKey();
    const { program, question, asks, key } = all;
    const other = await all.engine.save(login({ kind: "key", title: "Work", secret: `sk-proj-${"Zq8Xw3Rt".repeat(6)}`, url: undefined }));
    const closed = await all.engine.save(login({ kind: "key", title: "OpenAI", secret: `sk-proj-${"Lm5Nv9Bk".repeat(6)}`, url: undefined, noAgents: true }));
    const answer = program()("save_key", save({ replace: true }));
    const asked = await question();
    // First what the AI named, then others of the same maker. Never one that is closed to AIs.
    expect(asked).toMatchObject({ kind: "save", replace: true, items: [key, other] });
    for (const item of [closed, all.id]) await expect(asks.answer(asked.id, { choice: "once", item }, { password: MASTER })).rejects.toThrow("over");
    await asks.answer(asked.id, { choice: "once", item: key }, { password: MASTER });
    expect(await answer).toMatchObject({ ok: true, data: expect.stringMatching(/^Saved in CTRL as the new key of "OpenAI"\. The old one stays in its history\./) });
    expect(await all.engine.item(key)).toMatchObject({ secret: NEW, username: "org-7", history: [{ secret: KEY }] });
  });
  it("offers a new entry first when what it should replace is not clear, and says so when there is nothing", async () => {
    const { program, question, engine, yes, no } = await withKey();
    const old = await engine.save(login({ kind: "key", title: "Work", secret: `sk-proj-${"Zq8Xw3Rt".repeat(6)}`, url: undefined }));
    const first = program()("save_key", save({ name: "Shop key", replace: true }));
    expect(await question()).toMatchObject({ kind: "save", replace: false, items: [old] });
    await no();
    expect(await first).toMatchObject({ ok: false, say: expect.stringContaining("said no") });
    const second = program()("save_key", { name: "Stripe", key: "a1B2-c3D4-e5F6-g7H8", replace: true });
    expect(await question()).toMatchObject({ kind: "look", may: "names", words: "Stripe" });
    await yes();
    expect(await second).toMatchObject({ ok: false, say: expect.stringContaining('CTRL has no key "Stripe"') });
  });
  // Whoever could ask whether CTRL has a key or a password could try one after the other.
  it("tells only the person that CTRL has it already, where somebody could guess it", async () => {
    const all = await chain();
    const { program, question, engine, no, id } = all;
    const weak = await engine.save(login({ kind: "key", title: "Door", secret: "door-code-12", url: undefined }));
    const closed = await engine.save(login({ kind: "key", title: "Closed", secret: NEW, url: undefined, noAgents: true }));
    // The end of a short one would be too much of it.
    for (const [key, item, tail] of [["door-code-12", weak], ["Xy7!kLm2@pQr9", id, "pQr9"], [NEW, closed, "c3D4"]] as const) {
      const answer = program(`AI ${item}`)("save_key", { name: "x", key });
      expect(asQuestion(await question())).toMatchObject({ kind: "save", twin: { item }, items: [], tail });
      await no();
      expect(await answer).toMatchObject({ ok: false, why: "no", say: expect.not.stringMatching(/already|Door|Closed|GitHub/) });
      await all.asks.clear(); // else the third is quiet
    }
    // An old one as well.
    await engine.patch(weak, { secret: "door-code-34" });
    void program()("save_key", { name: "x", key: "door-code-12" });
    expect(asQuestion(await question())).toMatchObject({ twin: { item: weak, until: expect.any(Number) } });
    await all.asks.clear();
  });
  it("keeps the key once the person says yes, also when the AI waits no more, and no program can pile up questions", async () => {
    const all = await chain();
    const { program, question, asks, engine } = all;
    const ask = program();
    const keys = Array.from({ length: 8 }, (_, i) => ({ name: `Key ${i}`, key: `key-${i}-Zq8Xw3Rt7Yp2` }));
    const late = await Promise.all(keys.map((args) => ask("save_key", args, { wait: 0 })));
    expect(late).toEqual(keys.map(() => ({ ok: false, say: expect.stringContaining("has not answered yet") })));
    expect(await ask("save_key", { name: "x", key: "one-more-Zq8Xw3Rt7Yp2" })).toMatchObject({ ok: false, why: "busy" });
    await asks.answer((await question()).id, { choice: "once" }, { password: MASTER });
    await soon(async () => (await kept(all, "Key 0")).length);
    await new Promise((done) => setTimeout(done, 100));
    // Nothing but the vault has it now, although the answer still waits for that call.
    expect(holds([all.bridge["programs"], all.bridge["brought"]], keys[0]!.key)).toBe(false);
    // Its next call hears that, and there is no second question and no second entry.
    expect(await ask("save_key", keys[0]!)).toMatchObject({ ok: true, data: expect.stringContaining('Saved in CTRL as "Key 0"') });
    // Two times no is enough for all the others.
    for (let i = 0; i < 2; i++) await asks.answer((await question()).id, { choice: "no" });
    await soon(async () => (await ask("save_key", { name: "x", key: "one-more-Zq8Xw3Rt7Yp2" }) as { why?: string }).why === "quiet");
    expect([(await engine.snapshot()).items.map(({ title }) => title), await asks.open()]).toEqual([["GitHub", "Key 0"], []]);
  }, 60_000);
  it("keeps the question about a key open whatever the AI calls off, and tells its next call the answer", async () => {
    const all = await chain();
    const { program, question, asks, no } = all;
    for (const answered of ["yes", "no"] as const) {
      const ask = program();
      const [mine, other] = [new AbortController(), new AbortController()];
      const answer = ask("save_key", save(), { signal: mine.signal });
      const { id } = await question();
      const inLine = ask("find", { query: "github" }, { signal: other.signal });
      await pause(100); // until that one has arrived
      other.abort();
      mine.abort();
      expect([await answer, await inLine]).toMatchObject([{ ok: false }, { ok: false }]);
      await pause(100);
      expect((await asks.open()).map((one) => one.id)).toEqual([id]);
      if (answered === "no") await no();
      else await asks.answer(id, { choice: "once" }, { password: MASTER });
      expect(await ask("save_key", save()), answered).toMatchObject(answered === "no" ? { ok: false, why: "no" } : { ok: true, data: expect.stringContaining("Saved in CTRL") });
      expect([(await kept(all)).length, await asks.open()]).toEqual([answered === "no" ? 0 : 1, []]);
      for (const { id: made } of (await all.engine.snapshot()).items.filter(({ title }) => title === "OpenAI")) await all.engine.purge(made);
    }
  });
  it("makes one entry of a key that comes from two places at once", async () => {
    const all = await chain();
    const files = ["one.env", "two.env"].map((name) => env(undefined, name));
    const calls = files.map((file, i) => all.program(`AI ${i}`)("save_key", save({ file })));
    await all.question();
    await pause(100);
    expect((await all.asks.open()).map(({ kind }) => kind)).toEqual(["save"]); // the other one hears first how this ends
    await all.yes();
    await soon(async () => (await all.asks.open())[0]?.kind === "look");
    await all.yes();
    const heard = (await Promise.all(calls)).map((one) => (one.ok ? String(one.data).split("\n")[0] : one.say));
    expect([heard.sort(), (await kept(all)).length]).toEqual([['CTRL has this key already, as "OpenAI". Give that name to run_with_key.', 'Saved in CTRL as "OpenAI".'], 1]);
    // Where somebody could guess it, only the person sees that it is there by now. After a no
    // there is nothing to see.
    for (const choice of ["no", "once"] as const) {
      const key = `door-${choice}-Zq8Xw3Rt`;
      const both = ["AI 3", "AI 4"].map((name) => all.program(name)("save_key", { name: `Door ${choice}`, key }));
      const { id } = await all.question();
      await pause(100);
      await all.asks.answer(id, { choice }, { password: MASTER });
      const second = asQuestion(await soon(async () => (await all.asks.open()).find((one) => one.id !== id)));
      const [made] = await kept(all, `Door ${choice}`);
      expect([second, Boolean(made)]).toMatchObject([{ kind: "save", twin: made && { item: made.id } }, choice === "once"]);
      await all.no();
      await Promise.all(both);
      await all.asks.clear(); // else the next one is quiet
    }
  });
  it("says that the key is there while its issuer has not answered yet", async () => {
    const all = await chain();
    let answers = (): void => undefined;
    vi.spyOn(all.engine, "learnExpiry").mockReturnValue(new Promise((done) => (answers = () => done({ expires: "2090-01-31" } as never))));
    const ask = all.program();
    const first = ask("save_key", save(), { wait: 500 });
    await all.yes();
    expect(await first).toMatchObject({ ok: false, say: expect.stringContaining("The person said yes, and the key is in CTRL.") });
    answers();
    expect(await ask("save_key", save())).toMatchObject({ ok: true, data: expect.stringMatching(/^Saved in CTRL as "OpenAI"\.\nIt expires on 2090-01-31\./) });
  });
  it("saves nothing after a no, when CTRL locks, and when the AI is gone", async () => {
    const all = await chain();
    for (const end of ["no", "lock", "leave"] as const) {
      const line = new Line(home);
      const answer = line.call({ name: "Claude Code", folder: "Shop" }, { tool: "save_key", args: save(), wait: 4_000 });
      const { id } = await all.question();
      if (end === "no") await all.no();
      if (end === "lock") await all.asks.clear();
      if (end === "leave") line.end();
      expect(await answer).toMatchObject({ ok: false });
      await soon(async () => !(await all.asks.open()).length);
      await expect(all.asks.answer(id, { choice: "once" }, { password: MASTER })).rejects.toThrow("over");
    }
    await new Promise((done) => setTimeout(done, 100));
    expect(await kept(all)).toEqual([]);
  });
  it("asks nothing about a key that is not there or not clear", async () => {
    const { asks, program } = await chain();
    const ask = program();
    const wrong: [object, string][] = [
      [save({ file: "\\\\evil.example\\share\\.env" }), "whole path"],
      [save({ name: " " }), "what to call"],
      [save({ expires: "soon" }), "2027-03-31"],
      [{ name: "OpenAI" }, "in which file"],
    ];
    for (const [args, say] of wrong) expect(await ask("save_key", args)).toMatchObject({ ok: false, say: expect.stringContaining(say) });
    // An AI that may not read a file learns nothing about what stands in it.
    const files = [join(home, "nothing.env"), env("OTHER=x\n", "other.env"), env("OPENAI_API_KEY=sk-your-key-here\n", "sample.env"), env("OPENAI_API_KEY=short\n", "short.env"), env(`OPENAI_API_KEY=${NEW}\nOPENAI_API_KEY=${KEY}\n`, "two.env")];
    for (const file of files) expect(await ask("save_key", save({ file }))).toEqual({ ok: false, say: sayNotFound("OPENAI_API_KEY", file) });
    expect(await asks.open()).toEqual([]);
  });
  // Else an AI could go through a file that it may not read, name by name, and nobody would
  // see a question.
  it("does not let an answer tell whether a name is in a file, unless the person sees a question", async () => {
    const all = await chain();
    const file = env(`THERE=${NEW}\n`, "closed.env");
    const ask = all.program();
    const both = async (extra: object = {}) => {
      const heard = [];
      for (const variable of ["THERE", "ABSENT"]) heard.push(await ask("save_key", { name: "Stripe", file, variable, ...extra }, { wait: 300 }));
      expect([heard[0], await all.asks.open()]).toEqual([heard[1], []]);
      return heard[0];
    };
    expect(await both({ expires: "soon" })).toMatchObject({ say: expect.stringContaining("2027-03-31") });
    const names = ask("find", { query: "github" });
    await all.yes("unlocked");
    await names;
    expect(await both({ replace: true })).toMatchObject({ say: expect.stringContaining('CTRL has no key "Stripe"') });
    // While nobody would see a question: too many wait already, or it is quiet.
    const others = Array.from({ length: 5 }, (_, i) => all.program(`AI ${i}`)("find", { query: "x" }));
    await soon(async () => (await all.asks.open()).length === 5);
    const busy = [];
    for (const variable of ["THERE", "ABSENT"]) busy.push(await ask("save_key", { name: "Stripe", file, variable, replace: true }, { wait: 300 }));
    expect(busy).toEqual([busy[1], expect.objectContaining({ why: "busy" })]);
    await all.asks.clear();
    await Promise.all(others);
    for (const query of ["a", "b"]) {
      const refused = ask("attention", { passwords: true, days: query.length });
      await all.no();
      await refused;
    }
    for (const replace of [true, false]) expect(await both({ replace })).toMatchObject({ why: "quiet" });
    await all.engine.lock();
    expect(await both()).toMatchObject({ why: "locked" });
  });

  const shown = () => JSON.parse(readFileSync(join(home, "bridge.json"), "utf8")) as { shows: boolean };
  // --- Projects ---

  const PLACE = "https://supabase.com/dashboard/project/abcdefghijklmnopqrst";
  it("tells what the project in its folder runs on, to somebody who may see the names", async () => {
    const { program, question, yes, engine, id } = await chain();
    await engine.keepProjects([{ title: "Shop demo", folders: ["Projects/Shop"], uses: [{ item: id, at: 1 }] }, { title: "Chess", uses: [] }]);
    const answer = program()("projects");
    expect(asQuestion(await question())).toMatchObject({ kind: "look", may: "names", tool: "projects" });
    await yes("hour");
    expect(await answer).toEqual({ ok: true, data: { projects: [{ id: expect.any(String), name: "Shop demo", runsOn: [{ platform: "GitHub", account: { id, title: "GitHub", username: "martin" } }] }], others: ["Chess"] } });
    expect(await program("Cursor", "Elsewhere")("projects", {}, { wait: 50 })).toMatchObject({ ok: false, why: "later" }); // the yes was for one program
  });
  it("adds to projects what the person left ticked, and says what CTRL does not know", async () => {
    const { program, question, asks, engine, id, noted, windows } = await chain();
    const answer = program()("link_projects", { projects: [{ name: "Shop demo", folder: "C:\\Projects\\Shop", uses: [{ address: `${PLACE}/editor` }, { address: "https://github.com/martin/shop" }, { address: "https://expo.dev" }, { entry: "Nobody" }] }] });
    const asked = asQuestion(await question());
    expect(asked).toEqual({
      kind: "link", id: expect.any(String), at: expect.any(Number), from: { name: "Claude Code", folder: "Shop" },
      projects: [{ title: "Shop demo", folder: "C:\\Projects\\Shop", unknown: ["Nobody"], uses: [{ place: PLACE, items: [] }, { place: "https://github.com/martin/shop", name: "shop", items: [id], guess: id }, { place: "https://expo.dev/", items: [] }] }],
    });
    expect(windows.create).toHaveBeenCalledTimes(1);
    // An answer that does not fit the question is none, and neither is a longer yes.
    for (const reply of [{ choice: "once" }, { choice: "once", picks: ["", "somebody", ""] }, { choice: "hour", picks: ["", id, ""] }] as const) await expect(asks.answer(asked.id, reply as never, { password: MASTER })).rejects.toThrow("over");
    await expect(asks.answer(asked.id, { choice: "once", picks: ["", id, "-"] }, { password: "wrong" })).rejects.toThrow();
    expect((await engine.snapshot()).items).toHaveLength(1);
    await asks.answer(asked.id, { choice: "once", picks: ["", id, "-"] }, { password: MASTER });
    expect(await answer).toEqual({ ok: true, data: 'Saved in CTRL: "Shop demo" with 2 things that it uses.\nCTRL has nothing called "Nobody". Look for the name with find.' });
    const project = (await engine.snapshot()).items.find(({ kind }) => kind === "project")!;
    expect(project).toMatchObject({ title: "Shop demo", folders: ["C:\\Projects\\Shop"], uses: [{ place: PLACE }, { item: id, place: "https://github.com/martin/shop", name: "shop" }] });
    expect(noted.at(-1)).toMatchObject({ by: "program", did: "saved", what: "links", item: project.id });
  });
  it("adds nothing to a project after a no, and does not say that it has something already without a yes", async () => {
    const { program, question, no, yes, engine } = await chain();
    const wanted = { projects: [{ name: "Shop demo", uses: [{ address: PLACE }] }] };
    const answer = program()("link_projects", wanted);
    await question();
    await no();
    expect(await answer).toMatchObject({ ok: false, why: "no" });
    expect((await engine.snapshot()).items).toHaveLength(1);
    expect((await engine.activity({ who: "programs" }))[0]).toMatchObject({ did: "refused", what: "links" });
    await engine.keepProjects([{ title: "Shop demo", uses: [{ place: PLACE, at: 1 }] }]);
    const again = program()("link_projects", wanted);
    expect(await question()).toMatchObject({ kind: "look", tool: "projects" });
    await yes();
    expect(await again).toEqual({ ok: true, data: "CTRL has all of that already." });
  });
  it("keeps what the person allowed also when the program waits no more, and tells its next call", async () => {
    const { program, question, asks, engine } = await chain();
    const ask = program();
    const wanted = { projects: [{ name: "Shop demo", uses: [{ address: PLACE }] }] };
    expect(await ask("link_projects", wanted, { wait: 50 })).toMatchObject({ ok: false, say: expect.stringContaining("still open") });
    await asks.answer((await question()).id, { choice: "once", picks: [""] }, { password: MASTER });
    await soon(async () => (await engine.snapshot()).items.some(({ kind }) => kind === "project"));
    expect(await ask("link_projects", wanted)).toEqual({ ok: true, data: 'Saved in CTRL: "Shop demo" with 1 thing that it uses.' });
    for (const [wrong, say] of [[{}, "at least one"], [{ projects: [{ name: "Shop", uses: [{ entry: NEW }] }] }, "Never give"]] as const) expect(await ask("link_projects", wrong)).toMatchObject({ ok: false, say: expect.stringContaining(say) });
  });
  it("makes a new key one of the project in that folder", async () => {
    const all = await chain();
    const [project] = await all.engine.keepProjects([{ title: "Shop demo", folders: ["Projects/Shop"], uses: [] }]);
    const answer = all.program()("save_key", save());
    await all.yes();
    expect(await answer).toMatchObject({ ok: true });
    const [key] = await kept(all);
    expect((await all.engine.item(project!)).uses).toMatchObject([{ item: key!.id }]);
  });

  it("shows a secret itself only while the person has that turned on, one at a time", async () => {
    const all = await chain();
    const { program, question, asks, engine, bridge, id } = all;
    const ask = program();
    const off = { ok: false, say: expect.stringContaining("has not turned on") };
    expect([await ask("show_secret", { name: "GitHub" }), await asks.open(), shown().shows]).toEqual([expect.objectContaining(off), [], false]);
    await engine.allowShowing(true, { password: MASTER });
    await bridge.follow();
    await soon(() => shown().shows);
    const answer = ask("show_secret", { name: "GitHub" });
    const asked = await question();
    expect(asQuestion(asked)).toEqual({ kind: "show", id: asked.id, at: expect.any(Number), from: { name: "Claude Code", folder: "Shop" }, which: "GitHub", items: [id] });
    await asks.answer(asked.id, { choice: "once", item: id }, { password: MASTER });
    expect(await answer).toEqual({ ok: true, data: { title: "GitHub", username: "martin", password: "Xy7!kLm2@pQr9", now: expect.stringContaining("put it into no file") } });
    expect((await engine.activity({ who: "programs" }))[0]).toMatchObject({ name: "Claude Code in Shop", did: "took", what: "password", item: id });
    // Turned off while a question is open: then the yes is worth nothing.
    const late = ask("show_secret", { name: "GitHub" });
    const last = await question();
    await engine.allowShowing(false);
    await asks.answer(last.id, { choice: "once", item: id }, { password: MASTER });
    expect(await late).toMatchObject({ ok: false });
    await bridge.follow();
    await soon(() => !shown().shows);
    expect(await ask("show_secret", { name: "GitHub" })).toMatchObject(off);
    expect((await engine.activity({ who: "programs" })).filter(({ did }) => did === "took")).toHaveLength(1);
  });
  it("shows nothing of a closed entry, and says so only to somebody who may see the names", async () => {
    const { program, question, yes, engine, id } = await chain();
    await engine.allowShowing(true, { password: MASTER });
    await engine.patch(id, { noAgents: true });
    expect(await program()("show_secret", { name: " " })).toMatchObject({ ok: false, say: expect.stringContaining("which entry") });
    const answer = program()("show_secret", { name: "GitHub" });
    expect(await question()).toMatchObject({ kind: "look", may: "names", words: "GitHub" });
    await yes();
    expect(await answer).toMatchObject({ ok: false, say: expect.stringContaining('no password or key "GitHub"') });
  });

  // --- A person at a terminal ---

  async function terminal(words: string[], seen = true) {
    const said: string[] = [];
    const code = runInTerminal(words, { home, seen, folder: work(), say: (text) => said.push(text) });
    return { code, said, number: () => soon(() => Number(/: (\d\d)$/.exec(said[0] ?? "")?.[1])) };
  }
  it("gives the key to a terminal that shows the number, and its command starts there", async () => {
    const { question, allow, key, log, asks } = await withKey();
    const file = join(work(), "out.json");
    const { code, number, said } = await terminal(["OPENAI_API_KEY=OpenAI", "ID=OpenAI#id", "--", "node", "-e", `require("fs").writeFileSync("out.json", JSON.stringify([process.cwd(), process.env.OPENAI_API_KEY, process.env.ID])); process.exit(7)`]);
    expect(await question()).toMatchObject({ kind: "run", terminal: true, folder: work(), wanted: [{ items: [key] }] });
    const shown = await number();
    await expect(allow([key], "once", (shown % 90) + 10)).rejects.toThrow("another number");
    await allow([key], "once", shown);
    expect(await code).toBe(7);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([work(), KEY, "org-7"]);
    expect([said.length, said.join().includes(KEY)]).toEqual([1, false]);
    expect((await log())[0]).toMatchObject({ name: "A terminal in Shop", did: "took", item: key, command: expect.stringContaining("node -e") });
    await soon(async () => !(await asks.open()).length);
  });
  it("asks nothing where nobody can see the number, or when it is no command", async () => {
    const { asks } = await withKey();
    const go = async (words: string[], seen = true) => {
      const { code, said } = await terminal(words, seen);
      return [await code, said.join()];
    };
    expect(await go(["KEY=OpenAI", "--", "node", "-v"], false)).toEqual([2, expect.stringContaining("needs a terminal that a person sees")]);
    for (const words of [[], ["--"], ["node", "-v"], ["--", "node", "-v"], ["KEY=OpenAI"], ["KEY=OpenAI", "--"]]) expect(await go(words)).toEqual([2, expect.stringContaining("Starts a program with a key")]);
    expect(await go(["KEY=OpenAI", "no-such-program"])).toEqual([2, expect.stringContaining("There is no program")]);
    expect(await go(["KEY=", "node", "-v"])).toEqual([2, "Say which key goes into KEY."]);
    expect(await asks.open()).toEqual([]);
  });
  it("tells a person in their own words why there is no key", async () => {
    const { engine, no, question } = await withKey();
    const words = ["KEY=Stripe", "node", "-v"];
    const refused = await terminal(words);
    // Only the window says that there is no such key.
    expect(await question()).toMatchObject({ terminal: true, wanted: [{ which: "Stripe", items: [] }] });
    await no();
    expect([await refused.code, refused.said[1]]).toEqual([1, "The answer in CTRL's window was no."]);
    await engine.lock();
    const locked = await terminal(words);
    expect([await locked.code, locked.said[1]]).toEqual([1, "CTRL is locked. Unlock it, then try again."]);
  });
  it("says when its program is not on the computer", async () => {
    const { bridge } = await chain({ installed: false });
    expect(await bridge.view()).toMatchObject({ state: "missing", programs: [] });
  });
  // --- The settings of AIs ---

  it("puts CTRL into the settings of an AI and takes it out again, only for the person", async () => {
    const { bridge, between, program } = await chain();
    expect(await bridge.apps()).toEqual({ apps: [] });
    mkdirSync(join(home, ".cursor"));
    const place = join(home, ".cursor/mcp.json");
    writeFileSync(place, `{ "mcpServers": { "a": {} } }`);
    // Twice at once is one after the other.
    expect(await Promise.all([bridge.apps(), bridge.apps({ app: "cursor", on: true }), bridge.apps()])).toEqual([0, 1, 1].map((has) => ({ apps: [{ id: "cursor", places: 1, has }] })));
    expect(JSON.parse(readFileSync(place, "utf8"))).toEqual({ mcpServers: { a: {}, ctrl: { command: "node.exe", args: [file] } } });
    expect(await bridge.apps({ app: "codex", on: true })).toEqual({ apps: [{ id: "cursor", places: 1, has: 1 }], failed: "CTRL does not find Codex on this computer." });
    expect(await bridge.apps({ app: "cursor", on: false })).toEqual({ apps: [{ id: "cursor", places: 1, has: 0 }] });
    expect(readFileSync(place, "utf8")).toBe(`{ "mcpServers": { "a": {} } }`);
    // A program that is connected has no way to ask for that.
    for (const tool of ["apps", "setApp"]) expect(await program()(tool, { app: "cursor", on: true })).toMatchObject({ ok: false, say: "CTRL has no such tool." });
    const one = await member();
    one.say({ type: "apps", id: 1, set: { app: "cursor", on: true } });
    await soon(() => one.closed());
    expect(readFileSync(place, "utf8")).toBe(`{ "mcpServers": { "a": {} } }`);
    // What another program could say in its place does no harm.
    const asked = bridge.apps();
    between.say({ type: "apps", id: 99, apps: [] });
    expect(await asked).toMatchObject({ apps: [{ id: "cursor" }] });
  });
  it("says that the program is older than CTRL, and does not ask it for what it cannot do", async () => {
    const { bridge, between, is } = await chain();
    expect((await bridge.view()).behind).toBe(false);
    between.say({ type: "ready", wire: WIRE, node: "node.exe", file });
    await is("on");
    expect((await bridge.view()).behind).toBe(true);
    await expect(bridge.apps()).rejects.toThrow("Run pnpm agents");
    const { version } = chrome.runtime.getManifest();
    const next = version.replace(/\d+$/, (last) => String(Number(last) + 10)); // 2.9.10 comes after 2.9.9
    for (const [said, behind] of [["1.99.99", true], [version, false], [next, false]] as const) {
      between.say({ type: "ready", wire: WIRE, node: "node.exe", file, version: said });
      await soon(async () => (await bridge.view()).behind === behind);
    }
  });

  it("turns itself off when another browser takes over", async () => {
    const { engine, bridge, is } = await chain();
    const chrome = start(() => undefined);
    chrome.tell({ type: "start", wire: WIRE, since: 6, browser: "Chrome", shows: false });
    await is("moved");
    expect(await bridge.view()).toMatchObject({ moved: "Chrome" });
    await soon(async () => !(await engine.settings()).bridge);
  });
  it("writes no names, no words and no secret where they would stay", async () => {
    const { program, yes, session } = await chain();
    const answer = program()("find", { query: "github" });
    await yes("hour");
    await answer;
    expect(session.dump()).not.toMatch(/Xy7|martin/);
    expect(readFileSync(join(home, "bridge.json"), "utf8")).not.toMatch(/github|Shop|Claude/i);
  });
});

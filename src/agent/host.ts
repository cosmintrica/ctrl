// What the browser starts for CTRL, and stops with it. It lets in programs of this
// Windows user and passes on what they ask. It decides nothing and keeps nothing. Once
// CTRL gives the key, it also starts the command that one of them asked for, and it takes
// a new key out of a file, so that the AI does not have to read it. And it puts CTRL into the
// settings of the AIs on this computer, for which only CTRL can ask.
import { randomUUID } from "node:crypto";
import { existsSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import type { Readable, Writable } from "node:stream";
import { readCommand, type Command } from "../core/commands";
import { GUESTS, WIRE, type FromProgram, type ToProgram } from "../core/wire";
import { appsHere, setApp, type Person } from "./apps";
import { fromFile } from "./file";
import { file, listen, prove, random, readPlace, same, say, type Place } from "./pipe";
import { prepare, runQuietly, type Job } from "./run";

const CALLS = 8; // of one program, without an answer
const STRANGERS = 20; // connections that have not shown yet that they know the key
const line = (text: unknown) => (typeof text === "string" ? text.slice(0, 200) : "");
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

// A command that waits for its keys, or that runs.
interface Waiting {
  asked: Command;
  job: Job;
  stop?: () => void;
}
// A program can give two of its calls the same number. What was allowed for one of them must
// never start the other, so here and in CTRL every call has a number that nothing had before.
interface Guest {
  socket: Socket;
  calls: Map<number, number>; // without an answer: the number here, and the one the program gave it
  commands: Map<number, Waiting>;
}

interface Options {
  home: string;
  input: Readable;
  output: Writable;
  setup: { node: string; file: string };
  version?: string;
  person?: Person; // whose AIs those are. Without one there are none
  every?: number; // how often to see whether another browser took over
  done: () => void;
}
export function runHost({ home, input, output, setup, version, person, every = 3_000, done }: Options) {
  const mine: Place = { wire: WIRE, pipe: `\\\\.\\pipe\\ctrl-${random(16)}`, key: random(32), since: 0, browser: "" };
  const guests = new Map<string, Guest>();
  const sockets = new Set<Socket>();
  const strangers = new Set<Socket>();
  let count = 0; // calls so far
  let timer: NodeJS.Timeout | undefined;
  let over = false;

  // --- The browser: the length of each message, then the message ---------------------

  let held = Buffer.alloc(0);
  input.on("data", (data: Buffer) => {
    held = Buffer.concat([held, data]);
    while (held.length >= 4 && held.length >= 4 + held.readUInt32LE()) {
      const end = 4 + held.readUInt32LE();
      const message = JSON.parse(held.toString("utf8", 4, end)) as ToProgram;
      held = held.subarray(end);
      hear(message);
    }
  });
  input.on("close", stop);
  input.on("end", stop);
  input.on("error", stop);
  output.on("error", stop);
  function tell(message: FromProgram) {
    const body = Buffer.from(JSON.stringify(message));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(body.length);
    output.write(Buffer.concat([size, body]));
  }

  function hear(message: ToProgram) {
    if (message.type === "start" && !mine.since) {
      Object.assign(mine, { since: message.since, browser: message.browser, shows: message.shows });
      server.listen(mine.pipe, () => void claim(true).then((ok) => ok && tell({ type: "ready", wire: WIRE, version, ...setup })));
      timer = setInterval(() => void claim(), every);
    } else if (message.type === "answer") {
      const { type: _type, who, id, ...answer } = message;
      const guest = guests.get(who);
      const theirs = guest?.calls.get(id);
      if (!guest || theirs === undefined) return;
      guest.calls.delete(id);
      drop(guest, id);
      say(guest.socket, { id: theirs, ...answer });
    } else if (message.type === "shows") {
      mine.shows = message.on;
      if (readPlace(home)?.pipe === mine.pipe) void write();
    } else if (message.type === "apps") apps(message);
    else if (message.type === "run") run(message);
    else if (message.type === "stop") guests.get(message.who)?.commands.get(message.id)?.stop?.();
  }

  // One after the other, or two changes of the same file could undo each other.
  let turn: Promise<unknown> = Promise.resolve();
  function apps({ id, set }: Extract<ToProgram, { type: "apps" }>) {
    const program = { command: setup.node, args: [setup.file] };
    const work = async () => {
      const failed = set && person && (await setApp(String(set.app), set.on === true, person, program));
      if (!over) tell({ type: "apps", id, apps: person ? appsHere(person, program) : [], failed });
    };
    turn = turn.then(work).catch((error: Error) => over || tell({ type: "apps", id, apps: [], failed: error.message }));
  }

  // --- Commands ----------------------------------------------------------------------

  // What was asked for is kept here. So whoever speaks for the extension can add keys to a
  // command that a program on this computer wants, but cannot make one up.
  function run({ who, id, keys, secrets }: Extract<ToProgram, { type: "run" }>) {
    const guest = guests.get(who);
    const command = guest?.commands.get(id);
    if (!guest || !command || command.stop) return tell({ type: "ran", who, id, how: "failed", code: null, seconds: 0, output: "" });
    const { asked, job } = command;
    const wanted = Object.fromEntries(Object.entries(keys).filter(([name]) => Object.hasOwn(asked.keys, name)));
    command.stop = runQuietly(job, { keys: wanted, secrets, seconds: asked.seconds }, (ended) => {
      guest.commands.delete(id);
      if (!over) tell({ type: "ran", who, id, ...ended });
    });
  }
  // Nobody waits for it any more. One that runs goes on until somebody stops it.
  function drop({ commands }: Guest, id: number) {
    if (!commands.get(id)?.stop) commands.delete(id);
  }
  const stopAll = ({ commands }: Guest) => commands.forEach(({ stop }) => stop?.());

  // One browser has it at a time: the one where the person turned it on last. Whoever
  // finds another one in the file with a better claim leaves. The same time means the same
  // browser, and there the last start counts, also while the one before it is still ending.
  async function claim(first = false): Promise<boolean> {
    if (!existsSync(setup.file)) stop(); // CTRL was removed from this computer
    const other = readPlace(home);
    if (over || other?.pipe === mine.pipe) return !over;
    if (other && other.since >= mine.since + Number(first) && (await isAlive(other.pipe))) {
      if (!over) tell({ type: "moved", to: other.browser });
      stop();
      return false;
    }
    return write();
  }
  // Another program can have the file open for a moment, such as a virus scanner.
  async function write(): Promise<boolean> {
    const fresh = `${file(home)}.${process.pid}`;
    for (let left = 10; !over; left--) {
      try {
        writeFileSync(fresh, JSON.stringify(mine), { mode: 0o600 });
        renameSync(fresh, file(home));
        return true;
      } catch {
        remove(fresh);
        if (!left || !existsSync(home)) stop();
        else await pause(100);
      }
    }
    return false;
  }

  // --- The programs ----------------------------------------------------------------------

  const server = createServer((socket) => {
    const who = randomUUID();
    const nonce = random(16);
    const guest: Guest = { socket, calls: new Map(), commands: new Map() };
    const { calls, commands } = guest;
    let theirs = "";
    let known = false;
    // Whoever only holds the pipe open does not stay, and keeps nobody else out: when there
    // are too many of them, the one that has been silent the longest goes.
    const hurry = setTimeout(() => socket.destroy(), 5_000);
    const [first] = strangers;
    if (first && strangers.size >= STRANGERS) {
      strangers.delete(first); // it closes only later, and more can come before that
      first.destroy();
    }
    strangers.add(socket);
    sockets.add(socket);
    socket.on("error", () => undefined); // it closes next
    socket.on("close", () => {
      clearTimeout(hurry);
      strangers.delete(socket);
      sockets.delete(socket);
      if (!guests.delete(who) || over) return;
      stopAll(guest);
      tell({ type: "close", who });
    });
    // Nothing is said before the other side has spoken, and nothing is passed on
    // before it has shown that it knows the key.
    listen(socket, (message) => {
      if (!theirs) {
        theirs = line(message.nonce);
        if (theirs.length < 32) return socket.destroy();
        return say(socket, { nonce, proof: prove(mine.key, "host", theirs, nonce) });
      }
      if (!known) {
        known = same(message.proof, prove(mine.key, "agent", theirs, nonce));
        if (!known) return socket.destroy();
        if (guests.size >= GUESTS) return; // it hears that below, and does not stay
        clearTimeout(hurry);
        strangers.delete(socket);
        guests.set(who, guest);
        return tell({ type: "open", who, name: line(message.name), folder: line(message.folder) });
      }
      const { id, tool, args, wait, cancel } = message;
      if (!guests.has(who)) return say(socket, { id, ok: false, say: "Too many programs are connected to CTRL. The person can close AI sessions that they no longer need. Then try again." });
      const under = (given: number) => [...calls].find(([, own]) => own === given)?.[0];
      if (typeof cancel === "number") {
        const open = under(cancel);
        if (open === undefined) return;
        calls.delete(open);
        drop(guest, open);
        tell({ type: "cancel", who, id: open });
      } else if (typeof id !== "number" || typeof tool !== "string" || under(id) !== undefined) socket.destroy();
      else if (Math.max(calls.size, commands.size) >= CALLS) say(socket, { id, ok: false, say: "Too many questions at once. Wait for the others." });
      else {
        // The person reads what would be started here, or where the key really stands, and not
        // what somebody says about it.
        const command = tool === "run_with_key" ? commandOf(args) : undefined;
        const given = typeof command === "object" ? { ...command.asked, file: command.job.file } : (command ?? (tool === "save_key" ? fromFile(args) : args));
        if (typeof given === "string") return say(socket, { id, ok: false, say: given });
        const number = ++count;
        if (typeof command === "object") commands.set(number, command);
        calls.set(number, id);
        tell({ type: "call", who, id: number, tool: line(tool), args: given, wait: Number(wait) || 0 });
      }
    });
  });
  server.on("error", stop);

  function stop() {
    if (over) return;
    over = true;
    clearInterval(timer);
    // First of all, because the next start looks there, and to end commands takes a while.
    if (readPlace(home)?.pipe === mine.pipe) remove(file(home));
    guests.forEach(stopAll);
    for (const socket of sockets) socket.destroy();
    server.close();
    done();
  }
  return stop;
}

function commandOf(args: unknown): Waiting | string {
  const asked = readCommand(args);
  if (typeof asked === "string") return asked;
  const job = prepare(asked.command, asked.folder);
  return typeof job === "string" ? job : { asked, job };
}

function remove(path: string) {
  try {
    rmSync(path, { force: true });
  } catch {
    // Somebody has it open. What it says is over, and whoever comes next sees that.
  }
}

// After a crash the file stays, but nobody listens.
const isAlive = (pipe: string) =>
  new Promise<boolean>((answer) => {
    const socket = connect(pipe);
    socket.on("connect", () => {
      socket.destroy();
      answer(true);
    });
    socket.on("error", () => answer(false));
  });

// The way in for AIs and other programs on this computer. The browser starts a small
// program (src/agent) that listens for them and passes on what they ask. What they get
// is decided here and nowhere else. Nothing that comes in is trusted, least of all a name.
import type { Happening } from "../core/activity";
import { MINUTE, nameProgram, type Asking, type BridgeState, type BridgeView, type Heard, type Look, type LookQuestion, type Program } from "../core/agents";
import { hex, textOf } from "../core/bytes";
import { isClear, isLocal, readCommand, sayEnded, sayUnclear, wantedOf, type Command, type Ended } from "../core/commands";
import { DAY } from "../core/dates";
import type { Engine, Store } from "../core/engine";
import { issuerOf } from "../core/issuers";
import { draftsOf, offersFor, projectsFor, projectsIn, readLinks, type Linked } from "../core/links";
import { isAskedAbout, makerOfKey, readNewKey, type NewKey } from "../core/newkey";
import { cleanUrl, parseSite } from "../core/sites";
import { activityFor, attentionFor, findFor, isShown, keyAmong, keysFor, line, placesFor, secretsFor } from "../core/tools";
import type { ItemView } from "../core/vault";
import { GUESTS, isApp, TERMINAL, WIRE, type Answer, type AppId, type AppsView, type FromProgram, type ToProgram, type Why } from "../core/wire";
import { noted, programId, type Asks } from "./asks";
import { SignIns, TOO_OFTEN, type Ending } from "./signin";

declare const __HOST__: string;
const NAME = typeof __HOST__ === "string" ? __HOST__ : "ctrl.agents";
const PERMISSION: chrome.permissions.Permissions = { permissions: ["nativeMessaging"] };
const PAUSES = [1_000, 10_000, 60_000];

interface Connected extends Program {
  since: number;
  last: number; // the number of its latest call
  calls: Map<number, AbortController>; // still without an answer
  going: Map<string, Going>; // what can take longer than one call, by what it asked for
  commands: Map<number, { command: string; ended: (ended: Ended) => void }>; // that run now, by the call that started each
}
interface Going {
  work: Promise<unknown>;
  stop: AbortController;
  calls: Set<number>; // that wait for it now
  still: string; // what a call hears that cannot wait any longer
  stays?: boolean; // it goes on when nobody waits for it
  over?: number; // when it ended
}
const AT_ONCE = 8; // of one program, as many as it can ask at a time

// What the AI reads when it gets nothing. It decides what it does next, so each says that.
const NOT: Record<Exclude<Heard, "yes">, string> = {
  no: "The person said no. Do not ask for this again unless they tell you to.",
  later: "The person has not answered yet. The question is still open in CTRL's own window. Tell them, then use this tool again in the same way to go on waiting.",
  late: "Nobody answered in CTRL's window within five minutes. Ask the person before you try again.",
  quiet: "The person said no several times, or too many questions were called off. For ten minutes CTRL does not pass on any question.",
  busy: "Other programs are waiting for an answer from the person. Try again later.",
  gone: "The question ended without an answer, because CTRL was locked or the person stopped it. Ask them before you try again.",
};
class No extends Error {
  constructor(
    say: string,
    readonly why?: Why,
  ) {
    super(say);
  }
}
const not = (heard: Exclude<Heard, "yes">) => new No(NOT[heard], heard);

type Args = Record<string, unknown>;
interface Call {
  who: string;
  program: Connected;
  at: { who: string; id: number }; // what the program on this computer calls it
  since: number;
  end: number; // so long the program waits for the person
  stopped: AbortSignal; // it was called off
  // `stopped`: that of the work, where it can go on for another call.
  asking: (stopped?: AbortSignal) => Asking;
  allowed: (may: Look, question: Pick<LookQuestion, "tool" | "words">, stopped?: AbortSignal) => Promise<void>;
}

export class Bridge {
  readonly signIns: SignIns;
  private port: chrome.runtime.Port | undefined;
  private shows = false; // what the program on this computer knows of that setting
  private state: BridgeState = "off";
  private setup: BridgeView["setup"];
  private version: string | undefined; // of the program on this computer. Those before 2.4 do not say it
  private readonly looks = new Map<number, (view: AppsView | Error) => void>(); // questions about the AIs here
  private looked = 0;
  private readonly programs = new Map<string, Connected>();
  private readonly brought = new Map<string, Promise<unknown>>(); // new keys that are on their way into the vault
  private tries = 0; // since it worked the last time
  private following: Promise<void> = Promise.resolve();

  constructor(
    private readonly engine: Engine,
    private readonly asks: Asks,
    private readonly session: Store,
    private readonly hooks: { changed: () => void; note: (event: Happening) => Promise<unknown> },
    private readonly grace = 8_000, // for the rest, once the person had their time. The program waits a little longer
  ) {
    this.signIns = new SignIns(engine, session);
  }

  // Does what the settings say. `again`: also if it did not work the last time.
  follow = (again = false): Promise<void> => (this.following = this.following.then(() => this.adapt(again)).catch((error) => console.warn("CTRL could not reach programs:", error)));
  private async adapt(again: boolean) {
    const { bridge, showSecrets } = await this.engine.settings();
    if (!bridge) return this.stop();
    if (this.port && this.shows !== showSecrets) this.send({ type: "shows", on: (this.shows = showSecrets) });
    if (this.port || (this.state !== "off" && !again)) return;
    await this.session.remove("bridgeMoved");
    // Taken back in the browser's own settings, for example.
    if (!(await chrome.permissions.contains(PERMISSION))) return this.engine.setSettings({ bridge: 0 });
    this.start(bridge, (this.shows = showSecrets));
  }

  private set(state: BridgeState) {
    if (this.state === state) return;
    this.state = state;
    this.hooks.changed();
  }

  private start(since: number, shows: boolean) {
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connectNative(NAME);
    } catch {
      return this.set("broken");
    }
    this.port = port;
    if (this.state === "off") this.set("starting");
    port.onMessage.addListener((message) => {
      if (this.port === port) void this.hear(message as FromProgram).catch((error) => console.warn("CTRL left out a message of a program:", error));
    });
    port.onDisconnect.addListener(() => {
      const reason = chrome.runtime.lastError?.message ?? "";
      if (this.port === port) this.lost(reason);
    });
    this.send({ type: "start", wire: WIRE, since, browser: browserName(), shows });
  }

  // The program ended. Where there is one, it gets another chance soon.
  private lost(reason: string) {
    const missing = /not found/i.test(reason);
    void this.end(missing ? "missing" : "broken");
    if (!missing && this.tries < PAUSES.length) setTimeout(() => void this.follow(true), PAUSES[this.tries++]);
  }
  // What the browser allowed for it goes back too.
  private async stop() {
    this.tries = 0;
    this.port?.disconnect();
    if (this.state === "off") return;
    await this.end("off");
    void chrome.permissions.remove(PERMISSION).catch(() => undefined);
  }
  private async end(state: BridgeState) {
    this.port = undefined;
    this.programs.clear();
    for (const done of this.looks.values()) done(new Error("The program on this computer ended. Try again."));
    this.signIns.forget();
    this.set(state);
    // The person turned it off, here or by turning it on in another browser.
    await this.asks.forgetPrograms(state === "off" || state === "moved");
  }

  has = (who: string) => this.programs.has(who);

  private send(message: ToProgram) {
    try {
      this.port?.postMessage(message);
    } catch {
      // It ended a moment ago. `onDisconnect` says so.
    }
  }

  private async hear(message: FromProgram) {
    if (message?.type === "ready") {
      this.setup = { node: line(message.node, 400), file: line(message.file, 400) };
      this.version = line(message.version, 20) || undefined;
      if (message.wire !== WIRE) {
        this.port?.disconnect();
        return this.end("old");
      }
      this.tries = 0;
      return this.set("on");
    }
    if (message?.type === "moved") {
      this.port?.disconnect();
      await this.end("moved");
      await this.session.set({ bridgeMoved: line(message.to, 30) || "another browser" });
      return this.engine.setSettings({ bridge: 0 });
    }
    if (message?.type === "apps") {
      const apps = (Array.isArray(message.apps) ? message.apps : []).filter(({ id }) => isApp(id)).map(({ id, places, has, trouble }) => ({ id, places: Number(places), has: Number(has), ...(trouble && { trouble: line(trouble, 400) }) }));
      return this.looks.get(message.id)?.({ apps, ...(message.failed && { failed: line(message.failed, 500) }) });
    }
    if (typeof message?.who !== "string" || !/^[\w-]{8,64}$/.test(message.who)) return;
    const who = programId(message.who);
    if (message.type === "open") {
      if (this.programs.size >= GUESTS) return;
      const name = line(message.name, 40);
      this.programs.set(who, { name: name === TERMINAL ? name.toLowerCase() : name, folder: line(message.folder, 60), since: Date.now(), last: 0, calls: new Map(), going: new Map(), commands: new Map() });
      this.hooks.changed();
    } else if (message.type === "close") {
      this.programs.delete(who);
      this.signIns.forget(who);
      await this.asks.forget(who);
      this.hooks.changed();
    } else if (message.type === "call") {
      const program = this.programs.get(who);
      const { id } = message;
      if (typeof id !== "number") return;
      if (!program) return this.send({ type: "answer", who: message.who, id, ok: false, say: "CTRL does not know this connection. Start again." });
      // A yes is for one call. No other one may ever come under its number.
      if (!(id > program.last)) return;
      program.last = id;
      const stop = new AbortController();
      program.calls.set(id, stop);
      const answer = await this.answer(who, program, message, stop.signal).catch(async (thrown: Error): Promise<Answer> => {
        // Whatever broke while CTRL locked, that is what to say.
        const error = thrown instanceof No ? thrown : await this.items().then(() => thrown, (now: Error) => now);
        if (error instanceof No) return { ok: false, say: error.message, why: error.why };
        console.warn("CTRL could not answer a program:", error);
        return { ok: false, say: "Something went wrong in CTRL. Try again." };
      });
      // Nobody waits any more when it was called off.
      if (program.calls.delete(id)) this.send({ type: "answer", who: message.who, id, ...answer });
    } else if (message.type === "cancel") {
      const calls = this.programs.get(who)?.calls;
      const call = calls?.get(message.id);
      calls?.delete(message.id);
      call?.abort();
    } else if (message.type === "ran") {
      const { how, code, seconds, output } = message;
      this.programs.get(who)?.commands.get(message.id)?.ended({ how, code, seconds, output });
    }
  }

  // --- What programs can ask for ------------------------------------------------------------

  private async answer(who: string, program: Connected, { tool, args, wait, ...message }: Extract<FromProgram, { type: "call" }>, stopped: AbortSignal): Promise<Answer> {
    const run = Object.hasOwn(this.tools, tool) ? this.tools[tool as keyof typeof this.tools] : undefined;
    if (!run) throw new No("CTRL has no such tool.");
    const given = args && typeof args === "object" ? (args as Args) : {};
    const since = Date.now();
    const end = since + Math.min(Math.max(Number(wait) || 0, 0), 5 * MINUTE);
    const again = await hex("SHA-256", textOf([tool, given])); // there can be a key in it
    if (stopped.aborted) throw not("gone");
    if (await this.asks.wasRefused(who, again)) throw not("no");
    const asking: Call["asking"] = (stop = stopped) => ({ again, wait: end - Date.now(), stopped: stop });
    const allowed: Call["allowed"] = async (may, question, stop) => {
      await this.items(); // what is locked needs no question
      this.must(who, await this.asks.allows({ who, may, call: JSON.stringify([may, question.tool, question.words]) }, { from: named(program), ...question }, asking(stop)), stop ?? stopped);
      await this.hooks.note({ by: "program", name: nameProgram(program), did: "shown", what: may });
    };
    return { ok: true, data: await run(given, { who, program, at: { who: message.who, id: message.id }, since, end, stopped, asking, allowed }) };
  }

  // Goes on only after a yes, and while the program is still there and wants it.
  private must(who: string, heard: Heard, stopped: AbortSignal) {
    if (heard !== "yes") throw not(heard);
    if (stopped.aborted || !this.has(who)) throw not("gone");
  }

  private async items() {
    const { state, items } = await this.engine.snapshot();
    if (state === "new") throw new No("CTRL has no vault in this browser yet. The person has to set it up first.", "locked");
    if (state === "locked") throw new No("CTRL is locked. Ask the person to unlock it, then try again. You cannot do it.", "locked");
    return items;
  }

  // Some things take longer than a program waits. Then its next call, in the same way, hears
  // how it ended, and it hears it once. `old`: how to say what ended before that call came.
  private async longer<T>(
    { who, program: { going }, at: { id }, since, end, stopped }: Call,
    key: string,
    { start, still, stays, keep, old = (ended) => ended }: Pick<Going, "still" | "stays"> & { start: (items: ItemView[], one: Going) => Promise<T>; keep: number; old?: (ended: T, ago: number) => T },
  ): Promise<T> {
    if (stopped.aborted) throw not("gone");
    const known = going.get(key);
    const one = known ?? this.begin(going, key, { start, still, stays, keep });
    const forget = () => void (going.get(key) === one && going.delete(key));
    one.calls.add(id);
    if (known && !known.over) this.asks.remind(who).catch(() => undefined);
    const late = new Promise<undefined>((done) => {
      setTimeout(done, Math.max(end - Date.now(), 0) + this.grace);
      stopped.addEventListener("abort", () => {
        done(undefined);
        one.calls.delete(id);
        if (one.calls.size || one.stays) return;
        // The next call in the same way begins anew.
        forget();
        one.stop.abort();
      });
    });
    const heard = await Promise.race([one.work.then((value) => ({ value: value as T }), (error: unknown) => ({ error })), late]);
    if (stopped.aborted) throw not("gone");
    one.calls.delete(id);
    if (!heard) throw new No(one.still);
    forget();
    if ("error" in heard) throw heard.error;
    return one.over && one.over < since ? old(heard.value, Date.now() - one.over) : heard.value;
  }
  private begin<T>(going: Connected["going"], key: string, { start, still, stays, keep }: Pick<Going, "still" | "stays"> & { start: (items: ItemView[], one: Going) => Promise<T>; keep: number }): Going {
    if ([...going.values()].filter(({ over }) => !over).length >= AT_ONCE) throw new No("Too many things at once. Wait for the others.", "busy");
    const one: Going = { calls: new Set(), still, stays, stop: new AbortController(), work: this.items().then((items) => start(items, one)) };
    const forget = () => void (going.get(key) === one && going.delete(key));
    const over = (told: boolean) => {
      one.over = Date.now();
      if (told) setTimeout(forget, keep);
      else forget();
    };
    // What the person answered is still to be told. Another error is about that moment only.
    one.work.then(() => over(true), (error) => over(Boolean(one.stays) && error instanceof No && (error.why === "no" || error.why === "late")));
    going.set(key, one);
    return one;
  }

  private readonly tools = {
    find: async ({ query }: Args, { allowed }: Call) => {
      const wanted = line(query, 200);
      if (!wanted) throw new No("Say what to look for.");
      await allowed("names", { tool: "find", words: wanted });
      return findFor(await this.items(), wanted);
    },
    attention: async ({ days, passwords }: Args, { allowed }: Call) => {
      await allowed(passwords === true ? "problems" : "names", { tool: "attention" });
      return attentionFor(await this.items(), { days: inside(days, 30), passwords: passwords === true });
    },
    activity: async ({ days }: Args, { allowed }: Call) => {
      await allowed("names", { tool: "activity" });
      const since = inside(days, 7);
      return activityFor(await this.engine.activity({ who: "programs", since: Date.now() - since * DAY }), await this.items(), since);
    },
    projects: async ({ name }: Args, { program, allowed }: Call) => {
      await allowed("names", { tool: "projects", ...(line(name) && { words: line(name) }) });
      return projectsFor(await this.items(), line(name), program.folder);
    },
    link_projects: async (given: Args, call: Call) => {
      const asked = readLinks(given);
      if (typeof asked === "string") throw new No(asked);
      return this.longer(call, JSON.stringify(["link_projects", asked]), {
        start: (_, one) => this.link(call, asked, one),
        still: NOT.later,
        stays: true,
        keep: 10 * MINUTE,
      });
    },
    sign_in: async ({ site, username }: Args, call: Call) => {
      const address = cleanUrl(line(site, 300));
      if (!address || !parseSite(address)) throw new No("Say the address of the site, such as github.com.");
      const wanted = line(username);
      return this.longer(call, JSON.stringify([parseSite(address)!.host, wanted]), {
        start: (_, one) => this.signIn(call, address, wanted, one),
        still: "CTRL is still signing in. Use this tool again in the same way to hear how it ended.",
        keep: MINUTE,
      });
    },
    run_with_key: async (given: Args, call: Call) => {
      const asked = readCommand(given);
      if (typeof asked === "string") throw new No(asked);
      // The window shows it as it is, or nothing starts.
      const file = String(given.file);
      if (!isLocal(file) || !isClear(file)) throw new No(sayUnclear(line(file, 300)));
      return this.longer(call, JSON.stringify([file, asked.command, asked.folder, asked.keys]), {
        start: (items, one) => this.run(call, asked, { file, items, one }),
        still: "The command is still running. Use this tool again in the same way to wait for its end.",
        keep: 30 * MINUTE,
        old: (ended, ago) => `This is from the run that you asked for before. It ended ${sayAgo(ago)} ago. To run it once more, use this tool again.\n${ended}`,
      });
    },
    // Whether the program still waits or not, and also when it calls it off: once the person
    // says yes, the key is in CTRL.
    save_key: async (given: Args, call: Call) => {
      const fresh = readNewKey(given);
      // That is kept for a while, so not with the key in it.
      return this.longer(call, await hex("SHA-256", JSON.stringify(["save_key", fresh])), {
        start: async (_, one) => {
          if (typeof fresh === "string") throw new No(fresh);
          const work = () => this.keep(call, fresh, one);
          return fresh.missing ? work() : this.inTurn(fresh.key, work);
        },
        still: NOT.later,
        stays: true,
        keep: 10 * MINUTE,
      });
    },
    show_secret: async ({ name }: Args, { who, program, asking, allowed, stopped }: Call) => {
      const which = line(name, 200);
      if (!which) throw new No("Say of which entry, by its name or id.");
      const items = secretsFor(await this.items(), which);
      if (!(await this.engine.settings()).showSecrets) throw new No("The person has not turned on that AIs can ask for this. Use sign_in or run_with_key, which work without it.");
      if (!items.length) {
        await allowed("names", { tool: "find", words: which });
        throw new No(`CTRL has no password or key "${which}" that you may see.`);
      }
      const { heard, item } = await this.asks.shows(who, { from: named(program), which, items }, asking());
      this.must(who, heard, stopped);
      return { ...(await this.engine.reveal(item!, { by: "program", name: nameProgram(program) })), now: "It is part of this conversation. Do not repeat it, and put it into no file." };
    },
    // For `ctrl run`: a person at a terminal, who starts the command there and types the number
    // that it shows into the window. So this gives the key itself.
    terminal: async (given: Args, { who, program: { folder: place }, asking, stopped }: Call) => {
      const asked = readCommand(given);
      if (typeof asked === "string") throw new No(asked);
      const { command, folder, keys } = asked;
      const number = Number(given.number);
      if (!(number >= 10 && number < 100)) throw new No("A terminal has to show a number.");
      const from = { name: TERMINAL, folder: place };
      const wanted = keysOf(await this.items(), keys, folder, place);
      const { heard, picks } = await this.asks.runs({ who, may: "run", call: crypto.randomUUID() }, { from, terminal: true, command, folder, wanted, number }, asking());
      this.must(who, heard, stopped);
      return (await this.engine.useKeys(picked(wanted, picks), { by: "program", name: nameProgram(from), did: "took", command: noted(command) })).keys;
    },
  };

  // The program on this computer starts it, and only what was asked for there. From here come
  // the yes and the keys.
  private async run({ who, program, at: { who: there, id }, asking, allowed }: Call, { command, folder, keys }: Command, { file, items, one }: { file: string; items: ItemView[]; one: Going }): Promise<string> {
    const stop = one.stop.signal;
    const wanted = keysOf(items, keys, folder, program.folder);
    const without = wanted.find((one) => !one.items.length);
    if (without) {
      await allowed("names", { tool: "find", words: line(without.which) }, stop);
      throw new No(`CTRL has no key "${line(without.which)}" that you may use${without.variables.some(({ part }) => part === "id") ? ", or no ID is saved with it" : ""}. Look for its name with find, or ask the person to save it in CTRL.`);
    }
    // A longer yes is good for exactly this, and only while the same keys fit.
    const same = JSON.stringify([file, command, folder, wanted.map((one) => [one.variables, one.items.toSorted()])]);
    const { heard, picks } = await this.asks.runs({ who, may: "run", call: same }, { from: named(program), terminal: false, command, file, folder, wanted }, asking(stop));
    this.must(who, heard, stop);
    const row = { by: "program", name: nameProgram(program), did: "ran", command: noted(command) } as const;
    const given = await this.engine.useKeys(picked(wanted, picks), row);
    // The program on this computer has forgotten a call that was called off, but another one
    // can be waiting for the same.
    const at = { who: there, id: [...one.calls][0] ?? id };
    const ended = new Promise<Ended>((done) => program.commands.set(at.id, { command: noted(command), ended: done }));
    this.send({ type: "run", ...at, ...given });
    const halt = () => this.send({ type: "stop", ...at });
    if (stop.aborted) halt();
    stop.addEventListener("abort", halt);
    this.hooks.changed();
    const how = await ended;
    program.commands.delete(at.id);
    this.hooks.changed();
    // The row above was written before the key left, so that none can be missing.
    if (how.how === "failed") for (const item of new Set(picks)) await this.hooks.note({ ...row, what: "key", item, failed: true });
    return sayEnded(how);
  }

  // It only adds to projects, and the person sees each thing before it goes there.
  private async link({ who, program, allowed }: Call, asked: Linked[], one: Going): Promise<string> {
    const barred = await this.asks.bars(who);
    if (barred) throw not(barred);
    const projects = offersFor(await this.items(), asked);
    if (!projects.length) {
      await allowed("names", { tool: "projects" }, one.stop.signal);
      return "CTRL has all of that already.";
    }
    const { heard, picks } = await this.asks.links(who, { from: named(program), projects });
    if (heard === "late") throw new No("Nobody answered in CTRL's window within five minutes, so nothing is saved. Ask the person before you try again.", "late");
    if (heard !== "yes") throw not(heard);
    const drafts = draftsOf(projects, picks);
    const ids = await this.engine.keepProjects(drafts);
    for (const item of ids) await this.hooks.note({ by: "program", name: nameProgram(program), did: "saved", what: "links", item });
    const unknown = [...new Set(projects.flatMap(({ unknown }) => unknown))];
    return [
      drafts.length ? `Saved in CTRL: ${drafts.map(({ title, uses }) => `"${line(title)}" with ${uses.length} ${uses.length === 1 ? "thing" : "things"} that it uses`).join(", ")}.` : "The person kept none of it.",
      unknown.length ? `CTRL has nothing called ${unknown.map((name) => `"${name}"`).join(", ")}. Look for the name with find.` : "",
    ].filter(Boolean).join("\n");
  }

  // The same key can come twice at once, also from two programs. The second question has to
  // know how the first one ended.
  private inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const mine = (this.brought.get(key) ?? Promise.resolve()).then(work, work);
    this.brought.set(key, mine);
    return mine.finally(() => this.brought.get(key) === mine && this.brought.delete(key));
  }

  private async keep({ who, program, allowed }: Call, fresh: NewKey, one: Going): Promise<string> {
    const { name, key, id: user, expires, place, replace, missing } = fresh;
    // Before anything else, and what is missing in a file last. Else the program could learn
    // from the answers what stands in one, and nobody would see a question.
    const barred = await this.asks.bars(who);
    if (barred) throw not(barred);
    const items = await this.items();
    const held = missing ? [] : (await this.engine.holders(key)).sort((a, b) => Number(Boolean(a.until)) - Number(Boolean(b.until)));
    const same = keyAmong(items, held.flatMap(({ id, until }) => (until ? [] : id)));
    // A key of a known shape is long and random. Another one somebody could guess here, one
    // after the other, so only the window says that it is there already.
    if (same && issuerOf(key, undefined)) {
      await allowed("names", { tool: "find", words: name }, one.stop.signal);
      return `CTRL has this key already, as "${line(same.title)}". Give that name to run_with_key.`;
    }
    const maker = makerOfKey(fresh);
    const { named: meant, others } = placesFor(items, name, maker?.id);
    const could = [...meant, ...others];
    if (replace && !could.length) {
      await allowed("names", { tool: "find", words: name }, one.stop.signal);
      throw new No(`CTRL has no key "${name}" that you may use. Look for its name with find, or leave out replace to save this one as a new key.`);
    }
    if (missing) throw new No(missing);
    const { askIssuers } = await this.engine.settings();
    const asks = askIssuers ? ["", ...could].filter((id) => isAskedAbout(fresh, items.find((item) => item.id === id))) : [];
    const { heard, into } = await this.asks.saves(who, {
      from: named(program), title: name, issuer: maker?.id, asks, tail: key.length > 12 && !key.includes("\n") ? key.slice(-4) : undefined, user, expires, place,
      items: could, replace: replace && meant.length > 0, twin: held[0] && { item: held[0].id, until: held[0].until },
    });
    if (heard === "late") throw new No("Nobody answered in CTRL's window within five minutes, so the key is not saved. Ask the person before you try again.", "late");
    if (heard !== "yes") throw not(heard);
    const { id, title } = await this.engine.keepKey(fresh, into, { by: "program", name: nameProgram(program) });
    // It is a key of the project in that folder. The question said so.
    const [home, another] = projectsIn(items.filter(isShown), place?.file, program.folder);
    if (home && !another) await this.engine.keepProjects([{ id: home.id, uses: [{ item: id, at: Date.now() }] }]);
    one.still = "The person said yes, and the key is in CTRL. Its issuer has not said yet whether it works. Use this tool again in the same way to hear that.";
    const now = await this.engine.learnExpiry(id);
    const variable = place && /^\w+$/.test(place.variable) ? place.variable : "API_KEY";
    return [
      into ? `Saved in CTRL as the new key of "${line(title)}". The old one stays in its history.` : `Saved in CTRL as "${line(title)}".`,
      now.invalid ? "But its issuer says that it does not work." : now.expires ? `It expires on ${now.expires}.` : "",
      `To use it, call run_with_key with {"${variable}": "${line(title)}"}.`,
      place ? `It is also still in ${place.file}. Once nothing reads it from there, take it out.` : "You have seen this key, and it stays in this conversation. Tell the person to make a new one when they can.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  private async signIn({ who, program, asking, allowed }: Call, address: string, username: string, one: Going): Promise<Ending> {
    const all = await this.signIns.logins(address, username);
    const tired = await Promise.all(all.map((login) => this.signIns.tooMuch(login)));
    const logins = all.filter((_, i) => !tired[i]);
    if (!logins.length) {
      // Also that there is none says something about the vault. A program that has signed
      // in there knows already.
      if (!tired.flat().includes(who)) await allowed("names", { tool: "find", words: [parseSite(address)!.host, username].filter(Boolean).join(" ") }, one.stop.signal);
      throw new No(
        all.length
          ? TOO_OFTEN
          : "CTRL has no password for that which you may use. The person may sign in there in another way, or has not saved it.",
      );
    }
    const { heard, given, asked } = await this.asks.signsIn(who, logins, { from: named(program), host: parseSite(logins[0]!.url)!.host }, asking(one.stop.signal));
    const login = logins.find(({ item }) => item === given);
    this.must(who, heard, one.stop.signal);
    if (!login) throw not("gone");
    one.stays = true; // the tab is open from now on
    return this.signIns.run(login, { who, name: nameProgram(program) }, asked);
  }

  // --- For CTRL's own screens --------------------------------------------------------------------

  // Which AIs on this computer have CTRL in their settings, once one of them got it or lost it.
  apps = (set?: { app: AppId; on: boolean }) =>
    new Promise<AppsView>((done, fail) => {
      if (this.state !== "on" || !this.version) return fail(new Error("The program on this computer cannot do that yet. Run pnpm agents in the folder with the source of CTRL."));
      const id = ++this.looked;
      const timer = setTimeout(() => this.looks.get(id)?.(new Error("The program on this computer does not answer. Try again.")), set ? 150_000 : 15_000);
      this.looks.set(id, (view) => {
        clearTimeout(timer);
        this.looks.delete(id);
        if (view instanceof Error) fail(view);
        else done(view);
      });
      this.send({ type: "apps", id, ...(set && { set }) });
    });

  async view(): Promise<BridgeView> {
    const moved = this.state === "moved" || this.state === "off" ? await this.session.get<string>("bridgeMoved") : undefined;
    return {
      state: moved ? "moved" : this.state,
      moved,
      setup: this.setup,
      behind: this.state === "on" && older(this.version ?? "", chrome.runtime.getManifest().version),
      programs: [...this.programs].map(([id, { name, folder, since, commands }]) => ({ id, name, folder, since, runs: [...commands.values()].map(({ command }) => command) })),
      permissions: await this.asks.permissions(),
    };
  }
}
// A store looks at a new version for days, and meanwhile this program can be ahead of the extension.
const older = (one: string, other: string) => one.localeCompare(other, "en", { numeric: true }) < 0;
const named = ({ name, folder }: Program): Program => ({ name, folder });
const keysOf = (items: ItemView[], keys: Command["keys"], ...places: string[]) => wantedOf(keys).map((one) => ({ ...one, which: line(one.which, 200), items: keysFor(items, one, projectsIn(items, ...places)) }));
const picked = (wanted: ReturnType<typeof keysOf>, picks: string[]) => wanted.map(({ variables }, i) => ({ id: picks[i]!, variables }));
const sayAgo = (ms: number) => (ms < 2 * MINUTE ? "a moment" : `${Math.round(ms / MINUTE)} minutes`);
const inside = (days: unknown, usual: number) => (typeof days === "number" && days >= 1 ? Math.min(Math.round(days), 365) : usual);
const browserName = () => (/Edg\//.test(navigator.userAgent) ? "Edge" : "Chrome");

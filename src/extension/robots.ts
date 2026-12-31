// Tells a person from a program that drives the browser. The browser itself calls
// the clicks and keys of such a program real, so that says nothing. What helps are
// the marks some of them leave in the page, and how a hand moves. A program that
// wants to hide can fake a hand. Nothing is opened because of this: it only
// decides when CTRL asks before it acts.
import type { Driver } from "../core/agents";
import { Felt, type Input } from "./felt";
import { shadowOf } from "./forms";
import type { PageMessage } from "./protocol";
import { GLANCE, holds, leads, way } from "./watch";

// What the Claude extension draws in a tab while it works there, and what it draws
// in the other tabs it may use. The names can change with any version, and a page
// can copy them, which only makes CTRL ask. The first script in a page needs none of
// this, and the build leaves out what is marked as pure.
const marks = (...names: string[]) => names.map((name) => `#claude-${name}`).join();
const AT_WORK = /* @__PURE__ */ marks("agent-glow-border", "agent-stop-container", "phantom-cursor", "cursor-layer");
const NEARBY = /* @__PURE__ */ marks("static-indicator-container", "page-tag");
const HOSTS = /-|^(?:article|aside|blockquote|div|footer|h[1-6]|header|main|nav|p|section|span)$/; // what can hold a closed box

export interface Sign {
  by: Driver;
  busy: boolean; // it works here right now
}

// The marks sit in a closed box at the end of the page, which stays when they go. So
// `watch` gets every such box, to see them come back.
export function driver(page: Element, watch: (root: ShadowRoot) => void): Sign | null {
  if (navigator.webdriver) return { by: "automated", busy: true };
  const roots: ParentNode[] = [page];
  // A form with a field called "children" would answer with that.
  const within = (box: Element) => [...(Object.getOwnPropertyDescriptor(Element.prototype, "children")!.get!.call(box) as HTMLCollection)];
  for (const el of [page, ...within(page)].flatMap(within)) {
    const root = HOSTS.test(el.localName) && shadowOf(el);
    if (!root) continue;
    watch(root);
    roots.push(root);
  }
  const busy = roots.some((root) => root.querySelector(AT_WORK));
  return busy || roots.some((root) => root.querySelector(NEARBY)) ? { by: "claude", busy } : null;
}

const STEP = 80; // px between two places of a mouse that a hand moves
const NUDGE = 6; // px that it slips when a finger presses its button
const NEAR = 16; // px on the screen around a place where a mouse rests, or presses again and again
const FINGER = 40; // px around one that a finger hits again and again. The list is farther from its field
const HELD = 25; // ms that a finger stays on a key, at the very least
const EDGE = 40; // px along the edge of a page, where a mouse comes in from the rest of the screen
const PAUSE = 250; // ms without a word from the mouse
const IDLE = 20_000; // ms in which nobody does anything
const WORD = 100; // and the least that a press takes. Over a network the places come further apart, but not later

// The last press that a page knows of, where on the screen it was, and on what. Without a place,
// somebody can have pressed until then where the page did not hear of it: on the page before, in a
// frame or in another window.
export interface Last {
  at: number;
  x?: number;
  y?: number;
  on?: EventTarget;
}
// When they pressed before that. Since when they are at this place or press without a pause, 0 if
// nobody can tell. The press with which they began that, and when the mouse had turned up for it, if
// that was a long way off. And whether a hand did it, if anybody knows.
export interface Press extends Last {
  before: number;
  since: number;
  first?: [PointerEvent, number | undefined];
  own?: boolean;
}
// What a page says to a list in another page of its tab, for whoever presses there next. Each page has its own
// clock, so these are times of the computer, and 0 is never.
export interface Told {
  last?: Last; // see there. Nothing: nobody has ever pressed in this page
  hit: number; // when somebody did, for sure
  missed: number; // until then somebody can have pressed in a frame of which nobody can tell any more
  out: number; // until then the mouse was in a frame that does not lead to the list, as far as this page can tell
  came?: number; // from a page around the list: since when the frame that leads there stands still. Nothing: it cannot tell
  lost?: number; // from such a page: when the mouse came back there from a frame
}
// And what they all say together. `felt`: what somebody pressed of which the page there has not heard, as the browser
// says. `dark`: where that counts, it says nothing.
export type Around = Omit<Required<Told>, "out" | "came"> & Pick<Told, "came"> & { felt: Input[]; dark: boolean };
// What the browser says in one of them. `says`: whether it did now. `mouse`: when the mouse was there last, 0 is never.
export type Felled = { at: Input[]; says: boolean; mouse: number };
// `way`, `since`: see the message. `site`: that of the page with the list. `keys`: whether the next keys are for that.
// `sure`: somebody chooses with them now. `finger`: they pressed there with a finger last.
export type Ask = { way: number[]; since: number; site?: string; after?: number; keys?: boolean; sure?: boolean; finger?: boolean };
const near = ({ x = Infinity, y = 0 }: Partial<Last>, { screenX, screenY, pointerType }: PointerEvent) =>
  Math.hypot(screenX - x, screenY - y) <= (pointerType === "mouse" ? NEAR : FINGER);
// Whoever presses at once, or at the same place, goes on. Where nobody knows the place, a whole second
// makes that a new one, or a long way that the mouse has come since it turned up after that.
export const goesOn = (last: Last, event: PointerEvent, far = -Infinity) =>
  near(last, event) || last.at > (last.x === undefined ? Math.max(far, event.timeStamp - 2 * GLANCE) : event.timeStamp - GLANCE);
const unseen = (at: number): Press => ({ at, before: Infinity, since: 0 });
// The browser counts them all, so a page that keeps one from CTRL is found out. It can write itself
// anew, for example, and then the browser forgets who listens there.
const counted = (name: string) => performance.eventCounts.get(name) ?? 0;
export const presses = () => counted("pointerdown");
const AWAY = { x: -STEP, y: -STEP, at: Infinity }; // the mouse is not in this page
// The frame over which it came. Out of a shadow root comes only the name of what holds that.
function frameAt(event: PointerEvent): Element | undefined {
  let el = event.composedPath()[0] as Element;
  for (let root = shadowOf(el), inner; root && (inner = root.elementFromPoint(event.clientX, event.clientY)) && inner !== el; root = shadowOf(el)) el = inner;
  return /^(i?frame|object|embed)$/.test(el.localName) ? el : undefined;
}

// What CTRL draws in a page (overlay.ts).
export interface Drawn {
  host: Element;
  used: () => boolean; // whether somebody is at it now
  under: (event: MouseEvent) => boolean; // whether that is what somebody presses
  hear: (event: Event) => void;
  gone: boolean; // whether nothing of this page is in sight
  readonly list: boolean; // or else a notice
  readonly root: ShadowRoot;
}

// How long a key came after the last one, and after the page was done with that.
type Wait = [key: number, page: number];
// Keys that somebody presses on a phone, to work on this computer from afar, are let go at once,
// as with a program. But a thumb needs its time from one to the next, and never the same. A program
// goes on as soon as the page is done with the last one, or at a steady pace. Whichever of the two
// it is, one of both times shows it, however long the page takes.
const afar = (waits: Wait[]): boolean =>
  [0, 1].every((i) => {
    const all = waits.map((wait) => wait[i]!).filter((ms) => ms < 2_000).sort((a, b) => a - b);
    const at = (part: number) => all[Math.floor((all.length - 1) * part)]!;
    return all.length > 3 && at(0.5) >= 40 && at(0.9) - at(0.1) >= 30;
  });

// A program puts the mouse on its target in one jump, lets go of a key at once and
// puts a whole text into a field. A hand passes through many places on the way
// there, holds each key, and types one letter after another or pastes.
export class Hand {
  private steps = 0;
  private last = AWAY;
  private start = AWAY; // where the pointer turned up, before a hand moved it on
  private rest = { x: 0, y: 0, at: 0, since: 0 }; // where on the screen the pointer stays, when it went there from another place in this page, and since when it is there
  private gone = false; // the mouse left this page
  private lost = 0; // when it came back from a frame, where this page does not hear of it
  private over = 0; // when it came over what is under it
  private within: Element | undefined; // the frame in which it is
  private out = 0; // until when it was in one
  private overs = counted("pointerover"); // how often it came over something, as far as this heard
  private crossed: Event | undefined; // the last word of that
  finger = false; // the last one that this heard of was no mouse
  private missed = 0; // until when it was in one that has gone since
  private hit = presses() && performance.now(); // when somebody pressed last, for sure
  private readonly late = !location.protocol.startsWith("http"); // the browser starts nothing in such a page, only the worker does, for a list
  private asked = this.late; // a list in another page wants to know of the presses here
  private press = unseen(performance.now());
  private due = 0; // until then the focus comes from that press
  private heard = presses(); // how many of them this page has let through
  private known = this.heard; // how many there were when this heard of the mouse last
  private readonly down = new Map<string, { since: number; writes: boolean }>(); // keys that are pressed
  private typed = 0; // when the last key came that writes
  private free = 0; // since when the page is done with the last key, or Infinity while it is not
  private readonly inputs: Input[] = []; // when this heard of a press, of its end or of a key (yes)
  // How often the mouse had left something when the press began that goes on, and how often since. NaN: nobody knows of one. A
  // page that listens before this can keep that to itself, but the browser counts it all the same.
  private own = NaN;
  private left: Event | undefined; // the last word of that
  private now = 0; // when somebody did what this page handles now
  private changed: [EventTarget | null, number] = [null, 0]; // the field that had something else in it last, and when
  private mouse = this.late && document.querySelector(":hover") ? performance.now() : 0; // when it moved here last. A frame of another site tells nobody around
  private felt: Felt | undefined;
  private readonly waits = new WeakMap<EventTarget, Wait[]>(); // per field
  private held = false; // the last key that was let go
  private ups = counted("keyup"); // how many had been let go by then
  private readonly pressed = new WeakMap<EventTarget, number>(); // per field: keys that a finger held, less the others
  private greet: (() => void) | undefined;
  readonly drawn: Drawn[] = [];
  private on: Drawn | undefined; // the one of them on which the last press began
  private readonly taken = new Set<string>(); // keys of which the page hears nothing
  // The rest of CTRL hears of a press or a key here, before the page can keep that from it. Yes: the page hears nothing of that key.
  first: ((event: PointerEvent | KeyboardEvent) => boolean) | undefined;
  rewritten: (() => void) | undefined; // it may have another root now
  private second = false; // the page may listen before this, because it wrote itself anew
  private readonly sign = String(Math.random()); // an event of which only this knows
  private there = false; // whether this hears it
  seen = false; // at some time, in this page
  field: Element | null = null; // to which the list belongs
  leave: (() => void) | undefined; // somebody goes to another window, or to another page in this one
  returned: ((from?: "a page") => void) | undefined; // and comes back
  // The browser says in a bubble what is wrong with a field. A page can choose the words and the place. It lies
  // above everything, also above what CTRL draws, while a press goes through it. Nobody hears when it goes. And a
  // page can bring it back later without a word, also for a field that is right or gone whenever CTRL looks. So
  // once the browser has spoken, there can always be one.
  private spoken = 0; // how often it did
  private past = 0; // how often before something last took the place of that
  // The fields that it may be about, and what came before it. `old`: something took its place since.
  private readonly said = new Map<HTMLInputElement, { event: Event; old?: boolean }>();
  private tidy: ReturnType<typeof setTimeout> | undefined;
  private calm = false; // nobody did anything else in this page since the last one was taken away
  // The worker asks for it here. `to`: the way to the list.
  tells = (to: number[]): Told => {
    this.asked = true;
    const now = performance.now();
    const [still, clock] = [holds(to), Date.now() - now];
    const around = still !== undefined && { came: this.kept() || this.second || this.late || this.says() ? undefined : clock + now - still, lost: clock + this.lost };
    this.look(now);
    if (document.pointerLockElement) this.anew({ timeStamp: now }); // also where the page does not say when it lets go
    // Of a press that this page kept to itself nobody knows when it was. The one with the list looks after that itself.
    if (!around && this.kept() && String(way()) !== String(to)) [this.heard, this.press, this.hit] = [presses(), unseen(now), now];
    const { at, x, y } = this.press;
    const on = (at: number) => at && clock + at;
    return { ...around, hit: on(this.hit), missed: on(this.missed), out: on(this.out), last: around || this.heard ? { at: on(at), x, y } : undefined };
  };
  // When somebody did what goes on. A page that is busy hears of it late, and what they pressed meanwhile came after that.
  began = () => this.now || performance.now();
  // What somebody pressed of which this page has not heard. In the page of the list, and in those of its site around that, the
  // next key hides it, so they look all the time. The others are asked for a choice with the keys, where the mouse was. But
  // no page hears of a finger in its frames, so where there can be one, all are asked. Nothing: this one is not.
  feels = async ({ way: to, site, since, after, keys, sure }: Ask): Promise<Felled | undefined> => {
    const [clock, own, around] = [Date.now() - performance.now(), String(way()) === String(to), holds(to) !== undefined];
    const kin = own || (around && `.${location.hostname}`.endsWith(`.${site}`));
    if (this.overs < counted("pointerover")) this.mouse = performance.now(); // the page kept that to itself
    const asked = sure && (own || around || this.mouse || navigator.maxTouchPoints);
    if (!asked && !(kin && keys)) return;
    const felt = (this.felt ??= new Felt(this.knows, () => this.drawn.some((one) => one.gone)));
    // As often as the list asks, which is less while nobody does anything. They can have pressed something before the first time.
    felt.keep(since - clock, after, own ? this.drawn.find((one) => one.list) : undefined);
    if (!asked) return;
    const says = await felt.asks();
    if (!kin) felt.rest();
    return { at: felt.at.map(([at, dark]) => [clock + at, dark]), says, mouse: this.mouse && clock + this.mouse };
  };
  // What does not come out of a shadow root, so this is heard in those around the field as well.
  // The browser takes it for a key when somebody leaves a field in which they wrote. A page can change one whenever it wants.
  // But none can lose the cursor while that is in the one with the list. In a page that is busy, what somebody pressed
  // meanwhile is older than this.
  readonly changes: [string, (event: never) => void][] = [
    ["change", (event: Event) => event.isTrusted && (this.changed = [event.target, event.timeStamp])],
    ["blur", (event: Event) => event.isTrusted && event.target === this.changed[0] && this.note(this.changed[1], true)],
    // From one thing in there to the next one. Of the other ones it hears twice.
    ["pointerout", (event: PointerEvent) => {
      if (!event.isTrusted || event.pointerType !== "mouse" || event === this.left) return;
      this.left = event;
      this.own = event.buttons ? this.own + 1 : NaN;
      if (!event.relatedTarget) this.gone = true;
    }],
  ];
  // Two pages of one process can be some ms apart. No button is let go without having been down, so there a silence says nothing.
  knows = (at: number, dark: boolean) => this.inputs.some(([one, key]) => Math.abs(one - at) < 4 && !(dark && key));
  private note(at: number, key = false) {
    if (this.inputs.push([at, key]) > 99) this.inputs.shift();
  }
  // Whether the mouse was in a frame until now, and whether that is still there. A page can take it away in the very
  // press, and bring one after the other. Of a finger in there nobody hears at all. Nor of the mouse, when it comes
  // from something in the same shadow root, or when the page listens first and keeps that to itself. But the browser
  // counts it, and as long as the mouse is in this page itself, it can be heard to move.
  private look(at: number) {
    const { within: frame } = this;
    if (frame ? !leads(frame) : this.finger || this.overs < counted("pointerover")) this.out = at;
    if (frame && !frame.isConnected) [this.missed, this.within] = [at, undefined];
  }
  // Nobody hears outside of what CTRL draws when it goes from one part of that to another. So that says it itself.
  crosses = (event: Event) => {
    if (!event.isTrusted || event === this.crossed) return;
    this.overs++;
    this.goes(event as PointerEvent, undefined);
  };
  private goes({ timeStamp: at, pointerType, buttons }: PointerEvent, frame: Element | undefined) {
    this.look(at);
    if (!buttons) this.own = NaN; // that press has ended in a frame
    this.finger = pointerType === "touch";
    this.overs = Math.max(this.overs, counted("pointerover"));
    this.within = frame?.isConnected ? frame : undefined;
  }
  // The mouse of a program jumps, as if it came out of a frame each time, and one that comes over a
  // network can do that too. CTRL asks before it gives them anything, so there only what was heard counts.
  private latest = (own: boolean): Last => (own && this.lost > this.press.at ? { at: this.lost } : this.press);

  // Whoever listens first hears of everything, whatever the page does with it later. When a page
  // writes itself anew, the browser forgets who listens there. It only goes on to watch the document.
  // One that only gets another root keeps them all.
  private readonly page = new MutationObserver(() => {
    this.there = false;
    window.dispatchEvent(new Event(this.sign));
    this.second ||= !this.there;
    this.listen();
    this.rewritten?.();
  });
  constructor() {
    this.listen();
    this.page.observe(document, { childList: true });
  }
  private listen() {
    for (const [name, run] of this.listeners) window.addEventListener(name, run as EventListener, { capture: true, passive: name.startsWith("touch") });
  }
  stop() {
    this.felt?.stop();
    this.page.disconnect();
    for (const [name, run] of this.listeners) window.removeEventListener(name, run as EventListener, true);
  }
  whenSeen(run: () => void) {
    this.greet = run;
  }
  private show() {
    if (this.seen || document.hidden) return;
    this.seen = true;
    this.greet?.();
  }

  private amiss(): HTMLInputElement[] {
    for (const el of this.said.keys()) if (!el.isConnected) this.said.delete(el); // it went with that
    return [...this.said.keys()].filter((el) => !el.validity?.valid); // one that is right for a moment can have it back
  }
  // Whether there may be such a bubble now. With a field: whether that has a new one, and not only because it is empty.
  says(field?: HTMLInputElement): boolean {
    if (!field) return this.spoken > 0;
    return this.amiss().includes(field) && !this.said.get(field)!.old && (!field.validity.valueMissing || field.validity.customError);
  }
  news = () => this.spoken > this.past; // it has spoken since something last took the place of that
  // Something takes its place. Whether there may have been a new one, or only one of a field that is still wrong.
  // `first`: from now on there has to be none.
  hush(first = false, still = false): boolean {
    const was = still ? this.amiss().some((el) => !this.said.get(el)!.old) : this.news();
    this.past = this.spoken;
    for (const one of this.said.values()) one.old = true;
    this.calm ||= first || was;
    return was;
  }
  // This comes before it, for each field that is wrong. Where a page only asks whether all is right, and some do
  // that all the time, no bubble follows.
  readonly wrong = (event: Event) => {
    if (!event.isTrusted) return;
    if (this.calm && this.drawn.some((one) => one.used())) return event.preventDefault(); // then none comes
    const field = event.composedPath()[0] as HTMLInputElement;
    const again = this.said.has(field);
    // To look for what is gone, for each field of a large form, takes seconds. So this comes once for all of them.
    this.tidy ??= setTimeout(() => ((this.tidy = undefined), this.amiss()));
    this.said.set(field, { event });
    this.spoken++;
    // A page can call it off, too. The field hears of it last, and what a page does with it later changes nothing,
    // also when it sends the same one to the field once more.
    if (!again) field.addEventListener("invalid", (last) => {
      if (last.isTrusted && last.defaultPrevented && this.said.get(field)?.event === last && this.said.delete(field)) this.spoken--;
    }, { once: true });
  };

  private readonly anew = ({ timeStamp: at }: Pick<Event, "timeStamp">) => ([this.press, this.start] = [unseen(at), { ...this.last, at }]);
  private readonly listeners: [string, (event: never) => void][] = [
    [this.sign, () => (this.there = true)],
    ["invalid", this.wrong],
    ["pointermove", (event: PointerEvent) => {
      if (!event.isTrusted) return;
      if (this.unheard()) this.steps = 0;
      // It is where it was, also on the edge of a frame. Or it came over something of which only the browser knows.
      this.goes(event, this.overs < counted("pointerover") ? frameAt(event) : this.within);
      const coalesced = event.getCoalescedEvents?.() ?? []; // not on a page without HTTPS
      const places = coalesced.length ? coalesced : [event];
      this.back(places[0]!);
      for (const place of places) {
        const { clientX: x, clientY: y, timeStamp: at } = place;
        const far = Math.hypot(x - this.last.x, y - this.last.y);
        const quiet = at - this.last.at;
        const step = far < STEP && quiet < PAUSE;
        // A finger or a pen comes from nowhere. A mouse was in a frame, where this page does not hear of it.
        if (event.pointerType === "mouse") {
          this.mouse = at;
          if (quiet >= WORD && far > (quiet < PAUSE ? STEP : NEAR)) this.lost = at;
          this.come(place, step);
        }
        if (!far) continue;
        const here = { x, y, at };
        if (step) this.steps++;
        else if (far > NUDGE) [this.steps, this.start] = [0, here];
        this.last = here;
      }
      if (this.steps > 2) this.show();
    }],
    ["pointerdown", (event: PointerEvent) => {
      if (!event.isTrusted) return;
      this.own = counted("pointerout");
      this.note(event.timeStamp);
      this.heard++;
      this.known++;
      if (this.unheard()) this.steps = 0;
      if (this.kept()) [this.heard, this.press] = [presses(), unseen(event.timeStamp)];
      this.back(event);
      const { screenX: x, screenY: y, timeStamp: at } = event;
      const [mouse, own, { press }] = [event.pointerType === "mouse", this.brought(event), this];
      const last = this.latest(own);
      const far = own && mouse && this.from(this.start, event) > STEP ? this.start.at : undefined;
      // Whoever has just pressed the field of the list, and then the list, does not go on. That is the way there.
      const more = near(last, event) || (goesOn(last, event, far) && last.on !== this.field);
      this.come(event, !mouse && last.x !== undefined && at - last.at < 4 * GLANCE); // a finger moves nowhere before
      this.press = {
        x, y, at, own, on: event.composedPath()[0],
        before: own && at - this.lost < GLANCE ? at : press.at, // in a frame somebody can have pressed a moment ago
        since: Math.min(own ? this.rest.since : this.rest.at, more ? (own && !press.own ? 0 : press.since) : at),
        first: (more && press.first) || [event, far],
      };
      this.hit = at;
      // Nobody has heard how the mouse got here. A page that listens before this can hide that for a program,
      // so what a hand did before says nothing of what comes next.
      if (mouse && this.from(this.last, event) > NUDGE) {
        this.steps = 0;
        this.start = this.last = { x: event.clientX, y: event.clientY, at };
      }
      this.due = performance.now() + (document.hasFocus() ? 99 : 2 * GLANCE); // into a frame it goes a long way
      this.first?.(event);
      if (own) this.show();
    }],
    // One that began in a frame that has gone since can end here.
    ["pointerup", (event: PointerEvent) => {
      if (!event.isTrusted || event.pointerType === "touch") return;
      if (this.own === counted("pointerout")) this.note(event.timeStamp);
      this.own = NaN;
    }],
    ["touchend", (event: TouchEvent) => {
      if (!event.isTrusted) return;
      if (this.own >= 0) this.note(event.timeStamp);
      if (!event.touches.length) this.own = NaN;
    }],
    // All that this page hears of a mouse in one of its frames is that it came over that. And if
    // it was in there from the start, that somebody has just pressed something.
    ["pointerover", (event: PointerEvent) => {
      const { isTrusted, pointerType, timeStamp: at, clientX: x, clientY: y } = event;
      if (!isTrusted) return;
      this.overs++;
      this.crossed = event;
      this.goes(event, frameAt(event));
      if (pointerType !== "mouse") return;
      this.mouse = at;
      if (this.last === AWAY ? navigator.userActivation.isActive : this.last.at < this.over && at - this.last.at >= PAUSE) [this.lost, this.start] = [at, { x, y, at }];
      this.over = at;
    }],
    // What a frame knows goes with it, and somebody can have pressed there right before that.
    ["pagehide", () => {
      const { asked } = this;
      const { last, hit } = this.tells([]);
      if (chrome.runtime?.id && (asked || (window !== top && Date.now() - hit < 2_000))) void chrome.runtime.sendMessage({ type: "left", last, hit } satisfies PageMessage).catch(() => undefined);
    }],
    // Out of the memory of the browser, with everything as it was. So there was another page here meanwhile.
    ["pageshow", ({ persisted }: PageTransitionEvent) => persisted && this.returned?.("a page")],
    ["blur", (event: Event) => event.target === window && this.leave?.()],
    ...this.changes,
    // A game can hold the mouse, out of sight, and let it go where a press is on its way.
    ["pointerlockchange", this.anew],
    ["visibilitychange", this.anew],
    // Back from another window, unless with a press in this one.
    ["focus", (event: Event) => {
      if (event.target !== window) return;
      this.returned?.();
      if (event.timeStamp > this.due) this.anew(event);
      this.due = 0;
    }],
    ["keydown", (event: KeyboardEvent) => {
      if (!event.isTrusted || event.key === undefined) return; // without a key: the browser fills in a field
      this.own = NaN; // one that began before can have ended in a frame
      this.note(event.timeStamp, true);
      this.does(event);
      const taken = this.first?.(event) || (event.repeat && this.taken.has(event.code));
      this.taken[taken ? "add" : "delete"](event.code);
      if (taken) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else this.calm = false;
      if (event.repeat) return void (this.held = true);
      // A program lets go of a key when the page is done with it. The time that the page
      // takes for that, which it can choose, is not the time of a finger.
      // Both at once: AltGr. No name: a letter from the screen of a phone, which belongs to no key.
      const writes = (event.key.length === 1 || event.key === "Unidentified") && !event.metaKey && event.ctrlKey === event.altKey;
      const key = { since: Infinity, writes };
      this.down.set(event.code, key);
      const [field, at] = [event.composedPath()[0]!, event.timeStamp];
      if (writes) {
        this.waits.set(field, [...(this.waits.get(field) ?? []).slice(-50), [at - this.typed, at - this.free]]);
        this.typed = at;
      }
      this.rested((now) => (key.since = now));
    }],
    ["keyup", (event: KeyboardEvent) => {
      if (!event.isTrusted) return;
      if (this.taken.delete(event.code)) event.stopImmediatePropagation();
      this.ups = Math.max(this.ups + 1, counted("keyup"));
      const key = this.down.get(event.code);
      if (!key) return void (this.held &&= event.key === undefined); // it began elsewhere, or the browser fills in a field
      this.down.delete(event.code);
      this.held = event.timeStamp - key.since >= HELD;
      // Enter and the arrows write nothing, and neither do the keys for pasting.
      if (key.writes) this.count(event, this.held ? 1 : -1);
      this.rested();
      if (this.held) this.show();
    }],
    ["beforeinput", (event: InputEvent) => {
      if (event.isTrusted && event.inputType === "insertText" && !event.isComposing && event.data && event.data.length > 1) this.count(event, -event.data.length);
    }],
    // Whoever hears that this has come to the front can go before it again, and a page can call that off.
    ...["beforetoggle", "toggle"].map((name): [string, (event: Event) => void] => [name, (event) => {
      if (this.drawn.some(({ host }) => host === event.target)) event.stopImmediatePropagation();
    }]),
    // The page hears nothing of a press that begins on what CTRL draws. Many pages close their dialog
    // when somebody presses something outside of it, or take the focus back. A click with a key goes
    // its own way.
    ...["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup", "touchend", "click"].map((name): [string, (event: PointerEvent) => void] => [name, (event) => {
      if (!event.isTrusted || event.pointerType === "") return;
      this.does(event);
      if (name.startsWith("pointer") && !event.isPrimary) return; // a second finger, while a page waits for the first one to go
      if (name === "pointerdown" || (name === "click" && this.kept())) this.on = this.drawn.find((one) => one.under(event));
      if (!this.on) return void (this.calm &&= name !== "pointerdown");
      event.stopImmediatePropagation();
      this.on.hear(event);
    }]),
  ];
  private does({ timeStamp }: Event) {
    this.now = timeStamp;
    setTimeout(() => (this.now = 0));
  }
  // A page can take as long as it likes for a key, so that is no wait of whoever pressed it.
  private rested(then = (_: number) => {}) {
    this.free = Infinity;
    setTimeout(() => then((this.free = performance.now())));
  }
  private count(event: Event, by: number) {
    const field = event.composedPath()[0]!;
    this.pressed.set(field, (this.pressed.get(field) ?? 0) + by);
  }
  // The mouse is in the page again. Through the edge it came by itself. Anywhere else a
  // window that was above went away, or a menu, or this page was moved.
  private back({ pointerType, clientX: x, clientY: y, timeStamp: at }: PointerEvent) {
    if (!this.gone || pointerType !== "mouse") return;
    [this.gone, this.last] = [false, AWAY];
    if (Math.min(x, y, innerWidth - x, innerHeight - y) > EDGE) this.press = unseen(at);
  }
  kept = () => presses() > this.heard;
  // Whether the page kept a press from this since the last word of the mouse. One in the controls of a sound, of
  // which nobody hears either, comes before the way from there.
  private unheard = () => this.known < (this.known = Math.max(this.known, presses())); // not every version counts one before it is heard
  // Whether the mouse is in this page, or a finger was here last. Else this page hears nothing of a wheel.
  here = () => (this.last === AWAY ? this.press.x !== undefined : !this.gone);
  // Whether nobody has done anything in this page for long.
  idle = (now: number) => now - Math.max(this.press.at, this.free, this.last === AWAY ? 0 : this.last.at) > IDLE;
  // It is somewhere else now. Unless somebody was seen to go there, it can have been there for
  // long, in a frame or on the page before.
  private come(event: PointerEvent, seen: boolean) {
    const { screenX: x, screenY: y, timeStamp: at } = event;
    if (!near(this.rest, event)) this.rest = { x, y, at: this.last === AWAY ? 0 : at, since: seen ? at : 0 };
  }

  // Whether a hand did this: a click, or a key that was pressed after another one. A page that listens first
  // can keep it from CTRL where the mouse was and that somebody plays in a frame, so there nobody can tell.
  did(event: Event): boolean {
    if (!event.isTrusted || document.hidden || this.second) return false;
    if (!(event instanceof PointerEvent) || !event.pointerType) return this.held && this.ups === counted("keyup"); // keys, and clicks made with them
    return Boolean(this.press.own) && !this.kept();
  }
  // Whether a hand brought the mouse to where the button goes down now.
  private brought(event: PointerEvent): boolean {
    if (event.pointerType === "touch") return navigator.maxTouchPoints > 0;
    // One that only trembles where it turned up may be there for a window that has just closed.
    const came = this.from(this.start, event) > NUDGE || event.timeStamp - this.start.at >= GLANCE;
    return this.steps > 2 && this.from(this.last, event) <= NUDGE && came;
  }
  private from = ({ x, y }: { x: number; y: number }, event: PointerEvent) => Math.hypot(event.clientX - x, event.clientY - y);

  // The press behind this event. A click only tells when the button was let go.
  behind = (event: Event): Press => {
    if (!(event instanceof PointerEvent) || !event.pointerType) return { at: event.timeStamp, before: 0, since: Infinity };
    return this.kept() ? { at: event.timeStamp, before: 0, since: 0 } : this.press;
  };

  // Whether somebody can have meant to press this, which came up at `shown` and is in sight
  // since `clear`. A page can bring it up where a press for something else is on its way, and
  // right where somebody rests or presses again and again. Another window can also go away
  // between two presses, and then the second one lands here. So this takes a while without any press.
  meant = (press: Press, shown: number, clear: number): boolean => press.at - Math.max(clear, press.before) >= this.pause(press, shown);
  // Half a second for whoever was seen to go there, or else a whole one.
  pause = ({ since }: Press, shown: number) => (since >= shown ? 1 : 2) * GLANCE;

  // Below zero, no person put in what this field holds. Above, a person did. Pasting
  // and what the browser keeps itself come without keys, so zero says nothing. This only says who
  // wrote it: whoever gets a password has to show a hand (see did).
  keys = (field: Element): number => {
    if (document.hidden) return -1;
    const keys = this.pressed.get(field) ?? 0;
    return keys < 0 && afar(this.waits.get(field) ?? []) ? 1 : keys;
  };
}

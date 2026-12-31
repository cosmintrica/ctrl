// What CTRL draws on top of a page: a small list under a login field and a
// notice in the corner. Closed shadow root, text nodes only, and a click counts
// only when the person could really see what they clicked, for long enough to mean it.
import { LIT, SILVER, SMALL_KEY, SMALL_RING } from "../core/mark";
import { allIn, boxOf, isA, shadowOf } from "./forms";
import { flip, Others } from "./others";
import type { Action, Toast } from "./protocol";
import { presses, type Drawn, type Hand } from "./robots";
import { GLANCE, Watch } from "./watch";

declare const __E2E__: boolean;

// Black on every page, whatever its own colours are, so that it is always known as CTRL's. A page can say what the
// name of a value means in here too, so there are none. What is not in front of everything is not painted at all.
const [FG, DIM, HOVER] = ["#f4f6f8", "#9da7b1", "#1f2328"];
const ALL = window === top ? 1e6 : 0; // px, see `alone`
const CSS = `
:host{all:initial!important;position:fixed!important;inset:auto!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:visible!important;color-scheme:dark!important;width:auto!important;height:auto!important}
:host(:not(:popover-open)),:host::backdrop{display:none!important}
*{box-sizing:border-box;margin:0}
.box{font:14px/1.4 system-ui,sans-serif;color:${FG};background:linear-gradient(90deg,transparent,rgb(255 255 255/.55) 30%,rgb(255 255 255/.12) 72%,transparent) 0 0/100% 1px no-repeat,linear-gradient(transparent,#08090b 150px),linear-gradient(118deg,rgb(206 228 255/.12),rgb(206 228 255/.034) 34%,transparent 34.3%),linear-gradient(#121519,#08090b 90px);border-radius:14px;box-shadow:0 0 0 1px #2b3036,0 14px 44px rgb(0 0 0/.5);overflow:hidden}
.panel{position:relative;min-width:min(260px,100vw - 16px);max-width:min(370px,100vw - 16px);padding:5px}
.row{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:11px;width:100%;padding:7px 10px 7px 7px;border-radius:10px;cursor:pointer}
.row:hover,.row.on{background:${HOVER}}
.row.info{cursor:default;background:none}
.row.info .text>*{white-space:normal;overflow-wrap:anywhere}
.tile{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:9px;background:linear-gradient(#1c2025,#050607);box-shadow:inset 0 1px 0 rgb(255 255 255/.24),0 0 0 1px rgb(255 255 255/.07)}
.tile svg{width:25px;height:25px}
.tile.locked .key{transform:translateY(-9px) rotate(90deg) scale(.8);transform-origin:50px 50px;fill:#6b757f}
.text{min-width:0;flex:1}
.text b,.text span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.text b{font-weight:600}.text span{color:${DIM};font-size:12.5px}
select{position:absolute;inset:50%;width:${ALL}px;height:${ALL}px;margin:-${ALL / 2}px;visibility:hidden}
i{position:fixed;inset:0;visibility:hidden}
.toast{width:360px;max-width:calc(100vw - 24px);padding:14px;animation:in .28s cubic-bezier(.2,.8,.3,1)}
@keyframes in{from{opacity:0;transform:translateY(-10px)}}
@media (prefers-reduced-motion:reduce){.toast{animation:none}}
.head{display:flex;gap:12px;align-items:flex-start}
.head .tile{width:38px;height:38px;border-radius:10px}.head .tile svg{width:28px;height:28px}
.head .text b,.head .text span{white-space:normal;overflow-wrap:anywhere}
.head .text b{font-size:15px;line-height:1.3}
.head .text span{margin-top:2px;font-size:13px}
.x{all:unset;display:grid;place-items:center;width:30px;height:30px;margin:-4px -5px 0 0;cursor:pointer;color:${DIM};font-size:20px;line-height:1;border-radius:9px}
.x:hover{background:${HOVER};color:${FG}}
.panel .x{position:absolute;top:7px;right:7px;width:24px;height:24px;margin:0;font-size:18px;border-radius:8px}
.panel .x:hover{background:#30363d}
.panel .row:first-child{padding-right:36px}
.acts{display:flex;flex-wrap:wrap;gap:7px;margin:13px 0 0 50px}
.b{all:unset;cursor:pointer;padding:7px 13px;border-radius:9px;background:linear-gradient(#262a30,#15181b);box-shadow:inset 0 1px 0 rgb(255 255 255/.15),inset 0 0 0 1px rgb(255 255 255/.035);font-weight:600;font-size:13px}
.b:hover{background:linear-gradient(#32373e,#1e2227)}
.b.main{background:linear-gradient(#fdfefe,#cfd5db 46%,#aeb6be 54%,#dde2e7);color:#0b0d10;box-shadow:inset 0 1px 0 #fff}
.b.main:hover{background:${LIT};color:#04090c;box-shadow:inset 0 1px 0 rgb(255 255 255/.65),0 0 20px rgb(127 227 255/.4)}
.row:focus-visible,.b:focus-visible,.x:focus-visible{outline:2px solid ${LIT};outline-offset:1px}
.label{margin:13px 0 0 50px;color:${DIM};font-size:13px}
.label+.acts{margin-top:7px}
.said{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.said::before{content:attr(data-said)}
`;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = cls;
  el.append(...children);
  return el;
}

// The mark on its black tile. A locked vault shows the key turned down.
function mark(locked = false) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("aria-hidden", "true");
  for (const [d, fill, name] of [[SMALL_RING, SILVER, "ring"], [SMALL_KEY, LIT, "key"]] as const) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", fill);
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("class", name);
    svg.append(path);
  }
  const tile = h("div", locked ? "tile locked" : "tile");
  tile.append(svg);
  return tile;
}

// What stands there is for the person alone. The search of a page (window.find) looks into
// closed boxes too, but not at what is inert. A screen reader does not read that either, so
// it gets the same words from a label, or from a line that only the style sheet writes.
function quiet<T extends HTMLElement>(el: T): T {
  el.inert = true;
  return el;
}
const lines = (title: string, detail = "") =>
  quiet(h("div", "text", h("b", "", title), ...(detail ? [h("span", "", detail)] : [])));
const aloud = (...words: (string | undefined)[]) => words.filter(Boolean).join(", ");
function button(cls: string, label: string) {
  const el = h("button", cls, quiet(h("span", "", label)));
  el.setAttribute("aria-label", label);
  return el;
}

function cross(layer: Layer, run: () => void) {
  const el = h("button", "x", "\u00d7");
  el.setAttribute("aria-label", "Close");
  layer.on(el, run);
  return el;
}

const dim = (el: Element, ms: number) => el.animate({ opacity: [0.3, 0.3, 1] }, ms);

const AGAIN = 20; // times in a row that a page can take this away
const CALM = 20; // pictures with this in its place, and then those times count no more
const WIDE = 16; // px beside a finger in which the browser looks for something to press
const SWAY = 40; // px that a field can go up and down while somebody is at its list
const FRONT = 8; // times that this comes to the front again, after something else did. Less than half of `AGAIN`
const SETTLE = 100; // ms until the browser says of what has just come in that it is in sight
const COMES = 50; // ms in which nobody sees anything yet of a bubble of the browser
const LATE = 300; // ms that a list waits when its field is gone
const TURN = 300; // ms until the list of another program takes the place of this one, and no second press hits that

class Layer implements Drawn {
  readonly host = document.createElement("div");
  readonly root = this.host.attachShadow({ mode: __E2E__ ? "open" : "closed" });
  private readonly sheet = new CSSStyleSheet();
  // The host rule above beats any style the page sets on the host, and any that
  // is set from here, so the position is a rule of its own.
  private readonly spot = new CSSStyleSheet();
  private readonly mute = document.createElement("select"); // nobody sees it
  private readonly all = document.createElement("i"); // nor this, which covers the whole page
  // Whether that is a frame of which nothing is in sight. The browser paints nothing of it then. It only says so when that
  // changes, so this asks anew each time that a list comes in, and knows nothing without one.
  gone = false;
  private readonly sight = new IntersectionObserver((said) => {
    const { isIntersecting, boundingClientRect } = said.at(-1)!;
    this.gone = !isIntersecting && boundingClientRect.width > 0;
  });
  private at: [across: string, top: number] = ["left:0", 0];
  private zoom = 1; // makes up for that of the page
  private rule = "";
  private where: () => Element | null = () => null; // around which it has to stand
  private left = AGAIN;
  private raised = 0; // how often it came to the front again
  private moved = 0; // when it last was on its way in. The browser says only a little later that it is in sight
  private pictures = 0; // since it was put there
  private pressed = 0; // how many presses the browser had counted then
  private fields: Element[] = []; // of the dialog in which it stands
  private quick = false; // it went before anybody could see it
  private bad = 0; // how often it went like that since somebody pressed something. Half as bad: a field went with it
  private readonly strict = new WeakSet<Element>(); // dialogs that let nothing in
  // A page can draw its dialog anew, or take out of it what it does not know. So this goes back at once,
  // and in the end to where it is in any other page. Where a page answers each time, sooner or later,
  // what somebody has written there is gone each time. Somebody who wants to be rid of this gets that.
  private readonly taken = new MutationObserver(() => {
    if (this.host.parentNode) return;
    this.quick = this.pictures < 2;
    this.back();
  });
  private watch: Watch | undefined;
  private readonly runs = new WeakMap<Element, (event: Event) => void>();
  private down: { el?: Element | null; meant?: boolean } = {};
  near = false; // somebody has brought the mouse here, or chooses with the keys, and does not scroll
  private blind = true; // what the browser says may lie above this, without a word to CTRL
  private took = 0; // when something last took the place of that
  private away = false; // since then nobody was at this. In a frame they can be somewhere around it

  constructor(private readonly hand: Hand, readonly list = false) {
    this.sheet.replaceSync(CSS);
    hand.drawn.push(this);
  }

  get open() {
    return this.host.isConnected;
  }

  used = () => this.open && (this.list || this.near);

  show(content: HTMLElement, where: () => Element | null, each = () => this.place()) {
    this.root.replaceChildren(content, this.mute, this.all);
    [this.blind, this.away, this.raised] = [true, false, 0];
    flip(this.host, false); // a dialog that opens once more comes in front of what was there
    this.where = where;
    this.stand();
    this.watch?.stop();
    this.watch = new Watch(content, false, () => {
      if (!chrome.runtime?.id) return this.hide(); // after an update nobody answers to this one
      if (++this.pictures > CALM) this.left = AGAIN;
      // What comes to the front of a page brings a screen of its own along, out of sight. That lies above all that
      // was there before, and as long as it does, no press on this counts.
      if (content.getAnimations().length) this.moved = performance.now();
      else if (this.watch!.covered > this.moved + SETTLE && this.raised < FRONT) {
        this.raised++;
        flip(this.host, false);
      }
      if (!this.whole()) {
        this.back();
        this.watch!.anew(performance.now()); // nobody knows what somebody saw of it
      }
      each(); // a page can make this as small as a dot
      const now = performance.now();
      if (this.hand.idle(now)) [this.near, this.away] = [false, true]; // so this rests, too
      if (this.used() && now - this.took > COMES) this.alone(now);
    });
  }

  // What the browser says of a field lies above this. It has one bubble, so one for this takes its place, and is
  // gone before anybody sees it. The page hears nothing of that, and the cursor stays where it is. Once the browser
  // has spoken, that can come back at any time, but slowly, and this takes its place again before anybody sees it.
  // Nobody hears that it speaks of a field in a shadow root or in a frame. So where nothing moves, a list always
  // takes that place, as long as somebody is there.
  // The browser also brings the one for this into sight, and moves whatever somebody has zoomed in on for that, or
  // the pages around a frame. It leaves alone what covers all of a page. In a frame that does not help. So there this
  // happens only once the browser has spoken, in the middle of the list, when most of that is in sight. And while
  // nobody is at it, only once for each time that the browser speaks. Else they could not go on in those pages.
  // The same goes for any page in which nobody does anything for long, because this is a lot of work.
  // After that nobody knows what they saw here.
  private alone(then: number) {
    const [first, spoke] = [this.blind, this.hand.says() || (this.list && ALL > 0)];
    if (!first && !spoke) return;
    if (spoke) {
      if (!ALL) this.away ||= !this.near && !this.hand.here();
      if ((!ALL && this.watch!.clear === Infinity) || (this.away && !this.near && !this.hand.news() && (!ALL || this.hand.idle(then)))) return; // and then no press counts
    }
    if (ALL || spoke) {
      this.mute.setCustomValidity("-");
      this.mute.reportValidity();
      this.mute.setCustomValidity("");
    }
    if (this.hand.hush(first, !this.list) || (spoke && this.away)) this.watch!.anew(then);
    [this.blind, this.away, this.took] = [false, false, then];
  }

  // Whether it is in front of everything, where nothing around it counts, and has its own look. A page can close it.
  // The browser forgets the look of what goes to another document, and then the page can give it one.
  private whole = () => this.host.matches(":popover-open") && this.root.adoptedStyleSheets.length > 0;

  // A dialog of the page can leave nothing else to press, and a popover closes when somebody presses
  // anything outside of it. So this goes into that one, and whatever the page does to its looks, this
  // stays above it, as large as ever. One with a shadow root may show nothing but what is in there.
  private stand(): boolean {
    const box = this.where();
    if (!box) return false;
    const page = document.documentElement;
    const goal = () => (this.left <= AGAIN / 2 || this.strict.has(box) ? page : (shadowOf(box) ?? box));
    if (this.host.parentNode === goal() && this.whole()) return false;
    const went = this.quick ? 1 : this.fields.some((one) => !one.isConnected) ? 0.5 : 0; // some pages do that for reasons of their own
    this.bad = this.pressed === (this.pressed = presses()) ? this.bad + went : 0;
    if (this.bad > 2.5) this.strict.add(box);
    const into = goal();
    [this.pictures, this.near, this.quick, this.fields] = [0, false, false, into === page ? [] : allIn(box, "input, textarea")];
    if (this.host.parentNode !== into) Node.prototype.appendChild.call(into, this.host); // some pages draw everything anew when something comes in
    this.root.adoptedStyleSheets = [this.sheet, this.spot]; // which works only in this document
    // Where a page has written itself anew, the browser has forgotten who listens, also in here. Else they are there already.
    for (const name of ["pointermove", "pointerleave", "wheel"]) this.host.addEventListener(name, this.comes, { passive: true });
    if (!ALL) for (const name of ["wheel", "pointercancel", "keydown"]) addEventListener(name, this.scrolls, true);
    this.root.addEventListener("click", this.keyed);
    this.root.addEventListener("pointerover", this.hand.crosses);
    if (this.host.popover !== "manual") this.host.popover = "manual"; // top layer, above any page
    flip(this.host, true); // where the page takes it out before that happens, it comes back with the next picture
    this.place();
    this.taken.disconnect();
    this.taken.observe(into, { childList: true });
    this.unsee();
    if (this.list) this.sight.observe(this.all);
    // In a dialog a page can lead somebody in here with Tab, and show them a cursor of its own elsewhere. What
    // they type would press this then. A list never takes the cursor.
    for (const el of this.root.querySelectorAll<HTMLElement>("button")) el.tabIndex = into === page && !this.list ? 0 : -1;
    return true;
  }
  private back() {
    if (--this.left > 0) this.again();
    else this.hide();
  }
  // It comes in only once.
  again() {
    if (this.stand()) (this.root.firstElementChild as HTMLElement).style.animation = "none";
  }

  place(across = this.at[0], top = this.at[1]) {
    this.at = [across, top];
    // Only this itself says it for sure. In what is around it a field can answer for the number, and what has no place of its own gives none.
    const now = this.host.currentCSSZoom;
    if (Math.abs(now - 1) > 0.001) this.zoom /= now;
    const rule = `:host{${across}!important;top:${Math.round(top)}px!important;zoom:${this.zoom}!important}`;
    if (rule !== this.rule) this.spot.replaceSync((this.rule = rule));
  }

  hide() {
    this.watch?.stop();
    this.taken.disconnect();
    this.unsee();
    this.host.remove();
  }
  private unsee() {
    this.sight.disconnect();
    this.gone = false;
  }

  // Whether this counts. If not, what somebody pressed goes dark until it would.
  counts = (event: Event, el: Element) => {
    if (!event.isTrusted || !this.watch || !this.whole()) return false;
    this.watch.look(event.timeStamp); // where it was pressed is where it was painted
    this.place(); // and that was as large as ever. A page can make it as small as a dot again, right before each picture
    this.watch.look(event.timeStamp);
    this.near = true;
    this.alone(event.timeStamp);
    const [press, { shown, clear }] = [this.hand.behind(event), this.watch];
    const meant = this.hand.meant(press, shown, clear);
    if (!meant) dim(el, this.hand.pause(press, shown));
    return meant;
  };

  on(el: HTMLElement, run: (event: Event) => void) {
    this.runs.set(el, run);
  }
  private comes = ({ type }: Event) => {
    this.near = type === "pointermove";
    this.blind ||= !this.near;
  };
  // With the wheel, with a finger or with a key.
  private scrolls = ({ type, key }: Event & { key?: string }) => {
    if (type !== "keydown" || /^Page/.test(key!)) [this.near, this.away] = [false, true];
  };
  // What somebody presses comes from the hand. This is for a click with a key, or by a screen reader.
  private keyed = (event: Event) => {
    event.stopPropagation();
    const el = (event.target as Element).closest("button");
    if (el && !(event as PointerEvent).pointerType && this.counts(event, el)) this.runs.get(el)?.(event);
  };

  private pointed = (event: MouseEvent): Element | null => {
    const { clientX: x, clientY: y } = event;
    const at = this.root.elementFromPoint(x, y);
    const el = this.root.contains(at) ? at : null;
    // A finger is wide. So the browser gives it the nearest of what somebody can press, and that can be a little beside the place.
    if (el?.closest("button, .row") || (event as PointerEvent).pointerType !== "touch" || (!el && !event.composedPath().includes(this.host))) return el;
    const far = (one: Element) => {
      const { left, top, right, bottom } = one.getBoundingClientRect();
      return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    };
    const [near] = [...this.root.querySelectorAll("button")].sort((a, b) => far(a) - far(b));
    return near && far(near) <= WIDE ? near : el;
  };
  // Out of a shadow root of the page comes only the name of what holds that. A page that holds the
  // mouse, out of sight, gets every press at the place where that was.
  under = (event: MouseEvent) => {
    let at: Node = this.host;
    for (let root = at.getRootNode(); root instanceof ShadowRoot; root = at.getRootNode()) at = root.host;
    return event.target === at && !document.pointerLockElement && this.pointed(event) !== null;
  };
  // What was in sight when the button went down decides, and where that was. A slow page may take
  // its time then, and some keep that half of a press to themselves.
  hear = (event: Event) => {
    if (!(event instanceof MouseEvent)) return; // after a finger comes the same as from a mouse
    if (event.type === "mousedown") event.preventDefault(); // the field keeps the focus, or else the list would close under the pointer
    const el = this.pointed(event)?.closest("button");
    const run = el && this.runs.get(el);
    if (event.type === "pointerdown") this.down = { el, meant: Boolean(run) && this.counts(event, el!) };
    if (!run || event.type !== "click") return;
    if (this.hand.kept() ? this.counts(event, el) : this.down.meant && this.down.el === el) run(event);
  };
}

// What is in this place, which is within the notice.
const SPOT = 50; // px from the corner
const atSpot = (root: Document | ShadowRoot) => root.elementFromPoint(innerWidth - SPOT, SPOT);
// The dialog in front of everything else in this page, or what fills the screen. In that place is the
// dialog, or what the browser draws behind it. Where there is nothing behind it, it is the last one.
const MODAL = ":modal:not(video, canvas, img, svg, iframe, object, embed)"; // those can hold nothing
function inFront(): Element | null {
  let el = atSpot(document);
  for (let root = el && shadowOf(el); root; root = el && shadowOf(el)) {
    const inner = atSpot(root);
    if (!inner || inner === el) break;
    el = inner;
  }
  return boxOf(el, MODAL) ?? [...document.querySelectorAll(MODAL)].at(-1) ?? document.documentElement;
}

export interface Row {
  title: string;
  detail?: string;
  locked?: boolean;
  run?: (event: Event) => void;
}

export class Panel {
  private readonly layer: Layer;
  private rows: { el: HTMLElement; run: (event: Event) => void }[] = [];
  private index = -1;
  private field: HTMLInputElement | null = null;
  private seen = 0; // when that was last in the page
  private readonly others = new Others();

  // `leave`: somebody closed it, because they want the list of another program. `each`: for every picture in which
  // somebody can choose.
  constructor(private readonly hand: Hand, private readonly leave: () => void, private readonly each: () => void) {
    this.layer = new Layer(hand, true);
  }
  get open() {
    return this.layer.open;
  }
  get anchor() {
    return this.field;
  }

  show(field: HTMLInputElement, rows: Row[]) {
    if (!rows.length) return this.hide();
    this.field = field;
    this.index = -1;
    this.rows = [];
    const box = h("div", "box panel");
    for (const row of rows) {
      const el = h(row.run ? "button" : "div", row.run ? "row" : "row info");
      if (!row.run) el.setAttribute("role", "note");
      el.setAttribute("aria-label", aloud(row.title, row.detail));
      el.append(mark(row.locked), lines(row.title, row.detail));
      if (row.run) {
        const run = row.run;
        this.layer.on(el, run);
        this.rows.push({ el, run });
      }
      box.append(el);
    }
    box.append(cross(this.layer, () => {
      this.hide();
      this.leave();
      setTimeout(() => isA(field, ":focus") && this.others.turn(field), TURN);
    }));
    this.others.start(performance.now());
    // A dialog can still be on its way when its first field gets the cursor, so the list goes along.
    this.layer.show(box, () => (field.isConnected ? (boxOf(field) ?? document.documentElement) : null), () => {
      this.others.wait(field, performance.now());
      this.move();
      if (this.rows.length) this.each();
    });
    this.move();
  }

  private move() {
    if (!this.field) return;
    // A page can draw its form anew because of the list, and once more whenever that comes back. So it stays for the next field.
    const now = performance.now();
    if (this.field.isConnected) this.seen = now;
    else if (this.open && now - this.seen < LATE) return;
    const at = this.field.getBoundingClientRect();
    if (!this.open || !this.field.isConnected || at.bottom < 0 || at.top > innerHeight || !at.width) return this.hide();
    if (this.hand.says(this.field)) return this.hide(); // what the page says itself stays, until somebody presses the field
    const box = this.layer.root.firstElementChild!.getBoundingClientRect();
    const [above, below] = [at.top - box.height - 6, at.bottom + 6];
    const left = Math.round(Math.max(8, Math.min(at.left, innerWidth - box.width - 8)));
    // Many cards go up a little under the mouse, and down again when that goes to the list. Some sway all
    // the time. Where somebody is about to choose, the list stays, or that would not count.
    const stays = (top: number) => Math.hypot(left - box.left, top - box.top) < SWAY;
    if ((this.index >= 0 || this.layer.near) && (stays(above) || stays(below))) this.layer.place();
    else this.layer.place(`left:${left}px`, below + box.height > innerHeight && above > 0 ? above : below);
  }

  // Arrow keys choose, Enter confirms only after a choice was made. `wanted`: somebody went
  // to this field. Where a page brought the list up, they may press keys for the page.
  key(event: KeyboardEvent, wanted: boolean): boolean {
    if (!this.open || !this.rows.length) return false;
    if (event.key === "Escape") {
      this.hide();
      return true;
    }
    if (!wanted) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;
      this.index = (this.index + step + this.rows.length) % this.rows.length;
      this.layer.near = true;
      this.rows.forEach(({ el }, i) => el.classList.toggle("on", i === this.index));
      return true;
    }
    if (event.key === "Enter" && this.index >= 0) {
      const { el, run } = this.rows[this.index]!;
      if (this.layer.counts(event, el)) run(event);
      return true;
    }
    return false;
  }

  // The pages around a frame say that it takes a second look.
  wait() {
    for (const { el } of this.rows) dim(el, 2 * GLANCE);
  }

  hide() {
    this.layer.hide();
    this.others.stop();
    this.field = null;
    this.rows = [];
  }
}

export class Notice {
  private readonly layer: Layer;
  private now = ""; // what it shows
  private timer: ReturnType<typeof setTimeout> | undefined;
  private rounds: ReturnType<typeof setInterval> | undefined;

  constructor(hand: Hand) {
    this.layer = new Layer(hand);
  }

  show(toast: Toast, act: (event: Event, action: Action | "expires", value?: string) => void) {
    const same = this.now === (this.now = [toast.token, toast.title, toast.detail, toast.until].join("\n"));
    if (same && this.layer.open) return; // a page that has changed hears of it once more, and somebody can be about to press it
    const close = cross(this.layer, () => this.hide());
    const question = "When does it expire?";
    const said = h("div", "said");
    said.dataset.said = aloud(toast.title, toast.detail, toast.expiry && question);
    const box = h("div", "box toast", h("div", "head", mark(), lines(toast.title, toast.detail), close), said);
    box.setAttribute("role", "status");
    if (toast.expiry) {
      box.append(quiet(h("div", "label", question)));
      const row = h("div", "acts");
      const { usual } = toast.expiry;
      const spans = [...new Set([30, 60, 90, 365, ...(usual ? [usual] : [])])].sort((a, b) => a - b);
      for (const days of [...spans, 0]) {
        const text = !days ? "Never" : days % 365 ? `${days} days` : days === 365 ? "1 year" : `${days / 365} years`;
        const b = button(days && days === usual ? "b main" : "b", text);
        this.layer.on(b, (event) => {
          act(event, "expires", String(days));
          this.hide();
        });
        row.append(b);
      }
      box.append(row);
    }
    if (toast.actions.length) {
      const row = h("div", "acts");
      for (const { id, label } of toast.actions) {
        const b = button(["save", "replace", "renew", "ask"].includes(id) ? "b main" : "b", label);
        this.layer.on(b, (event) => {
          act(event, id);
          this.hide();
        });
        row.append(b);
      }
      box.append(row);
    }
    this.layer.show(box, inFront);
    this.layer.place("right:clamp(12px,100vw - 376px,16px)", 16); // from the right, so that it stays when the window gets narrower
    clearTimeout(this.timer);
    clearInterval(this.rounds);
    this.timer = setTimeout(() => this.hide(), Math.max(1500, toast.until - Date.now()));
    // A dialog can open now, or the one in which this stands closes or goes away with it.
    this.rounds = setInterval(() => {
      const { host, root } = this.layer;
      if (!host.parentNode) this.hide();
      else if (!root.contains(atSpot(root))) this.layer.again();
    }, 250);
  }

  hide() {
    clearTimeout(this.timer);
    clearInterval(this.rounds);
    this.layer.hide();
  }
}

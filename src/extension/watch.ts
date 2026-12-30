// Where something is on the screen, and since when. A hostile page can make it transparent,
// cover it or take it somewhere else, then lure a click. This serves what CTRL draws in a
// page (overlay.ts), and the frames through which a list is seen (robots.ts).

export const GLANCE = 500; // ms that somebody needs to see what they are about to press
const SILENCE = 200; // ms without an answer. Somebody may have seen something else, and pressed that
const SLIP = 6; // px that something may move and still be in its place

type Sight = IntersectionObserverEntry & { isVisible?: boolean };
// As far as a page can know. A small window can move itself, and one that fills the screen
// can stop doing so.
const onScreen = ({ x, y, width, height }: DOMRectReadOnly) =>
  new DOMRect(x + screenX + outerWidth - innerWidth, y + screenY + outerHeight - innerHeight, width, height);
const same = (a: DOMRectReadOnly, b: DOMRectReadOnly) =>
  (["left", "top", "right", "bottom"] as const).every((side) => Math.abs(a[side] - b[side]) <= SLIP);

// The browser itself says whether it is really in sight and where it was painted, so it is
// asked for every picture that it paints. It does not know of an animation that goes on without
// the page, which can still cover this. Of a frame only the place counts: what is in there looks
// after itself.
export class Watch {
  shown = performance.now(); // when it came to where it is now
  clear = Infinity; // since when the browser confirms that the person really sees it there
  covered = 0; // when it was asked last, if it said then that something can lie above this
  private heard = this.shown; // when the browser answered last
  private place: DOMRectReadOnly | undefined;
  private focused = document.hasFocus(); // whether no other window is in use
  private next = 0;
  private readonly watcher = new IntersectionObserver(
    (answers) => this.hear(answers),
    { trackVisibility: true, delay: 100, threshold: 0.9 } as IntersectionObserverInit, // it takes no less than 100, and heeds it only between two changes
  );

  constructor(
    readonly el: Element,
    private readonly frame = false,
    private readonly each = () => {}, // for every picture
  ) {
    this.ask();
  }

  // A page can keep any timer from its turn, and have this in sight or in its place only when
  // that one comes. But no new picture is painted before this has asked.
  private ask() {
    this.hear(this.watcher.takeRecords()); // the browser forgets them with the next line
    this.watcher.unobserve(this.el);
    this.watcher.observe(this.el);
    cancelAnimationFrame(this.next);
    this.next = requestAnimationFrame(() => {
      this.ask();
      this.each(); // last, because it can stop this
    });
  }

  private hear(answers: Sight[]) {
    for (const { time, boundingClientRect, isIntersecting, isVisible } of answers) {
      const at = onScreen(boundingClientRect);
      if (this.changed(at)) this.anew(time);
      else if (time - this.heard > SILENCE) this.clear = Infinity;
      this.place ??= at;
      this.heard = time;
      if (!this.frame && (!isIntersecting || isVisible === false)) this.anew(time);
      else if (this.clear === Infinity) this.clear = time;
      this.covered = isIntersecting && isVisible === false ? time : 0;
    }
  }

  // It is somewhere else now, or somebody comes back from another window. That one can have
  // been right above it, and gone away between two clicks.
  private changed(at: DOMRectReadOnly): boolean {
    const away = !this.focused;
    this.focused = document.hasFocus();
    return (away && this.focused) || (this.place !== undefined && !same(this.place, at));
  }

  // What was seen before counts no more.
  anew(shown: number) {
    [this.shown, this.clear, this.place] = [shown, Infinity, undefined];
  }

  // Brings it up to date for something that happened then. A page can stand still until
  // somebody presses, so that nobody hears what it showed meanwhile. Or it can move this in
  // the very last moment. It can also call off what waits for the next picture, so this asks anew.
  look(then: number) {
    this.ask();
    if (this.changed(onScreen(this.el.getBoundingClientRect()))) this.anew(then);
    else if (then - this.heard > SILENCE) this.clear = Infinity;
  }

  stop() {
    this.watcher.disconnect();
    cancelAnimationFrame(this.next);
  }
}

// How to get to this frame from the top of its tab, by the number of each one on the way.
// One in a closed box has no number.
export function way(): number[] {
  const all: number[] = [];
  for (let view: Window = window; view !== view.parent; view = view.parent)
    all.unshift(Array.from({ length: view.parent.length }, (_, i) => view.parent[i]).indexOf(view));
  return all;
}

// Whoever holds a frame can move it under the mouse, and in there nothing tells. So each page
// around a list watches the frame that leads to it, for a minute whenever it is asked, and says
// for how many ms that one has stood still. Nothing: the way does not go through here.
let held: Watch | undefined;
let over: ReturnType<typeof setTimeout> | undefined;
let through = false; // whether the way to the last list that asked goes through here
export const leads = (frame: Element) => through && held?.el === frame;
export function holds(to: number[]): number | undefined {
  const mine = way();
  const next = window[to[mine.length] ?? -1];
  through = false;
  if (!next || to.includes(-1) || mine.some((number, i) => number !== to[i])) return undefined;
  const el = [...document.querySelectorAll<HTMLIFrameElement>("iframe, frame, object")].find((one) => one.contentWindow === next);
  if (!el) return undefined;
  if (held?.el !== el) {
    held?.stop();
    held = new Watch(el, true);
  }
  clearTimeout(over);
  over = setTimeout(() => {
    held?.stop();
    held = undefined;
  }, 60_000);
  through = true;
  const now = performance.now();
  held.look(now);
  return Math.max(0, now - held.clear);
}

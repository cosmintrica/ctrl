// What somebody pressed while no page heard of it. A page can learn from the browser that a press is on its way,
// bring a frame there and take it away again in that very press. Nobody around hears of the one or the other. But with
// each layout shift the browser says when somebody last pressed a button or a key, anywhere in a page and in all the
// frames that share its process, whether they are still there or not. So this moves a spot that nobody can see.

const STEP = 100; // ms from one move to the next, at the very least
const STILL = 150; // ms more than that without a word from the browser. Somebody can have pressed something meanwhile
const WAIT = 250; // ms for the next word. A page can be busy
const LONG = 2_000; // ms after which nobody wants to know it any more
const AGAIN = 9; // times that a page can take the spot out until it is left alone

// When somebody pressed something, let a button go or took the finger away. And whether the browser had said nothing for a
// while before that: it only ever tells of the last one, and a page can keep it from painting until then.
export type Input = [at: number, dark: boolean];
type Shift = PerformanceEntry & { lastInputTime: number };
type Place = { readonly root: ShadowRoot };

// A drawing can have a page of its own, and there an element is of no kind unless somebody says which.
const make = (name: string) => document.createElementNS("http://www.w3.org/1999/xhtml", name) as HTMLElement;

export class Felt {
  private readonly host = make("div");
  private readonly spot = make("i");
  private next: ReturnType<typeof setTimeout> | undefined;
  private step = STEP;
  private moves = 0;
  private moved = 0; // when it did last
  private over = 0; // when nobody wants to know it any more
  private told = 0; // when the browser said something last. While a button is down it says nothing
  private last = 0; // the last one that it told of
  private wants: (() => void) | undefined;
  private list: Place | undefined;
  private from = 0; // since when somebody can have pressed something that counts
  private puts = 0; // how often the spot was put into the page since then
  readonly at: Input[] = []; // those of which this page has not heard
  private readonly shifts = new PerformanceObserver((some) => this.hear(some.getEntries() as Shift[]));

  // `gone`: whether this is a frame of which nothing is in sight.
  constructor(private readonly knows: (...one: Input) => boolean, private readonly gone: () => boolean) {
    const [root, sheet] = [this.host.attachShadow({ mode: "closed" }), new CSSStyleSheet()];
    // Behind everything. In front of a frame, the browser would no longer say that what is in there is in sight.
    sheet.replaceSync(":host{all:initial!important;position:fixed!important;inset:0 auto auto 0!important;z-index:-9999999!important;pointer-events:none!important}:host(.in){position:absolute!important;left:20px!important}i{position:absolute;border:2px solid transparent;forced-color-adjust:none}");
    root.adoptedStyleSheets = [sheet];
    root.append(this.spot);
  }

  // `from`: since when somebody can have pressed something that counts, so no silence before that does. `list`: the one of
  // this page. The spot lies in that, behind what it shows, so nothing new comes into the page. Some draw everything anew then.
  keep(from: number, step = STEP, list?: Place) {
    const now = performance.now();
    [this.over, this.step, this.list] = [now + LONG, Math.max(step, STEP), list];
    if (from > this.from + 9) [this.from, this.puts] = [from, 0]; // the clocks of two pages differ a little
    this.told = Math.max(this.told, from);
    if (!this.next) this.shifts.observe({ type: "layout-shift" });
    if (this.host.parentNode !== this.into || now - this.moved > 2 * this.step) this.move(); // a page can call off the timer
  }
  private get into(): ParentNode | null {
    return this.list?.root ?? document.documentElement;
  }
  // The spot itself stays, so that a page sees it come only once.
  rest() {
    clearTimeout(this.next);
    this.next = undefined;
    this.moved = 0;
    this.shifts.disconnect();
  }
  stop() {
    this.rest();
    this.host.remove();
  }

  private move = () => {
    this.moved = performance.now();
    if (this.moved > this.over) return this.rest();
    // It says nothing then, and nobody can press anything here. But of a page that stood still meanwhile, nobody knows for how long.
    if (this.gone() && this.moved - this.told < this.step + STILL) this.told = this.moved;
    const { into } = this;
    if (this.host.parentNode !== into && (this.list || this.puts++ < AGAIN)) {
      this.host.className = this.list ? "in" : "";
      into?.append(this.host);
    }
    this.spot.style.top = `${9 * (this.moves++ % 5)}px`; // less than 3 would not count, and two moves for one picture have to add up
    clearTimeout(this.next);
    this.next = setTimeout(this.move, this.step);
  };

  private hear(all: Shift[]) {
    for (const { startTime, lastInputTime: at } of all) {
      const dark = at - this.told > this.step + STILL;
      if (at > this.last && !this.knows(at, dark) && this.at.push([at, dark]) > 50) this.at.shift();
      this.last = Math.max(this.last, at);
      this.told = Math.max(this.told, startTime);
    }
    this.wants?.();
  }

  // Whether the browser says something now.
  async asks(): Promise<boolean> {
    const from = performance.now();
    while (this.told <= from && performance.now() - from < WAIT) {
      this.move();
      await new Promise<void>((done) => {
        this.wants = done;
        setTimeout(done, 20);
      });
    }
    return this.told > from;
  }
}

// Another extension that keeps passwords, such as iCloud Passwords, has a list for the same field. One over the
// other, nobody can tell whose is whose. So theirs waits while the one of CTRL is there, and whoever closes that
// one gets theirs. The list of the browser itself is another matter, see `hold` in forms.ts.
import { isA, isIn, shadowOf } from "./forms";

const TIMES = 12; // that one can come back while the list of CTRL is there
const OPENS = 1500; // ms in which one opens in the page around a frame, where nobody sees it from here
const WORD = 150; // ms from one word to the next then
const BESIDE = 50; // px from the field
const WIDE = 100; // px, and what others draw in a field is smaller

// Such a list is a page of that extension, in a frame that lies above everything else. Never a form: its fields
// can have the names of all that is asked here.
const OPEN = ":popover-open:not(form)";
const isTheirs = (el: HTMLElement) => isA(el, OPEN) && [...(shadowOf(el) ?? el).querySelectorAll("iframe")].some(({ src }) => /^[a-z-]+-extension:/.test(src));
function covers(el: HTMLElement, field: Element): boolean {
  const [a, b] = [el.getBoundingClientRect(), field.getBoundingClientRect()];
  const gap = Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
  // The login can be in such a thing itself, and then another extension can have its sign in there.
  return a.width >= WIDE && gap < BESIDE && getComputedStyle(el).visibility === "visible" && !isIn(field, el);
}
// The page can hear of it first, and take that out before it happens.
export function flip(el: HTMLElement, on: boolean) {
  try {
    el.togglePopover(on);
  } catch {}
}
const framed = window !== window.top;

export class Others {
  private since = 0; // when the list of CTRL came
  private told = 0;
  private times = 0;
  private away: HTMLElement[] = []; // those that do not listen
  private front = new Set<HTMLElement>(); // what is in front of the page. A look through all of a large one takes too long for each picture
  private readonly came = ({ target }: Event) => void (target instanceof HTMLElement && this.front.add(target));

  start(now: number) {
    [this.since, this.told, this.times] = [now, 0, 0];
    this.front = new Set(document.querySelectorAll<HTMLElement>(OPEN));
    addEventListener("beforetoggle", this.came, true); // again each time: a page that writes itself anew takes that away
  }
  stop() {
    removeEventListener("beforetoggle", this.came, true);
    this.front.clear();
  }

  // Comes before each picture, so nobody sees them. One that hears that something has scrolled closes its list
  // itself, and from then on leaves the keys alone. iCloud Passwords would keep Enter from the page.
  wait(field: Element, now: number) {
    const all = this.times < TIMES ? [...this.front].filter((el) => isTheirs(el) && covers(el, field)) : [];
    if (all.length) this.times++;
    else if (!framed || now - this.since > OPENS || now - this.told < WORD) return;
    this.told = now;
    field.dispatchEvent(new Event("scroll"));
    for (const el of all)
      if (covers(el, field)) {
        flip(el, false);
        this.away = [...this.away.filter((one) => one.isConnected && one !== el), el];
      }
  }

  // Somebody wants theirs. One opens its list when the cursor comes, so it hears of that again.
  turn(field: Element) {
    for (const el of this.away.splice(0)) flip(el, true);
    field.dispatchEvent(new FocusEvent("focusin", { bubbles: true, composed: true }));
  }
}

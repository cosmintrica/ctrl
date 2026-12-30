// Stands in for another extension that keeps passwords. What it does is what iCloud Passwords 3.4 did when that was
// measured: a list of its own under the field with the cursor, in front of everything, which takes the keys for as long
// as it is there. What comes after the # in the address makes it another one: "deaf" does not hear that something has
// scrolled, "stubborn" also comes back each time, "icon" has something small in the field, and "note" one far away.
const outer = window === window.top;
const way = location.hash.slice(1);
const EXTRA = { icon: [24, 24], note: [300, 60] }[way];
const deaf = way === "deaf" || way === "stubborn";
let field; // that its list is for
let asked; // the field that it wants one for
let box;
let shows; // when somebody sees it
let closed = 0; // how often somebody else closed that

function draw({ left, top, frame }) {
  box?.remove();
  const around = frame && document.querySelector("iframe").getBoundingClientRect();
  const [width, height] = EXTRA ?? [306, 70];
  const [x, below] = way === "note" ? [innerWidth - 320, innerHeight - 80] : way === "icon" ? [left + 100, top - 24] : [left + (around?.left ?? 0), top + (around?.top ?? 0)];
  const own = (box = document.createElement("div"));
  box.id = "other";
  box.popover = "manual";
  box.style.cssText = `position:fixed;inset:auto;left:${x}px;top:${below}px;width:${width}px;height:${height}px;margin:0;padding:0;border:0;overflow:hidden;visibility:hidden`;
  const list = document.createElement("iframe");
  list.src = chrome.runtime.getURL("list.html");
  list.style.cssText = "width:100%;height:100%;border:0";
  box.attachShadow({ mode: "open" }).append(list);
  box.addEventListener("toggle", ({ newState }) => {
    if (newState !== "closed" || !own.isConnected || own !== box) return;
    document.documentElement.dataset.closed = ++closed;
    if (way === "stubborn") own.showPopover();
  });
  document.body.append(box);
  box.showPopover();
  clearTimeout(shows);
  shows = setTimeout(() => (own.style.visibility = "visible"), 120);
}
function hide() {
  clearTimeout(shows);
  if (box) Object.assign(box.style, { visibility: "hidden", left: "-99999px" });
}
const send = (message) => (outer ? (message.draw ? draw(message.draw) : hide()) : void chrome.runtime.sendMessage(message));
if (outer) chrome.runtime.onMessage.addListener((message) => void send(message));

const writable = (el) => el instanceof HTMLInputElement && !el.readOnly && !el.disabled;
function opens(el) {
  if (deaf && field === el) return; // it believes that its list is there
  const { left, bottom } = el.getBoundingClientRect();
  asked = el;
  // It asks its own program first. The answer brings the list, whatever has happened to the field meanwhile.
  setTimeout(() => {
    if (asked !== el) return;
    field = el;
    send({ draw: { left, top: bottom + 3, frame: !outer } });
  }, outer ? 150 : 250);
}
function closes() {
  field = undefined;
  send({ hide: true });
}
document.addEventListener("focusin", ({ target }) => writable(target) && !(target.type === "password" && target.value) && opens(target));
document.addEventListener("focusout", ({ target }) => setTimeout(() => field === target && closes(), 100));
document.addEventListener("input", ({ target }) => setTimeout(() => {
  if (writable(target)) target.type === "password" && target.value ? closes() : opens(target);
}));
document.addEventListener("keydown", (event) => field && /^(Enter|ArrowDown|ArrowUp)$/.test(event.key) && event.preventDefault());
addEventListener("scroll", ({ target }) => !deaf && target.contains(field ?? null) && closes(), true);
// Whatever else comes in front of everything, this comes in front of that again.
document.documentElement.addEventListener("toggle", ({ target }) => {
  if (!field || !box || target === box) return;
  box.hidePopover();
  box.showPopover();
}, true);

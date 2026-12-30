// Runs inside a page and says in words what a thumb or an eye would trip over.
// An empty list means the screen holds: nothing sideways, nothing cut, the
// floating bar whole and on top, the end of the page above it. With a dialog open it is the
// dialog that counts, because it covers the rest.
export async function measure() {
  await Promise.allSettled(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished));
  const said = new Set();
  const wide = innerWidth;
  const high = innerHeight;
  const box = (el) => el.getBoundingClientRect();
  const seen = (el) => el.checkVisibility({ visibilityProperty: true }); // what is folded away has a place too, but nobody sees it
  const name = (el) => `"${(el.textContent || el.ariaLabel || el.id || el.type || el.className).trim().slice(0, 30)}"`;

  if (document.documentElement.scrollWidth > wide) said.add(`the page scrolls sideways, ${document.documentElement.scrollWidth} in ${wide}`);

  const dialog = document.querySelector("dialog[open]");
  if (dialog) {
    const at = box(dialog);
    if (at.left < 0 || at.right > wide || at.top < 0 || at.bottom > high) said.add("the dialog leaves the screen");
    if (dialog.scrollWidth > dialog.clientWidth) said.add("the dialog scrolls sideways");
    for (const el of dialog.querySelectorAll("button, input, select, textarea, a")) {
      if (!seen(el) || el.classList.contains("sr-only")) continue;
      el.scrollIntoView({ block: "nearest" });
      const r = box(el);
      if (!el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && !el.closest("label")) said.add(`${name(el)} in the dialog is covered`);
    }
    dialog.scrollTo(0, 0);
  }

  const bar = !dialog && document.querySelector(".tabs");
  const floating = bar && seen(bar);
  if (floating) {
    const at = box(bar);
    if (at.left < 8 || at.right > wide - 8 || at.bottom > high - 8) said.add("the bar touches the edge of the screen");
    for (const tab of bar.children) {
      const r = box(tab);
      if (r.top < at.top - 0.5 || r.bottom > at.bottom + 0.5) said.add(`${name(tab)} sticks out of the bar`);
      if (r.width < 44 || r.height < 44) said.add(`${name(tab)} is too small for a thumb`);
      if (!tab.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) said.add(`${name(tab)} is covered`);
    }
    const words = [...bar.querySelectorAll(".tab")].map((tab) => { const range = document.createRange(); range.selectNodeContents(tab.lastChild); return range.getBoundingClientRect(); });
    if (words.some((r, i) => i && r.left < words[i - 1].right + 2)) said.add("words in the bar touch each other");
  }

  const y = scrollY;
  scrollTo(0, 1e6);
  const footer = document.querySelector(".editor footer");
  const floor = floating ? box(bar).top : footer && seen(footer) ? box(footer).top : high;
  const ends = [...document.querySelectorAll(".view button, .view a, .view input, .view p, .gate button")].filter((el) => seen(el) && !el.closest(".editor footer, dialog"));
  const last = !dialog && ends.sort((x, z) => box(z).bottom - box(x).bottom)[0];
  if (last && box(last).bottom > floor + 1) said.add(`the end of the page stays hidden: ${name(last)}`);
  scrollTo(0, y);

  for (const el of document.querySelectorAll("button, input, select, textarea, a")) {
    if (!seen(el) || el.closest(".dial")) continue;
    if (box(el).height < 34 && el.type !== "checkbox") said.add(`${name(el)} is only ${Math.round(box(el).height)} high`);
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && parseFloat(getComputedStyle(el).fontSize) < 16) said.add(`an iPhone would zoom into ${name(el)}`);
  }
  for (const el of document.querySelectorAll("h1, h2, p, b, small, button, .chip")) {
    const style = getComputedStyle(el);
    if (seen(el) && el.scrollWidth > el.clientWidth + 9 && style.textOverflow !== "ellipsis" && style.display !== "inline" && !el.closest(".launch, .dial")) said.add(`${name(el)} is cut`);
  }
  return [...said];
}

// The CTRL mark, drawn from numbers so every size is exact. An open ring is the
// letter C and the dial of a safe; the key that leaves through its opening is
// also the hand of a clock. Next to T, R and L the mark is the first letter.
export const BLACK = "#08090b";
export const SILVER = "#e3e8ec";
export const LIT = "#7fe3ff"; // the one light in it

const n = (value: number) => String(Math.round(value * 100) / 100);

interface Shape {
  inner: number; // inner radius of the ring, the outer one is 47
  cut: number; // half the height of the opening
  bow: [x: number, radius: number, hole: number];
  blade: number; // half its thickness
  teeth: [x: number, width: number, length: number][];
}

function draw({ inner, cut, bow: [bx, radius, hole], blade, teeth }: Shape) {
  const outer = 47;
  const at = (r: number, dy: number) => n(50 + Math.sqrt(r * r - dy * dy));
  const ring =
    `M${at(outer, cut)} ${n(50 - cut)}A${outer} ${outer} 0 1 0 ${at(outer, cut)} ${n(50 + cut)}` +
    `H${at(inner, cut)}A${inner} ${inner} 0 1 1 ${at(inner, cut)} ${n(50 - cut)}Z`;
  const neck = n(bx + Math.sqrt(radius * radius - blade * blade));
  const low = n(50 + blade);
  const bite = teeth
    .toReversed()
    .map(([x, width, length]) => `H${n(x + width)}V${n(50 + blade + length)}H${n(x)}V${low}`)
    .join("");
  const key =
    `M${neck} ${n(50 - blade)}H${at(outer, blade)}A${outer} ${outer} 0 0 1 ${at(outer, blade)} ${low}${bite}` +
    `H${neck}A${radius} ${radius} 0 1 1 ${neck} ${n(50 - blade)}Z` +
    `M${n(bx - hole)} 50a${hole} ${hole} 0 1 0 ${2 * hole} 0a${hole} ${hole} 0 1 0 ${-2 * hole} 0Z`;
  return { ring, key };
}

// Both parts share a box of 100 by 100. The key needs the evenodd fill rule.
export const { ring: RING, key: KEY } = draw({
  inner: 33, cut: 12.5, bow: [44, 16, 6], blade: 5.6, teeth: [[61.5, 6.5, 12], [71.5, 5.5, 7]],
});
// One tooth and thicker lines for 16 to 24 pixels.
export const { ring: SMALL_RING, key: SMALL_KEY } = draw({
  inner: 32, cut: 13.5, bow: [45, 17, 6.4], blade: 6.4, teeth: [[66, 9, 12]],
});

// T, R and L in the ring's own height and weight, to its right.
export const WORD_WIDTH = 306;
export const LETTERS = (() => {
  const [top, bottom, s] = [3, 97, 15];
  const [t, r, l] = [107, 185, 260];
  const bowl = 60;
  const half = bowl / 2;
  const cx = r + 29;
  const base = top + bowl;
  const leg = r + 63;
  return (
    `M${t} ${top}H${t + 65}V${top + s}H${t + 40}V${bottom}H${t + 25}V${top + s}H${t}Z` +
    `M${r} ${top}H${cx}A${half} ${half} 0 0 1 ${cx + 6} ${n(top + half + Math.sqrt(half * half - 36))}` +
    `L${leg} ${bottom}H${n(leg - s * 1.18)}L${cx - 8} ${base}H${r + s}V${bottom}H${r}Z` +
    `M${r + s} ${top + s}V${base - s}H${cx}A${half - s} ${half - s} 0 0 0 ${cx} ${top + s}Z` +
    `M${l} ${top}H${l + s}V${bottom - s}H${l + 43}V${bottom}H${l}Z`
  );
})();

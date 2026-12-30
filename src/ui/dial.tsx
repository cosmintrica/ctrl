// The next two years on a safe dial. The top is today, the ring runs clockwise
// on a curve that gives the coming days the most room, and the key is the hand.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { describeDays } from "../core/dates";
import { KEY, RING } from "../core/mark";

export interface Dated {
  id: string;
  title: string;
  days: number;
}

const FAR = 730;
const SWEEP = 306;
const R = 118; // of the groove that holds the light

export const angleOf = (days: number) =>
  days < 0
    ? -15 - Math.min(1, Math.log10(-days) / 2.6) * 29
    : (SWEEP * Math.log(1 + Math.min(days, FAR) / 3)) / Math.log(1 + FAR / 3);
export const toneOf = (days: number) => (days <= 7 ? "late" : days <= 30 ? "near" : "calm");

const point = (r: number, angle: number) => {
  const a = (angle * Math.PI) / 180;
  return [r * Math.sin(a), -r * Math.cos(a)] as const;
};
const line = (from: number, to: number, angle: number) => {
  const [x1, y1] = point(from, angle);
  const [x2, y2] = point(to, angle);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
};

// Marks as on a slide rule: every day, then every week, then every month.
const FINE = [1, 2, 3, 4, 5, 6, 14, 21, 45, 60, 120, 150, 180, 210, 240, 270, 300, 330, 450, 540, 635, 730]
  .map((d) => line(104, 98.5, angleOf(d)))
  .join("");
const NAMED = ([[0, "today"], [7, "1 week"], [30, "1 month"], [90, "3 months"], [365, "1 year"]] as const).map(([days, text]) => {
  const angle = angleOf(days);
  const side = Math.abs(point(1, angle)[0]) > 0.3;
  const [x, y] = point(side ? 88 : 82, angle);
  return { text, angle, x, y: y + 4, anchor: !side ? "middle" : x > 0 ? "end" : "start", tick: days ? line(105, 95, angle) : "" } as const;
});
// The teeth are on the clockwise side of the key, so it hides more names there.
const covered = (ahead: number) => {
  const a = ((ahead + 540) % 360) - 180;
  return a > -20 && a < 44;
};
const GONE = `M${point(R, -47).join(" ")}A${R} ${R} 0 0 1 ${point(R, -9).join(" ")}`;

function amount(days: number): [string, string] {
  const n = Math.abs(days);
  if (!n) return ["now", ""];
  const [value, unit] = n < 60 ? [n, "day"] : n < 730 ? [Math.round(n / 30.4), "month"] : [Math.round(n / 365), "year"];
  return [String(value), `${unit}${value === 1 ? "" : "s"}${days < 0 ? " ago" : ""}`];
}

// A turned face throws light back in rays that turn with the lamp, and the pointer is the lamp.
// Only one layer turns and nothing is drawn anew, so this costs next to nothing.
function useLamp() {
  const face = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    let [frame, turned] = [0, 0];
    const move = ({ clientX, clientY }: PointerEvent) => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        const box = face.current?.getBoundingClientRect();
        if (!box) return;
        const to = (Math.atan2(clientY - box.top - box.height / 2, clientX - box.left - box.width / 2) * 180) / Math.PI / 2;
        turned += ((((to - turned) % 180) + 270) % 180) - 90; // the rays look the same after half a turn
        face.current!.style.transform = `rotate(${turned}deg)`;
      });
    };
    addEventListener("pointermove", move, { passive: true });
    return () => {
      removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, []);
  return face;
}

// Chrome, lit from above: an edge that faces the light, one that faces away from it, and
// a bar with a crease along its middle.
const EDGES: Record<string, [at: number, colour: string][]> = {
  up: [[0, "#f4f7fa"], [0.35, "#7d868f"], [0.7, "#2a2f35"], [1, "#8b949d"]],
  in: [[0, "#0a0c0e"], [0.55, "#2c3238"], [1, "#cfd6dd"]],
  bar: [[0, "#f7f9fb"], [0.28, "#c4cbd2"], [0.55, "#868f98"], [0.78, "#d5dbe1"], [1, "#5d666f"]],
  rim: [[0, "#a4adb6"], [0.5, "#565f68"], [1, "#23282d"]],
};

// What every dial has: a knurled rim, a chrome edge, and the black face that shines.
function Face({ tone = "", over, children }: { tone?: string; over?: ReactNode; children: (chrome: (edge: string) => string) => ReactNode }) {
  const face = useLamp();
  const id = useId();
  const chrome = (edge: string) => `url(#${id}${edge})`;
  return (
    <div className={`dial ${tone}`}>
      <span className="dial-body" />
      <span ref={face} className="dial-face" />
      <span className="dial-shade" />
      <svg viewBox="-150 -150 300 300" aria-hidden="true">
        <defs>
          {Object.entries(EDGES).map(([edge, stops]) => (
            <linearGradient key={edge} id={id + edge} x1="0" y1="0" x2="0" y2="1">{stops.map(([at, colour]) => <stop key={at} offset={at} stopColor={colour} />)}</linearGradient>
          ))}
        </defs>
        <circle r="145.500" className="dial-knurl" stroke={chrome("rim")} />
        <circle r="140" className="dial-rim" stroke={chrome("up")} />
        <circle r="137.500" className="dial-lip" stroke={chrome("in")} />
        {children(chrome)}
      </svg>
      {over}
    </div>
  );
}
// The light in the groove, from the top to this angle.
function Light({ to }: { to: number }) {
  const span = Math.min(360, Math.abs(to));
  const lit = { r: R, pathLength: 360, strokeDasharray: `${span} ${360 - span}`, strokeDashoffset: to < 0 ? span : 0 };
  return <><circle {...lit} className="dial-glow" /><circle {...lit} className="dial-left" /></>;
}
const Hand = ({ at, chrome }: { at: number; chrome: string }) => (
  <g className="dial-key" style={{ transform: `rotate(${at - 90}deg)` }}>
    <path d="M40 -8H104V8H96V22H84V8H76V28H63V8H40Z" fill={chrome} />
    <path d="M40 -7.400H103.400" stroke="#fff" strokeOpacity="0.8" strokeWidth="0.9" />
  </g>
);

// The door of the vault. Its key turns with every sign that somebody types, and goes all the
// way round when it opens.
const AROUND = Array.from({ length: 60 }, (_, i) => line(i % 5 ? 104 : 105, i % 5 ? 98.5 : 93, i * 6));
export function DoorDial({ open = false, typed = 0, wrong = false }: { open?: boolean; typed?: number; wrong?: boolean }) {
  const at = open ? 360 : wrong ? 0 : Math.min(342, typed * 18);
  return (
    <Face tone={wrong ? "late" : ""}>
      {(chrome) => (
        <>
          <circle r={R} className="dial-track" />
          <circle r={R} className="dial-floor" />
          <path d={AROUND.join("")} className="dial-fine" />
          <path d={AROUND.filter((_, i) => i % 5 === 0).join("")} className="dial-fine" />
          {at > 0 && <Light to={at} />}
          <path d="M0 -133V-103" className="dial-now" />
          <Hand at={at} chrome={chrome("bar")} />
          <circle r="44" className="dial-hub" stroke={chrome("up")} />
          <circle r="38.800" className="dial-well" stroke={chrome("in")} />
          <circle r="36" className="dial-lens" />
          <g className="dial-lock">
            <rect x="-13" y="-4" width="26" height="20" rx="5" />
            <path d={open ? "M-8 -4V-10A8 8 0 0 1 7 -13" : "M-8 -4V-9A8 8 0 0 1 8 -9V-4"} />
          </g>
        </>
      )}
    </Face>
  );
}

export function Dial({ items, shown, onChoose }: { items: Dated[]; shown?: Dated; onChoose?: (id: string) => void }) {
  // Without a single date the dial carries the mark.
  if (!shown)
    return (
      <Face>
        {(chrome) => <g transform="translate(-84 -84) scale(1.68)"><path d={RING} fill={chrome("up")} /><path className="mark-key" d={KEY} fillRule="evenodd" /></g>}
      </Face>
    );
  const angle = angleOf(shown.days);
  const [number, unit] = amount(shown.days);

  // Dates that would cover each other share one dot, which says how many.
  const dots: { angle: number; items: Dated[] }[] = [];
  for (const item of items) {
    const at = angleOf(item.days);
    const last = dots.at(-1);
    if (last && at - last.angle < 10) last.items.push(item);
    else dots.push({ angle: at, items: [item] });
  }

  return (
    <Face tone={toneOf(shown.days)} over={
      dots.map(({ angle: at, items: group }) => {
        const [x, y] = point(R, at);
        const here = group.some((i) => i.id === shown.id);
        const next = group[(group.findIndex((i) => i.id === shown.id) + 1) % group.length]!;
        const label = group.map((i) => `${i.title}: ${describeDays(i.days)}`).join("\n");
        return (
          <button
            key={group[0]!.id}
            type="button"
            className={`dot ${toneOf(group[0]!.days)} ${here ? "here" : ""} ${group.length > 1 ? "many" : ""}`}
            style={{ left: `${50 + x / 3}%`, top: `${50 + y / 3}%` } as CSSProperties}
            title={label}
            aria-label={label}
            tabIndex={onChoose ? 0 : -1}
            onClick={() => onChoose?.(next.id)}
          >
            <i>{group.length > 1 ? group.length : ""}</i>
          </button>
        );
      })
    }>
      {(chrome) => (
        <>
          <circle r={R} className="dial-track" />
          <circle r={R} className="dial-floor" />
          <path d={GONE} className="dial-gone" />
          <path d={FINE} className="dial-fine" />
          {NAMED.map((mark) => (
            <g key={mark.text} className={covered(mark.angle - angle) ? "dial-name hidden" : "dial-name"}>
              <path d={mark.tick} />
              <text x={mark.x} y={mark.y} textAnchor={mark.anchor}>{mark.text}</text>
            </g>
          ))}
          <Light to={angle} />
          <path d="M0 -133V-103" className="dial-now" />
          <Hand at={angle} chrome={chrome("bar")} />
          <circle r="44" className="dial-hub" stroke={chrome("up")} />
          <circle r="38.800" className="dial-well" stroke={chrome("in")} />
          <circle r="36" className="dial-lens" />
          <text className="dial-number" key={shown.id}>
            <tspan x="0" y={unit ? 7 : 11}>{number}</tspan>
            {unit && <tspan x="0" y="20" className="dial-unit">{unit}</tspan>}
          </text>
        </>
      )}
    </Face>
  );
}

// The first screen shows what CTRL is for, with invented dates.
const SAMPLE: Dated[] = [
  { id: "a", title: "OpenAI key", days: 5 },
  { id: "b", title: "Work password", days: 19 },
  { id: "c", title: "Firewall license", days: 81 },
  { id: "d", title: "Domain name", days: 306 },
];
export function DemoDial() {
  const [at, setAt] = useState(2);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setAt((n) => (n + 1) % SAMPLE.length), 2600);
    return () => clearInterval(timer);
  }, []);
  const shown = SAMPLE[at]!;
  return (
    <figure className="demo" aria-hidden="true">
      <Dial items={SAMPLE} shown={shown} />
      <figcaption key={shown.id}>For example: <b>{shown.title}</b> {describeDays(shown.days).toLowerCase()}</figcaption>
    </figure>
  );
}

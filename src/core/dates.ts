// Calendar dates are plain YYYY-MM-DD strings, so time zones never move them.
export const DAY = 86_400_000;

export function dateKey(date: Date | number = Date.now()): string {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y > 1970;
}

const dayNumber = (key: string) => Date.parse(`${key}T00:00:00Z`) / DAY;

export const daysUntil = (key: string, now: Date | number = Date.now()) =>
  Math.round(dayNumber(key) - dayNumber(dateKey(now)));

export function addDays(days: number, now: Date | number = Date.now()): string {
  const d = new Date(now);
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

const MONTHS = [
  "jan|ian", "feb", "mar", "apr", "may|mai", "jun|iun",
  "jul|iul", "aug", "sep", "oct", "nov|noi", "dec",
];
const MONTH = `(${MONTHS.join("|")})[a-zăâîșț]*\\.?`;
const monthOf = (name: string) =>
  MONTHS.findIndex((m) => new RegExp(`^(${m})`, "i").test(name)) + 1;

const make = (y: number, m: number, d: number): string | null => {
  const key = `${y < 100 ? 2000 + y : y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isDate(key) ? key : null;
};

// Reads one date out of free text, in English or Romanian.
export function parseDate(
  value: string,
  now: Date | number = Date.now(),
): string | null {
  let m = value.match(/\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
  if (m) return make(+m[1]!, +m[2]!, +m[3]!);
  m = value.match(
    new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, "i"),
  );
  if (m) return make(+m[3]!, monthOf(m[1]!), +m[2]!);
  m = value.match(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s/-]+${MONTH},?[\\s/-]+(20\\d\\d)\\b`, "i"),
  );
  if (m) return make(+m[3]!, monthOf(m[2]!), +m[1]!);
  m = value.match(/\b(\d{1,2})([./-])(\d{1,2})\2(20\d\d)\b/);
  if (m) {
    const a = +m[1]!;
    const b = +m[3]!;
    // Slashes are ambiguous. Dots and dashes are day first; so is 14/03/2027.
    if (b > 12) return make(+m[4]!, a, b);
    return a > 12 || m[2] !== "/" ? make(+m[4]!, b, a) : null;
  }
  m = value.match(
    /\b(?:in|în|peste|for)?\s*(\d{1,4})\s*(day|zi|week|săpt|sapt|month|lun|year|an)/i,
  );
  if (m) {
    const n = +m[1]!;
    const unit = m[2]!.toLowerCase();
    if (/^(day|zi)/.test(unit)) return addDays(n, now);
    if (/^(week|s)/.test(unit)) return addDays(n * 7, now);
    const d = new Date(now);
    const months = /^(year|an)/.test(unit) ? n * 12 : n;
    return dateKey(new Date(d.getFullYear(), d.getMonth() + months, d.getDate()));
  }
  return null;
}

const EXPIRY =
  /(expir(?:es?|y|ation|ing|ă|a|are)|valid (?:until|through|to)|valabil[ăa]? (?:până|pana)|renews? on|not after)/gi;

// Looks for a date only right after words like "Expires on".
export function findExpiry(
  text: string,
  now: Date | number = Date.now(),
): string | null {
  for (const match of text.matchAll(EXPIRY)) {
    const near = text.slice(match.index + match[0].length, match.index + 90);
    if (/^\W*(never|none|no expir)/i.test(near)) continue;
    const date = parseDate(near, now);
    if (date && daysUntil(date, now) > -3650 && daysUntil(date, now) < 36500)
      return date;
  }
  return null;
}

export function describeDays(days: number): string {
  if (days < -1) return `Expired ${-days} days ago`;
  if (days === -1) return "Expired yesterday";
  if (days === 0) return "Expires today";
  if (days === 1) return "Expires tomorrow";
  if (days < 60) return `Expires in ${days} days`;
  if (days < 730) return `Expires in ${Math.round(days / 30.4)} months`;
  return `Expires in ${Math.round(days / 365)} years`;
}

// Calendar file with reminders, for the phone's own calendar app.
export function toCalendar(
  entries: { id: string; title: string; date: string }[],
  now = new Date(),
): string {
  const esc = (s: string) =>
    s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CTRL//Expiry dates//EN",
    ...entries.flatMap(({ id, title, date }) => [
      "BEGIN:VEVENT",
      `UID:${id}@ctrl`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date.replace(/-/g, "")}`,
      `SUMMARY:${esc(`${title} expires`)}`,
      ...[14, 3].flatMap((days) => [
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${esc(`${title} expires in ${days} days`)}`,
        `TRIGGER:-P${days}D`,
        "END:VALARM",
      ]),
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

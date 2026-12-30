// One number for how safe the vault is, simple enough to explain in a sentence.
import type { Issue, ItemView } from "./vault";

// What an entry with this problem is still worth. Several problems: the worst.
export const WORTH: Partial<Record<Issue, number>> = {
  expired: 0,
  invalid: 0,
  breached: 0,
  exposed: 1 / 3,
  weak: 1 / 3,
  reused: 1 / 3,
  conflict: 1 / 2,
  noexpiry: 1 / 2,
  insecure: 1 / 2,
};
export const HOW =
  "Every password, key and date counts once. Leaked, rejected and expired ones count nothing, weak and reused ones and those of a hacked site a third, and undecided ones a half.";

export function healthScore(items: ItemView[]): number | null {
  const counted = items.filter((i) => !i.deletedAt && i.kind !== "codes" && (i.hasSecret || i.expires));
  if (!counted.length) return null;
  let sum = 0;
  let perfect = true;
  for (const item of counted) {
    const worth = Math.min(1, ...item.issues.map((issue) => WORTH[issue] ?? 1));
    if (worth < 1) perfect = false;
    sum += worth;
  }
  // 100 means that nothing is left to do, so rounding must not reach it.
  return perfect ? 100 : Math.min(99, Math.round((100 * sum) / counted.length));
}

export const healthWord = (score: number) =>
  score === 100 ? "Nothing to fix" : score >= 90 ? "Nearly there" : score >= 70 ? "Good, with gaps" : score >= 45 ? "Needs work" : "At risk";

// Password generation and a small, honest strength estimate.
function pick(limit: number): number {
  // Rejection sampling keeps every choice equally likely.
  const max = Math.floor(0x100000000 / limit) * limit;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0]! >= max);
  return buffer[0]! % limit;
}

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGIT = "23456789";
const SYMBOL = "!@#$%^&*-_=+?.";

export function generatePassword(length = 20, symbols = true): string {
  const sets = symbols
    ? [LOWER, UPPER, DIGIT, SYMBOL]
    : [LOWER, UPPER, DIGIT];
  const all = sets.join("");
  for (;;) {
    let out = "";
    for (let i = 0; i < length; i++) out += all[pick(all.length)];
    // Chance can also draw a word or a run. Those are drawn again.
    if (sets.every((set) => [...out].some((c) => set.includes(c))) && strengthBits(out) >= length * 4) return out;
  }
}

// Pronounceable words from random syllables: easy to say, type and remember,
// about 19 bits per word. Used to suggest a master password.
export function generatePhrase(): string {
  const consonants = "bcdfghjklmnprstv";
  const vowels = "aeiou";
  for (;;) {
    const phrase = Array.from({ length: 4 }, () =>
      Array.from(
        { length: 3 },
        () => consonants[pick(16)]! + vowels[pick(5)]!,
      ).join(""),
    ).join("-");
    if (strength(phrase) === "strong") return phrase;
  }
}

const COMMON =
  /password|parola|hello|world|iloveyou|love|iub[ie]|https?:\/\/|letmein|welcome|admin|root|user|login|master|dragon|monkey|football|sunshine|princess|secret|abc123|changeme|test|romania|bucuresti|steaua|dinamo|qazwsx|trustno1|superman|batman|google|facebook|windows|summer|winter|spring|autumn|vara|iarna|ana.?are.?mere|correct.?horse.?battery.?staple|the.?quick.?brown.?fox(?:.?jumps.?over.?the.?lazy.?dog)?|lorem.?ipsum(?:.?dolor.?sit.?amet)?/gi;
const IN_ORDER =
  /january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|ianuarie|februarie|martie|aprilie|iunie|iulie|septembrie|octombrie|noiembrie|decembrie|luni|mar[tț]i|miercuri|vineri|s[aâ]mb[aă]t[aă]|duminic[aă]|one|two|three|four|five|six|seven|eight|nine|ten|unu|doi|trei|patru|cinci|[sș]ase|[sș]apte|opt|nou[aă]|zece/gi;

// Pi and the other two that people know by heart.
const NUMBERS = /3[.,]?14159\d*|2[.,]?71828\d*|1[.,]?41421\d*/g;
// Signs that stand for a letter, as in "S3cr3t".
const LOOKS: Record<string, string> = { "@": "a", 4: "a", 0: "o", 1: "i", 3: "e", $: "s", 5: "s", 7: "t" };
const lettersOf = (text: string) => text.replace(/[@$\d]/g, (sign) => LOOKS[sign] ?? sign);

// What a hand types along the keys or the alphabet, forwards and backwards.
const LINES = [
  "01234567890-=", "qwertyuiop[]", "qwertzuiop", "azertyuiop", "asdfghjkl;'", "qsdfghjklm", "zxcvbnm,./", "yxcvbnm", "wxcvbn",
  "1qaz", "2wsx", "3edc", "4rfv", "5tgb", "6yhn", "7ujm", "8ik,", "9ol.", "0p;/", "abcdefghijklmnopqrstuvwxyz",
  "4esz", "5rdx", "6tfc", "7ygv", "8uhb", "9ijn", "0okm", "plm", "okn", "ijb", "uhv",
  "147", "258", "369", "159", "357", // the number pad
].flatMap((line) => [line, [...line].reverse().join("")]);
const piecesOf = (length: number) => new Set(LINES.flatMap((line) => [...line].map((_, i) => line.slice(i, i + length)).filter((piece) => piece.length === length)));
const [THREE, FOUR] = [piecesOf(3), piecesOf(4)];
// Where each key is. Every row stands half a key further to the right than the one above.
const PLACES = new Map(["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"].flatMap((row, y) => [...row].map((key, x) => [key, [x + y / 2, y]] as const)));
function touch(a = "", b = "") {
  const [[ax, ay] = [], [bx, by] = []] = [PLACES.get(a), PLACES.get(b)];
  return a !== b && Math.hypot(ax! - bx!, ay! - by!) < 1.2; // not a number is not less
}

// Puts one sign in the place of each such run, also where two of them take turns as in
// "1q2w3e4r", where three keys follow three others as in "qweasdzxc", or where a finger goes
// from key to key. Shift hides none of them.
function withoutRuns(password: string, count: (worth: number) => string): string {
  const keys = password.replace(/[A-Z]/g, (letter) => letter.toLowerCase()).replace(/[!@#$%^&*()]/g, (sign) => "1234567890"["!@#$%^&*()".indexOf(sign)]!);
  const block = (i: number) => THREE.has(keys.slice(i, i + 3));
  const inTurn = (i: number) => THREE.has(`${keys[i]}${keys[i + 2]}${keys[i + 4]}`);
  let out = "";
  for (let at = 0; at < keys.length; ) {
    let [end, worth] = [at, 5];
    if (FOUR.has(keys.slice(at, at + 4))) for (end += 4; FOUR.has(keys.slice(end - 3, end + 1)); ) end++;
    else if (inTurn(at) && inTurn(at + 1)) for (end += 6; inTurn(end - 4); ) end++;
    else if (block(at) && block(at + 3)) for (; block(end); worth++) end += 3;
    else {
      let to = at + 1;
      while (touch(keys[to - 1], keys[to])) to++;
      if (to - at > 5) [end, worth] = [to, 5 + to - at];
    }
    out += end > at ? count(worth) : password[at];
    at = Math.max(end, at + 1);
  }
  return out;
}

const WORD = /\p{Lu}?\p{Ll}{3,}|\p{Lu}\p{Ll}{2}|\p{Lu}{3,}/gu;
const SENTENCE = /^(?:\p{L}+|\d+)(?:[\s\-_.,;:'/]+(?:\p{L}+|\d+)){3,}[\s.!?]*$/u;
// How often one letter comes after another in English and Romanian words, counted in 10,000 of
// them: a row for each first letter, a digit for each second one. A 4 is as often as with dice,
// a 5 is twice as often and a 3 half as often.
const AFTER = `
  04540230312645040656321123 63326210610621520542611030 60306005504410600526400010
  51237210710321510442421120 51553330200546131664132412 50016500700502600424500030
  60117145500424400641500010 62027000600323620425300030 43544440300557530355240104
  61117111311211611131712111 42027321600433320263422020 61137100601511620034420050
  74027000601131560030400010 50555361502222410256330011 43441230302557340644434111
  60116103400500640635400020 41111311111211111111711111 61337130602243510344421030
  41506204602321440047502030 60307104700310500543401030 44424330400656140656000101
  70007000700001400200100000 63116214700315510542010010 41526212600131071207311011
  45334330501455460355103201 71007000600100400000520021
`.trim().split(/\s+/);
function oddsOf(word: string): number {
  const letters = [...word.toLowerCase()].map((letter) => letter.charCodeAt(0) - 97);
  return letters.reduce((sum, letter, i) => (i ? sum + Number(AFTER[letters[i - 1]!]![letter]) - 4 : 0), 0);
}
// Dice also throw five letters in a row, but seldom any that could be a word. The more letters
// there are, the more certain it is. No dice throw an "ș".
const wordlike = (word: string) =>
  !/^[a-z]+$/i.test(word) || (/[aeiouy]/i.test(word) && oddsOf(word) >= Math.min(0, word.length - 11));

// A long word is in the same dictionary as a short one. What is longer still is several of them.
const worthOf = ({ length }: string) => Math.min(length * 3, 18 + Math.max(0, length - 12) * 2.6);

// Rough guess resistance in bits. Whoever guesses knows words, years, runs of the keyboard and
// that people write the same thing twice. So these count little.
export function strengthBits(whole: string): number {
  let password = whole.slice(0, 200).normalize(); // the rest makes it no weaker
  // "ToBeOrNotToBe" is a sentence as well.
  const glued = /^(?:\p{Lu}\p{Ll}*){4,}(?=[\d\s.!?]*$)/u.exec(password)?.[0].match(/\p{Lu}\p{Ll}*/gu);
  if (glued?.every(wordlike)) password = password.replace(/(?<=\p{L})(?=\p{Lu}|\d)/gu, " ");
  // "Tr0ub4dor" is a word too, if a really good one comes out.
  const plain = password.replace(/[a-z]+(?:[@$\d]{1,2}[a-z]+)+/gi, (part) => {
    const word = lettersOf(part);
    return /\d/.test(word) || oddsOf(word) < word.length / 2 ? part : word;
  });
  const bits = Math.min(bitsOf(password), bitsOf(plain) + 5);
  // "1 2 3 4" and "1+2+3+4" are "1234" with one more idea.
  const signs = password.match(/[^\p{L}\d]/gu) ?? [];
  const parts = password.match(/[\p{L}\d]+/gu) ?? [];
  const bare = parts.join("");
  // Digits with signs between them are a day or the number of a phone.
  if (/^\d+$/.test(bare)) return Math.round(Math.min(bits, bitsOf(bare) + 5));
  if (bare.length > parts.length * 3.5) return Math.round(bits);
  return Math.round(Math.min(bits, bitsOf(bare) + new Set(signs).size * 5 + signs.length));
}

function bitsOf(password: string): number {
  let bits = 0;
  const count = (worth: number) => ((bits += worth), "\0");
  // What everybody knows is worth little. But "attention" is a word, and not what is left of
  // one without the "ten".
  const know = (worth: () => number) => (found: string, at: number, text: string) => {
    const word = `${/\p{L}*$/u.exec(text.slice(0, at))![0]}${found}${/^\p{L}*/u.exec(text.slice(at + found.length))![0]}`;
    const alone = word === found || !/^\p{L}+$/u.test(word) || !wordlike(word) || worthOf(word) > 9 + (word.length - found.length) * 4;
    return alone ? count(worth()).repeat(found.length) : found;
  };
  let rest = withoutRuns(password.replace(NUMBERS, () => count(6)).replace(/(?:19|20)\d\d/g, () => count(6)), count);
  const read = lettersOf(rest).replace(COMMON, know(() => 9));
  let [same, order] = [0, 0];
  rest = rest
    .replace(/[^]/g, (sign, i: number) => (read[i] === "\0" ? "\0" : sign))
    .replace(COMMON, know(() => 9))
    .replace(IN_ORDER, know(() => (order++ ? 3 : 6)))
    .replace(/([^\0])\1{2,}/g, () => count(same++ ? 2 : 6));
  // "hahaha" is "ha", and that three times.
  for (let was = ""; was !== rest; ) {
    was = rest;
    rest = rest.replace(/([^\0]{2,}?)\1+/g, (_, once: string) => ((bits += 3), once));
  }
  rest = rest.replace(/123|321|abc/gi, () => count(5));
  // What looks like a word is one, and somebody chose it. That is less than dice for each letter.
  // Dice also throw three such letters in a row, so short ones count only among other words.
  // In "to be or not to be" all of them do.
  const sentence = SENTENCE.test(password);
  const words = sentence ? /\p{L}+|\d+/gu : WORD;
  const known = password.length - rest.replace(/\0/g, "").length;
  const spoken = (rest.match(words) ?? []).filter(wordlike).join("").length;
  const talks = (known + spoken) * 2 > password.length;
  const seen = new Set<string>();
  rest = rest.replace(words, (found) => {
    const word = found.toLowerCase();
    if (!sentence && !(wordlike(word) && (word.length > 4 || talks))) return found;
    bits += seen.has(word) ? 3 : worthOf(word);
    seen.add(word);
    return "\0";
  });
  // A sign somewhere else makes the digits of a phone number no better.
  rest = rest.replace(/\d{5,}/g, ({ length }) => count(length * Math.log2(10)));
  const left = rest.replace(/\0/g, "");
  const signs = left.replace(/[\p{L}\d]/gu, "");
  const again = signs.length - new Set(signs).size; // between words it is always the same one
  const pool =
    26 * [/\p{Ll}/u, /\p{Lu}/u, /\p{Lo}/u].filter((kind) => kind.test(left)).length +
    (/\d/.test(left) ? 10 : 0) +
    (signs ? 20 : 0);
  return bits + again + (pool ? (left.length - again) * Math.log2(pool) : 0);
}

export type Strength = "weak" | "fair" | "good" | "strong";
// Argon2id makes every guess at a master password slow. With this many bits, a thousand of
// the fastest graphics cards would need more than a million years.
export const STRONG_BITS = 70;
export function strength(password: string): Strength {
  const bits = strengthBits(password);
  return bits < 40 ? "weak" : bits < 58 ? "fair" : bits < STRONG_BITS ? "good" : "strong";
}

const MIN_BITS = 45;
export function checkMaster(password: string): string | null {
  if (password.length < 10) return "Use at least 10 characters.";
  if (strengthBits(password) < MIN_BITS)
    return "Too easy to guess. Add another word or two.";
  return null;
}

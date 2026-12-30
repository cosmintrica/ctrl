// The name of an account, as a page shows it. A page can write whatever it likes, so only what
// can be a name gets through: one whole mail address, or one word with a letter in it. No code,
// no sentence, no address of a site, no key, no card number, nothing invisible and no letter that
// only looks like another one. The page script asks this, and the worker asks it again.
import { findKey, looksRandom } from "./issuers";

// With more dots and dashes than a name has, it is a sentence.
const ADDRESS = /^(?!(?:[^@]*[._+-]){5})([a-z\d_][\w.+-]{0,63})@(?:[a-z\d-]{1,63}\.){1,6}[a-z]{2,24}$/i;
const WORD = /^(?=.*[a-z])(?!(?:.*[._-]){3})\w[\w.-]{0,37}\w$/i;
const CODES = [
  /(?:[a-z]+[^a-z]*\d[^a-z]*){3}/i, // 4f9a-22bd-91ce
  /^[^a-z]{8,}$/, // JBSWY3DPEHPK3PXP
  /^(?:\w{4}-){2}\w{4}$|^(?:\w{5}-){2}\w{5}$/, // abcd-efgh-jkmn
  /(?:\d[._-]?){9}/, // part of a card or a telephone number
];
const SITE = /\.(?:[a-z]{2}|com|net|org|info|biz|app|dev|xyz|link|click|site|online|shop|store|top|live|page|website|cloud|tech)$/i;
const isSecret = (said: string) => /(?:\d[.+_-]?){13}/.test(said) || looksRandom(said) || findKey(said) !== null;

export function accountName(said: unknown): string {
  if (typeof said !== "string" || said.length > 300) return "";
  const name = said.trim();
  const user = ADDRESS.exec(name)?.[1];
  if (user) return /\.\.|\.@/.test(name) || isSecret(user) ? "" : name;
  return WORD.test(name) && !SITE.test(name) && !CODES.some((code) => code.test(name)) && !isSecret(name) ? name : "";
}

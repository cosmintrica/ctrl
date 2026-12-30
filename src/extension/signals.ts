// Everything the page script can notice besides forms: sign-in buttons, an
// account that is already open, and API keys.
import { findExpiry } from "../core/dates";
import { awsKey, findKey, issuerById, looksRandom, type Issuer } from "../core/issuers";
import { accountName } from "../core/names";
import type { SignIn } from "../core/vault";
import { above, allIn, attribute, closest, holds, isA, textOf, visible } from "./forms";

const PROVIDERS: [SignIn, RegExp][] = [
  ["google", /google/i],
  ["apple", /apple/i],
  ["github", /git\s?hub/i],
  ["microsoft", /microsoft|office ?365|azure ad|entra/i],
  ["facebook", /facebook|meta\b/i],
  ["linkedin", /linked\s?in/i],
  ["discord", /discord/i],
  ["x", /twitter|\bwith x\b|\bcu x\b/i],
  ["passkey", /passkey|cheie de acces|windows hello|face id|touch id/i],
  ["sso", /\bsso\b|single sign|saml|company account|okta/i],
];
const SIGN_IN_WITH = /(?:continue|sign|log|join|connect|conect|autentific|continu|intr|(?:î|i)nregistr)[^|]{0,24}\b(?:with|using|via|cu|prin)\b|\bwith\b/i;
const AUTH_URL = /accounts\.google\.com|appleid\.apple\.com|github\.com\/login\/oauth|login\.microsoftonline|\/(?:auth|oauth2?|login|sso|connect|signin)[/_-](?:\w+[/_-])?(google|apple|github|microsoft|facebook|linkedin|discord|twitter)/i;

const label = (el: Element) =>
  [el.getAttribute("aria-label"), el.textContent, el.getAttribute("title"), el.querySelector("img")?.alt]
    .map((said) => said?.slice(0, 300)) // a page can make it as long as it likes
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

export function signInProvider(el: Element): SignIn | null {
  const button = closest(el, "a, button, [role=button], [role=link], input[type=submit]");
  if (!button) return null;
  const text = (button instanceof HTMLInputElement ? button.value : label(button)).slice(0, 90);
  const href = button.getAttribute("href") ?? button.getAttribute("formaction") ?? "";
  if (text.length > 80) return null;
  const byText = PROVIDERS.find(([, re]) => re.test(text))?.[0];
  if (byText === "passkey" || byText === "sso") return byText;
  if (byText && (SIGN_IN_WITH.test(text) || AUTH_URL.test(href) || text.length <= 12)) return byText;
  if (AUTH_URL.test(href)) return PROVIDERS.find(([, re]) => re.test(href))?.[0] ?? null;
  return null;
}

export const hasSignInButtons = () =>
  [...document.querySelectorAll("a, button, [role=button]")]
    .slice(0, 1500)
    .some((el) => {
      const via = signInProvider(el);
      return via && via !== "passkey" && SIGN_IN_WITH.test(label(el)) && visible(el);
    });

// On the provider's own page: which account was picked.
export function pickedAccount(target: Element): { via: SignIn; username: string } | null {
  const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
  if (location.hostname === "accounts.google.com") {
    const el = closest(target, "[data-identifier], [data-email]");
    const name = el?.getAttribute("data-identifier") ?? el?.getAttribute("data-email");
    return name ? { via: "google", username: name } : null;
  }
  if (/^login\.(microsoftonline|live)\.com$/.test(location.hostname)) {
    const name = closest(target, "[data-test-id], .table, [role=button], [role=listitem]")?.textContent?.match(email)?.[0];
    return name ? { via: "microsoft", username: name } : null;
  }
  return null;
}

export function githubUser(): string {
  return location.hostname === "github.com"
    ? (document.querySelector<HTMLMetaElement>("meta[name=user-login]")?.content ?? "")
    : "";
}

// --- An account that is already signed in -----------------------------------

const SIGN_OUT = /^(?:(?:log|sign) ?out(?: of (?:all|this|your|my) accounts?)?|log off|deconect(?:are|eaz[ăa](?:-(?:te|m[ăa]))?)|delog(?:are|heaz[ăa]-(?:te|m[ăa]))|ie[șsş]ire(?: din cont)?|ie[șsş]i din cont(?:ul meu)?|abmelden|(?:se |me )?déconne(?:cter|xion)|cerrar sesión|esci|disconnetti)$/i;
const SIGN_OUT_URL = /(?:^|[/?&=_.-])(?:log-?_?out|sign-?_?out(?:options)?|logoff|deconectare|delogare)(?:$|[/?&_.=-])/i;

// Who looks at a page of a platform, and whether what it shows is theirs. On GitHub anybody can
// open a repository, but only whoever runs it has its settings.
export function onPlatform(): { username: string; mine: boolean } {
  const username = githubUser();
  if (location.hostname !== "github.com") return { username, mine: true };
  const [, owner = "", name = ""] = location.pathname.toLowerCase().split("/");
  const runs = [...document.querySelectorAll("nav a[href$='/settings']")].some((link) => link.getAttribute("href")!.toLowerCase() === `/${owner}/${name}/settings`);
  return { username, mine: Boolean(username && name) && (owner === username.toLowerCase() || runs) };
}

// One look at a page. A page can be so heavy that this takes long, so it ends after a while with
// what it has. One that breaks what every page has is not worth it, and nobody has to hear of that.
let until = 0;
const goesOn = () => performance.now() < until;
function attempt<T>(at: () => T): T | undefined {
  try {
    return at();
  } catch {
    return undefined;
  }
}
function look<T>(at: () => T): T | undefined {
  until = performance.now() + 30;
  return attempt(at);
}

// Whatever a page says is cut before anything else is done with it.
const cut = (text: string | null | undefined) => (text ?? "").slice(0, 300).trim();
// The text of something small, piece by piece: joined, an address grows into the word next to it.
// What is left out, such as a link to another site, stays as an empty piece. Of something large it
// is nothing.
function textsOf(el: Element, most: number, not?: string): string[] | undefined {
  const texts: string[] = [];
  const pass = not && ((node: Node) => {
    if (!goesOn()) throw new Error("This page takes too long.");
    if (!(node instanceof Element) || !(isA(node, not) || (isA(node, "a[href]") && !staysHere(node)))) return NodeFilter.FILTER_ACCEPT;
    texts.push("");
    return NodeFilter.FILTER_REJECT;
  });
  const walk = document.createTreeWalker(el, pass ? NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT : NodeFilter.SHOW_TEXT, pass || null);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!goesOn()) return undefined;
    const text = cut(node.nodeValue);
    if (text) texts.push(text);
    if ((most -= text.length) < 0) return undefined;
  }
  return texts;
}

// The links and buttons that sign out. One of them says that somebody is signed in. They stand at
// the top of a page or in what opened last, so this goes from both ends towards the middle.
function* waysOut() {
  const all = document.querySelectorAll("a, button, [role=menuitem], input[type=submit], form[action]");
  for (let i = 0; i < Math.min(all.length, 4_000) && goesOn(); i++) {
    const el = all[i % 2 ? all.length - (i + 1) / 2 : i / 2]!;
    const url = attribute(el, "href") ?? attribute(el, "action") ?? "";
    const text = () => (el instanceof HTMLInputElement ? el.value : el instanceof HTMLFormElement ? "" : textsOf(el, 40)?.join(" "));
    if ((url && url.length < 300 && SIGN_OUT_URL.test(url)) || SIGN_OUT.test(cut(attribute(el, "aria-label"))) || SIGN_OUT.test(cut(text()))) yield el;
  }
}
export const signedIn = () => githubUser() !== "" || look(() => !waysOut().next().done) === true;

// --- Whose account that is ---------------------------------------------------
//
// This only looks. It writes nothing into the page or its console, runs nothing that the page
// says and answers nothing to it. What it finds is still a stranger's word, so nothing but a
// name leaves here (see accountName), the worker checks that once more, and CTRL only proposes it.
//
// Pages are full of other people: customers, guests, colleagues, whoever wrote something. No name
// is better than one of theirs. So it counts only where it can hardly be about anybody else: at the
// top of the menu with the way out of this site that a click at the edge of the page has opened, on
// the button that opened it, after words such as "Signed in as", and in the form on the page of the
// own account.

// What somebody clicked, and the ways out that could be seen then.
interface Click {
  on: Element;
  ways: ReadonlySet<Element>;
}
// "typed": fields somebody wrote in, perhaps the address of another person.
export function signedInAs(typed: WeakSet<Element>, click?: Click): { username: string } | undefined {
  const github = accountName(githubUser());
  if (github) return { username: github };
  return look(() => {
    const ways = [...waysOut()].slice(0, 20);
    return ways.length ? { username: attempt(() => nameBy(ways, click)) ?? attempt(() => inOwnForm(typed)) ?? "" } : undefined;
  });
}
// One that appears after a click is in the menu that the click has opened. The own account has its
// button at the top of a page or at the bottom of what stands on its left, and so has whatever
// opened there. In the middle the menus are about others.
export const waysBefore = (target: Element): Click | undefined => look(() => (atEdge(target) ? { on: target, ways: new Set([...waysOut()].filter(visible)) } : undefined));
function atEdge(el: Element): boolean {
  if (inside(el, CONTENT)) return false;
  const menu = closest(el, POPUP);
  const { left, top, bottom } = Element.prototype.getBoundingClientRect.call(menu ?? el);
  return menu ? top < 100 || (left < 300 && bottom > innerHeight - 140) : bottom < (inside(el, TOP) ? 160 : 90) || (left < 300 && top > innerHeight - 140);
}

const has = (el: Element, css: string) => Element.prototype.querySelector.call(el, css) !== null;
const inside = (el: Element, css: string) => closest(el, css) !== null;

// What stands in these was written by anybody, about anybody.
const CONTENT = "main, [role=main], article, table, [role=grid], [role=feed], blockquote";
const BOTTOM = "footer, [role=contentinfo]";
const POPUP = "[role=menu], [role=dialog], dialog";
const TOP = `header, [role=banner], nav, [role=navigation], [role=menubar], ${POPUP}`;
const MENU = "[class*=menu i], [class*=dropdown i], [class*=popover i], [class*=popup i], [class*=navbar i], [class*=topbar i]";

const single = (all: string[]) => (new Set(all.map((name) => name.toLowerCase())).size === 1 ? all[0]! : "");
function nameBy(all: Element[], click?: Click): string | undefined {
  const ways = all.filter((way) => !inside(way, CONTENT) && isOwn(way));
  // When what stood there is gone, not a menu has opened but another page.
  const opened = click && [...click.ways].every((way) => holds(document, way)) ? ways.filter((way) => !click.ways.has(way) && visible(way)) : [];
  const names = (opened.length ? opened : ways.filter((way) => !inside(way, BOTTOM))).map((way) => nextTo(way, opened.length ? click : undefined)).filter(Boolean);
  return names.length ? single(names) : undefined;
}

// This site and its neighbours, such as mail.example.com and accounts.example.com. A short name
// before the last dot, as in co.uk, belongs to everybody.
const home = () => location.hostname.replace(/^www\./, "").replace(/^[^.]+\.(?=[^.]{4,}\.[^.]+$|[^.]+\.[^.]+\.)/, "");
const leads = (el: Element) => new URL(attribute(el, "href") || attribute(el, "action") || "", location.href);
function staysHere(el: Element): boolean {
  const { protocol, hostname } = leads(el);
  return !protocol.startsWith("http") || hostname === location.hostname || hostname === home() || hostname.endsWith(`.${home()}`);
}
// What comes after "logout/" is the one of many who gets signed out.
const isOwn = (way: Element) => staysHere(way) && !/(?:log-?_?out|sign-?_?out|logoff)\/[^/]/i.test(leads(way).pathname);
// A menu with the way to the first page is the one of the whole site, which a phone opens. There
// the site also says how to reach it.
const HOME = /^(?:home|menu|meniu|acas[ăa]|prima pagin[ăa]|startseite|accueil|inicio)$/i;
const isOfSite = (box: Element, texts: string[]) =>
  texts.some((text) => HOME.test(text)) ||
  allIn(box, "a[href^='/'], a[href^=http]").slice(0, 80).some((link) => {
    const { hostname, pathname, search } = leads(link);
    return hostname === location.hostname && !search && /^\/(?:[a-z]{2}\/?)?(?:index\.\w+)?$/i.test(pathname);
  });

// How much stands for itself: the words on the way out say whose it is, and so does an address at
// the top of its menu or alone on the button that has opened it. Anywhere else it takes words that
// say it.
type Sure = "says" | "button" | "top" | "";
// From a way out up to the menu it is in, and no further.
function nextTo(way: Element, click?: Click): string {
  const words = (el: Element) => [cut(attribute(el, "aria-label")), cut(attribute(el, "title")), ...(textsOf(el, 100) ?? [])];
  const near: [string[], Sure][] = [[words(way), "says"]];
  let menu = click || inside(way, `${TOP}, ${MENU}`) ? 1 : 0; // as many of them belong to it
  for (let box: Element | null = way, up = 0; box && up < 9 && goesOn() && !isA(box, `body, ${CONTENT}`) && !has(box, `h1, ${CONTENT}`); box = above(box), up++) {
    // What a click opens does not hold what was clicked. It is narrow or says that it is a menu.
    // What stands around it is as wide as the page.
    if (click && (holds(box, click.on) || (!isA(box, POPUP) && Element.prototype.getBoundingClientRect.call(box).width > Math.min(520, innerWidth * 0.7)))) break;
    const texts = textsOf(box, click ? 600 : 300, `script, style, noscript, template, svg, select, ${BOTTOM}, a[href^='mailto:' i]`);
    if (!texts) break;
    near.push([texts, click && !isOfSite(box, texts) ? "top" : ""]);
    if (click || inside(box, TOP) || isA(box, MENU)) menu = near.length;
  }
  const all = near.slice(0, menu);
  const button = click ? words(closest(click.on, "button, a, summary, [role=button]") ?? click.on).filter(Boolean) : [];
  // Where the menu changes to another firm, the button may show the one that is open.
  if (click) all.push([button, all.some(([texts]) => texts.some((text) => /^(?:switch|schimb[ăa])(?!\p{L})/iu.test(text))) ? "" : "button"]);
  if (all.some(([texts]) => RUNS.test(texts.join("\n")))) return "";
  // Whoever says it has to say the same.
  const said = (find: typeof addressIn) => all.map(([texts, sure]) => find(texts, sure, button)).filter(Boolean);
  const mails = said(addressIn);
  return single(mails.length ? mails : said(wordIn));
}

const MAIL = /(?<=^|[\s<("',;|[])[\w.+-]+@[\w-]+(?:\.[\w-]+)+(?=$|[\s>)"',;|\]!?]|\.(?:\s|$))/g;
// Addresses that belong to a job, a program or an example, and words that name nobody.
const NOBODY = /^(?:info|support|suport|ajutor|asistenta|contact|kontakt|office|secretariat|receptie|rezerv\w*|booking\w*|programari|help|helpdesk|service|sales|vanzari|shop|store|magazin|orders?|comenzi|clien\w*|customer\w*|kunden\w*|care|relatii\w*|no[._-]?reply|do[._-]?not[._-]?reply|hello|hi|salut|team|privacy|legal|security|press|billing|factur\w*|feedback|abuse|dpo|gdpr|jobs|careers|cariere|marketing|newsletter|news|admin|administrator|root|git|www|webmaster|postmaster|hostmaster|noc|dispecerat|test|you|your\w*|name|nume|user|username|email|mail|example|someone|john[._-]?doe)(?:[._-]\w+)?@/i;
const NO_NAME = /^(?:account|profile|settings|menu|user|username|guest|visitor|anonymous|unknown|loading|undefined|null|avatar|me|you|client|customer|buyer|seller|vendor|member|partner|staff|employee|student|teacher|premium|pro|plus|free|basic|standard|business|cont|contul|profil|profilul|utilizator|oaspete|vizitator|anonim|cump[aă]r[aă]tor|v[aâ]nz[aă]tor|membru|partener|angajat|elev|gratuit|deconectare|iesire|logout|signout)$/i;
// After one of these words comes somebody else.
const OTHERS = /switch|\bshar(?:e|ed|ing)\b|\bdirect\b|message|\bchats?\b|\bcontact|people|\bmembers?\b|\bteams?\b|\bonline\b|guest|invit|delegat|behalf|viewing|\bacting\b|\bclient|customer|\bagent|consult|author|\bposted|\brecent|\bfrom\b|\bto\b|\bwrite|follow|\bhelp|support|advis|manager|owner|seller|\bother|another|\bnot\b|n['’]t\b|\bnu\b|partaj|mesaj|persoan|membri|echip|oaspe|\bscrie|urm[aă]r|ajutor|suport|consilier|proprietar|v[âa]nz[ăa]tor|\balt(?:ul|e|a)?\b/i;
// Words of a menu or a page about somebody else, or about another computer that somebody uses.
const RUNS = /^(?:connect|conecteaz[ăa](?:-te)?|take control|preia controlul|edit|editeaz[ăa]|modific[ăa])$|last (?:seen|log|sign|activ)|\bago\b|yesterday|\bieri\b|\bsessions?\b|\bsesiuni|suspend|\bblock|\bblochea|deactivat|\bdezactiv|impersonat|\brole?\b|\b(?:delete|remove|ban|kick)\b|[șsş]terge|edit user|reset(?:eaz[aă])? (?:password|parola)|ultima (?:conectare|autentificare)|\b(?:restart|reboot|shut ?down|reporni|oprire)|\b(?:send|trimite)(?: an?| un)? (?:e-?mail|mesa|message)/im;
const PHONE = /(?:\+|\b0)\d[\d\s().-]{7,}\d/;
const AS = String.raw`(?:signed|logged) in as|(?:conectat|autentificat|logat)[ăa]? (?:ca|cu(?: contul)?)|angemeldet als|connect[ée]e? en tant que|sesi[óo]n iniciada como`;
const HE_IS = new RegExp(String.raw`^(?:you(?:['’]re| are) |e[șsş]ti |sunte[țtţ]i )?(?:now |currently )?(?:${AS})\s*:?\s*(.*)$`, "i");
const GREETS = new RegExp(String.raw`(?:${AS}|welcome(?: back)?|hello|\bhi|salut|bun[ăa]|bun venit)[\s,:]*$`, "i");
// Where the site has the same name, it speaks of itself.
const letters = (text: string) => text.normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");
const isSite = (name: string) => location.hostname.split(".").slice(0, -1).some((part) => letters(part).length > 3 && letters(part) === letters(name));

// The own name stands at the top of its menu, alone or below what the person is called. With the
// way out between them, what their firm is called may stand there as well. Further down come an
// agent, a doctor and whoever made the program. A person or a firm is one word, or several with
// capitals. Letters in a circle do not count, and no sentence goes on after the name.
const HEADING = /^(?:(?:my|your|view|vezi) )?(?:account|profile|e-?mail|login|user(?:name)?|cont(?:ul)?|profil(?:ul)?|utilizator|konto|compte)(?: meu| t[ăa]u)?\s*:?$/i;
const isCalled = (text: string) => /^[\p{L}\d][^\s:]*(?: [\p{Lu}\d(][^\s:]*){0,5}$/u.test(text);
const FIRM = /\b(?:s\.?r\.?l|s\.?a|pfa|gmbh|ltd|llc|inc)\.?$/i;
function isOnTop(texts: string[], i: number, name: string, button: string[]): boolean {
  const over = texts.slice(0, i).filter((text) => text.length > 2 && !HEADING.test(text));
  const names = over.filter((text) => !SIGN_OUT.test(text));
  const last = names.at(-1) ?? "";
  return names.every(isCalled) && (names.length < 2 || (names.length === 2 && SIGN_OUT.test(over[1]!))) && !FIRM.test(last) && !isSite(last) && fits(button, [last, name]) && !/^\p{Ll}[^\s@]*\s/u.test(texts[i + 1] ?? "");
}
// Many of those buttons show letters or a name: "AP" or "Ana Pop" for ana.pop@example.com. A child, a
// patient or a customer that is open just now begins with other ones.
const starts = (name: string) => name.split(/[^\p{L}\d]+/u).map((word) => word.slice(0, 1)).join("");
const NO_PERSON = /menu|meniu|open|account|user|profil|setting|navig|toggle|option|avatar|cont\b|notific/i;
function fits(button: string[], names: string[]): boolean {
  const who = button.find((text) => /^\p{Lu}{1,2}$/u.test(text) || (text.includes(" ") && isCalled(text) && !NO_PERSON.test(text)))?.toLowerCase() ?? "";
  const letters = who.includes(" ") ? starts(who) : who;
  return names.some((name) => {
    const [all, own] = [starts(name.toLowerCase()), name.toLowerCase()];
    return own.startsWith(who) || (all[0] === letters[0] && (all.length < 2 || letters.length < 2 || all.includes(letters.at(-1)!, 1)));
  });
}
// In its own line may stand nothing else but "E-mail:" or a name with a bracket.
const isAlone = (before: string, after: string) =>
  (/^[(<[]?$/.test(before) || HEADING.test(before.trim()) || (/[(<[]$/.test(before) && isCalled(before.slice(0, -1).trim()))) && /^[)>\]]?$/.test(after);

// The one address in there. Where several people stand together, nobody can tell who it is.
function addressIn(texts: string[], sure: Sure, button: string[]): string {
  const all: string[] = [];
  if (sure === "top" && PHONE.test(texts.join(" "))) return "";
  for (const [i, text] of texts.entries())
    for (const { 0: mail, index } of text.matchAll(MAIL)) {
      const before = text.slice(0, index);
      const said = [...texts.slice(0, i), before].join(" ").replace(MAIL, "");
      if (!accountName(mail) || NOBODY.test(mail) || OTHERS.test(said)) continue;
      const [name] = mail.split("@");
      const alone = isAlone(sure === "button" ? before.replace(/^.*\b(?:account|cont|profile?|konto|compte)\s*:\s*/i, "") : before, text.slice(index + mail.length));
      const itself = sure && !isSite(name!) && (sure === "says" || (alone && (sure === "button" || isOnTop(texts, i, name!, button))));
      if (itself || GREETS.test(said)) all.push(mail);
      else if (sure) return ""; // one that a sentence speaks of, and nobody knows what it says
    }
  return single(all);
}

// Without an address, one word can say it: "Signed in as ana", "Log out [ ana ]", and at the top of
// a menu that has opened @ana or u/ana. Ana with a capital is what somebody or their role is called.
function wordIn(texts: string[], sure: Sure, button: string[]): string {
  const all: string[] = [];
  const add = (word = "") => !word.includes("@") && !NO_NAME.test(word) && !isSite(word) && accountName(word) && all.push(word);
  for (const [i, text] of texts.entries()) {
    add(text.match(/^(?:log ?out|sign ?out|ie[șsş]ire|abmelden)\s*(?:@|\[\s?)([\w.-]+)\s?\]?$/i)?.[1]);
    const [, short] = text.match(/^(?:@|\/?u\/)([\w.-]+)$/i) ?? [];
    if (short && sure && (sure !== "top" || isOnTop(texts, i, short, button)) && !OTHERS.test(texts.slice(0, i).join(" "))) add(short);
    const is = text.match(HE_IS);
    const word = is && (is[1] || texts[i + 1])?.replace(/[.!]$/, "");
    if (word && !/^[A-Z][a-z]+$/.test(word)) add(word);
  }
  return single(all);
}

// The page of the own account, known by its address and its title: every word in it is about that.
// A number, a name or a question in there means that it is about one of many. The field has to be
// the address itself, not one for bills, for friends or for the day when the first one is lost, and
// the page has no other address in it.
const PART = String.raw`my|users?|(?:my|edit)?[-_]?(?:account|profile?)|konto|compte|cuenta|cont(?:ul)?(?:[-_]?meu)?|profilul(?:[-_]?meu)?|me|edit|settings|setari|details|info|general|personal(?:[-_]?(?:info|data|details))?|date[-_]?personale`;
const OWN = new RegExp(String.raw`^(?:/[a-z]{2}(?:[-_][a-z]{2})?)?(?:/(?:${PART}))+(?:\.(?:php|aspx?|html?|jsp))?/?$`, "i");
const OWN_TITLE = /account|pro?fil|setting|details|personal|security|login|password|e-?mail|\bcont|set[ăa]ri|\bdate|parol|konto|compte|cuenta|hello|\bhi\b|welcome|salut|bun[ăa]|\bmy\b|\byour?\b/i;
// A title with one of these is about somebody that a school, a doctor or a firm looks after.
const ROLE = /\b(?:elev|student|pacient|patient|employee|angajat|client|customer|copil|child|member|membr|doctor|medic)/i;
const OWN_FIELD = /^(?:(?:your|my|current|account|login|primary|main|user|e-?mail|mail|address|adres[aă]|adresse|de|ta|mea|cont(?:ul(?:ui)?)?|required|obligatoriu)(?!\p{L})|[^\p{L}])*$/iu;
const OTHER_FIELD = /[îi]ncredere|trusted|registrant|recover|recuper|backup|rezerv|second|\balt|bill|invoic|factur|contact|invit|friend|priet|emerg|urgen|notif|report|reply|compan|firm|partner|parent|p[ăa]rin|child|copil|refer|manager|recipient|destinatar/i;
function inOwnForm(typed: WeakSet<Element>): string {
  const { pathname, hash, search } = location;
  if (!OWN.test(pathname) || !/account|profil|konto|compte|cuenta|cont|\/me\b|users?\/edit\/?$/i.test(pathname) || /[\d/]/.test(hash) || /[?&](?:u|\w*id|\w*(?:user|name|member|client|customer|account|mail)\w*)=/i.test(search)) return "";
  const heading = document.querySelector("h1");
  const title = heading ? textsOf(heading, 200)?.join(" ") : "";
  if (title === undefined || (title && (!OWN_TITLE.test(title) || ROLE.test(title)))) return "";
  const titles = [...document.querySelectorAll("h2, h3, h4, h5, h6, legend")].slice(0, 60);
  const isIts = (field: HTMLInputElement) => {
    const over = titles.filter((one) => one.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
    return ![attribute(field, "name"), field.id, attribute(field, "placeholder"), over?.textContent].some((name) => OTHER_FIELD.test(cut(name))) &&
      [attribute(field, "aria-label"), ...[...(field.labels ?? [])].map((said) => said.textContent)].every((said) => OWN_FIELD.test(cut(said)));
  };
  const fields = [...document.querySelectorAll<HTMLInputElement>("input[type=email], input[name*=mail i], input[id*=mail i], input[autocomplete=email i]")].slice(0, 20);
  const own = fields.filter((field) => !typed.has(field) && visible(field) && !inside(field, BOTTOM) && isIts(field)).map((field) => cut(field.value)).filter((value) => value.includes("@"));
  const texts = own.length ? textsOf(document.body, 5_000, `script, style, noscript, template, svg, select, header, nav, ${BOTTOM}`) : undefined;
  return texts ? single([...own, ...texts.flatMap((text) => text.match(MAIL) ?? []).filter((mail) => !NOBODY.test(mail))].map(accountName)) : "";
}

// --- What the page says after a failed login ---------------------------------

const REFUSED = /incorrect|invalid|wrong|not (?:match|recogni|valid|found)|doesn.t (?:match|exist)|no account|try again|failed|gre[sșş]it|incorect|eronat|invalid[ăe]|nu (?:exist|corespund|am g[ăa]sit|este valid)|[îi]ncearc[ăa] din nou|falsch|incorrecte|incorrecta/i;

export function complaint(): string {
  for (const el of [...document.querySelectorAll("[role=alert], [aria-live=assertive], [class*=error i], [class*=alert i], [class*=invalid i]")].slice(0, 80)) {
    const text = textOf(el).trim();
    if (text && text.length < 300 && REFUSED.test(text) && visible(el)) return text;
  }
  return "";
}

// --- API keys ----------------------------------------------------------------

export interface KeySight {
  secret: string;
  username?: string; // the ID that belongs to an AWS key
  issuer?: Issuer;
  expires?: string;
}

const KEY_PAGE = /api.?key|access.?token|personal.?token|secret.?key|credential|developer|\btokens?\b|\bkeys?\b/i;
export const isKeyPage = () =>
  KEY_PAGE.test(location.pathname + location.hash) ||
  KEY_PAGE.test(document.querySelector("h1, h2, [role=dialog] h2, [role=dialog] h3")?.textContent ?? "") ||
  KEY_PAGE.test(document.title);

// innerText keeps neighbouring blocks apart, textContent glues them together.
const shownIn = (el: Element): string => (el instanceof HTMLElement ? Object.getOwnPropertyDescriptor(HTMLElement.prototype, "innerText")!.get!.call(el) : textOf(el));

// The date usually sits near the key, or else once on the page.
function expiryNear(el: Element | null): string | undefined {
  let node = el;
  for (let i = 0; node && i < 6; i++, node = above(node)) {
    const found = findExpiry(shownIn(node).slice(0, 3000));
    if (found) return found;
  }
  return undefined;
}

const valueOf = (el: Element): string =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    ? el.type === "password" ? "" : el.value
    : textOf(el);

// The text around an element, with what stands in fields.
const around = (node: Element) =>
  [shownIn(node), ...allIn(node, "input, textarea").map(valueOf)].join("\n").slice(0, 20_000);

// A key with what belongs to it. AWS shows two halves in two places, and one
// without the other is worth nothing.
function sightOf(text: string, el: Element | null): KeySight | null {
  const found = findKey(text);
  if (found && found.issuer.id !== "aws") return { secret: found.key, issuer: found.issuer, expires: expiryNear(el) };
  if (!found && !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z0-9+/]{40}$/.test(text)) return null;
  for (let node = el, i = 0; node && i < 12; i++, node = above(node)) {
    const sight = awsAround(node);
    if (sight) return sight;
  }
  return null;
}
function awsAround(node: Element): KeySight | null {
  const { id, secret } = awsKey(around(node)) ?? {};
  return id && secret ? { secret, username: id, issuer: issuerById("aws") } : null;
}

// A full key visible on a page about keys: the moment it is first shown.
export function shownKey(): KeySight | null {
  // Nothing there says which text is the key, so the page is read as a whole.
  if (/(?:^|\.)aws\.amazon\.com$/.test(location.hostname)) return awsAround(document.body);
  const selector = "input[readonly], input[type=text], textarea, code, pre, samp, kbd, [class*=token i], [class*=secret i], [class*=api i], [class*=key i], [role=dialog] *, dialog *";
  for (const el of [...document.querySelectorAll(selector)].slice(0, 3000)) {
    const value = valueOf(el);
    if (value.length < 16 || value.length > 3000) continue;
    if (!findKey(value) || !visible(el)) continue;
    const sight = sightOf(value, el);
    if (sight && sight.issuer?.id !== "jwt") return sight;
  }
  return null;
}

// Text the person copied, by hand or with a copy button.
export function copiedKey(text: string, near: Element | null): KeySight | null {
  const value = text.trim();
  if (value.length < 16 || value.length > 3000) return null;
  const sight = sightOf(value, near);
  if (sight || findKey(value)) return sight;
  if (isKeyPage() && looksRandom(value)) return { secret: value, expires: expiryNear(near) };
  return null;
}

export function keyByButton(target: Element): KeySight | null {
  const button = closest(target, "button, [role=button], a, clipboard-copy, [data-clipboard-text]");
  if (!button || !/cop(?:y|i)|clipboard/i.test(`${label(button)} ${button.className} ${button.tagName} ${button.id}`)) return null;
  const direct = button.getAttribute("data-clipboard-text") ?? button.getAttribute("value");
  if (direct) return copiedKey(direct, button);
  let node = above(button);
  for (let i = 0; node && i < 5; i++, node = above(node))
    for (const el of allIn(node, "input, textarea, code, pre, span, p, div")) {
      const value = valueOf(el).trim();
      if (value.length >= 16 && value.length < 600 && !/\s/.test(value)) {
        const found = copiedKey(value, el);
        if (found) return found;
      }
    }
  return null;
}

// Reads login forms: which field is which, what kind of form it is, and how to
// type into it. Works on markup only, so it can be tested on any page.
export type FormKind = "login" | "signup" | "change" | "username" | "otp" | "none";
export interface LoginForm {
  kind: FormKind;
  username?: HTMLInputElement;
  password?: HTMLInputElement; // the current password
  more?: HTMLInputElement; // a second secret of a login, such as a PIN. Only the person knows it
  fresh: HTMLInputElement[]; // new password and its confirmation
  joins?: boolean; // for a new account, as its button or its address says
  otp: HTMLInputElement[];
  later?: boolean; // none yet, but with a password that nobody sees or can write, as some pages have it at first
}

const SIGNUP =
  /sign[\s_-]?up|regist(?:er|ration|rare)|create[\s_-]?(?:an[\s_-]?)?(?:account|user)|join (?:now|free|us)|get started|(?:î|i)nregistr|cre(?:e)?(?:az[ăa]|are)[\s_-]?cont|cont nou/i;
const LOGIN =
  /log[\s_-]?(?:in|on)|sign[\s_-]?(?:in|on)|auth|conect|intr[ăa] (?:î|i)n cont|autentific|continue|next|continu[ăa]|urm[ăa]tor/i;
const NAME = /user|email|e-mail|login|account|identifier|utilizator|nume.?cont|\bcont\b|\buid\b|member/i;
const NOT_NAME =
  /search|caut|captcha|coupon|promo|first.?name|last.?name|full.?name|prenume|phone.?code|zip|postal|address|city|company|newsletter|one-time|otp|token|\bcode\b|quantity|filter/i;
const OTP =
  /one-?time|\botp\b|totp|2fa|mfa|two.?factor|2.?step|verification.?code|security.?code|auth\w*.?code|passcode|cod(?:ul)?.{0,12}(?:verificare|autentificare|securitate)/i;
const OLD_PASSWORD = /current|old|existing|actual|vech[ei]|curent/i;
const NEW_PASSWORD = /new|confirm|repeat|retype|re-?enter|again|verify|nou|repet/i;
// What a page wants a password for that is not the one of the account. A PIN shows by itself.
const OTHER =
  /pass[\s_-]?(?:code|phrase)|memorable|trading|withdraw|transaction|mail[\s_-]?box|back[\s_-]?up|wallet|\bkey\b|\blinks?\b|\bshar(?:e|ing)|data[\s_-]?base|mysql|\bftp\b|wi-?fi|\bfor\b(?! your account)|\bpentru\b/i;

// A field can have the name of anything that its form knows, such as "contains". Then the form answers
// with that field, or leads whoever asks in a circle. So nothing that can be a form is asked itself.
const known = <T>(type: { prototype: object }, name: string, el: Element): T => Object.getOwnPropertyDescriptor(type.prototype, name)!.get!.call(el);
export const above = (el: Element) => known<Element | null>(Node, "parentElement", el);
export const textOf = (el: Element) => known<string | null>(Node, "textContent", el) ?? "";
export const attribute = (el: Element, name: string) => Element.prototype.getAttribute.call(el, name);
export const closest = (el: Element, css: string): Element | null => Element.prototype.closest.call(el, css);
export const isA = (el: Element, css: string) => Element.prototype.matches.call(el, css);
export const holds = (box: Node, el: Node | null) => Node.prototype.contains.call(box, el);
export const rootOf = (el: Node) => Node.prototype.getRootNode.call(el);
export const allIn = <T extends Element = HTMLElement>(box: Element, css: string) => [...(Element.prototype.querySelectorAll.call(box, css) as NodeListOf<T>)];

export function visible(el: Element): boolean {
  const box = Element.prototype.getBoundingClientRect.call(el);
  if (box.width < 8 || box.height < 8) return false;
  return Element.prototype.checkVisibility.call(el, { opacityProperty: true, visibilityProperty: true });
}

// After an update of CTRL the script from before stays in the page, and has nobody left whom it could ask for that.
export const shadowOf = (el: Element) => (el instanceof HTMLElement && chrome.runtime?.id && chrome.dom?.openOrClosedShadowRoot(el)) || null;
// What is around it in the picture. Something in a shadow root can hold what stands outside of that.
function around(el: Element): Element | null {
  const box = above(el) ?? (rootOf(el) as Partial<ShadowRoot>).host;
  return box ? ([...(shadowOf(box)?.querySelectorAll("slot") ?? [])].find((slot) => slot.assignedNodes().includes(el)) ?? box) : null;
}
export function isIn(el: Element | null, box: Element): boolean {
  while (el && el !== box) el = around(el);
  return el === box;
}
// The nearest thing around it that leaves nothing else to press, as a dialog and what fills the screen
// can, or that closes when somebody presses anything outside of it.
const BOX = ':modal, dialog[open][closedby="any" i], :popover-open:not([popover="manual" i])';
export function boxOf(el: Element | null, kind = BOX): Element | null {
  while (el && !isA(el, kind)) el = around(el);
  return el;
}

// A page can make a field so faint that nobody sees it, and it would still count as visible.
function faint(el: Element): boolean {
  let left = 1;
  for (let at: Element | null = el; at && left >= 0.1; at = around(at)) left *= Number(getComputedStyle(at).opacity);
  return left < 0.1;
}

// For a moment nobody can write in a field, so everybody else who has something for it passes over it: the
// browser with its list, which lies above every page, and other programs for passwords. For CTRL it counts like
// any other. What the page changes meanwhile stays as it is, and so does what it keeps read only itself, so
// this value has to be one that no page writes. The browser takes such a field for filled in, and many pages ask
// whether something is missing when the cursor leaves another one. So this comes after that, with the cursor.
const HELD = "for a moment";
const isHeld = (el: Element) => attribute(el, "readonly") === HELD;
export const hold = (el: HTMLInputElement) => el.readOnly || el.disabled || el.setAttribute("readonly", HELD);
export const free = (el: Element) => isHeld(el) && el.removeAttribute("readonly");

// Many pages keep a field read only themselves until somebody comes there, so that no browser fills it in, and
// some shut it again behind them. One that was open once counts like any other. `false`: it did not open.
const opened = new WeakMap<Element, boolean>();
export const isShut = (el: HTMLInputElement) => el.readOnly && !isHeld(el) && !opened.get(el);
export async function opens(el: HTMLInputElement): Promise<void> {
  for (let i = 0; i < 4 && el.readOnly; i++) await new Promise((done) => setTimeout(done, 30)); // some take a moment
  opened.set(el, !el.readOnly);
}
// The fields of the login around this one, or of the first one in the page, to which nobody has come yet. One for
// passwords that has something in it already only shows that, such as a key.
export function shutIn(near?: Element | null): HTMLInputElement[] {
  const all = inputs().filter((el) => !el.disabled && (isPassword(el) || nameScore(el)));
  const shut = all.filter((el) => isShut(el) && !opened.has(el) && !(isPassword(el) && el.value) && visible(el));
  const one = near instanceof HTMLInputElement ? near : shut.find(isPassword);
  if (!one || !shut.length) return [];
  for (const el of all) if (!el.readOnly) opened.set(el, true);
  return shut.filter((el) => holds(scopeOf(one), el)).slice(0, 4);
}

// All inputs, including those inside open shadow roots.
export function inputs(root: Document | ShadowRoot = document): HTMLInputElement[] {
  const found = [...root.querySelectorAll("input")];
  const all = root.querySelectorAll(":not(form)");
  if (all.length < 30_000)
    for (const el of all) if (el.shadowRoot) found.push(...inputs(el.shadowRoot));
  return found;
}

const hints = (el: HTMLInputElement, all = true): string =>
  [
    el.name,
    el.id,
    all && el.autocomplete, // some pages say here only what keeps other programs away
    el.placeholder,
    el.getAttribute("aria-label"),
    el.title,
    ...[...(el.labels ?? [])].map((l) => l.textContent),
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 400);

const tokens = (el: HTMLInputElement) => (el.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);
// To look at everything around a field takes far longer than the rest. Some pages have a thousand of
// them, so there it comes last, for the few that matter.
const there = (el: HTMLInputElement) => !el.disabled && !isShut(el) && visible(el);
const usable = (el: HTMLInputElement) => there(el) && !faint(el);

const isPassword = (el: HTMLInputElement) =>
  el.type === "password" ||
  (el.type === "text" && tokens(el).some((t) => t === "current-password" || t === "new-password"));
export const isBox = (el: HTMLInputElement) => el.maxLength === 1; // for one letter of a PIN or a word

function nameScore(el: HTMLInputElement): number {
  if (!["text", "email", "tel", ""].includes(el.type)) return 0;
  const auto = tokens(el);
  if (auto.includes("username")) return 100;
  if (auto.includes("one-time-code")) return 0;
  const text = hints(el);
  if (NOT_NAME.test(text) && !/user.?name|e-?mail/i.test(text)) return 0;
  if (auto.includes("email")) return 90;
  if (el.type === "email") return 85;
  if (NAME.test(text)) return 70;
  return 0;
}

// The nearest box that groups the fields, since many sites skip <form>.
function scopeOf(el: Element): Element {
  const form = el.closest("form");
  if (form) return form;
  let node: Element = el;
  for (let i = 0; i < 8 && node.parentElement && node.parentElement !== document.body; i++) {
    node = node.parentElement;
    if (node.querySelector("button, input[type=submit], [role=button]")) return node;
  }
  return node;
}

const buttonsIn = (scope: Element) => allIn(scope, "button, input[type=submit], [role=button]").filter(visible);
const labelOf = (b: HTMLElement) =>
  (b instanceof HTMLInputElement ? b.value : b.textContent) || b.getAttribute("aria-label") || "";
const buttonText = (scope: Element) => buttonsIn(scope).map(labelOf).join(" | ").slice(0, 600);

// "Forgot password" and "Show" also sit in login forms, and pressing them says
// nothing about whether the typed password is right.
export const ASIDE =
  /forg[eo]t|uitat|reset|cancel|anul|renun|show|hide|arat[ăa]|ascunde|toggle|reveal|help|ajutor|back|(?:î|i)napoi|captcha/i;
const ELSEWHERE = /google|apple|facebook|github|microsoft|linkedin|passkey|\bqr\b|another|different|alt (?:cont|mod)|alt[ăa] /i;

// The button that Enter would press: the first one that sends the form, or in a
// form without a form element the one that says so.
export function goButton(form: LoginForm): HTMLElement | undefined {
  const field = form.password ?? form.username ?? form.otp[0];
  if (!field) return undefined;
  const able = buttonsIn(scopeOf(field)).filter((b) => ![ASIDE, SIGNUP, ELSEWHERE].some((other) => other.test(labelOf(b))));
  const sends = (b: HTMLElement) => (b instanceof HTMLButtonElement || b instanceof HTMLInputElement) && b.type === "submit" && b.form && b.form === field.form;
  return able.find(sends) ?? able.find((b) => LOGIN.test(labelOf(b)));
}

// Where the browser sends the form of this field, and how, once this button is pressed. A
// site that shows what others wrote there may stop their scripts and still let a form
// through. What the button says comes before the form, also when it says nothing.
export interface Way {
  to?: string; // when that is not where its page comes from
  open: boolean; // all of it stands in the address
}
export function wayOf(field: HTMLInputElement, button?: Element | null): Way {
  const said = (name: string) => (button ? attribute(button, `form${name}`) : null) ?? (field.form ? attribute(field.form, name) : null) ?? "";
  const open = !/^(?:post|dialog)$/i.test(said("method"));
  try {
    const { origin, protocol } = new URL(said("action") || location.href, field.baseURI);
    if (protocol === "javascript:") return { open: false }; // it stays in the page
    return { to: !/^https?:$/.test(protocol) ? protocol : origin !== location.origin ? origin : undefined, open };
  } catch {
    return { open: false }; // no address, so the browser sends nothing
  }
}
export function sendsTo(form: LoginForm): string | undefined {
  const field = form.password ?? form.username ?? form.otp[0] ?? form.fresh[0];
  return field && wayOf(field, goButton(form)).to;
}

// Where a person can send it, who presses what they see, or Enter. For that key the browser takes
// the first button of the form, also one that nobody sees or that stands outside of it. And a page
// can bring another one to the front once the form is filled in. So each of them counts, whatever
// it says, and the worker finds out which ones belong to another site. A program needs none of this,
// because there CTRL looks at the button that was pressed.
export function leadsTo(form: LoginForm): string[] {
  const field = form.password ?? form.username ?? form.otp[0] ?? form.fresh[0];
  if (!field) return [];
  const root = field.getRootNode() as Document | ShadowRoot;
  const buttons = [...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input")].filter((b) => b.form && b.form === field.form && /^(?:submit|image)$/.test(b.type));
  return [...new Set([goButton(form), null, ...buttons].flatMap((button) => wayOf(field, button).to ?? []))];
}

export function readForm(near?: Element | null): LoginForm {
  const all = inputs();
  const secrets = all.filter((el) => isPassword(el) && !isBox(el) && usable(el));
  const none: LoginForm = { kind: "none", fresh: [], otp: [] };

  // Prefer the form the person is in, then the first one with a password.
  const anchor =
    (near instanceof HTMLInputElement && secrets.includes(near) && near) ||
    secrets.find((el) => near && holds(scopeOf(el), near)) ||
    secrets[0];

  if (!anchor) {
    const codes = all.filter(
      (el) =>
        ["text", "tel", "number", ""].includes(el.type) &&
        there(el) &&
        (tokens(el).includes("one-time-code") || OTP.test(hints(el))) &&
        !faint(el),
    );
    if (codes.length) {
      // Six single-character boxes are one code.
      const scope = scopeOf(codes[0]!);
      const split = all.filter((el) => el.maxLength === 1 && holds(scope, el) && usable(el));
      return { ...none, kind: "otp", otp: split.length >= 4 ? split : [codes[0]!] };
    }
    const names = all
      .filter(there)
      .map((el) => ({ el, score: nameScore(el) }))
      .filter(({ el, score }) => {
        if (score < 70 || faint(el)) return false;
        if (score >= 100) return true;
        const scope = scopeOf(el);
        return (
          /log.?in|sign.?in|auth|account|sso|conect|autentific/i.test(location.pathname + location.hostname) &&
          LOGIN.test(buttonText(scope))
        );
      })
      .sort((a, b) => b.score - a.score);
    return names[0] ? { ...none, kind: "username", username: names[0].el } : { ...none, later: all.some((el) => isPassword(el) && !isBox(el)) };
  }

  const scope = scopeOf(anchor);
  const group = secrets.filter((el) => holds(scope, el) || el === anchor);
  const old = group.filter((el) => tokens(el).includes("current-password") || OLD_PASSWORD.test(hints(el)));
  const fresh = group.filter(
    (el) => !old.includes(el) && (tokens(el).includes("new-password") || NEW_PASSWORD.test(hints(el))),
  );
  const before = all.filter(
    (el) =>
      there(el) &&
      !isPassword(el) &&
      ["text", "email", "tel", ""].includes(el.type) &&
      (holds(scope, el) || el.getRootNode() === anchor.getRootNode()) &&
      el.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const username =
    before.map((el) => ({ el, score: nameScore(el) + (holds(scope, el) ? 5 : 0) })).filter((x) => x.score > 5).sort((a, b) => b.score - a.score).find(({ el }) => !faint(el))?.el ??
    // An unlabelled field right before the password is the username.
    before.findLast((el) => holds(scope, el) && !NOT_NAME.test(hints(el)) && !faint(el));

  const words = [buttonText(scope), ...["action", "id", "class"].map((name) => attribute(scope, name) ?? "")].join(" ");
  const enters = /log[\s_-]?in|sign[\s_-]?in|conect|autentific/i.test(buttonText(scope));
  const signup = SIGNUP.test(words) && !enters;

  // Next to the password a login can ask for a PIN or a word, and those are no new password.
  if (group.length === 2 && old.length && (!fresh.length || (enters && !NEW_PASSWORD.test(hints(fresh[0]!, false)))))
    return { kind: "login", password: old[0]!, more: group.find((el) => el !== old[0]), fresh: [], otp: [], username };
  if (group.length >= 3 || (old.length && group.length > 1)) {
    const current = old[0] ?? group.find((el) => !fresh.includes(el)) ?? group[0]!; // some ask for it last
    return { kind: "change", password: current, fresh: group.filter((el) => el !== current), otp: [], username };
  }
  if (group.length === 2) return { kind: "signup", fresh: group, joins: signup, otp: [], username };
  if (fresh.length && (signup || !username || tokens(anchor).includes("new-password")))
    return { kind: "signup", fresh, otp: [], username };
  if (signup) return { kind: "signup", fresh: [anchor], otp: [], username };
  return { kind: "login", password: anchor, more: all.find((el) => isPassword(el) && isBox(el) && holds(scope, el) && usable(el)), fresh: [], otp: [], username };
}

// Whether the new password is for something else, such as a PIN or a backup, as its label or the title says.
export function isForOther({ fresh }: LoginForm): boolean {
  const titles = fresh[0] ? [...(fresh[0].getRootNode() as Document | ShadowRoot).querySelectorAll("h1, h2, h3, legend, [role=heading]")] : [];
  const title = titles.findLast((el) => el.compareDocumentPosition(fresh[0]!) & Node.DOCUMENT_POSITION_FOLLOWING);
  return [...fresh.map((el) => hints(el, false)), (title && textOf(title)) ?? ""].some((text) => OTHER.test(text.slice(0, 400)));
}

// A name shown on the password step of a two-step login.
export function shownName(): string {
  for (const el of document.querySelectorAll<HTMLInputElement>(
    "input[autocomplete~=username], input[type=email], input[type=hidden][name*=user i], input[type=hidden][name*=email i], input[name=identifier], input[name=loginfmt]",
  ))
    if (el.value && el.value.length < 200 && !/^\d+$|^[a-f0-9-]{20,}$/i.test(el.value)) return el.value.trim();
  const shown = document.querySelector("[data-identifier], [data-email]");
  return shown?.getAttribute("data-identifier") ?? shown?.getAttribute("data-email") ?? "";
}

// Moves the cursor there. Another program for passwords would answer to that with its list, which nobody needs any
// more, and iCloud Passwords then keeps Enter from the page. It looks at the field when the cursor comes, and at a
// name once more as soon as the page is done.
export function visit(el: HTMLInputElement) {
  const come = () => void hold(el);
  addEventListener("focusin", come, true);
  el.focus({ preventScroll: true });
  // While the window of CTRL is in front, the page itself hears nothing of that.
  if (isShut(el) && !document.hasFocus()) for (const name of ["focus", "focusin"]) el.dispatchEvent(new FocusEvent(name, { bubbles: name !== "focus", composed: true }));
  removeEventListener("focusin", come, true);
  free(el);
}

// Types like a person would, so frameworks that track state notice.
export function type(el: HTMLInputElement, value: string) {
  visit(el);
  const name = el.type !== "password";
  if (name) setTimeout(() => hold(el)); // right before that look, and free right after it
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, composed: true }));
  set.call(el, value);
  el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: value }));
  el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, composed: true }));
  el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  if (name) setTimeout(() => free(el));
}

// Takes a value out again without moving the focus.
export function empty(el: HTMLInputElement) {
  el.value = "";
  el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "deleteContentBackward" }));
}

export function fillCode(fields: HTMLInputElement[], code: string) {
  if (fields.length === 1) type(fields[0]!, code);
  else fields.forEach((el, i) => code[i] && type(el, code[i]!));
}

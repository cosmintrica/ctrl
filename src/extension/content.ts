// Runs in every page. It notices logins, sign-in buttons and keys, reports them
// to the service worker, and fills a form only after the person chooses.
import type { Driver, Need } from "../core/agents";
import { isPlatform } from "../core/platforms";
import { ASIDE, closest, empty, fillCode, free, goButton, hold, inputs, isBox, isForOther, isShut, leadsTo, opens, readForm, rootOf, sendsTo, shownName, shutIn, type, visible, visit, wayOf, type LoginForm } from "./forms";
import { Notice, Panel, type Row } from "./overlay";
import { glanceName, handName, type Asked, type Comes, type Creds, type From, type Glance, type HelloReply, type MatchReply, type PageMessage, type Pending, type Step, type WorkerMessage } from "./protocol";
import { driver, goesOn, Hand, type Around, type Sign } from "./robots";
import { complaint, copiedKey, githubUser, hasSignInButtons, isKeyPage, keyByButton, onPlatform, pickedAccount, shownKey, signedIn, signedInAs, signInProvider, waysBefore, type KeySight } from "./signals";
import { way } from "./watch";

function start(hand: Hand): () => Glance {
  const top = window === window.top;
  let html = document.documentElement as Element | null;
  const panel = new Panel(hand, () => {
    list = undefined;
    wanted = null;
    turn++; // nor do they want what they chose a moment ago
    void send({ type: "aside" });
  }, () => void follow());
  const notice = new Notice(hand);
  let stopped = false;

  async function send<T>(message: PageMessage): Promise<T | undefined> {
    // After an update the old script loses its extension: go quiet.
    if (!chrome.runtime?.id) return stop();
    try {
      return ((await chrome.runtime.sendMessage(message)) as T | null) ?? undefined; // no answer arrives as null
    } catch {
      return undefined;
    }
  }

  // --- Filling ---------------------------------------------------------------

  // What a person typed or CTRL filled in, per field. A page script can also
  // change a field and submit the form, and that proves nothing about a login.
  const written = new WeakSet<Element>(); // fields that somebody wrote in
  const entered = new WeakMap<Element, { value: string; from: From }>();
  let typing: Element | null = null;
  const fromOf = (el: HTMLInputElement): From => {
    const last = entered.get(el);
    return last?.value === el.value ? last.from : el.matches(":autofill") ? "browser" : "other";
  };
  const enter = (el: HTMLInputElement, value: string) => {
    type(el, value);
    entered.set(el, { value, from: "ctrl" });
  };

  function fill(form: LoginForm, creds: Creds) {
    quietUntil = Date.now() + 800;
    if (form.otp.length && creds.code) return fillCode(form.otp, creds.code);
    if (form.username && creds.username && form.username.value !== creds.username) type(form.username, creds.username);
    if (form.password && creds.secret) enter(form.password, creds.secret);
    const next = form.kind === "change" && !creds.go ? form.fresh[0] : undefined;
    (next ?? form.more ?? form.password)?.focus({ preventScroll: true });
    if (!next) return undefined;
    quietUntil = 0; // the new password comes next, and CTRL has one ready
    return void offer(next);
  }

  const needOf = (form: LoginForm): Need => (form.kind === "otp" ? "code" : form.password ? "password" : "name");
  const stepOf = (form: LoginForm): Step => ({
    need: needOf(form),
    change: form.kind === "change",
    to: sendsTo(form),
    out: leadsTo(form),
    inside: signedIn(),
    came: document.referrer,
    around: [...location.ancestorOrigins],
  });
  const mainField = (form: LoginForm) => form.password ?? form.username ?? form.otp[0];

  // Somebody has chosen what goes into this login, so CTRL comes to the fields that the page still keeps shut.
  async function wake(near?: Element | null) {
    for (const el of shutIn(near)) {
      quietUntil = Infinity;
      visit(el);
      await opens(el);
      quietUntil = 0;
    }
    return readForm(near);
  }

  // The worker decides whether this gets a login, a question first, or nothing.
  async function fillItem(id: string, near: Element | null = document.activeElement, byHand = false) {
    const form = await wake(near);
    if (form.kind === "none" || form.kind === "signup") return;
    const step = stepOf(form);
    const reply = await send<Creds | Asked | "look">({ type: "fill", id, step, hand: byHand });
    if (reply === "look") return show(form.username ?? mainField(form)!, ours());
    if (typeof reply !== "object") return tellAsked(form, reply);
    panel.hide();
    if (reply.go) signIn(form, reply, step.to);
    else fill(form, reply);
  }

  // A person let a program sign in here. CTRL presses the button itself, and leaves no
  // password in a page that stays, because the program can read the page. `to`: where the
  // form sent it when the worker said yes.
  let led: string | undefined; // where it went instead
  function signIn(form: LoginForm, creds: Creds, to: string | undefined) {
    const { password } = form;
    const field = mainField(form)!;
    const change = form.kind === "change" || Boolean(form.more); // the new password or the PIN is still to come
    const [end, over] = change ? [0, 60_000] : [Date.now() + 4_000, 10_000];
    const clean = () => password && creds.secret && password.value === creds.secret && empty(password);
    // Once it is filled in, a form can lead to another place, and needs no script for that.
    let dropped = false;
    const drop = (where?: string) => {
      [dropped, led] = [true, where];
      clean();
      form.otp.forEach(empty);
      panel.show(field, [{ title: "CTRL did not send it", detail: "This form suddenly leads to another place" }]);
    };
    const press = () => {
      if (dropped || stopped || !visible(field)) return; // the page went on by itself
      const now = sendsTo(form);
      if (now !== to) return drop(now);
      const emptied = field.value !== typed && !form.otp.length;
      const button = goButton(form);
      if (Date.now() < end && (emptied || button?.matches(":disabled, [aria-disabled=true]"))) {
        if (emptied) fill(form, creds);
        return void setTimeout(press, 200);
      }
      if (!field.value) return;
      capture(field);
      if (button) button.click();
      else if (field.form) HTMLFormElement.prototype.requestSubmit.call(field.form);
    };
    // Whoever sends it, and with whichever button: the browser says which one it was.
    const hold = (event: Event) => {
      const { target: sent, submitter } = event as SubmitEvent;
      const own = [form.username, password, ...form.otp].find((el) => el?.form && el.form === sent);
      if (!own || event.defaultPrevented) return;
      const way = wayOf(own, submitter);
      const early = Date.now() < end;
      const elsewhere = way.to !== to;
      if (!elsewhere && (!way.open || (!early && !creds.secret))) return;
      event.preventDefault();
      if (elsewhere) drop(way.to);
      else if (early) setTimeout(press, 300);
    };
    // After everything that the page itself does with it. Out of a shadow root it does not come.
    const root = field.getRootNode() instanceof ShadowRoot ? field.getRootNode() : window;
    root.addEventListener("submit", hold);
    setTimeout(() => root.removeEventListener("submit", hold), over + 2_000);

    fill(form, creds);
    // The scripts of a page can start after CTRL filled it in. Some of them empty the
    // fields first, and until then the form would send all of it in a plain address.
    const typed = field.value;
    if (password && creds.secret) {
      setTimeout(clean, over);
      window.addEventListener("pagehide", clean);
    }
    if (!change) setTimeout(press, form.otp.length ? 600 : 200);
  }

  // Where a program works, the answer comes from CTRL's own window. The page only
  // shows what became of the question.
  let refusedUntil = 0;
  const ANSWERS = {
    asked: { title: "Waiting for your answer", detail: "CTRL asks in a window of its own" },
    quiet: { title: "CTRL asks again later", detail: "The last two answers were no" },
    refused: { title: "Not this time", detail: "The answer in CTRL was no" },
  };
  function tellAsked(form: LoginForm, what?: Asked | "refused") {
    const field = mainField(form);
    if (field && what && what !== "given") panel.show(field, [ANSWERS[what]]);
    else panel.hide();
  }
  const ask = async (form: LoginForm) => tellAsked(form, await send<Asked>({ type: "ask", step: stepOf(form) }));

  async function usePassword(field: HTMLInputElement, byHand: boolean) {
    const form = await wake(field);
    const username = form.username?.value.trim() || shownName();
    const secret = await send<string>({ type: "generate", username, hand: byHand });
    panel.hide();
    quietUntil = Date.now() + 800;
    if (secret) for (const el of form.fresh) enter(el, secret);
  }

  // --- The list under a field --------------------------------------------------

  let quietUntil = 0; // filling moves the focus, which must not reopen the list
  let more = false; // there are entries that only a hand gets to see
  hand.whenSeen(() => {
    const active = deepActive();
    if (more && active instanceof HTMLInputElement) void offer(active);
  });

  // What somebody presses in a frame, or around this one, only the page there can tell. So while the list is open,
  // or could come back for the same field, they are asked up to ten times in a second, and less often when nobody
  // does anything. A frame that has gone since could not tell any more.
  let went = 0; // when somebody pressed something in this page last, besides the list, or went to the field
  // Fields that had a list (yes), or can have one once a hand was seen. Whoever writes in any other one has no need of the
  // questions. And a page is not to see that CTRL is there before the list comes, nor that it has something it does not show.
  const listed = new WeakMap<Element, boolean>();
  const clock = () => Date.now() - performance.now(); // from the one of this page to that of the computer
  const stood = (after?: number, sure?: boolean) => send<Around>({ type: "stood", way: way(), since: clock() + went, after, keys: Boolean(wanted && listed.get(wanted)), sure, finger: hand.finger });
  const here = (at: number) => at - clock();
  let [asking, hit] = [false, 0];
  async function follow() {
    if (asking) return;
    asking = true;
    while (!document.hidden && (panel.open || (wanted && listed.has(wanted)))) {
      const now = performance.now();
      const rests = hand.idle(now) && now - hit > 20_000;
      if (rests && !panel.open) break;
      const around = await stood(rests ? 500 : 100);
      // Whoever pressed there while the cursor stayed here has the next keys for that.
      if (around && (hit = here(around.hit)) > wantedAt) wanted = null;
      if (performance.now() - now < 50) break; // nobody is there to answer
    }
    asking = false;
  }

  // The page can open a game in another window or tab, which gives way to this one again whenever it likes, and nobody
  // here hears what somebody presses there. Whoever was in another program, or in CTRL itself, goes on with the list.
  let away: Promise<boolean | undefined> | undefined; // whether that is where they are
  let [strayed, unsure] = [0, 0]; // when they came back from anywhere else, and how often nobody knows yet
  hand.leave = () => {
    if (wanted && listed.has(wanted)) away ??= send<boolean>({ type: "away" });
  };
  hand.returned = async (from) => {
    const [at, fine] = [performance.now(), from ? undefined : away];
    away = undefined;
    unsure++;
    if (!(await fine)) strayed = Math.max(strayed, at);
    unsure--;
  };

  // Somebody picked it in the list. The pages around a frame can have moved it there, to where somebody
  // presses all the time. Where one of them cannot tell, or not soon enough, CTRL asks in its own window.
  // The answer comes a moment after the press, and until then somebody can press something else, or a
  // frame less can give this number to another one.
  let turn = 0; // how many presses and keys this page has heard, besides the presses on what CTRL draws
  let choice = -1; // the one of them after which a choice waits for its answer
  let doubt = ""; // what they chose last, if that did not count only because of what nobody can tell
  async function pick(id: string, field: HTMLInputElement, event: Event) {
    const [byHand, press, to, mine, since] = [hand.did(event), hand.behind(event), way(), turn, event instanceof KeyboardEvent ? wantedAt : Infinity];
    if (choice === mine) return; // they press it twice, or hold the key
    choice = mine;
    const around = await stood(0, since < Infinity);
    if (choice === mine) choice = -1;
    if (mine !== turn || String(way()) !== String(to)) return;
    if (around?.came === undefined) return fillItem(id, field, false);
    const [came, hit] = [Math.max(1, here(around.came)), here(around.hit)];
    const may = (missed = -Infinity) => {
      const all = [{ ...around.last, at: here(around.last.at) }, { at: missed }, { at: byHand ? here(around.lost) : -Infinity }];
      const goes = press.first && all.some((last) => goesOn(last, ...press.first!));
      return Math.max(hit, missed) <= since && hand.meant({ ...press, since: goes ? 0 : press.since }, came, Math.max(came, ...all.map((last) => last.at)));
    };
    const again = doubt === id;
    doubt = "";
    const sensed = around.felt.some(([at, dark]) => here(at) > since && !hand.knows(here(at), dark));
    const lost = since < Infinity && (unsure > 0 || around.dark || sensed || strayed > heard);
    if (may(lost ? Infinity : here(around.missed))) return fillItem(id, field, byHand);
    if (may()) {
      if (again) return fillItem(id, field, false);
      doubt = id;
    }
    if (hit > since) wanted = null;
    panel.wait();
  }

  const belongs = (field: HTMLInputElement, form: LoginForm) => [form.username, form.password, ...form.fresh, ...form.otp].includes(field);
  // Whether the list comes when somebody presses this field, which CTRL has to know before the browser does.
  let list: Comes;
  async function renew({ kind, later } = readForm()) {
    if (document.hidden || (kind === "none" && !later)) return;
    const was = Boolean(list?.locked);
    list = await send<Comes>({ type: "list" });
    // Once CTRL is locked, nobody is to read the names in a list that is still open.
    const { open, anchor } = panel;
    if (open && anchor instanceof HTMLInputElement && was !== Boolean(list?.locked)) void offer(anchor);
  }
  function comes(field: HTMLInputElement): boolean {
    if (!list || document.hidden || Date.now() < quietUntil) return false; // a hidden page can wait a second for its timers
    const form = readForm(field);
    return form.kind !== "otp" && belongs(field, form) && (form.fresh.includes(field) || list.any || (list.more && hand.seen));
  }

  async function offer(field: HTMLInputElement) {
    if (Date.now() < quietUntil) return;
    const open = opens(field);
    if (isShut(field)) {
      await open;
      if (deepActive() !== field) return; // the list is for another one by now
    }
    const form = readForm(field);
    if (!belongs(field, form)) return panel.hide();
    hand.field = field;
    hearIn(field);
    const before = field.value;
    const reply = await send<MatchReply>({ type: "match", hidden: document.hidden, hand: hand.seen, step: stepOf(form), way: way(), since: clock() + went });
    more = Boolean(reply?.more);
    if (reply) list = reply.list;
    if (!reply || reply.state === "new" || stopped || deepActive() !== field || field.value !== before) return;
    const rows: Row[] = [];
    const { agent } = reply;
    const strong = (detail: string) =>
      form.fresh.includes(field) && rows.push({ title: "Use a strong password", detail, run: (event) => void usePassword(field, hand.did(event)) });
    if (reply.state === "locked")
      rows.push({
        title: "Unlock CTRL",
        detail: "Your logins are ready behind it",
        locked: true,
        run: () => {
          want(field); // that is what they want it for
          void send({ type: "unlock" });
        },
      });
    else if (form.kind === "otp" && !agent) {
      for (const item of reply.items.filter((i) => i.hasTotp))
        rows.push({ title: "Fill two-factor code", detail: item.username || item.title, run: (event) => void pick(item.id, field, event) });
    } else if (form.kind === "signup") {
      strong("CTRL keeps it from now on");
      if (agent?.name) rows.push({ title: "You already have an account here" });
      for (const item of reply.items.slice(0, 2))
        rows.push({ title: "You already have an account here", detail: item.username || item.title });
    } else {
      strong("The old one stays in history");
      const need = needOf(form);
      if (agent?.[need] && Date.now() < refusedUntil) rows.push(ANSWERS.refused);
      else if (agent?.[need])
        rows.push({
          title: need === "code" ? "Fill two-factor code" : form.kind === "change" ? "Fill the password" : "Sign in with CTRL",
          detail: "A program works in this tab, so CTRL asks you first",
          run: () => void ask(form),
        });
      for (const item of reply.items.slice(0, 6)) {
        if (item.hasSecret || (item.username && !item.via.length))
          rows.push({ title: item.username || item.title, detail: [item.title, item.projects.join(", ")].filter(Boolean).join(" \u00b7 "), run: (event) => void pick(item.id, field, event) });
        if (item.via.length)
          rows.push({ title: `You sign in here with ${item.via.join(" or ")}`, detail: [item.username || item.title, item.projects.join(", ")].filter(Boolean).join(" \u00b7 ") });
      }
    }
    // For a program this stands in CTRL's own question.
    if (reply.to && reply.state === "open" && rows.some((row) => row.run)) rows.unshift({ title: "Careful, this form sends it elsewhere", detail: `To ${reply.to}` });
    panel.show(field, rows);
    if (!rows.length && !more) return;
    listed.set(field, listed.get(field) || rows.length > 0);
    void stood(); // the first time at once
    void follow(); // not only with its first picture, which a page can call off
  }

  function deepActive(): Element | null {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }

  // --- Noticing a login ----------------------------------------------------------

  let last = "";
  let watching: ReturnType<typeof setInterval> | undefined;
  let pending: Pending | undefined; // an attempt whose outcome is still open
  let refused = false; // how the last one ended

  function capture(near?: Element | null) {
    const form = readForm(near);
    if (form.kind === "username") {
      const username = form.username!.value.trim();
      if (username) void send({ type: "identity", username });
      return;
    }
    const field = form.fresh.find((el) => el.value) ?? form.password;
    if (!field?.value) return;
    // A password and its confirmation that differ will be refused by the site. And a few letters are none.
    if (form.fresh.length > 1 && (field.value.length < 4 || new Set(form.fresh.map((el) => el.value)).size > 1)) return;
    const username = form.username?.value.trim() || shownName();
    const secret = field.value;
    const mark = `${username}\n${secret}`;
    if (mark === last) return;
    last = mark;
    setTimeout(() => (last = ""), 3000);
    noteDriver();
    const kind = form.kind === "login" ? "login" : "signup";
    // One field for a new password can be a login all the same.
    const fresh = form.fresh.includes(field) && (form.kind === "change" || form.fresh.length > 1);
    // A form for a new account asks for its name as well, here or on the step before, and there can be
    // one with that name already.
    const renews = fresh && (form.kind === "change" || (!form.username && !form.joins));
    // The old one tells whose new one that is. What a script wrote there tells nothing, or it could guess.
    const old = form.kind === "change" && fromOf(form.password!) !== "other" && !isForOther(form) ? form.password!.value : undefined;
    void send({ type: "attempt", kind, username, secret, from: fromOf(field), keys: hand.keys(field), fresh, renews, old });
    watch(kind, 10_000);
  }

  const onLoginPage = () => inputs().some((el) => el.type === "password" && !isBox(el) && visible(el)) || hasSignInButtons();

  // A new account often lands on the login page, which still means success.
  const unfinished = () => (pending === "signup" ? ["signup", "change"].includes(readForm().kind) : onLoginPage());

  // After an attempt: when its form stays gone, it worked. When the form comes
  // back, complains, or the person starts over, it did not.
  function watch(what: Pending, limit: number) {
    clearInterval(watching);
    pending = what;
    refused = false;
    const started = Date.now();
    const before = complaint();
    let gone = 0;
    watching = setInterval(() => {
      if (stopped) return clearInterval(watching);
      const still = unfinished();
      gone = still ? 0 : gone + 1;
      const said = still && what !== "sso" ? complaint() : "";
      if (gone >= 5 || (said && said !== before) || Date.now() - started > limit) conclude();
    }, 300);
  }
  function conclude() {
    if (!pending) return;
    clearInterval(watching);
    refused = unfinished();
    pending = undefined;
    void send({ type: "verdict", failed: refused });
  }

  // --- Keys ---------------------------------------------------------------------------

  const reported = new Set<string>();
  function report(sight: KeySight | null) {
    if (!sight || reported.has(sight.secret)) return;
    reported.add(sight.secret);
    void send({ type: "key", secret: sight.secret, username: sight.username, issuer: sight.issuer?.id, expires: sight.expires });
  }

  // --- Page events -----------------------------------------------------------------------

  const submits = (el: Element) => {
    const button = closest(el, "button, input[type=submit], input[type=button], [role=button], a:not([href]), a[href^='#'], a[href^='javascript:']");
    return Boolean(button) && !ASIDE.test(`${button!.textContent} ${button!.getAttribute("aria-label") ?? ""} ${button!.id}`);
  };

  // The field that somebody went to, with the mouse or with Tab. The browser says which device
  // moved the cursor there. When a page does it, there is none. A label hands its click on to
  // its field, and can be as large as the page, so what counts is where the click was.
  let wanted: Element | null = null;
  let [wantedAt, heard] = [0, 0]; // when they did that, and when this page heard of it
  const want = (el: Element | null) => ([wanted, wantedAt, heard] = [el, (went = hand.began()), performance.now()]);
  const inside = ({ clientX: x, clientY: y }: MouseEvent, { left, top, right, bottom }: DOMRect) => x >= left && x <= right && y >= top && y <= bottom;
  const byDevice = (event: FocusEvent) => event.isTrusted && Boolean((event as { sourceCapabilities?: unknown }).sourceCapabilities);

  const target = (event: Event) => (event.composedPath()[0] instanceof Element ? (event.composedPath()[0] as Element) : null);

  // The browser opens its own list for a press, once the cursor is in that field, and for the arrows. With a finger
  // the keyboard has to come up too.
  let pressed: Element | null = null; // just now, with the mouse
  function keep() {
    const el = deepActive();
    if (el instanceof HTMLInputElement && el === pressed && comes(el)) hold(el);
  }

  hand.first = (event) => {
    // Nobody can press anything in a page that is hidden, except a program.
    if (document.hidden) sayDriver({ by: "unknown", busy: true });
    const key = event instanceof KeyboardEvent ? event : null;
    const el = target(event);
    // What somebody presses in the list is for that alone, and some press it twice.
    const other = key ? !key.repeat : !hand.drawn.some((one) => one.under(event as PointerEvent));
    if (other) turn++;
    if (other && !key) went = event.timeStamp;
    // A page can bring back the list that somebody has closed.
    if (el !== wanted || /^(Tab|Escape)$/.test(key?.key ?? "")) wanted = null;
    if (el) free(el); // nobody types that fast, but a page can take its time
    if (event instanceof PointerEvent && event.pointerType === "mouse" && !event.button) {
      pressed = el;
      keep(); // where the cursor is there already
      const done = () => {
        pressed = null;
        if (el) free(el);
      };
      for (const next of [requestAnimationFrame, setTimeout]) next(done); // before anybody sees it
      addEventListener("pointerup", done, { capture: true, once: true }); // a page can call off both
    } else if (el && el === panel.anchor && /^Arrow(Down|Up)$/.test(key?.key ?? "")) event.preventDefault();
    return key !== null && panel.key(key, wanted !== null && wanted === panel.anchor);
  };

  const listeners: [string, (event: never) => void][] = [
    ["visibilitychange", () => {
      noteDriver();
      void renew();
    }],
    ["beforeinput", (event: Event) => {
      typing = event.isTrusted ? target(event) : null;
    }],
    ["input", (event: Event) => {
      const el = target(event);
      if (el && event.isTrusted) written.add(el);
      // With execCommand a script can cause a trusted input event, but only real
      // typing and pasting announce themselves first.
      if (event.isTrusted && el instanceof HTMLInputElement && el === typing) entered.set(el, { value: el.value, from: "typed" });
      typing = null;
      // Pasted or filled by something else: the list would only cover the button.
      if (el && el === panel.anchor) panel.hide();
      if (pending && pending !== "sso" && event.isTrusted && el instanceof HTMLInputElement && el.type === "password") conclude();
    }],
    ["focusin", (event: FocusEvent) => {
      keep();
      const el = target(event);
      if (el) hearIn(el);
      if (byDevice(event)) want(el);
      if (el instanceof HTMLInputElement) void offer(el);
    }],
    ["focusout", () => {
      if (deepActive() !== wanted) wanted = null; // when the window loses it, the field stays the active one
      // Where the field itself is gone, the list knows how long it waits for the next one.
      setTimeout(() => panel.anchor?.isConnected && deepActive() !== panel.anchor && panel.hide(), 120);
    }],
    ["keydown", (event: KeyboardEvent) => {
      // Where the browser fills in a field by itself, it sends this one without a key.
      if (!event.isTrusted || event.key === undefined) return;
      if (event.key === "Enter") capture(target(event));
      else if (event.key.length === 1) panel.hide();
    }],
    ["submit", (event: Event) => event.isTrusted && capture(target(event))],
    ["click", (event: MouseEvent) => {
      const el = target(event);
      if (!el || !event.isTrusted) return;
      // A field the page focused on its own gives no focus event when clicked.
      if (el instanceof HTMLInputElement && inside(event, el.getBoundingClientRect())) want(el);
      if (el instanceof HTMLInputElement && !panel.open) {
        hand.hush();
        void offer(el);
      }
      const picked = pickedAccount(el);
      if (picked) return void send({ type: "idp", ...picked });
      const via = signInProvider(el);
      if (via) {
        conclude(); // whoever takes this way has given up on what they typed
        noteDriver();
        void send({ type: "sso", via, hand: hand.did(event) });
        watch("sso", 180_000);
        return;
      }
      if (submits(el)) capture(el);
      else if (pending !== "sso" && closest(el, "a[href]")) conclude();
      const key = keyByButton(el);
      if (key) report(key);
      lookAgain(el);
    }],
    ["copy", () => {
      const active = deepActive();
      const field = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : null;
      const text = field && field.type !== "password"
        ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? undefined)
        : String(getSelection());
      report(copiedKey(text, field ?? getSelection()?.anchorNode?.parentElement ?? null));
    }],
  ];
  const listening = new AbortController();
  const listen = (to: EventTarget = window, some = listeners) => {
    for (const [name, run] of some) to.addEventListener(name, run as EventListener, { capture: true, signal: listening.signal });
  };
  listen();
  // When the cursor goes from one place in a shadow root to another one in there, the page around does
  // not hear of it.
  function hearIn(el: Element) {
    for (let root = rootOf(el); root instanceof ShadowRoot; root = rootOf(root.host)) listen(root, [["invalid", hand.wrong], ...hand.changes, ...listeners.filter(([name]) => name.startsWith("focus"))]);
  }
  // Some pages write themselves anew once they have looked at the browser, and take everything away
  // that was there: what CTRL draws, and whoever listens. From here on that is another page.
  hand.rewritten = () => {
    listen();
    if (html === document.documentElement) return;
    html = document.documentElement;
    greeted = "";
  };

  // --- Looking at the page as it changes ---------------------------------------------------

  // A program at work here leaves marks. The worker asks for them before it decides
  // something, and remembers them for a page that has just opened and shows none yet.
  const marks = () => html && driver(html, (root) => observer.observe(root, { childList: true, subtree: true }));
  const noteDriver = () => document.hidden || sayDriver(marks());
  let said: { sign: string; at: number } | undefined;
  function sayDriver(now: Sign | null) {
    const sign = JSON.stringify(now);
    if (!top || (said?.sign === sign && (!now || Date.now() - said.at < 60_000))) return;
    if (now?.busy && settled && said?.sign !== sign) setTimeout(() => tellSession(), 500);
    said = { sign, at: Date.now() };
    void send({ type: "driver", by: now?.by ?? null, busy: Boolean(now?.busy) });
  }

  // Somebody is signed in here. The worker hears it when the page has settled, and
  // again when a program begins to work in it. Many sites say who it is only in a menu, so
  // until the name is known CTRL looks once more after a click (`news`: tell only what is new).
  let settled = false;
  let named = "";
  let told = false;
  let looks: ReturnType<typeof setTimeout>[] = [];
  let ways: ReturnType<typeof waysBefore>; // those out of the account that were there before the click
  let clickedOn = "";
  function lookAgain(el: Element) {
    looks.forEach(clearTimeout);
    looks = [];
    if (stopped || !top || named) return;
    [ways, clickedOn] = [waysBefore(el), location.href];
    // Never at the same moment after a click, for a page that waits for it.
    if (settled) looks = [400, 1_500].map((wait) => setTimeout(() => tellSession(true), wait * (1 + Math.random() / 2)));
  }
  function tellSession(news = false) {
    if (stopped || (news && named) || onLoginPage()) return;
    const session = signedInAs(written, clickedOn === location.href ? ways : undefined);
    if (!session || (news && told && !session.username)) return;
    if (session.username && !named) shown = ""; // a project belongs to an account, so tell that again
    [told, named] = [true, named || session.username];
    void send({ type: "seen", username: named });
  }

  // On a platform where projects live, the worker hears that another page is open. The title
  // often comes after the address, so both have to stand still first.
  let shown = "";
  let placing: ReturnType<typeof setTimeout> | undefined;
  function tellPlace() {
    const now = `${location.href}\n${document.title}`;
    if (now === shown) return;
    shown = now;
    clearTimeout(placing);
    placing = setTimeout(() => {
      if (stopped) return;
      const { username, mine } = onPlatform();
      void send({ type: "place", username: username || named, mine });
    }, 1500);
  }

  // Three seconds are enough for a page that waits for some picture.
  async function loaded() {
    for (let i = 0; i < 30 && document.readyState !== "complete"; i++) await new Promise((done) => setTimeout(done, 100));
  }

  let greeted = "";
  let first = true;
  let later: boolean | undefined;
  async function look() {
    if (stopped) return;
    noteDriver();
    const form = readForm();
    const login = form.kind !== "none";
    const shut = !login && form.later && shutIn().length > 0;
    if (form.later && !later) void renew(form); // when somebody comes to a field that is shut, it is too late to ask
    later = form.later;
    if (form.kind === "login") [named, told] = ["", false]; // the next one can be somebody else
    const step = login && form.kind !== "signup" ? stepOf(form) : undefined;
    const now = JSON.stringify([location.href, login, step, shut]);
    if (now !== greeted) {
      greeted = now;
      const arrived = first;
      first = false;
      const reply = await send<HelloReply>({ type: "hello", login, step, shut, first: arrived });
      if (reply?.wake) void loaded().then(() => wake()).then(look);
      if (login) list = reply?.list;
      if (reply?.toast) showToast(reply.toast);
      // A page that loads with the login form again has already said no.
      if (reply?.pending && !pending) watch(reply.pending, login ? 2_500 : 6_000);
      if (reply?.creds) fill(readForm(), reply.creds);
      const item = reply?.next ?? reply?.fillItem;
      if (item) void loaded().then(() => fillItem(item));
      const active = deepActive();
      // In a hidden page the list can wait: the field gets the focus again when it shows.
      if (login && active instanceof HTMLInputElement && !panel.open && !document.hidden) void offer(active);
    }
    if (isKeyPage()) report(shownKey());
    if (top && isPlatform(location.hostname)) tellPlace();
  }

  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      void look();
    }, 500);
  });
  observer.observe(document, { childList: true, subtree: true });

  const showToast = (toast: Parameters<Notice["show"]>[0]) => {
    if (!top) return;
    notice.show(toast, (event, action, value) => void send({ type: "act", token: toast.token, action, value, hand: hand.did(event) }));
  };

  const onMessage = (message: WorkerMessage, _: unknown, reply: (value: Driver | boolean | null) => void): void => {
    if (message.type === "driver") return reply(marks()?.by ?? null);
    if (message.type === "toast") message.toast ? showToast(message.toast) : notice.hide();
    else if (message.type === "refused") {
      refusedUntil = Date.now() + 60_000;
      tellAsked(readForm(), "refused");
    }
    else if (message.type === "fill-item") void fillItem(message.id);
    else if (message.type === "unlocked") {
      const active = deepActive();
      if (active instanceof HTMLInputElement) void offer(active);
    } else if (message.type === "changed") void renew();
    else if (message.type === "fill-now") return fillNow(message.anywhere, reply);
    reply(true);
  };
  // The browser itself reads this shortcut, so a person pressed it. They mean what they see:
  // the page with the focus, and no frame that somebody else put into it or that nobody sees.
  function fillNow(anywhere: boolean | undefined, reply: (found: boolean) => void) {
    const active = deepActive();
    const mine = !(active instanceof HTMLIFrameElement) && (top || document.hasFocus());
    if (!mine && !anywhere) return; // another one answers
    const form = readForm(active);
    const field = form.username ?? mainField(form);
    const shut = !field && shutIn(active).length > 0;
    reply(Boolean(field) || shut);
    if (shut) return void wake(active).then(() => fillNow(anywhere, () => {}));
    if (!field || (anywhere && top)) return;
    const own = mine && ours();
    void send<MatchReply>({ type: "match", hidden: document.hidden, hand: true, step: stepOf(form) }).then((matches) => {
      if (own && matches?.agent && form.kind !== "signup") return ask(form);
      if (own && matches?.items.length === 1 && !matches.to) return fillItem(matches.items[0]!.id, field, true);
      return show(field, own);
    });
  }
  const ours = () => [...location.ancestorOrigins].every((origin) => origin === location.origin);
  // Somebody asked for the list outside the page. `keys`: and may choose with them.
  function show(field: HTMLInputElement, keys: boolean) {
    field.focus();
    if (keys) want(field);
    return offer(field);
  }
  chrome.runtime.onMessage.addListener(onMessage);

  void look();
  // Give the page a moment to settle, then check for an account already open.
  if (top)
    setTimeout(() => {
      settled = true;
      tellSession();
      const github = !stopped && githubUser();
      if (github) void send({ type: "idp", via: "github", username: github });
    }, 3500);

  function stop(): undefined {
    stopped = true;
    observer.disconnect();
    clearInterval(watching);
    clearTimeout(placing);
    panel.hide();
    notice.hide();
    listening.abort();
    hand.stop();
    return undefined;
  }

  const tabOnly = () => {
    try {
      return /token|auth|eyJ/i.test(JSON.stringify(sessionStorage));
    } catch {
      return false; // a page can be kept from having one
    }
  };
  return () => {
    const form = readForm();
    const asks = ["login", "username", "otp"].includes(form.kind);
    return { url: location.href, ...(asks && { need: needOf(form), to: led ?? sendsTo(form) }), refused, tabOnly: tabOnly(), signedIn: top && signedIn() };
  };
}

// One copy per page, even when injected again after an install or update. An element of the
// page can have any name, so only what CTRL put there itself counts.
const scope = globalThis as unknown as Record<string, Hand | (() => Glance)>;
const hand = Object.hasOwn(scope, handName()) ? (scope[handName()] as Hand) : new Hand();
// None works in the web app of CTRL (src/web), wherever somebody keeps that. What they type there is
// the master password or goes into its own vault, and what they copy can be the recovery code.
const begin = () => {
  const root = document.documentElement;
  if (root instanceof HTMLHtmlElement && !root.hasAttribute("data-ctrl-vault") && !Object.hasOwn(scope, glanceName())) scope[glanceName()] = start(hand);
};
begin();
if (!Object.hasOwn(scope, glanceName())) hand.rewritten = begin; // the page has just taken everything away, to write itself anew

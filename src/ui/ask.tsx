// The questions about programs, in a window of CTRL. No page and no other extension
// reaches it. A yes takes Windows Hello or the master password, because a program can
// move the mouse as well.
import { ArrowRight, Bot, Check, Fingerprint, MessageCircleQuestionMark, SquareTerminal, TriangleAlert, Waypoints, type LucideIcon } from "lucide-react";
import { use, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { canLast, MINUTE, type Driver, type KeepQuestion, type LinkQuestion, type LookQuestion, type Program, type Question, type Reply, type RunQuestion, type SaveQuestion, type ShowQuestion, type SignInQuestion, type Yes } from "../core/agents";
import { nameOf } from "../core/brands";
import { sayCommand } from "../core/commands";
import type { Proof } from "../core/engine";
import { issuerById } from "../core/issuers";
import { LEFT_OUT, projectsIn } from "../core/links";
import { placeOf } from "../core/places";
import { projectsOf, sayPlace } from "../core/projects";
import { siteName } from "../core/sites";
import type { ItemView } from "../core/vault";
import { LiveContext, useClient, useSnapshot, type Live } from "./client";
import { deviceName, deviceSecret, stopAsking } from "./device";
import { Logo, type Pictured } from "./logo";
import { aboutItem, Field, Mark, Ring, SecretField, useAction, useWaiting } from "./parts";
import "./ask.css";

const WHO: Record<Driver, string> = {
  claude: "Claude works in that tab.",
  automated: "A program controls this whole browser.",
  unknown: "CTRL saw no hand on the mouse or the keys, so this may be a program.",
};
const SPANS: [Yes, string][] = [["once", "Once"], ["hour", "1 hour"], ["unlocked", "Until I lock"]];

// The window can come up under a click that was meant for something else.
function useCalm() {
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setCalm(true), 700);
    return () => clearTimeout(timer);
  }, []);
  return calm;
}

// A question about signing in or looking is over after five minutes.
function useTimeLeft(at: number) {
  const live = use(LiveContext)!;
  const [left, setLeft] = useState(() => at + 5 * MINUTE - Date.now());
  const over = left <= 0;
  useEffect(() => {
    const timer = setInterval(() => setLeft(at + 5 * MINUTE - Date.now()), 1000);
    return () => clearInterval(timer);
  }, [at]);
  useEffect(() => {
    if (over) void live.load(); // the worker has let go of it by now
  }, [over, live]);
  return left;
}

const site = (host: string): Pictured => ({ title: host, url: `https://${host}` });

// `of`: the site or the key it is about. Else the program itself is in the picture.
function Frame({ question, of, by: By = Bot, title, who, left, children }: { question: Question; of?: Pictured; by?: LucideIcon; title: string; who: ReactNode; left?: number; children: ReactNode }) {
  const { asks } = useSnapshot().data;
  const picture = of ? <Logo item={of} size={55} /> : <span className="ask-bot"><By size={34} /></span>;
  return (
    <main className="ask">
      <header className="black">
        <div className="ask-top"><Mark word size={20} />{asks.length > 1 && <span>{asks.indexOf(question) + 1} of {asks.length}</span>}</div>
        <div className={left !== undefined && left < MINUTE ? "ask-face near" : "ask-face"}>
          {left === undefined ? picture : <Ring part={left / (5 * MINUTE)} size={84} width={5}>{picture}</Ring>}
          {of && <span className="ask-bot badge"><By size={20} /></span>}
        </div>
        <h1>{title}</h1>
        <p>{who}</p>
      </header>
      <section>{children}</section>
    </main>
  );
}

const Warning = ({ children }: { children: ReactNode }) => <p className="ask-warning"><TriangleAlert size={19} /><span>{children}</span></p>;
const Watched = ({ by }: { by?: Driver }) => (by === "automated" || navigator.webdriver) && <Warning>It can read what you type here too. If you did not start it, say no and close the browser.</Warning>;

const Spans = ({ span, set }: { span: Yes; set: (span: Yes) => void }) => (
  <div className="segments" role="radiogroup" aria-label="How long">
    {SPANS.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={span === id} onClick={() => set(id)}>{name}</button>)}
  </div>
);

// Entries to choose from, or the only one there is.
function Choose({ label, of, picked, set, keys, children }: { label: string; of: { id: string; name: string; more?: string }[]; picked?: string; set: (id: string) => void; keys?: boolean; children?: ReactNode }) {
  return (
    <div className={keys ? "ask-accounts ask-keys" : "ask-accounts"} role="radiogroup" aria-label={label}>
      {of.map(({ id, name, more }) => (
        <button key={id} type="button" role="radio" aria-checked={id === picked} disabled={of.length === 1} onClick={() => set(id)}>
          {of.length > 1 && <span className={id === picked ? "tickbox done" : "tickbox"}>{id === picked && <Check size={13} strokeWidth={3} />}</span>}
          <b title={name}>{name}</b>
          {more && <span>{more}</span>}
        </button>
      ))}
      {children}
    </div>
  );
}
const aboutKey = (item: ItemView) => (item.tail ? `Ends in ${item.tail}` : aboutItem(item));
// Those that programs may use, as far as they are still there.
const open = (items: ItemView[], ids: string[]) => ids.flatMap((id) => items.find((item) => item.id === id && !item.deletedAt && !item.noAgents) ?? []);

const Says = ({ from }: { from: Program }) => <>{from.name ? <>A program that says it is <b>{from.name}</b></> : "A program that does not say its name"}{from.folder && <>, in the folder <b>{from.folder}</b></>}.</>;

// Yes, with a proof that it is the person, and below it the ways to say no.
function Answers({ question, yes, other, children }: { question: Question; yes?: Omit<Reply, "choice"> & { choice: Yes }; other?: { reply: Reply; label: string; title: string }; children?: ReactNode }) {
  const { engine, agents } = useClient();
  const { data } = useSnapshot();
  const [typing, setTyping] = useState(!data.device);
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  const waits = useWaiting();
  const calm = useCalm() && !busy;
  useEffect(() => stopAsking, []); // a question that is over takes the one of Windows along
  const answer = (reply: Reply, proof?: () => Promise<Proof>) => void run(async () => agents!.answer(question.id, reply, await proof?.()));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (yes) answer(yes, async () => ({ password }));
  };
  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="ask-answer">
        {children}
        {typing ? (
          <form onSubmit={submit}>
            <SecretField label="Master password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className="btn main" disabled={!calm || !password || !yes}>{busy ? "Checking" : "Allow"}</button>
          </form>
        ) : (
          <button type="button" className={waits ? "btn asks" : "btn main"} disabled={!calm || !yes} onClick={() => answer(yes!, async () => ({ prf: await deviceSecret(engine) }))}><Fingerprint size={19} /> {waits ? "Waiting for" : "Allow with"} {deviceName(true)}</button>
        )}
        <div className="ask-other">
          <button type="button" className="btn" disabled={!calm} onClick={() => answer({ choice: "no", item: question.kind === "sign-in" ? question.items[0] : undefined })}>No</button>
          {other && <button type="button" className="btn" disabled={!calm} title={other.title} onClick={() => answer(other.reply)}>{other.label}</button>}
        </div>
        {!typing && <button type="button" className="link" onClick={() => setTyping(true)}>Use the master password instead</button>}
      </div>
    </>
  );
}

function SignIn({ question }: { question: SignInQuestion }) {
  const { data } = useSnapshot();
  const items = open(data.items, question.items);
  const [picked, setPicked] = useState("");
  const item = items.find((i) => i.id === picked) ?? items[0];
  const [span, setSpan] = useState<Yes>("once");
  const left = useTimeLeft(question.at);
  const { by, from, pages } = question;
  // Each entry can have a login page of its own.
  const page = item && pages?.[question.items.indexOf(item.id)];
  const host = page?.host || question.host;
  // One code or one old password is good for one thing. And nobody but a program may have
  // chosen a page that is not in the entry.
  const longer = canLast(question) && !page?.found;
  const choice = longer ? span : "once";
  const title = question.need === "code" ? `Fill the two-factor code on ${host}?` : question.change ? `Fill your password on ${host}?` : `Sign in to ${host}?`;
  return (
    <Frame question={question} title={title} who={from ? <Says from={from} /> : WHO[by as Driver]} of={site(host)} left={left}>
      <Watched by={by as Driver} />
      {question.around && <Warning>Another page holds this login inside it: <b>{question.around}</b>.</Warning>}
      {question.to && <Warning>The form on that page sends it somewhere else: <b>{question.to}</b>.</Warning>}
      {question.inside && <Warning>Somebody is signed in on that page already. This may confirm something else there, such as a payment.</Warning>}
      {page?.found && <Warning><b>{page.name}</b> is not the address in your entry, but a page that is open in a tab. Say yes only if you know it.</Warning>}
      {items.length > 0 && <Choose label="Account" picked={item?.id} set={setPicked} of={items.map(({ id, title, username }) => ({ id, name: username || title, more: username && title }))} />}
      {longer && <Spans span={span} set={setSpan} />}
      <p className="meta">
        {choice === "once" ? "" : from ? "Only for this program and this account. " : "Only for this account, in that tab, on this site. "}
        {from
          ? <>CTRL opens <b>{page?.name}</b> in a tab of its own and signs in there. The program does not get the password, but it can then work in your account.</>
          : question.need === "code"
            ? "CTRL fills in the code and goes on. It works for a moment only."
            : question.change
              ? "CTRL fills in the password you have now. The program could read it there."
              : "CTRL fills it in and presses the button. The program could read it until the page moves on."}
        {longer && item?.hasTotp && " If the site asks for the two-factor code right after that, CTRL fills it in too."}
      </p>
      <Answers question={question} yes={item && { choice, item: item.id }} other={item && { reply: { choice: "never", item: item.id }, label: "Never for AIs", title: "Programs will not even learn that this account exists" }} />
    </Frame>
  );
}

// A program on this computer wants to know which accounts there are.
const LOOKS: Record<LookQuestion["tool"], string> = { find: "It looks for", attention: "It asks what needs attention", activity: "It asks what AIs did in CTRL", projects: "It asks what your projects run on" };
function Look({ question }: { question: LookQuestion }) {
  const { from, may, tool, words } = question;
  const [span, setSpan] = useState<Yes>("once");
  const [everyone, setEveryone] = useState(false);
  const left = useTimeLeft(question.at);
  const longer = span !== "once";
  return (
    <Frame question={question} title={may === "problems" ? "Let it see which passwords are weak?" : "Let it see your accounts?"} left={left}
      who={<Says from={from} />}>
      <div className="ask-accounts"><div>{words ? <><span>{tool === "projects" ? "The project" : LOOKS[tool]}</span><b title={words}>{words}</b></> : <b>{LOOKS[tool]}</b>}</div></div>
      <Spans span={span} set={setSpan} />
      <p className="meta">
        {may === "problems"
          ? "It gets the names of those accounts and what is wrong with each, but no password."
          : `It gets names, sites, usernames and expiry dates${longer ? " of every account it looks for, what your projects run on and what AIs did in CTRL" : ""}, but no password, no key and no note.`}
        {" "}What it gets becomes part of its conversation.
      </p>
      {longer && may === "names" && <label className="check"><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Every AI on this computer may do that</label>}
      <Answers question={question} yes={{ choice: span, everyone: longer && may === "names" && everyone }} />
    </Frame>
  );
}

// A program wants to start something with a key. The person has to have had all of it in
// sight before they can say yes, so that nothing hides below the edge.
function Run({ question }: { question: RunQuestion }) {
  const { items } = useSnapshot().data;
  const { from, terminal, command, file, folder } = question;
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [span, setSpan] = useState<Yes>("once");
  const [number, setNumber] = useState("");
  const [seen, setSeen] = useState(false);
  const end = useRef<HTMLSpanElement>(null);
  const left = useTimeLeft(question.at);
  useEffect(() => {
    // The lowest part of the window is under the answers.
    const watch = new IntersectionObserver((all) => all.some((one) => one.isIntersecting) && setSeen(true), { rootMargin: "0px 0px -150px" });
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, []);
  const wanted = question.wanted.map((one, i) => {
    const fit = open(items, one.items);
    return { ...one, fit, item: fit.find(({ id }) => id === picks[i]) ?? fit[0] };
  });
  const missing = wanted.find(({ item }) => !item);
  // The key of another project, where CTRL knows which one is in that folder.
  const here = projectsIn(items, folder, from.folder);
  const strange = here.length > 0 && wanted.flatMap(({ item }) => (item ? [{ item, of: projectsOf(items, item.id) }] : [])).find(({ of }) => of.length > 0 && !of.some((one) => here.includes(one)));
  const [first] = wanted;
  const what = wanted.length > 1 ? `${wanted.length} of your keys` : first?.item?.title;
  const ready = !missing && seen && (!terminal || number.length === 2);
  return (
    <Frame question={question} left={left} of={wanted.length === 1 ? first?.item : undefined} by={terminal ? SquareTerminal : Bot}
      title={missing ? "There is no such key" : terminal ? `Give ${what} to a terminal?` : `Run a command with ${what}?`}
      who={terminal ? <>Somebody started <b>ctrl run</b>{from.folder && <>, in the folder <b>{from.folder}</b></>}.</> : <Says from={from} />}>
      {missing
        ? <Warning>No key that programs may use is called <b>{missing.which}</b>. Look in CTRL for its name, and whether it says <b>Never for AIs</b>.</Warning>
        : strange && <Warning><b>{strange.item.title}</b> belongs to <b>{strange.of.map(({ title }) => title).join(", ")}</b>, but <b>{here[0]!.title}</b> is in that folder.</Warning>}
      {!missing && terminal && <Warning>The terminal gets the key itself. If you did not just start <b>ctrl run</b> there, say no.</Warning>}
      <div className="ask-command" tabIndex={0} role="group" aria-label="The command">
        <code>{sayCommand(command)}<span ref={end}>{" "}</span></code>
      </div>
      <p className="ask-place">
        {!seen && <b>There is more of it. Scroll to its end before you can allow it.</b>}
        <span>In <b>{folder}</b></span>
        {file && <span>Starts <b>{file}</b></span>}
      </p>
      {!missing && wanted.map(({ which, variables, fit, item }, i) => (
        <Choose key={which} keys label={`Key for ${variables[0]!.name}`} picked={item?.id} set={(id) => setPicks({ ...picks, [i]: id })} of={fit.map((one) => ({ id: one.id, name: one.title, more: aboutKey(one) }))}>
          <p>{variables.map(({ name, part }) => <span key={name}>{part === "id" ? "Its ID as" : "As"} <code>{name}</code></span>)}</p>
        </Choose>
      ))}
      {!terminal && <Spans span={span} set={setSpan} />}
      {!missing && (
        <p className="meta">
          {span !== "once" && "Only for exactly this command, but also when files that it uses have changed. "}
          {terminal ? "The key goes into the command that starts there, and into no file. " : "The program that asks does not get the key, and CTRL takes it out of what the command writes. "}
          The command itself can do anything with it.
        </p>
      )}
      <Answers question={question} yes={ready ? { choice: span, picks: wanted.map(({ item }) => item!.id), number: terminal ? Number(number) : undefined } : undefined}
        other={!terminal && wanted.length === 1 && first?.item ? { reply: { choice: "never", item: first.item.id }, label: "Never for AIs", title: "Programs will not even learn that this key exists" } : undefined}>
        {terminal && !missing && <Field label="Number that the terminal shows" className="mono" inputMode="numeric" maxLength={2} autoFocus value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))} />}
      </Answers>
    </Frame>
  );
}

// A program brings a key. It gets an entry of its own, or takes the place of an old one.
function Save({ question }: { question: SaveQuestion }) {
  const { items } = useSnapshot().data;
  const { title, tail, user, expires, place, twin } = question;
  const [picked, setPicked] = useState(question.replace ? question.items[0]! : "");
  const left = useTimeLeft(question.at);
  const old = open(items, question.items);
  const into = old.find(({ id }) => id === picked);
  const same = items.find(({ id }) => id === twin?.item);
  const issuer = issuerById(question.issuer);
  const [home, another] = projectsIn(items, place?.file, question.from.folder);
  const asked = question.asks.includes(into?.id ?? "") ? (issuer ?? issuerById(into?.issuer)) : undefined;
  return (
    <Frame question={question} left={left} of={into ?? { title, kind: "key", issuer: issuer?.id }} title={into ? `Put a new key into ${into.title}?` : `Save a new key as "${title}"?`} who={<Says from={question.from} />}>
      {!place && <Warning>This program sent the key itself, so it has seen it, and the key stays in its conversation. Make a new one when you can.</Warning>}
      {same && <Warning>{twin!.until ? <>This is an old key of <b>{same.title}</b>.</> : <>CTRL has this key already, in <b>{same.title}</b>.</>}</Warning>}
      <div className="ask-accounts ask-keys">
        <div><b>{issuer?.name ?? "Key"}</b>{tail && <span>Ends in {tail}</span>}</div>
        {user && <div><b title={user}>{user}</b><span>Its ID</span></div>}
        {expires && <div><b>Expires on {new Date(`${expires}T12:00:00`).toLocaleDateString(undefined, { dateStyle: "long" })}</b><span>It says</span></div>}
      </div>
      {place && <p className="ask-place"><span>From <b>{place.file}</b></span><span>It is called <b>{place.variable}</b> there</span></p>}
      {old.length > 0 && <Choose label="Where it goes" picked={into?.id ?? ""} set={setPicked} of={[{ id: "", name: "A new entry" }, ...old.map((one) => ({ id: one.id, name: `Replace ${one.title}`, more: aboutKey(one) }))]} />}
      <p className="meta">
        {into ? "The old key stays in the history of that entry. " : ""}
        {place ? "CTRL took it from that file itself. The file stays as it is. " : ""}
        {asked ? `CTRL then asks ${asked.name} whether it works. ` : ""}
        {home && !another && `It becomes a key of ${home.title}, the project in that folder.`}
      </p>
      <Answers question={question} yes={{ choice: "once", item: into?.id }} />
    </Frame>
  );
}

// A program says what projects run on. Each thing has a tick, and a choice where several
// accounts could be meant.
function Link({ question }: { question: LinkQuestion }) {
  const { items } = useSnapshot().data;
  const { from, projects } = question;
  const uses = projects.flatMap(({ uses }) => uses);
  const [picks, setPicks] = useState(() => uses.map(({ guess = "" }) => guess));
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const left = useTimeLeft(question.at);
  const set = (at: number, id: string) => setPicks(picks.map((pick, i) => (i === at ? id : pick)));
  const toggle = (at: number) => setOff((old) => { const next = new Set(old); if (!next.delete(at)) next.add(at); return next; });
  const [one] = projects;
  const unknown = [...new Set(projects.flatMap(({ unknown }) => unknown))];
  let at = 0;
  return (
    <Frame question={question} left={left} by={Waypoints} who={<Says from={from} />}
      title={projects.length > 1 ? `Add to ${projects.length} projects?` : one!.id ? `Add to ${one!.title}?` : `Make ${one!.title} a project?`}>
      {projects.map((project) => (
        <div key={project.id ?? project.title} className="ask-accounts ask-uses">
          {(projects.length > 1 || project.url || project.folder) && (
            <p><b>{project.title}</b><span>{[projects.length > 1 && !project.id && "New", siteName(project.url)].filter(Boolean).join(", ")}</span>{project.folder && <span>In {project.folder}</span>}</p>
          )}
          {project.uses.map(({ place, name, items: ids, guess }) => {
            const i = at++;
            const fit = open(items, ids);
            const item = fit.find(({ id }) => id === picks[i]);
            const what = placeOf(place);
            const title = place ? nameOf(place) : (item?.title ?? "");
            return (
              <div key={i} className={off.has(i) ? "off" : ""}>
                <label>
                  <input type="checkbox" checked={!off.has(i)} onChange={() => toggle(i)} />
                  <span className={off.has(i) ? "tickbox" : "tickbox done"}>{!off.has(i) && <Check size={13} strokeWidth={3} />}</span>
                  <Logo item={place ? { title, url: place } : (item ?? { title })} size={30} />
                  <span><b title={title}>{title}</b><span>{what ? `${what.what} ${sayPlace({ name, place: place! })}` : place ? siteName(place) : item && (item.kind === "key" ? aboutKey(item) : aboutItem(item))}</span></span>
                </label>
                {(fit.length > 1 || (place && fit.length > 0 && !guess)) && (
                  <select aria-label={`Account for ${title}`} disabled={off.has(i)} value={picks[i]} onChange={(e) => set(i, e.target.value)}>
                    {place && <option value="">Which account?</option>}
                    {fit.map((one) => <option key={one.id} value={one.id}>{one.kind === "key" ? `${one.title}, ${aboutKey(one)}` : one.username || one.title}</option>)}
                  </select>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <p className="meta">
        {unknown.length > 0 && <>CTRL has nothing called {unknown.map((name) => `"${name}"`).join(", ")}. </>}
        This only says what a project runs on. No account and no key changes, and the program gets no right to use them.
      </p>
      <Answers question={question} yes={{ choice: "once", picks: picks.map((pick, i) => (off.has(i) ? LEFT_OUT : pick)) }} />
    </Frame>
  );
}

// Only while the person lets programs ask for this at all.
function Show({ question }: { question: ShowQuestion }) {
  const { data } = useSnapshot();
  const [picked, setPicked] = useState("");
  const left = useTimeLeft(question.at);
  const items = open(data.items, question.items);
  const item = items.find(({ id }) => id === picked) ?? items[0];
  const noun = item?.kind === "key" ? "key" : "password";
  return (
    <Frame question={question} left={left} of={item} title={item ? `Let it see the ${noun} for ${item.title}?` : "This entry is gone"} who={<Says from={question.from} />}>
      <Warning>It gets the {noun} itself. That stays in its conversation, on this computer and at the company behind the AI. Change it afterwards.</Warning>
      {items.length > 0 && <Choose label="Entry" picked={item?.id} set={setPicked} of={items.map((one) => ({ id: one.id, name: one.title, more: one.kind === "key" ? aboutKey(one) : one.username }))} />}
      <p className="meta">It asked for <b>{question.which}</b>. To sign in or to run a command, no program needs this.</p>
      <Answers question={question} yes={item && { choice: "once", item: item.id }} other={item && { reply: { choice: "never", item: item.id }, label: "Never for AIs", title: "Programs will not even learn that this entry exists" }} />
    </Frame>
  );
}

function Keep({ question }: { question: KeepQuestion }) {
  const { agents } = useClient();
  const { busy, error, run } = useAction();
  const calm = useCalm() && !busy;
  const decide = (action: string) => void run(() => agents!.decide(question.id, action));
  const [main, ...others] = question.actions;
  const button = (id: string, label: string, first = false) => <button key={id} type="button" className={first ? "btn main" : "btn"} disabled={!calm} onClick={() => decide(id)}>{label}</button>;
  return (
    <Frame question={question} title={question.title} who={WHO[question.by]} of={site(question.host)}>
      <Watched by={question.by} />
      <div className="ask-accounts"><div><b>{question.detail}</b><span>{question.host}</span></div></div>
      <p className="meta">{question.saved ? "The new key is safe in your vault already. Until you answer, both stay." : "This may not come from you, so your vault stays as it is until you answer."}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="ask-answer">
        {main && button(main.id, main.label, true)}
        <div className="ask-other">{button("no", "No")}{others.map(({ id, label }) => button(id, label))}</div>
      </div>
    </Frame>
  );
}

function Root() {
  const { agents } = useClient();
  const { ready, data } = useSnapshot();
  const [id, setId] = useState("");
  const [came, setCame] = useState(() => location.hash.slice(1)); // somebody comes from its page. It can still be on its way here
  const at = (id: string) => data.asks.find((one) => one.id === id);
  // Another one that arrives does not take the place of the one being read.
  const question = at(came) ?? at(id) ?? data.asks[0];
  useEffect(() => {
    const go = () => setCame(location.hash.slice(1));
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  useEffect(() => {
    if (question) {
      setId(question.id);
      if (question.id === came) setCame("");
    }
    // Answered, over, or CTRL is locked. But the next one can be on its way here, or be gone
    // again before it was seen. So it asks after each change.
    else if (ready) void agents!.leave().then((over) => over && window.close(), () => window.close());
  }, [ready, question, data]);
  if (!question) return <main className="gate black" aria-busy="true" />;
  const { id: key, kind } = question;
  if (kind === "keep") return <Keep key={key} question={question} />;
  if (kind === "look") return <Look key={key} question={question} />;
  if (kind === "run") return <Run key={key} question={question} />;
  if (kind === "save") return <Save key={key} question={question} />;
  if (kind === "link") return <Link key={key} question={question} />;
  return kind === "show" ? <Show key={key} question={question} /> : <SignIn key={key} question={question} />;
}

export const AskWindow = ({ live }: { live: Live }) => <LiveContext value={live}><Root /></LiveContext>;

// On the other screens, when a question waits in that window.
export function Waiting() {
  const { agents } = useClient();
  const { asks } = useSnapshot().data;
  if (!asks.length) return null;
  const [first] = asks;
  const sure = asks.some((ask) => !("by" in ask) || ask.by !== "unknown"); // that it is a program
  const title = asks.length > 1 ? `${asks.length} questions ${sure ? "about programs" : "wait for your answer"}` : `A ${sure ? "program" : "question"} waits for your answer`;
  return (
    <button type="button" className="ask-waiting" onClick={() => agents!.show()}>
      <span className="ask-bot">{sure ? <Bot size={18} /> : <MessageCircleQuestionMark size={18} />}</span>
      <span><b>{title}</b>{asks.length === 1 && <span>{"host" in first! ? first.host : first!.from.name}</span>}</span>
      <ArrowRight size={18} />
    </button>
  );
}

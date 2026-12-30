// The first screen: what expires when, what to do next, what was found.
import { ArrowLeft, ArrowRight, Check, ClipboardPaste, Import, Plus, RefreshCw, Search, Ticket, X } from "lucide-react";
import { useState } from "react";
import type { Driver } from "../core/agents";
import { nameOf } from "../core/brands";
import { expiryText } from "../core/codes";
import { describeDays } from "../core/dates";
import { healthScore, healthWord } from "../core/health";
import { ideasFrom } from "../core/projects";
import { siteName } from "../core/sites";
import type { Issue, ItemView, MadeView } from "../core/vault";
import { Programs } from "./activity";
import { Waiting } from "./ask";
import { Another } from "./beside";
import { useClient, useSnapshot } from "./client";
import { deviceName } from "./device";
import { Dial } from "./dial";
import { RenewDialog } from "./items";
import { Logo } from "./logo";
import { aboutItem, CopyButton, Due, ItemRow, KIND_NAMES, Mark, Ring, say, Sure } from "./parts";
import { IdeaRow } from "./projects";

export const ISSUES: Record<Issue, { label: string; short: string; why: string }> = {
  expired: { label: "Expired", short: "Expired", why: "The date has passed. Renew it, or remove it if you no longer need it" },
  invalid: { label: "Rejected by the issuer", short: "Rejected", why: "The company that made this key no longer accepts it" },
  breached: { label: "Found in a leak", short: "Leaked", why: "Attackers have this password on their lists. Change it first" },
  twice: { label: "Given to two people", short: "Given twice", why: "Two devices gave away the same code before they knew of each other" },
  exposed: { label: "On a hacked site", short: "Hacked site", why: "Passwords were taken there while you used yours. Change it" },
  expiring: { label: "Expires within a month", short: "Expiring", why: "Renew it before something stops working" },
  wasting: { label: "Codes about to expire", short: "Expiring", why: "Give them away before their date, or they are lost" },
  conflict: { label: "Two passwords", short: "Two passwords", why: "There is a second password. Keep the one that works" },
  low: { label: "Codes running out", short: "Few left", why: "Make new ones before the next person asks" },
  reused: { label: "Used on several sites", short: "Reused", why: "One leaked site would open the others too" },
  weak: { label: "Easy to guess", short: "Weak", why: "Let CTRL generate a new one" },
  noexpiry: { label: "No expiry date", short: "No date", why: "Set when this key expires, or mark it as never" },
  insecure: { label: "Sent without protection", short: "No HTTPS", why: "This site has no HTTPS, so others on the network can read the password" },
};
export const ORDER = Object.keys(ISSUES) as Issue[];
export const worst = (item: ItemView) => ORDER.find((issue) => item.issues.includes(issue));
export const worstFirst = (items: ItemView[]) =>
  items
    .filter((i) => i.issues.length)
    .sort((a, b) => ORDER.indexOf(worst(a)!) - ORDER.indexOf(worst(b)!) || (a.days ?? 9e9) - (b.days ?? 9e9));

export function Status({ item }: { item: ItemView }) {
  const issue = worst(item);
  if (issue === "expired" || issue === "expiring" || issue === "wasting") return <Due days={item.days!} />;
  return issue ? <span className={["invalid", "breached", "exposed", "twice"].includes(issue) ? "note late" : "note"}>{issue === "low" && !item.pool!.free ? "None left" : ISSUES[issue].short}</span> : null;
}

const soonText = (item: ItemView) => `${item.title}, ${describeDays(item.days!).replace("Expires ", "").replace("Expired", "expired")}`;

function Hero({ dated, peek, empty, onOpen, onGo }: { dated: ItemView[]; peek?: ItemView; empty: boolean; onOpen: (id: string) => void; onGo: (view: string) => void }) {
  const { data } = useSnapshot();
  const { engine } = useClient();
  // What expired last is the likeliest to be broken right now. Then by date.
  const queue = [...dated.filter((i) => i.days! < 0).reverse(), ...dated.filter((i) => i.days! >= 0)];
  const [picked, setPicked] = useState<string>();
  const [renewing, setRenewing] = useState<string>(); // by id, because a renewed one leaves the front of the queue
  const at = Math.max(0, queue.findIndex((i) => i.id === picked));
  const item = queue[at];
  const shown = peek?.days !== undefined ? peek : item;
  const calm = item && !picked && item.days! > 30;
  const after = queue[at + 1];
  const move = (to: ItemView | undefined) => to && setPicked(to.id);

  return (
    <section className="hero black">
      <div className="hero-top">
        <Mark word size={26} />
        {data.sync.repo && <button type="button" className={data.sync.error ? "icon late" : "icon"} aria-label={data.sync.error ? "Sync problem" : "Sync now"} onClick={() => (data.sync.error ? onGo("settings/sync") : void engine.syncNow(true).catch(() => undefined))}><RefreshCw size={20} className={data.sync.busy ? "spin" : ""} /></button>}
        <button type="button" className="icon" aria-label="Search" onClick={() => onGo("all?")}><Search size={21} /></button>
      </div>
      <Dial items={dated.map((i) => ({ id: i.id, title: i.title, days: i.days! }))} shown={shown && { id: shown.id, title: shown.title, days: shown.days! }} onChoose={setPicked} />
      <div className="hero-text">
        {item ? (
          <>
            <h1 key={item.id}>{calm ? "Nothing expires in the next month" : expiryText(item)}</h1>
            <p>{calm ? `First comes ${soonText(item)}.` : `${KIND_NAMES[item.kind]}. ${aboutItem(item)}`}</p>
            <div className="actions">
              {calm ? <button type="button" className="btn main" onClick={() => onGo("all/new")}><Plus size={18} /> Add something</button> : item.pool ? <button type="button" className="btn main" onClick={() => onOpen(item.id)}><Ticket size={18} /> Give a code</button>
                : <button type="button" className="btn main" onClick={() => setRenewing(item.id)}><RefreshCw size={17} /> Renew it</button>}
              {!(item.pool && !calm) && <button type="button" className="btn" onClick={() => onOpen(item.id)}>Show details</button>}
            </div>
            {queue.length > 1 && (
              <div className="hero-next">
                {at > 0 && <button type="button" className="icon" aria-label="Earlier date" onClick={() => move(queue[at - 1])}><ArrowLeft size={17} /></button>}
                {after ? <button type="button" className="hero-then" onClick={() => move(after)}><span>Then {soonText(after)}</span><ArrowRight size={17} /></button> : <span>That is the last date.</span>}
              </div>
            )}
          </>
        ) : (
          <>
            <h1>{empty ? "Your vault is ready to be filled" : "No expiry dates yet"}</h1>
            <p>{empty ? "Bring what your browser already saved, or paste a key and watch CTRL read it." : "Add a key, a license or a domain name, and this dial counts down to its date."}</p>
            <div className="actions">
              {empty && <button type="button" className="btn main" onClick={() => onGo("import")}><Import size={17} /> Import passwords</button>}
              <button type="button" className={empty ? "btn" : "btn main"} onClick={() => onGo("key/new")}><ClipboardPaste size={17} /> Paste a key</button>
            </div>
          </>
        )}
      </div>
      {renewing && <RenewDialog id={renewing} onClose={() => setRenewing(undefined)} />}
    </section>
  );
}

function Launch({ items }: { items: ItemView[] }) {
  const { openAndFill } = useClient();
  const recent = items
    .filter((i) => i.url && i.kind !== "key" && i.kind !== "project" && (i.favorite || i.usedAt))
    .sort((a, b) => Number(b.favorite ?? false) - Number(a.favorite ?? false) || (b.usedAt ?? 0) - (a.usedAt ?? 0))
    .slice(0, 14);
  if (recent.length < 3) return null;
  return (
    <nav className="launch" aria-label="Open again">
      {recent.map((item) => (
        <button key={item.id} type="button" title={item.username ? `${item.title}, ${item.username}` : item.title} onClick={() => openAndFill(item.id, item.url!)}>
          <Logo item={item} size={52} />
          <span>{item.title}</span>
        </button>
      ))}
    </nav>
  );
}

// Passwords that CTRL made for a page and that no entry holds. Nobody else knows
// them, so they wait here instead of being lost with a closed tab. So do those that a
// program typed while nobody could be asked.
const TYPED: Record<Driver, string> = { claude: "typed by Claude", automated: "typed by a program", unknown: "maybe typed by an AI" };
const MADE: Record<Driver, string> = { claude: "made for Claude", automated: "made for a program", unknown: "maybe made for an AI" };
const aboutMade = ({ username, at, by, typed }: MadeView) =>
  [username || new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long" }), by && (typed ? TYPED : MADE)[by]].filter(Boolean).join(", ");
function Unsaved({ onOpen }: { onOpen: (id: string) => void }) {
  const { engine } = useClient();
  const made = useSnapshot().data.made ?? [];
  const [leaving, setLeaving] = useState<MadeView>();
  if (!made.length) return null;
  const typed = made.some((one) => one.typed);
  return (
    <section className="card">
      <h2>{typed ? "Passwords without an account" : "New passwords without an account"}</h2>
      <p className="quiet">{typed ? "CTRL made them for a page, or a program typed them, and no account has them. Keep the ones you need." : "CTRL made them for a page but saw no account being created. Keep the ones you used."}</p>
      <div className="list">
        {made.slice(0, 6).map((one) => (
          <div key={one.id} className="row">
            <div className="row-main">
              <Logo item={{ url: one.origin, title: nameOf(one.origin) }} />
              <span className="row-text"><b>{nameOf(one.origin)}</b><span className="whole">{aboutMade(one)}</span></span>
            </div>
            <CopyButton label="password" get={() => engine.madeSecret(one.id)} />
            <button type="button" className="btn small" aria-label={`Keep the password for ${nameOf(one.origin)}`} onClick={() => void engine.keepMade(one.id).then((id) => id && onOpen(id))}>Keep</button>
            <button type="button" className="icon" title="Not used" aria-label={`Forget the password for ${nameOf(one.origin)}`} onClick={() => setLeaving(one)}><X size={17} /></button>
          </div>
        ))}
      </div>
      {leaving && <Sure title={`Forget the password for ${nameOf(leaving.origin)}?`} text="If you did use it there, nobody can bring it back." action="Forget it" run={() => engine.dismissMade(leaving.id)} onClose={() => setLeaving(undefined)} />}
    </section>
  );
}

export function Today({ onOpen, onGo }: { onOpen: (id: string) => void; onGo: (view: string) => void }) {
  const { engine, extension } = useClient();
  const { data } = useSnapshot();
  const [peek, setPeek] = useState<ItemView>();
  const items = data.items.filter((i) => !i.deletedAt);
  const dated = items.filter((i) => i.days !== undefined).sort((a, b) => a.days! - b.days!);
  const todo = worstFirst(items);
  const score = healthScore(items);
  const count = (issue: Issue) => items.filter((i) => i.issues.includes(issue)).length;
  const lines = (["breached", "exposed", "reused", "weak", "noexpiry", "conflict"] as const).map((issue) => ({ issue, n: count(issue) })).filter((l) => l.n).slice(0, 3);
  const { keys = [], paper } = data.spares ?? {};
  const steps = [
    { done: Boolean(paper || keys.length), text: extension ? "Keep a second key, phone or paper" : "Keep the recovery code on paper", go: "settings/security" },
    { done: items.some((i) => i.source?.endsWith("import")), text: "Bring in your saved passwords", go: "import" },
    { done: Boolean(data.sync.repo), text: "Sync your devices, with a safe copy", go: "settings/sync" },
    { done: data.device, text: `Unlock with ${deviceName(extension)}`, go: "settings/security" },
  ];
  const done = steps.filter((s) => s.done).length;
  // One place alone can be anything. Two with the same name are a project.
  const idea = ideasFrom(items, data.places ?? []).find(({ name, project, places }) => project || (name && places.length > 1));

  return (
    <div className="view today">
      <Hero dated={dated} peek={peek} empty={!items.length} onOpen={onOpen} onGo={onGo} />
      <Waiting />
      <Launch items={items} />
      <div className="columns">
        <section className="card">
          <h2>Do next {todo.length > 6 && <button type="button" className="link" onClick={() => onGo("health")}>All {todo.length}</button>}</h2>
          {todo.length === 0 && <p className="quiet">{items.length ? "Nothing needs you right now." : "Expiring keys and risky passwords appear here."}</p>}
          <div className="list">
            {todo.slice(0, 6).map((item) => (
              <ItemRow key={item.id} item={item} note={<Status item={item} />} onClick={() => onOpen(item.id)} onPeek={(on) => setPeek(on && item.days !== undefined ? item : undefined)} />
            ))}
          </div>
        </section>
        <div className="side">
          <Programs onGo={onGo} />
          <Unsaved onOpen={onOpen} />
          <Another onGo={onGo} />
          {idea && (
            <section className="card">
              <h2>{idea.project ? "New in a project" : "Is this a project?"} <button type="button" className="link" onClick={() => onGo("project")}>All</button></h2>
              <IdeaRow key={idea.places[0]!.place} idea={idea} onOpen={(id) => onGo(`project/${id}`)} />
            </section>
          )}
          {done < steps.length && (
            <section className="card">
              <h2>Set up <span className="count"><Ring part={done / steps.length} size={18} /> {done} of {steps.length}</span></h2>
              <div className="list">
                {steps.map((step) => (
                  <button key={step.text} type="button" className="step" disabled={step.done} onClick={() => onGo(step.go)}>
                    <span className={step.done ? "tickbox done" : "tickbox"}>{step.done && <Check size={13} strokeWidth={3} />}</span>
                    <span>{step.text}</span>
                    {!step.done && <ArrowRight size={17} />}
                  </button>
                ))}
              </div>
            </section>
          )}
          {score !== null && (
            <button type="button" className="card health-card" onClick={() => onGo("health")}>
              <Ring part={score / 100} size={104} width={11}><b>{score}</b></Ring>
              <span>
                <h2>{healthWord(score)}</h2>
                {lines.length ? lines.map(({ issue, n }) => <span key={issue}><b>{n}</b> {ISSUES[issue].label.toLowerCase()}</span>) : <span>No leaked, weak or repeated passwords.</span>}
              </span>
            </button>
          )}
          {(data.found.length > 0 || extension) && (
            <section className="card">
              <h2>Found while browsing</h2>
              <p className="quiet">
                {!data.found.length ? "Sites where you are signed in but that CTRL does not know yet appear here."
                  : <>You are signed in to these. Many sites show the name only in their account menu, so open it there once. No site shows a password: <button type="button" className="link" onClick={() => onGo("import")}>import them from your browser</button>, or sign in once more.</>}
              </p>
              <div className="list found">
                {data.found.slice(0, 6).map((found) => (
                  <div key={found.origin} className="row">
                    <div className="row-main">
                      <Logo item={{ url: found.origin, title: found.title }} />
                      <span className="row-text"><b>{found.title}</b><span>{found.username || (siteName(found.origin) === found.title ? "Name not seen yet" : siteName(found.origin))}</span></span>
                    </div>
                    <button type="button" className="btn small" aria-label={found.kept ? `Add the name to ${found.title}` : `Keep ${found.title}`} onClick={() => void engine.keepFound(found.origin, found.username).then(onOpen, (e: Error) => say(e.message))}>{found.kept ? "Add name" : "Keep"}</button>
                    <button type="button" className="icon" title="Not an account" aria-label={`Dismiss ${found.title}`} onClick={() => void engine.dismissFound(found.origin)}><X size={17} /></button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}


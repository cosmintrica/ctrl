// What was used, when and by whom: the page with all of it, the last rows of one
// entry, and on Today what programs did.
import { Bot, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { byProgram, canBeYou, sayUse, whoDid, type Filter, type Use } from "../core/activity";
import { nameOf } from "../core/brands";
import { addDays, dateKey, DAY } from "../core/dates";
import { parseSite } from "../core/sites";
import type { ItemView } from "../core/vault";
import { AtWork, useWorking } from "./agents";
import { useClient, useSnapshot } from "./client";
import { Logo } from "./logo";
import { Blank, Confirm, Mark } from "./parts";
import "./activity.css";

function useActivity(filter: Filter): Use[] | undefined {
  const { engine } = useClient();
  const { data } = useSnapshot(); // anew with every change
  const [uses, setUses] = useState<Use[]>();
  const wanted = JSON.stringify(filter);
  useEffect(() => {
    let live = true;
    engine.activity(JSON.parse(wanted) as Filter).then((found) => live && setUses(found), () => undefined); // locked meanwhile
    return () => {
      live = false;
    };
  }, [engine, wanted, data]);
  return uses;
}

const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const dayOf = (at: number) => {
  const key = dateKey(at);
  if (key === dateKey()) return "Today";
  if (key === addDays(-1)) return "Yesterday";
  const year = key.slice(0, 4) === dateKey().slice(0, 4) ? undefined : "numeric";
  return new Date(at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year });
};
const when = (at: number) => (dateKey(at) === dateKey() ? clock(at) : `${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${clock(at)}`);

function Said({ use }: { use: Use }) {
  const [from, to] = [clock(use.from ?? use.at), clock(use.at)];
  return <><em>{whoDid(use)}</em> {sayUse(use)}{use.did === "worked" && from !== to && ` from ${from} to ${to}`}</>;
}
function Face({ use }: { use: Use }) {
  if (!byProgram(use)) return <span className="use-bot you"><UserRound size={14} /></span>;
  return <span className={use.by === "unknown" ? "use-bot maybe" : "use-bot"}><Bot size={15} /></span>;
}

function UseRow({ use, onGo }: { use: Use; onGo: (to: string) => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const item = data.items.find((i) => i.id === use.item);
  const url = use.host && `https://${use.host}`;
  const title = item?.title ?? (url ? nameOf(url) : use.item ? "A deleted entry" : "Your vault");
  const inside = (
    <>
      <span className="use-face">
        {item || url ? <Logo item={item ?? { title, url }} /> : <span className="logo own"><Mark size={22} /></span>}
        {byProgram(use) && <Face use={use} />}
      </span>
      <span className="row-text"><b>{title}</b><span><Said use={use} />{!item && use.user && `, as ${use.user}`}</span></span>
      <time dateTime={new Date(use.at).toISOString()}>{clock(use.at)}</time>
    </>
  );
  return (
    <div className="row use">
      {item ? <button type="button" className="row-main" onClick={() => onGo(`${item.deletedAt ? "trash" : "all"}/${item.id}`)}>{inside}</button> : <div className="row-main">{inside}</div>}
      {/* Nobody else than a program works where its mark was seen. The rest can be a mistake. */}
      {canBeYou(use) && use.did !== "worked" && <button type="button" className="link" onClick={() => void engine.itWasMe(use.id)}>It was me</button>}
    </div>
  );
}

const SHOWN = [["", "All"], ["programs", "AIs"], ["you", "You"]] as const;
const EMPTY = {
  "": { title: "Nothing was used yet", text: "From now on, every password and key that is used shows up here." },
  programs: { title: "No AI was here", text: "And no other program. What they use shows up here, with their name." },
  you: { title: "You used nothing yet", text: "What you fill in, copy or look at shows up here." },
};
const STEP = 100;

// `part` is what comes after the address of the page: whose rows to show.
export function Activity({ part, onGo }: { part?: string; onGo: (to: string) => void }) {
  const { engine } = useClient();
  const [limit, setLimit] = useState(STEP);
  const [clearing, setClearing] = useState(false);
  const who = part === "programs" || part === "you" ? part : "";
  const uses = useActivity({ who: who || undefined, limit: limit + 1 });
  const days: Use[][] = [];
  for (const use of (uses ?? []).slice(0, limit))
    if (dayOf(use.at) === dayOf(days.at(-1)?.[0]?.at ?? 0)) days.at(-1)!.push(use);
    else days.push([use]);
  return (
    <div className="view narrow activity">
      <header>
        <div>
          <h1>Activity</h1>
          <p className="lead">What was used on this device, when, and by whom. It is encrypted and stays here.</p>
        </div>
        <div className="segments" role="radiogroup" aria-label="Whose activity">
          {SHOWN.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={who === id} onClick={() => { setLimit(STEP); onGo(id ? `activity/${id}` : "activity"); }}>{name}</button>)}
        </div>
      </header>
      {days.map((rows) => (
        <section key={dateKey(rows[0]!.at)} className="card">
          <h2>{dayOf(rows[0]!.at)}</h2>
          <div className="list">{rows.map((use) => <UseRow key={use.id} use={use} onGo={onGo} />)}</div>
        </section>
      ))}
      {uses?.length === 0 && <Blank {...EMPTY[who]} />}
      {uses && uses.length > limit && <button type="button" className="btn" onClick={() => setLimit(limit + STEP)}>Show more</button>}
      {Boolean(uses?.length) && <p className="meta">Kept for 180 days, and for a year what programs did. <button type="button" className="link" onClick={() => setClearing(true)}>Clear the list</button></p>}
      {clearing && (
        <Confirm danger title="Clear the list?" text="What programs did is forgotten too, and nobody can bring it back. One line stays: that you cleared it." action="Clear it"
          onClose={() => setClearing(false)} run={async (password) => { await engine.clearActivity(password); setClearing(false); }} />
      )}
    </div>
  );
}

// In an entry: who used it lately. Its own address goes without saying.
export function Uses({ item }: { item: ItemView }) {
  const [all, setAll] = useState(false);
  const uses = useActivity({ item: item.id, limit: 200 });
  if (!uses?.length) return null;
  const home = parseSite(item.url)?.host;
  const short = (use: Use) => (use.host === home && use.did !== "worked" ? { ...use, host: undefined } : use);
  return (
    <section className="card uses">
      <h2>Activity {uses.length > 4 && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${uses.length}`}</button>}</h2>
      <ol>
        {uses.slice(0, all ? undefined : 4).map((use) => <li key={use.id}><Face use={use} /><span><Said use={short(use)} /></span><time dateTime={new Date(use.at).toISOString()}>{when(use.at)}</time></li>)}
      </ol>
    </section>
  );
}

// On Today, while an AI is connected or when one was in an account since yesterday.
export function Programs({ onGo }: { onGo: (to: string) => void }) {
  // What a program may still do stands above, with a button to end it.
  const uses = (useActivity({ who: "programs", limit: 12 }) ?? []).filter((use) => use.did !== "allowed" && Date.now() - use.at < DAY).slice(0, 4);
  const working = useWorking().length > 0;
  if (!uses.length && !working) return null;
  return (
    <section className="card">
      <h2>AIs in your accounts <button type="button" className="link" onClick={() => onGo("activity/programs")}>Show all</button></h2>
      <AtWork brief />
      {uses.length > 0 && <div className="list">{uses.map((use) => <UseRow key={use.id} use={use} onGo={onGo} />)}</div>}
    </section>
  );
}

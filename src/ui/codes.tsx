// Pools of codes: bringing a list in, giving codes away, seeing who has which one.
import { Check, ChevronLeft, Download, FileUp, Link2, ListChecks, Mail, Plus, Search, Share2, TriangleAlert, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { renderSVG } from "uqr";
import { readCodes, readCodeText, type CodeList } from "../core/codelist";
import { codesToCsv, codesToPaste, isDated, isLow, linkFor, messageFor, outlook, UNDATED, type Code, type Added, type CodeChange, type FoundCode, type NewCode } from "../core/codes";
import { addDays, dateKey, describeDays, daysUntil } from "../core/dates";
import type { ItemView, OpenItem } from "../core/vault";
import { useClient, useSnapshot } from "./client";
import { toneOf } from "./dial";
import { Letter } from "./logo";
import { CopyButton, Dialog, Due, Field, handOver, Ring, say, useAction } from "./parts";
import { UsedIn } from "./projects";

type Pool = Pick<OpenItem, "id" | "title" | "link" | "message">;
type PoolView = ItemView & { pool: NonNullable<ItemView["pool"]> };

const n = (count: number) => count.toLocaleString();
const codes = (count: number) => (count === 1 ? "1 code" : `${n(count)} codes`);
const day = (at: number | string) => new Date(typeof at === "string" ? `${at}T12:00:00` : at).toLocaleDateString(undefined, { day: "numeric", month: "long", ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
// In a row of a list, where the code needs the room.
const brief = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(at).getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
// A list from elsewhere does not always tell when.
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const mailOf = (to?: string) => to?.match(/[^\s<>",;]+@[^\s<>",;]+\.[^\s<>",;]+/)?.[0];
const everyone = (c: Code) => [c.to, ...(c.also ?? []).map((o) => o.to)].filter(Boolean).join(", ");
// A phone has a sheet for sending things. On a computer the clipboard is quicker.
const canShare = () => typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;

// --- What a person gets ---------------------------------------------------------------

function Ticket({ pool, code }: { pool: Pool; code: Code }) {
  const link = linkFor(pool, code);
  const qr = useMemo(() => link && renderSVG(link, { border: 0 }), [link]);
  return (
    <figure className={qr ? "ticket" : "ticket plain"}>
      <figcaption>
        <span>{pool.title}</span>
        <code style={{ "--length": Math.max(8, code.code.length) } as CSSProperties}>{code.code}</code>
        <span>{[everyone(code) && `For ${everyone(code)}`, code.expires && `${daysUntil(code.expires) > 0 ? "expires" : "expired"} ${day(code.expires)}`].filter(Boolean).join(", ").replace(/^e/, "E") || "For nobody yet"}</span>
      </figcaption>
      {qr && <div className="ticket-qr" role="img" aria-label="QR code with the link" dangerouslySetInnerHTML={{ __html: qr }} />}
    </figure>
  );
}

function Handing({ pool, code }: { pool: Pool; code: Code }) {
  const link = linkFor(pool, code);
  const message = messageFor(pool, code);
  const mail = mailOf(code.to);
  return (
    <div className="actions handing">
      {canShare()
        ? <button type="button" className="btn main" onClick={() => void navigator.share({ text: message }).catch(() => undefined)}><Share2 size={17} /> Send it</button>
        : <CopyButton main label="message" text={pool.message ? "Copy the message" : link ? "Copy the link" : "Copy the code"} secret={false} get={() => message} />}
      {mail && <a className="btn" href={`mailto:${encodeURIComponent(mail)}?subject=${encodeURIComponent(pool.title)}&body=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><Mail size={17} /> Email</a>}
      {(pool.message || link) && message !== code.code && <CopyButton label="code" text="Code" secret={false} get={() => code.code} />}
      {pool.message && link && <CopyButton label="link" text="Link" icon={Link2} secret={false} get={() => link} />}
    </div>
  );
}

function Many({ pool, list }: { pool: Pool; list: Code[] }) {
  const one = new Set(list.map((c) => c.to)).size === 1;
  const linked = Boolean(linkFor(pool, list[0]!));
  return (
    <>
      <h2>{codes(list.length)}{one && list[0]!.to ? ` for ${list[0]!.to}` : " given"}</h2>
      <ol className="batch">{list.map((c) => <li key={c.code}>{!one && <span>{c.to ?? "Nobody named"}</span>}<code>{c.code}</code></li>)}</ol>
      <div className="actions handing">
        <CopyButton main label="all" text={linked ? "Copy the links" : "Copy the codes"} secret={false} get={() => codesToPaste(pool, list)} />
        {linked && <CopyButton label="codes" text="Codes" secret={false} get={() => codesToPaste({}, list.map(({ link: _, ...c }) => c))} />}
        <button type="button" className="btn" onClick={() => void handOver(fileName(pool, "given"), codesToCsv({ link: pool.link, codes: list }), "text/csv")}><Download size={17} /> Save as a table</button>
      </div>
    </>
  );
}
const fileName = (pool: Pool, what: string) => `${pool.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "codes"}-${what}-${dateKey()}.csv`;

// --- Giving -----------------------------------------------------------------------------

export function Give({ view, given, onGiven, onMore }: { view: PoolView; given?: Code[]; onGiven: (list?: Code[]) => void; onMore?: () => void }) {
  const { engine } = useClient();
  const [text, setText] = useState("");
  const [each, setEach] = useState(1);
  const { busy, error, run } = useAction();
  const field = useRef<HTMLTextAreaElement>(null);
  const { free } = view.pool;
  const names = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const people = names.length ? names : [""];
  const times = Math.max(1, each); // the field may be empty for a moment
  const wanted = people.length * times;
  const again = names.filter((name) => view.people?.some((other) => other.split(", ").some((o) => same(o, name))));
  const give = () =>
    run(async () => {
      const list = await engine.giveCodes(view.id, people.flatMap((name) => Array<string>(times).fill(name)));
      onGiven(list);
      setText("");
      setEach(1);
      // It is almost always pasted somewhere next, so it is already copied.
      const copied = !canShare() && (await navigator.clipboard.writeText(list.length > 1 ? codesToPaste(view, list) : messageFor(view, list[0]!)).then(() => true, () => false));
      const { to } = list[0]!;
      const what = list.length > 1 ? `${codes(list.length)} given` : !to ? "One code given" : to.length < 25 ? `Given to ${to}` : "Given"; // the ticket says to whom
      say(copied ? `${what} and copied` : what, () => {
        onGiven(undefined);
        void engine.changeCodes(view.id, list.map((c) => c.code), { free: list[0]!.at });
      });
    });
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void give();
  };
  if (given?.length)
    return (
      <div className="give done" key={given[0]!.code}>
        {given.length > 1 ? <Many pool={view} list={given} /> : <><Ticket pool={view} code={given[0]!} /><Handing pool={view} code={given[0]!} /></>}
        {free > 0 && <button type="button" className="link" onClick={() => { onGiven(undefined); setTimeout(() => field.current?.focus()); }}>Give another</button>}
      </div>
    );
  if (!free)
    return (
      <div className="give">
        <h2>{view.pool.total ? "No code is left" : "This pool is empty"}</h2>
        <p>{view.pool.lost ? `${codes(view.pool.lost)} expired before anybody got ${view.pool.lost === 1 ? "it" : "them"}. If the offer goes on, choose Edit and give ${view.pool.lost === 1 ? "it" : "them"} a new date.` : view.pool.total ? "Make new ones where these came from, and bring that list here." : "Bring a list, and CTRL gives its codes away one by one."}</p>
        {onMore && <button type="button" className="btn main" onClick={onMore}><Plus size={18} /> Add codes</button>}
      </div>
    );
  return (
    <form className="give" onSubmit={(e: FormEvent) => { e.preventDefault(); void give(); }}>
      <label htmlFor={`for-${view.id}`}>Who is it for?</label>
      <textarea ref={field} id={`for-${view.id}`} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} placeholder="A name or an email" autoComplete="off" autoCapitalize="words" spellCheck={false} enterKeyHint="done" autoFocus={!matchMedia("(pointer: coarse)").matches} />
      <p className="give-note" role="status">
        {error ? <span className="error">{error}</span>
          : again.length ? <span className="note">{again.length > 1 ? `${again.length} of them already have one` : `${again[0]} already has one`}</span>
          : names.length > 1 ? `${names.length} people, ${times === 1 ? "one code" : codes(times)} each`
          : "Paste several names to give one to each."}
      </p>
      <div className="give-go">
        <button className="btn main" disabled={busy || wanted > free}>{busy ? "One moment" : wanted > free ? `Only ${n(free)} left` : wanted > 1 ? `Give ${codes(wanted)}` : again.length ? "Give another" : "Give a code"}</button>
        <label className="each"><span>{names.length > 1 ? "Each" : "How many"}</span><input type="number" min={1} max={Math.max(1, free)} value={each || ""} onChange={(e) => setEach(Math.max(0, Math.floor(+e.target.value)))} onBlur={() => setEach(each || 1)} /></label>
      </div>
    </form>
  );
}

// --- The page of a pool -------------------------------------------------------------------

type Tab = Code["state"];
const TABS: Record<Tab, string> = { free: "Left", given: "Given", used: "Used", lost: "Expired" };
const STEP = 60;

export function PoolPage({ item, view }: { item: OpenItem; view: PoolView }) {
  const { engine } = useClient();
  const [given, setGiven] = useState<Code[]>();
  const [chosen, setChosen] = useState<Tab>();
  // The list below then shows who has them.
  const onGiven = (list?: Code[]) => {
    setGiven(list);
    if (list?.length) setChosen("given");
  };
  const [asking, setAsking] = useState<"" | "more" | "mark">("");
  const { error, run } = useAction();
  const { pool, days } = view;
  const all = item.codes ?? [];
  const twice = all.filter((c) => c.twice);
  const undated = !item.deletedAt && pool.free > 0 && !all.some((c) => c.expires && c.state === "free");
  const some = pool.next < pool.free && `${codes(pool.next)} of ${n(pool.free)}`;
  const change = (list: string[], what: CodeChange) => void run(() => engine.changeCodes(item.id, list, what));
  const ahead = outlook(pool);
  const low = isLow(pool) && pool.free > 0; // without any, the card at the top says it
  const tone = days === undefined ? "" : toneOf(days);
  // What was given a moment ago, as it is now: marked, renamed or taken back.
  const shown = given?.map((g) => all.find((c) => c.code === g.code) ?? g);
  return (
    <>
      <section className={`dispenser black ${tone}`}>
        <Ring part={pool.free / (pool.total || 1)} size={156} width={15}><b>{n(pool.free)}</b><small>{pool.total ? `of ${n(pool.total)} left` : "codes"}</small></Ring>
        {!item.deletedAt && <Give view={view} given={shown} onGiven={onGiven} onMore={() => setAsking("more")} />}
      </section>
      {error && <p className="error" role="alert">{error}</p>}
      {(twice.length > 0 || low) && !item.deletedAt && (
        <ul className={twice.length ? "flags late" : "flags"}>
          {twice.map((c) => (
            <li key={c.code}>
              <TriangleAlert size={18} />
              <span>
                <b>Two people got the same code.</b> <span className="mono">{c.code}</span> went to {c.to ?? "somebody"} and then, on another device, to {c.also!.map((o) => o.to ?? "somebody").join(" and ")}. Only one of them can use it.
                <span className="actions">
                  <button type="button" className="btn small" disabled={!pool.free} onClick={() => void run(async () => onGiven(await engine.settleTwice(item.id, c.code)))}>Give {c.also![0]!.to ?? "the second"} a new one</button>
                  <button type="button" className="link" onClick={() => change([c.code], { settled: true })}>It is fine as it is</button>
                </span>
              </span>
            </li>
          ))}
          {low && <li><TriangleAlert size={18} /><span><b>Only {codes(pool.free)} left.</b> {ahead ?? "Make new ones before they run out."}</span></li>}
        </ul>
      )}
      {days !== undefined && (
        <p className="runs-out"><Due days={days} long /> <span>{view.expires && `on ${day(view.expires)}${some ? `, for ${some}` : ""}. `}{!low && ahead}</span></p>
      )}
      {undated && <AskDate count={pool.free} set={(expires) => change(all.filter((c) => !c.expires).map((c) => c.code), { expires })} />}
      {all.length > 0 && <Tracking item={item} view={view} all={all} chosen={chosen} onChoose={setChosen} />}
      <div className="actions">
        {!item.deletedAt && <button type="button" className="btn small" onClick={() => setAsking("more")}><Plus size={17} /> Add codes</button>}
        {!item.deletedAt && pool.total > 0 && <button type="button" className="btn small" onClick={() => setAsking("mark")}><ListChecks size={17} /> Mark from a list</button>}
        {pool.total > 0 && <button type="button" className="btn small" onClick={() => void handOver(fileName(item, "codes"), codesToCsv(item), "text/csv")}><Download size={17} /> Save as a table</button>}
      </div>
      <dl className="card">
        {item.message && <div className="line"><dt>Message</dt><dd className="notes">{item.message}</dd></div>}
        {item.link && <div className="line"><dt>Link</dt><dd>{item.link.replace(/^https?:\/\/(www\.)?/, "")}</dd></div>}
        {!item.deletedAt && <UsedIn item={view} />}
        {item.noAgents && <div className="line"><dt>For AIs</dt><dd>Closed. They do not learn that it exists.</dd></div>}
        {item.tags.length > 0 && <div className="line"><dt>Tags</dt><dd className="chips">{item.tags.map((t) => <span key={t} className="chip still">{t}</span>)}</dd></div>}
        {item.notes && <div className="line"><dt>Notes</dt><dd className="notes">{item.notes}</dd></div>}
      </dl>
      {asking === "more" && <MoreCodes pool={item} onClose={() => setAsking("")} />}
      {asking === "mark" && <MarkList item={item} onClose={() => setAsking("")} />}
    </>
  );
}

function AskDate({ count, set }: { count: number; set: (date: string) => void }) {
  const [date, setDate] = useState("");
  return (
    <form className="banner ask-date" onSubmit={(e) => { e.preventDefault(); if (date) set(date); }}>
      <span><b>When do they expire?</b> With a date, CTRL tells you before {count === 1 ? "it is" : "they are"} lost.</span>
      <input type="date" aria-label="Expiry date" value={date} min={addDays(1)} onChange={(e) => setDate(e.target.value)} />
      <button className="btn small" disabled={!date}>Set</button>
    </form>
  );
}

function Tracking({ item, view, all, chosen, onChoose }: { item: OpenItem; view: PoolView; all: Code[]; chosen?: Tab; onChoose: (tab: Tab) => void }) {
  const { engine } = useClient();
  const { pool } = view;
  const tab = chosen ?? (pool.given ? "given" : pool.used ? "used" : "free");
  const [query, setQuery] = useState("");
  const slow = useDeferredValue(query.trim().toLowerCase());
  const [limit, setLimit] = useState(STEP);
  const [open, setOpen] = useState<string>();
  const list = useMemo(() => {
    const at = (c: Code) => c.used ?? c.at ?? 0;
    const hit = all.filter((c) => (slow ? `${c.code} ${everyone(c)}`.toLowerCase().includes(slow) : c.state === tab));
    const until = (c: Code) => c.expires ?? "9";
    return hit.sort((a, b) => at(b) - at(a) || (until(a) < until(b) ? -1 : until(a) > until(b) ? 1 : a.code < b.code ? -1 : 1));
  }, [all, slow, tab]);
  const here = open ? all.find((c) => c.code === open) : undefined;
  const mark = (c: Code) => {
    const used = c.used === undefined;
    void engine.changeCodes(item.id, [c.code], { used });
    say(used ? "Marked as used" : "No longer marked as used", () => void engine.changeCodes(item.id, [c.code], { used: c.used ?? false }));
  };
  return (
    <section className="card tracking">
      <div className="counts" role="tablist" aria-label="Codes">
        {(Object.keys(TABS) as Tab[]).filter((t) => t !== "lost" || pool.lost).map((t) => (
          <button key={t} type="button" role="tab" aria-label={`${TABS[t]}, ${n(pool[t])}`} aria-selected={!slow && tab === t} onClick={() => { onChoose(t); setQuery(""); setLimit(STEP); }}><b>{n(pool[t])}</b>{TABS[t]}</button>
        ))}
      </div>
      {all.length > 8 && (
        <label className="search">
          <Search size={18} />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setLimit(STEP); }} placeholder="Find a person or a code" aria-label="Find a person or a code" autoComplete="off" autoCapitalize="none" spellCheck={false} />
          {query && <button type="button" className="icon" aria-label="Clear" onClick={() => setQuery("")}><X size={17} /></button>}
        </label>
      )}
      <div className="list">
        {list.slice(0, limit).map((c) => {
          const who = everyone(c);
          const { state } = c;
          return (
            <div key={c.code} className="row">
              <button type="button" className="row-main" onClick={() => setOpen(c.code)}>
                {state !== "free" && state !== "lost" && <Letter of={who || "?"} size={38} />}
                <span className="row-text">
                  {state === "free" || state === "lost" ? <b className="mono">{c.code}</b> : <><b>{who || "Nobody named"}</b><span><code>{c.code}</code></span></>}
                </span>
                <span className="when">{state === "used" ? <When word="used" at={c.used} /> : state === "given" ? isDated(c.at) && brief(c.at) : c.expires ? <Due days={daysUntil(c.expires)} /> : ""}</span>
              </button>
              {!item.deletedAt && c.at !== undefined && (
                <button type="button" className="icon" aria-pressed={c.used !== undefined} aria-label={c.used === undefined ? `Mark the code of ${who || "nobody"} as used` : `The code of ${who || "nobody"} was not used`} title={c.used === undefined ? "Mark as used" : "Not used after all"} onClick={() => mark(c)}>
                  <span className={c.used === undefined ? "tickbox" : "tickbox done"}><Check size={13} strokeWidth={3} /></span>
                </button>
              )}
            </div>
          );
        })}
        {!list.length && <p className="quiet">{slow ? "Nobody by that name, and no such code." : tab === "given" ? "No code is waiting to be used." : tab === "used" ? "Tick a code when you hear that it was used. Shops do not tell which one was." : "Nothing here."}</p>}
      </div>
      {list.length > limit && <button type="button" className="btn small" onClick={() => setLimit(limit + STEP * 3)}>Show more</button>}
      {here && <CodeDialog item={item} code={here} onClose={() => setOpen(undefined)} />}
    </section>
  );
}

const When = ({ word, at }: { word: string; at?: number }) => <>{word}{isDated(at) && <><br />{brief(at)}</>}</>;

function CodeDialog({ item, code, onClose }: { item: Pool & Pick<OpenItem, "deletedAt">; code: Code; onClose: () => void }) {
  const { engine } = useClient();
  const [to, setTo] = useState(code.to ?? "");
  const { busy, error, run } = useAction();
  const out = code.at !== undefined;
  const set = (change: CodeChange, text: string, undo: CodeChange) =>
    void run(async () => {
      await engine.changeCodes(item.id, [code.code], change);
      say(text, () => void engine.changeCodes(item.id, [code.code], undo));
      onClose();
    });
  const history = [`Given${isDated(code.at) ? ` ${day(code.at)}` : ""}`, code.used !== undefined && `used${isDated(code.used) ? ` ${day(code.used)}` : ""}`].filter(Boolean).join(", ");
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (out) set({ to: to.trim() || null }, "Name changed", { to: code.to ?? null });
    else set({ to: to.trim() || null, given: true }, to.trim() ? `Given to ${to.trim()}` : "Marked as given", { free: true });
  };
  return (
    <Dialog title={out ? "A code you gave" : "A code of this pool"} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Ticket pool={item} code={code} />
        {out && <Handing pool={item} code={code} />}
        {!item.deletedAt && (
          <>
            <Field label="Who has it?" value={to} onChange={(e) => setTo(e.target.value)} placeholder="A name or an email" hint={out ? `${history}.` : "Write a name here to give exactly this one."}>
              {(out ? to.trim() !== (code.to ?? "") : true) && <button className="btn small" disabled={busy}>{out ? "Save" : "Give it"}</button>}
            </Field>
            {error && <p className="error" role="alert">{error}</p>}
            <footer>
              {out
                ? <button type="button" className="btn" disabled={busy} onClick={() => set({ free: code.at }, code.also ? "Taken back" : "Back in the pool", { to: code.to ?? null, given: code.at, used: code.used })}>Take it back</button>
                : <button type="button" className="btn" disabled={busy} onClick={() => set({ off: true }, "Taken out of the pool", { off: false })}>Remove it</button>}
              {out && <button type="button" className="btn" disabled={busy} onClick={() => set({ used: code.used === undefined }, code.used === undefined ? "Marked as used" : "No longer marked as used", { used: code.used ?? false })}>{code.used === undefined ? <><Check size={17} /> It was used</> : "Not used after all"}</button>}
            </footer>
          </>
        )}
      </form>
    </Dialog>
  );
}

// A code typed or pasted into the search of the whole vault: who has it?
export function useFoundCodes(query: string): FoundCode[] {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const [found, setFound] = useState<FoundCode[]>([]);
  const wanted = query.trim().length > 4 && data.items.some((i) => i.pool) ? query : "";
  useEffect(() => {
    let on = true;
    if (wanted) void engine.findCodes(wanted).then((list) => on && setFound(list), () => undefined);
    else setFound([]);
    return () => { on = false; };
  }, [wanted, data.items, engine]);
  return found;
}

export function FoundCodes({ found, onOpen }: { found: FoundCode[]; onOpen?: (pool: string) => void }) {
  const [open, setOpen] = useState<string>();
  const nameOf = ({ pool, code }: FoundCode) => `${pool.id} ${code.code}`;
  const here = found.find((f) => nameOf(f) === open);
  return (
    <>
      {found.map((one) => {
        const { pool, code } = one;
        const who = everyone(code);
        const { state } = code;
        return (
          <div key={nameOf(one)} className="row">
            <button type="button" className="row-main" onClick={() => (onOpen ? onOpen(pool.id) : setOpen(nameOf(one)))}>
              <Letter of={who || (state === "free" ? pool.title : "?")} size={40} />
              <span className="row-text"><b className={who ? undefined : "mono"}>{who || code.code}</b><span>{pool.title}</span></span>
              <span className="when">{state === "used" ? <When word="used" at={code.used} /> : state === "given" ? <When word="given" at={code.at} /> : state === "free" ? "Not given yet" : "Expired"}</span>
            </button>
          </div>
        );
      })}
      {here && <CodeDialog item={here.pool} code={here.code} onClose={() => setOpen(undefined)} />}
    </>
  );
}

// --- Bringing codes in ---------------------------------------------------------------------

// The importer may find out that a file holds codes. It then waits here.
export const brought: { file?: File; text?: string } = {};

function Bring({ label, text: about, start, notes, onList }: { label: string; text: string; start?: typeof brought; notes?: boolean; onList: (list?: CodeList) => void }) {
  const [text, setText] = useState(start?.text ?? "");
  const [list, setList] = useState<CodeList>();
  const [from, setFrom] = useState("");
  const [error, setError] = useState("");
  const [hover, setHover] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const put = (next?: CodeList) => {
    setList(next);
    onList(next?.codes.length ? next : undefined);
  };
  const take = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      put(readCodes({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) }));
      setFrom(file.name);
      setText("");
    } catch (e) {
      put();
      setFrom("");
      setError((e as Error).message);
    }
  };
  const write = (value: string) => {
    setText(value);
    setFrom("");
    setError("");
    put(value.trim() ? readCodeText(value) : undefined);
  };
  useEffect(() => {
    if (start?.file) void take(start.file);
    else if (start?.text) write(start.text);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const known = list?.codes.filter((c) => c.at !== undefined).length ?? 0;
  const over = list?.codes.filter((c) => c.at === undefined && c.expires && daysUntil(c.expires) <= 0).length ?? 0;
  const facts = list?.codes.length ? [codes(list.codes.length), known && `${n(known)} already given`, over && `${n(over)} expired`, list.doubles && `${n(list.doubles)} twice in the list`, list.skipped.length && `${n(list.skipped.length)} ${list.skipped.length === 1 ? "line" : "lines"} left out`].filter(Boolean) : [];
  const doubts = [
    list?.spoiled && `Excel turned ${codes(list.spoiled)} into ${list.spoiled === 1 ? "a number" : "numbers"} like 4.8E+11, and a part of ${list.spoiled === 1 ? "it" : "them"} is gone. Bring the file as you downloaded it.`,
    ...((notes && list?.notes) || []),
  ].filter(Boolean);
  return (
    <div className={hover ? "paste bring over" : "paste bring"} onDragOver={(e) => { e.preventDefault(); setHover(true); }} onDragLeave={() => setHover(false)} onDrop={(e) => { e.preventDefault(); setHover(false); void take(e.dataTransfer.files[0]); }}>
      <label htmlFor="bring">{label}</label>
      <p>{about}</p>
      {from ? (
        <div className="bring-file"><span><b>{from}</b>{list!.codes.slice(0, 2).map((c) => c.code).join(", ")}{list!.codes.length > 2 ? " and so on" : ""}</span><button type="button" className="icon" aria-label="Choose something else" onClick={() => { setFrom(""); put(); }}><X size={18} /></button></div>
      ) : (
        <textarea id="bring" rows={3} value={text} onChange={(e) => write(e.target.value)} placeholder="Paste the codes or links here, or drop the file" autoCapitalize="none" autoComplete="off" spellCheck={false} />
      )}
      <div className="bring-foot">
        <p role="status">{error ? <span className="error">{error}</span> : facts.length ? <><b>{facts[0]}</b>{facts.length > 1 && `, ${facts.slice(1).join(", ")}`}</> : text.trim() ? "No codes in this yet" : ""}</p>
        {!from && <button type="button" className="btn small" onClick={() => input.current?.click()}><FileUp size={17} /> Choose a file</button>}
      </div>
      {doubts.map((text) => <p key={text as string} className="note">{text}</p>)}
      <input ref={input} type="file" accept=".csv,.txt,.tsv,.xlsx,.zip,.gz,text/csv,text/plain" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}

const shared = (list: { expires?: string }[]) => {
  const all = new Set(list.map((c) => c.expires));
  return all.size === 1 ? [...all][0] : undefined;
};
const dateHint = (date: string, shop?: Shop) => {
  if (date && daysUntil(date) <= 0) return "This day is over or starts now, so CTRL would give none of them.";
  const rule = shop === "apple" ? "As in App Store Connect. They stop working when that day starts in California, so from then on CTRL gives none of them." : "From that day on, CTRL gives none of them.";
  return date ? `${describeDays(daysUntil(date))}. ${rule}` : rule;
};
// What adding a list did, in a few words.
const whatCame = ({ added, known, dated, told, out }: Added, word: string) =>
  [
    (added.length || !(dated || told)) && `${codes(added.length)} ${word}`,
    out && `${n(out)} of them ${out === 1 ? "is" : "are"} with somebody already`,
    dated && `${codes(dated)} ${dated === 1 ? "has" : "have"} a new date`,
    told && `${codes(told)} marked as given or used`,
    !dated && !told && known && `${n(known)} ${known === 1 ? "was" : "were"} here already`,
  ].filter(Boolean).join(", ");

function MoreCodes({ pool, onClose }: { pool: OpenItem; onClose: () => void }) {
  const { engine } = useClient();
  const [list, setList] = useState<CodeList>();
  const [date, setDate] = useState("");
  const { busy, error, run } = useAction();
  const dated = list?.codes.some((c) => c.expires);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      say(whatCame(await engine.addCodes({ kind: "codes" }, withLinks(list!, pool.link).map((c) => ({ ...c, expires: c.expires ?? (date || undefined) })), pool.id), "added"));
      onClose();
    });
  };
  return (
    <Dialog title="Add codes" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Bring label="Bring the new list" text="Codes that are here already are not added twice. They only take over a new date or a name." notes onList={setList} />
        {!dated && <Field label="Expires on" type="date" value={date} onChange={(e) => setDate(e.target.value)} hint={dateHint(date, shopOf(pool.link))} />}
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn main" disabled={busy || !list}>{list ? `Add ${codes(list.codes.length)}` : "Add"}</button>
        </footer>
      </form>
    </Dialog>
  );
}
// Links that do not follow the pattern of the pool stay with their codes.
const withLinks = ({ codes: list, link }: CodeList, pattern?: string) => (link && link !== pattern ? list.map((c) => ({ ...c, link: link.replaceAll("{code}", encodeURIComponent(c.code)) })) : list);

// Codes that went out or were used somewhere else: on a website that hands them out, in
// a mail from before CTRL knew them.
function MarkList({ item, onClose }: { item: OpenItem; onClose: () => void }) {
  const { engine } = useClient();
  const [list, setList] = useState<CodeList>();
  const [as, setAs] = useState<"used" | "given" | "free">("used");
  const [to, setTo] = useState("");
  const { busy, error, run } = useAction();
  const own = new Map((item.codes ?? []).map((c) => [c.code, c]));
  const found = (list?.codes ?? []).flatMap((said) => { const code = own.get(said.code); return code ? [{ said, code }] : []; });
  // A list with a column for it speaks for itself: a "no" in there is a no.
  const meant = found.filter(({ said }) => (as === "used" ? !list?.tells?.used || said.used !== undefined : !list?.tells?.given || (said.at !== undefined) === (as === "given")));
  const fresh = meant.filter(({ code }) => (as === "used" ? code.used === undefined : as === "given" ? code.at === undefined : code.at !== undefined));
  const [already, not] = [meant.length - fresh.length, found.length - meant.length];
  const done = { used: "marked as used", given: "marked as given", free: "back in the pool" }[as];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (as === "free") {
        await engine.changeCodes(item.id, fresh.map(({ code }) => code.code), { free: true });
        say(`${codes(fresh.length)} ${done}`, () => void engine.markCodes(item.id, fresh.map(({ code: { code, to, at, used } }) => ({ code, to, at, used }))));
        return onClose();
      }
      const now = Date.now();
      const rows = fresh.map(({ said }): NewCode => ({ code: said.code, to: said.to ?? (as === "given" ? to.trim() || undefined : undefined), at: said.at ?? UNDATED, ...(as === "used" && { used: isDated(said.used) ? said.used : now }) }));
      const marked = new Set(await engine.markCodes(item.id, rows));
      say(`${codes(marked.size)} ${done}`, () => {
        const of = (free: boolean) => fresh.flatMap(({ code }) => (marked.has(code.code) && (code.at === undefined) === free ? code.code : []));
        if (of(true).length) void engine.changeCodes(item.id, of(true), { free: true });
        if (of(false).length) void engine.changeCodes(item.id, of(false), { used: false });
      });
      return onClose();
    });
  };
  return (
    <Dialog title="Mark from a list" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="segments" role="radiogroup" aria-label="What happened to them?">
          {(["used", "given", "free"] as const).map((what) => <button key={what} type="button" role="radio" aria-checked={as === what} onClick={() => setAs(what)}>{{ used: "Used", given: "Given", free: "Not given" }[what]}</button>)}
        </div>
        <Bring label={{ used: "Bring the used codes", given: "Bring the codes that are out", free: "Bring the codes that nobody has" }[as]} text={{ used: "From your own server, a form or a mail. Shops only say how many were used, not which ones.", given: "For example the ones that your website hands out. CTRL will not give them again.", free: "They go back into the pool, and CTRL can give them to others." }[as]} onList={setList} />
        {as === "given" && <Field label="Who has them?" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Our website, a newsletter, a name" />}
        {list && <p>{found.length ? `${codes(fresh.length)} will be ${done}${already ? `, ${n(already)} ${already === 1 ? "is" : "are"} already` : ""}.${not ? ` The list says that ${n(not)} ${not === 1 ? "is" : "are"} ${as === "free" ? "out" : `not ${as}`}.` : ""}` : "None of these belong to this pool."}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn main" disabled={busy || !fresh.length}>{fresh.length ? `${as === "free" ? "Put back" : "Mark"} ${codes(fresh.length)}` : "Mark"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

// --- A new pool, or changing one --------------------------------------------------------------

type Shop = "apple" | "google" | "other";
const SHOPS: Record<Shop, string> = { apple: "App Store", google: "Google Play", other: "Elsewhere" };
const GOOGLE = "https://play.google.com/redeem?code={code}";
const appleLink = (id: string) => `https://apps.apple.com/redeem?ctx=offercodes&id=${id}&code={code}`;
const appOf = (link?: string) => link?.match(/^https:\/\/apps\.apple\.com\/redeem\?ctx=offercodes&id=(\d+)&code=\{code\}$/)?.[1];
const shopOf = (link?: string): Shop | undefined => (link ? (link.startsWith("https://apps.apple.com/") ? "apple" : link.startsWith("https://play.google.com/") ? "google" : "other") : undefined);
const PIECES = ["{name}", "{link}", "{code}", "{date}"];

export function PoolEditor({ item, kinds, onDone, onCancel }: { item?: OpenItem; kinds?: ReactNode; onDone: (id: string) => void; onCancel: () => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  // The next pool is most likely for the same app, with the same words.
  const [earlier] = useState(() => data.items.filter((i) => i.pool && !i.deletedAt).sort((a, b) => b.createdAt - a.createdAt));
  const last = item ?? earlier[0];
  const [start] = useState(() => ({ ...brought }));
  useEffect(() => { delete brought.file; delete brought.text; }, []);
  // Also those that are over: the date may be wrong, or the offer goes on.
  const free = useMemo(() => (item?.codes ?? []).filter((c) => c.state === "free" || c.state === "lost"), [item]);
  const [list, setList] = useState<CodeList>();
  const [title, setTitle] = useState(item?.title ?? "");
  const [shop, setShop] = useState<Shop>(last ? (shopOf(last.link) ?? "other") : "apple");
  const [app, setApp] = useState((item ? appOf(item.link) : earlier.map((i) => appOf(i.link)).find(Boolean)) ?? "");
  const [own, setOwn] = useState((item?.link && !appOf(item.link) && item.link !== GOOGLE && item.link) || "");
  const [date, setDate] = useState((item && shared(free)) || "");
  const [message, setMessage] = useState(last?.message ?? "");
  const [tags, setTags] = useState(last?.tags.join(", ") ?? "");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [noAgents, setNoAgents] = useState(Boolean(item?.noAgents));
  const words = useRef<HTMLTextAreaElement>(null);
  const { busy, error, run } = useAction();

  const linked = Boolean(list && (list.link || list.codes.some((c) => c.link)));
  const link = linked ? list!.link : own && (shop === "other" || !app) && shop !== "google" ? own : shop === "apple" ? (app ? appleLink(app) : undefined) : shop === "google" ? GOOGLE : own || undefined;
  const dated = Boolean(list?.codes.some((c) => c.expires));
  const take = (next?: CodeList) => {
    setList(next);
    if (next?.title && !title) setTitle(next.title);
    const from = shopOf(next?.link ?? next?.codes[0]?.link);
    if (from) setShop(from);
  };
  const insert = (piece: string) => {
    const box = words.current!;
    const at = box.selectionEnd;
    setMessage(`${message.slice(0, box.selectionStart)}${piece}${message.slice(at)}`);
    setTimeout(() => { box.focus(); box.setSelectionRange(at + piece.length, at + piece.length); });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const draft = { kind: "codes" as const, title: title.trim(), link, message, notes, noAgents, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) };
      if (item) {
        const { codes: all = [], ...before } = item;
        await engine.save({ ...before, ...draft }, item.id, before);
        // Those that are out get it, too, if they had the same date: one that comes back
        // must not go out again after its day.
        const old = new Set([undefined, ...free.map((c) => c.expires)]);
        if (date !== (shared(free) ?? "")) await engine.changeCodes(item.id, all.filter((c) => old.has(c.expires)).map((c) => c.code), { expires: date || null });
        return onDone(item.id);
      }
      const came = await engine.addCodes(draft, list!.codes.map((c) => ({ ...c, expires: c.expires ?? (date || undefined) })));
      say(whatCame(came, "kept"));
      return onDone(came.id);
    });
  };
  const sample: Code = { ...(list?.codes[0] ?? free[0] ?? { code: "ABCD1234" }), state: "free", to: "Ana", expires: date || list?.codes[0]?.expires || free[0]?.expires };
  return (
    <article className="detail editor">
      <form onSubmit={submit}>
        <header>
          <button type="button" className="icon back" aria-label="Back" onClick={onCancel}><ChevronLeft size={24} /></button>
          <h1>{item ? `Edit ${item.title}` : "Add something"}</h1>
        </header>
        {!item && <Bring label="Bring your codes" text="The file from App Store Connect or Play Console, an Excel sheet, or the codes themselves." start={start} notes onList={take} />}
        {kinds}
        <section className="card stack">
          <Field label="Name" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="My app, 1 month free" />
          {(item ? free.length > 0 : !dated) && <Field label="Expires on" type="date" value={date} onChange={(e) => setDate(e.target.value)} hint={!date && free.some((c) => c.expires) ? "The codes have different dates. A date here replaces them all." : dateHint(date, shop)} />}
          {linked ? (
            <p className="quiet">The list brings its own links, for {shop === "other" ? "each code" : `the ${SHOPS[shop]}`}.</p>
          ) : (
            <div className="field">
              <span className="label">Where are they used?</span>
              <div className="segments" role="radiogroup" aria-label="Where are they used?">
                {(Object.keys(SHOPS) as Shop[]).map((s) => <button key={s} type="button" role="radio" aria-checked={shop === s} onClick={() => setShop(s)}>{SHOPS[s]}</button>)}
              </div>
            </div>
          )}
          {!linked && shop === "apple" && <Field label="Apple ID of the app" value={app} onChange={(e) => setApp(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="6470001234" hint="A number under App Information in App Store Connect. With it, every code becomes a link that opens the App Store." />}
          {!linked && shop === "other" && <Field label="Link" value={own} onChange={(e) => setOwn(e.target.value)} inputMode="url" autoCapitalize="none" placeholder="https://example.com/redeem?code={code}" hint="Put {code} where the code goes. Without a link, only the code is given." />}
          <div className="field">
            <label htmlFor="message">Message</label>
            <textarea ref={words} id="message" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={"Hi {name}! Here is your free month: {link}"} />
            <div className="chips">{PIECES.map((piece) => <button key={piece} type="button" className="chip" onClick={() => insert(piece)}>{piece}</button>)}</div>
            <small>{message.trim() ? <>Ana would get: <span className="preview">{messageFor({ link, message }, sample)}</span></> : "What goes out with each code. Leave it empty to give only the link or the code."}</small>
          </div>
          <Field label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="app, spring offer" />
          <div className="field"><label htmlFor="pool-notes">Notes</label><textarea id="pool-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          <label className="check"><input type="checkbox" checked={noAgents} onChange={(e) => setNoAgents(e.target.checked)} /> Never for AIs</label>
        </section>
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn main" disabled={busy || (!item && !list) || !title.trim()}>{item ? "Save" : list ? `Keep ${codes(list.codes.length)}` : "Bring the codes first"}</button>
        </footer>
      </form>
    </article>
  );
}

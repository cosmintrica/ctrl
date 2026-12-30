// Everything in the vault, by name or by date, with the open entry beside it.
import { FileUp, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { searchItems } from "../core/search";
import type { ItemView, Kind } from "../core/vault";
import { useClient, useSnapshot } from "./client";
import { FoundCodes, useFoundCodes } from "./codes";
import { Detail, Editor } from "./items";
import { Blank, ItemRow, Sure } from "./parts";

export const LISTS: Record<string, { name: string; kind?: Kind }> = {
  all: { name: "Everything" },
  login: { name: "Accounts", kind: "login" },
  key: { name: "API keys", kind: "key" },
  service: { name: "Services", kind: "service" },
  codes: { name: "Codes", kind: "codes" },
  note: { name: "Notes", kind: "note" },
  trash: { name: "Trash" },
};
export const KINDS_SHOWN = ["all", "login", "key", "service", "codes", "note"] as const;

// Things with a date are looked for by date, the rest by name.
const byDate = (view: string) => view === "key" || view === "service" || view === "codes";
const groupOf = (item: ItemView, view: string) => {
  if (item.pool && byDate(view) && !item.pool.free) return "None left";
  if (byDate(view)) return item.days === undefined ? (item.neverExpires ? "Never expires" : "No date") : item.days < 0 ? "Expired" : item.days <= 30 ? "Within a month" : "Later";
  const letter = item.title.normalize("NFD").match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "#";
  return /\p{L}/u.test(letter) ? letter : "#";
};
const STEP = 120;

// What belongs into a list that is still empty, and the ways to get something into it.
function Nothing({ view, query, onGo }: { view: string; query: string; onGo: (to: string) => void }) {
  const { extension } = useClient();
  const { data: { settings } } = useSnapshot();
  const add = (text: string, main = true) => <button key="add" type="button" className={main ? "btn main" : "btn"} onClick={() => onGo(`${view}/new`)}><Plus size={18} /> {text}</button>;
  const bring = (text: string, main = true) => <button key="bring" type="button" className={main ? "btn main" : "btn"} onClick={() => onGo("import")}><FileUp size={18} /> {text}</button>;
  if (query) return <Blank title="Nothing matches" text="Try a part of the name, the user or a tag."><button type="button" className="btn" onClick={() => onGo(`${view}?`)}>Clear the search</button></Blank>;
  if (view === "trash") return <Blank title="The trash is empty" text="What you delete waits here for 30 days, so that you can bring it back." />;
  if (view === "service") return <Blank title="No services yet" text="Domains, certificates, licenses, subscriptions: whatever runs out on a certain day. CTRL tells you before that day.">{add("Add a service")}</Blank>;
  if (view === "codes") return <Blank title="No codes yet" text="Codes that you give away, such as free months or vouchers. CTRL hands them out one by one and remembers who got which.">{add("Add codes")}</Blank>;
  if (view === "note") return <Blank title="No notes yet" text="For what fits nowhere else: a door code, a serial number, the password of the Wi-Fi. Encrypted like everything here.">{add("Write a note")}</Blank>;
  const sees = extension && settings.capture !== "off";
  if (view === "key") return <Blank title="No API keys yet" text={`${sees ? "When a site shows you a new key, CTRL notices it. " : ""}It keeps the key, says what uses it, and tells you before it expires.`}>{add("Add a key")}{bring("Bring in a .env file", false)}</Blank>;
  const way = !sees ? "Bring in what your browser or another password manager has, or add something by hand."
    : `Sign in to your sites as always, and CTRL ${settings.capture === "auto" ? "keeps each login that worked" : "asks whether to keep each login"}. Or bring in what you have saved elsewhere.`;
  return <Blank title={view === "login" ? "No accounts yet" : "Your vault is empty"} text={way}>{bring("Import passwords")}{add(view === "login" ? "Add an account" : "Add something", false)}</Blank>;
}

export function Lists({ view, query, id, go, onGo, onEnd }: { view: string; query: string; id?: string; go: (to: string) => void; onGo: (to: string) => void; onEnd: () => void }) {
  const { data } = useSnapshot();
  const { engine } = useClient();
  const list = LISTS[view] ?? LISTS.all!;
  const items = useMemo(() => {
    // A search looks everywhere, whatever section it started from.
    const base = data.items.filter((i) => (view === "trash" ? i.deletedAt : !i.deletedAt) && (query || !list.kind || i.kind === list.kind));
    const later = (i: ItemView) => i.days ?? 1e6 + Number(i.neverExpires ?? (i.pool && !i.pool.free) ?? 0);
    if (!query && byDate(view)) base.sort((a, b) => later(a) - later(b));
    return searchItems(base, query);
  }, [data.items, view, list, query]);
  const codes = useFoundCodes(view === "trash" ? "" : query);
  const [sure, setSure] = useState(false);
  const [limit, setLimit] = useState(STEP);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Works whether the list or the whole page is what scrolls.
    const watcher = new IntersectionObserver(([entry]) => entry!.isIntersecting && setLimit((n) => n + STEP), { rootMargin: "900px" });
    if (end.current) watcher.observe(end.current);
    return () => watcher.disconnect();
  }, [limit < items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened from somewhere else, the entry may be far down in the list.
  const place = items.findIndex((i) => i.id === id);
  if (place >= limit) setLimit(place + STEP);
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    pane.current?.querySelector(".row.active")?.scrollIntoView({ block: "nearest" });
  }, [id]);
  const open = data.items.find((i) => i.id === id);
  const editing = id === "new" || id?.startsWith("edit:");
  const nothing = !items.length && !codes.length;
  if (nothing && !editing && !open) return <div className="view empty"><Nothing view={view} query={query} onGo={onGo} /></div>;
  let group = "";
  return (
    <div className={nothing ? "view lone" : id ? "view split showing" : "view split"}>
      {!nothing && <section ref={pane} className="list-pane" aria-label={list.name}>
        <header>
          <h1>{query ? `Results for "${query.length > 32 ? `${query.slice(0, 30)}...` : query}"` : list.name} <em>{items.length + codes.length}</em></h1>
          {view === "trash" && items.length > 0 && <button type="button" className="link" onClick={() => setSure(true)}>Delete all</button>}
        </header>
        {sure && <Sure title={`Delete ${items.length === 1 ? "this entry" : `all ${items.length}`} for good?`} text="They leave every synced device, and you cannot bring them back." action="Delete for good" run={() => engine.emptyTrash()} onClose={() => setSure(false)} />}
        <div className="list">
          <FoundCodes found={codes} />
          {items.slice(0, limit).map((item) => {
            const next = query || view === "trash" ? "" : groupOf(item, view);
            const head = next !== group ? <h2 key={`group ${next}`}>{next}</h2> : null;
            group = next;
            return [head, <ItemRow key={item.id} item={item} active={item.id === id} onClick={() => go(`${view}/${item.id}`)} />];
          })}
          {limit < items.length && <div ref={end} className="more-rows" />}
        </div>
      </section>}
      {editing ? (
        <Editor key={id} id={id === "new" ? undefined : id!.slice(5)} kind={list.kind} onDone={(saved) => go(`${view === "trash" ? "all" : view}/${saved}`)} onCancel={() => (id === "new" ? onEnd() : go(`${view}/${id!.slice(5)}`))} />
      ) : open ? (
        <Detail view={open} onEdit={() => go(`${view}/edit:${open.id}`)} onBack={onEnd} />
      ) : null}
    </div>
  );
}

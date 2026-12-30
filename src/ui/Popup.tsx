// The toolbar popup: the page you are on first, then a search over everything.
import { ChevronLeft, ChevronRight, KeyRound, Lock, Maximize2, Search, Sparkles, Ticket, UserRound, Waypoints } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { placeOf } from "../core/places";
import { nameFor, projectsOf, sayPlace, tells } from "../core/projects";
import { searchItems } from "../core/search";
import { itemMatch, parseSite } from "../core/sites";
import type { ItemView } from "../core/vault";
import type { Code } from "../core/codes";
import { AtWorkLine } from "./agents";
import { Waiting } from "./ask";
import { LiveContext, useClient, useSnapshot, type Live } from "./client";
import { FoundCodes, Give, useFoundCodes } from "./codes";
import { openWithDevice } from "./device";
import { Gate } from "./gate";
import { aboutItem, CopyButton, Due, ItemRow, Mark, say, Toaster } from "./parts";
import { ToProject } from "./projects";

const inWindow = location.search.includes("window");

function Main() {
  const { engine, fillTab, openAndFill, copied } = useClient();
  const { data } = useSnapshot();
  const [{ url, title }, setTab] = useState({ url: "", title: "" });
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [adding, setAdding] = useState(false);
  const [giving, setGiving] = useState<string>();
  const [given, setGiven] = useState<Code[]>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => setTab({ url: tab?.url ?? "", title: tab?.title ?? "" }));
    input.current?.focus();
  }, []);
  const items = data.items.filter((i) => !i.deletedAt);
  const page = parseSite(url);
  const here = useMemo(
    () => (page ? data.items.filter((i) => !i.deletedAt && i.kind === "login").map((item) => ({ item, level: itemMatch(item, page) })).filter((x) => x.level > 0).sort((a, b) => b.level - a.level).map((x) => x.item) : []),
    [data.items, url], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // The page of a project on a platform: in which project of the vault it is, or could be.
  const place = placeOf(url, title);
  const inside = place && items.filter(({ kind, uses }) => kind === "project" && uses?.some((used) => used.place === place.url));
  const due = items.filter((i) => i.days !== undefined && i.days <= 14).sort((a, b) => a.days! - b.days!);
  const found = query ? searchItems(items, query).slice(0, 30) : [];
  const codes = useFoundCodes(query);
  const recent = query ? [] : items.filter((i) => !i.pool && !here.includes(i) && (i.usedAt || i.favorite)).sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0)).slice(0, 5);
  const pools = items.filter((i) => i.pool?.free).sort((a, b) => (b.usedAt ?? b.createdAt) - (a.usedAt ?? a.createdAt)).slice(0, 3);
  const pool = giving ? items.find((i) => i.id === giving) : undefined;
  const main = query ? found : here;
  const chosen = main[Math.min(index, main.length - 1)];

  const use = async (item: ItemView) => {
    if (item.pool) setGiving(item.id);
    else if (item.kind === "project") full(`project/${item.id}`);
    else if (here.includes(item) && item.hasSecret) {
      const problem = await fillTab!(item.id).catch((error: Error) => error.message);
      if (problem) return say(problem);
      window.close();
    } else if (item.kind === "key") {
      const secret = (await engine.item(item.id)).secret ?? "";
      await navigator.clipboard.writeText(secret);
      copied(secret);
      void engine.touched(item.id, "copied", "key").catch(() => undefined);
      say(`Copied ${item.title}`);
    } else if (item.url) openAndFill(item.id, item.url);
    else full(`all/${item.id}`);
  };
  // CTRL remembers it for this site, also when no account comes of it.
  const make = async () => {
    const secret = await engine.make(url);
    await navigator.clipboard.writeText(secret);
    copied(secret);
    say("Copied. CTRL remembers it for this site");
  };
  const full = (route: string) => {
    void chrome.tabs.create({ url: chrome.runtime.getURL(`app.html#/${route}`) });
    window.close();
  };
  const row = (item: ItemView) => (
    <ItemRow key={item.id} item={item} active={item === chosen} more={here.includes(item) ? projectsOf(items, item.id).map(({ title }) => title).join(", ") : undefined} onClick={() => void use(item)}>
      {item.username && <CopyButton label="username" secret={false} icon={UserRound} get={() => item.username!} />}
      {item.hasSecret && <CopyButton label={item.kind === "key" ? "key" : "password"} icon={KeyRound} get={async () => (await engine.item(item.id)).secret ?? ""} of={[item.id, item.kind === "key" ? "key" : "password"]} />}
      <button type="button" className="icon" title="Details" aria-label={`Details of ${item.title}`} onClick={() => full(`all/${item.id}`)}><ChevronRight size={18} /></button>
    </ItemRow>
  );
  if (pool?.pool)
    return (
      <main className="popup giving">
        <header className="black">
          <button type="button" className="icon" title="Back" aria-label="Back" onClick={() => { setGiving(undefined); setGiven(undefined); }}><ChevronLeft size={22} /></button>
          <h1>{pool.title}<small>{aboutItem(pool)}</small></h1>
          <button type="button" className="icon" title="Who has them" aria-label="Open the pool" onClick={() => full(`codes/${pool.id}`)}><Maximize2 size={18} /></button>
        </header>
        <div className="dispenser black"><Give view={{ ...pool, pool: pool.pool }} given={given} onGiven={setGiven} onMore={() => full(`codes/${pool.id}`)} /></div>
      </main>
    );
  return (
    <main className="popup">
      <header className="black">
        <Mark word size={24} />
        <i />
        <button type="button" className="icon" title="Open CTRL" aria-label="Open CTRL" onClick={() => full("today")}><Maximize2 size={18} /></button>
        <button type="button" className="icon" title="Lock" aria-label="Lock" onClick={() => void engine.lock()}><Lock size={18} /></button>
        <label className="search">
          <Search size={18} />
          <input ref={input} value={query} placeholder="Search everything" aria-label="Search" autoComplete="off" spellCheck={false} onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setIndex(Math.max(0, Math.min(main.length - 1, index + (e.key === "ArrowDown" ? 1 : -1)))); }
              if (e.key === "Enter" && chosen) void use(chosen);
            }} />
        </label>
      </header>
      <Waiting />
      {query ? (
        <section className="list"><FoundCodes found={codes} onOpen={(id) => full(`codes/${id}`)} />{found.map(row)}{!found.length && !codes.length && <p className="quiet">Nothing matches.</p>}</section>
      ) : (
        <>
          {page && <section><h2>{page.site}</h2><div className="list">{here.map(row)}{!here.length && <p className="quiet">No account saved here. Sign in once and CTRL keeps it.</p>}</div>
            {inside?.map((project) => <button key={project.id} type="button" className="mini make" onClick={() => full(`project/${project.id}`)}><Waypoints size={17} /><span>Part of {project.title}</span><ChevronRight size={17} /></button>)}
            {inside && !inside.length && <button type="button" className="mini make" onClick={() => setAdding(true)}><Waypoints size={17} /><span>Add {sayPlace({ name: place!.name, place: place!.url })} to a project</span></button>}
            {!place && <button type="button" className="mini make" onClick={() => void make()}><Sparkles size={17} /><span>Make a new password</span></button>}
          </section>}
          {due.length > 0 && (
            <section>
              <h2>Needs you</h2>
              <div className="list">{due.slice(0, 4).map((item) => <button key={item.id} type="button" className="mini" onClick={() => full(`all/${item.id}`)}><span>{item.title}</span><Due days={item.days!} /></button>)}</div>
            </section>
          )}
          {pools.length > 0 && (
            <section>
              <h2>Give a code</h2>
              <div className="list">{pools.map((item) => <button key={item.id} type="button" className="mini" onClick={() => setGiving(item.id)}><Ticket size={17} /><span>{item.title}</span><em>{item.pool!.free.toLocaleString()} left</em></button>)}</div>
            </section>
          )}
          {recent.length > 0 && <section><h2>Recent</h2><div className="list">{recent.map(row)}</div></section>}
          <AtWorkLine />
        </>
      )}
      {adding && place && <ToProject name={tells(place.name ?? "") ? nameFor([place.name!]) : ""} uses={[{ place: place.url, ...(place.name && { name: place.name }), ...(here.length === 1 && { item: here[0]!.id }), at: Date.now() }]} onClose={() => setAdding(false)} />}
    </main>
  );
}

function Root() {
  const { ready, data } = useSnapshot();
  const { engine } = useClient();
  const tried = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (data.state === "open" && inWindow) window.close();
    if (data.state === "locked" && location.search.includes("device") && !tried.current) {
      tried.current = true;
      void openWithDevice(engine).catch(() => undefined); // the button stays for another try
    }
  }, [ready, data.state, engine]);
  if (!ready) return <main className="gate black" aria-busy="true" />;
  return data.state === "open" ? <Main /> : <Gate compact onKit={() => undefined} />;
}

export const Popup = ({ live }: { live: Live }) => <LiveContext value={live}><Root /><Toaster /></LiveContext>;

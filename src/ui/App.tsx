import { Bookmark, Clock, Heart, History, Import, KeyRound, Layers, Lock, Menu, Plus, RefreshCw, Search, Settings2, StickyNote, Ticket, Trash2, UserRound, Waypoints, X, type LucideIcon } from "lucide-react";
import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Kind } from "../core/vault";
import { Activity } from "./activity";
import { LiveContext, useClient, useSnapshot, type Live } from "./client";
import { onMac, openWithDevice } from "./device";
import { FindProjects } from "./folders";
import { Gate, KeysScreen } from "./gate";
import { Health } from "./health";
import { Importer } from "./importer";
import { Detail, Editor } from "./items";
import { KINDS_SHOWN, Lists, LISTS } from "./lists";
import { NewCode, type Shown } from "./keys";
import { Mark, say, Toaster } from "./parts";
import { Projects } from "./projects";
import { Settings } from "./settings";
import { Today } from "./today";

const ICONS: Record<string, LucideIcon> = { all: Layers, login: UserRound, key: KeyRound, service: Bookmark, codes: Ticket, note: StickyNote };

// The address after # is the only state, so the back button works everywhere.
// A phone scrolls the page itself, so each list remembers where it was left.
function useRoute(): [string, (to: string) => void] {
  const read = () => {
    try {
      return decodeURIComponent(location.hash.replace(/^#\/?/, "")) || "today";
    } catch {
      return "today"; // somebody typed an address that is none
    }
  };
  const [route, setRoute] = useState(read);
  const places = useRef(new Map<string, number>());
  const current = useRef(route);
  useEffect(() => {
    history.scrollRestoration = "manual";
    const update = () => {
      places.current.set(current.current, window.scrollY);
      setRoute(read());
    };
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  useLayoutEffect(() => {
    if (current.current === route) return;
    const back = current.current.startsWith(`${route}/`);
    current.current = route;
    window.scrollTo(0, back ? (places.current.get(route) ?? 0) : 0);
  }, [route]);
  const go = (to: string) => {
    places.current.set(current.current, window.scrollY);
    flushSync(() => setRoute(to)); // so a field on the new screen can take the focus at once
    location.hash = `/${to}`;
  };
  return [route, go];
}

// The phone keyboard covers the bottom bar; while it is open the bar steps aside.
function useKeyboard() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () => document.documentElement.toggleAttribute("data-keyboard", view.scale < 1.1 && window.innerHeight - view.height > 150);
    view.addEventListener("resize", update);
    return () => view.removeEventListener("resize", update);
  }, []);
}

function Shell({ onKit }: { onKit: (kit: Shown) => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const [route, go] = useRoute();
  const [query, setQuery] = useState("");
  const slow = useDeferredValue(query);
  const search = useRef<HTMLInputElement>(null);
  useKeyboard();
  const slash = route.indexOf("/");
  const view = slash < 0 ? route : route.slice(0, slash);
  const id = slash < 0 ? undefined : route.slice(slash + 1);
  const listed = view in LISTS;
  const projects = view === "project"; // they have a page of their own instead of a list
  const live = data.items.filter((i) => !i.deletedAt);
  const count = (kind?: Kind) => live.filter((i) => !kind || i.kind === kind).length;
  const issues = live.filter((i) => i.issues.length).length;

  const leave = (to: string) => {
    setQuery("");
    const find = to.endsWith("?");
    go(find ? to.slice(0, -1) : to);
    if (find) search.current?.focus();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.matches("input,textarea,select");
      if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") || (event.key === "/" && !typing)) {
        event.preventDefault();
        search.current?.select();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // The chosen kind stays in sight in the row of chips on a phone.
  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const [row, chip] = [chips.current, chips.current?.querySelector<HTMLElement>(".on")];
    if (row && chip) row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  }, [view, id]);

  const type = (value: string) => {
    setQuery(value);
    if (value && (!listed || id)) go(listed ? view : "all");
  };
  const here = query && view !== "trash" ? "all" : view; // a search looks everywhere
  const nav = (to: string, name: string, Icon: LucideIcon, badge?: number, urgent = false) => (
    <button key={to} type="button" className={here === to ? "nav on" : "nav"} title={name} aria-current={here === to ? "page" : undefined} onClick={() => leave(to)}>
      <Icon size={19} /><span>{name}</span>{badge ? <em className={urgent ? "urgent" : undefined}>{badge}</em> : null}
    </button>
  );
  const tab = (to: string, name: string, Icon: LucideIcon, on: boolean, badge?: number) => (
    <button type="button" className={on ? "tab on" : "tab"} aria-current={on ? "page" : undefined} onClick={() => leave(to)}>
      <span><Icon size={23} />{badge ? <em>{badge}</em> : null}</span>{name}
    </button>
  );
  const foot = (
    <>
      {data.sync.repo && (
        <button type="button" className={data.sync.error ? "nav trouble" : "nav"} title={data.sync.error ?? "Sync now"} onClick={() => (data.sync.error ? leave("settings/sync") : void engine.syncNow(true).catch(() => undefined))}>
          <RefreshCw size={18} className={data.sync.busy ? "spin" : ""} /><span>{data.sync.error ? "Sync problem" : data.sync.pending ? "Changes waiting" : "Synced"}</span>
        </button>
      )}
      <button type="button" className="nav" title="Lock" onClick={() => void engine.lock()}><Lock size={18} /><span>Lock</span></button>
    </>
  );
  const adding = `${(listed && view !== "trash") || projects ? view : "all"}/new`;
  const editing = id === "new" || Boolean(id?.startsWith("edit:"));
  const project = projects && id ? data.items.find((item) => item.id === id) : undefined;

  return (
    <div className={listed || projects ? (id ? "shell listed inside" : "shell listed") : "shell"} data-writing={editing || undefined}>
      <nav className="rail black" aria-label="Main">
        <button type="button" className="brand" onClick={() => leave("today")}><Mark word size={30} /></button>
        <button type="button" className="brand small" aria-label="CTRL" onClick={() => leave("today")}><Mark size={34} /></button>
        {nav("today", "Today", Clock, data.due, true)}
        {nav("project", "Projects", Waypoints, count("project"))}
        {KINDS_SHOWN.map((k) => nav(k, LISTS[k]!.name, ICONS[k]!, count(LISTS[k]!.kind)))}
        {nav("health", "Health", Heart, issues)}
        {nav("activity", "Activity", History)}
        <i className="gap" />
        {nav("import", "Import", Import)}
        {nav("settings", "Settings", Settings2)}
        {nav("trash", "Trash", Trash2)}
        {foot}
      </nav>
      <div className="sheet">
        <div className="bar">
          <label className="search">
            <Search size={19} />
            <input ref={search} value={query} onChange={(e) => type(e.target.value)} placeholder="Search everything" aria-label="Search" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); if (e.key === "Enter") e.currentTarget.blur(); }} />
            {query ? <button type="button" className="icon" aria-label="Clear the search" onClick={() => { setQuery(""); search.current?.focus(); }}><X size={17} /></button> : <kbd>{onMac() ? "\u2318 K" : "Ctrl K"}</kbd>}
          </label>
          <button type="button" className="btn main" onClick={() => leave(adding)}><Plus size={19} /> <span>Add</span></button>
        </div>
        {(listed || projects) && !id && !query && view !== "trash" && (
          <div ref={chips} className="kinds" role="tablist" aria-label="Kind">
            {(["all", "project", ...KINDS_SHOWN.slice(1)] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? "chip on" : "chip"} onClick={() => leave(k)}>{k === "all" ? "All" : k === "project" ? "Projects" : LISTS[k]!.name} <em>{count(k === "project" ? k : LISTS[k]!.kind)}</em></button>)}
          </div>
        )}
        {view === "import" ? <Importer first={id === "first"} onDone={() => leave("today")} onCodes={() => leave("codes/new")} onOthers={() => leave("settings/others")} />
          : view === "settings" ? <Settings part={id} onKit={onKit} onGo={leave} />
          : view === "health" ? <Health onOpen={(item) => leave(`all/${item}`)} />
          : view === "activity" ? <Activity part={id} onGo={leave} />
          : view === "more" ? (
            <div className="view more">
              <h1>More</h1>
              <div className="card">
                {nav("activity", "Activity", History)}
                {nav("import", "Import passwords", Import)}
                {nav("settings", "Settings", Settings2)}
                {nav("trash", "Trash", Trash2)}
                {foot}
              </div>
              <Mark word size={26} />
            </div>
          )
          : projects ? (
            id === "find" ? <FindProjects onGo={leave} />
              : editing ? <div className="view lone"><Editor key={id} id={id === "new" ? undefined : id!.slice(5)} kind="project" onDone={(saved) => go(`project/${saved}`)} onCancel={() => go(id === "new" ? "project" : `project/${id!.slice(5)}`)} /></div>
              : project ? <div className="view lone"><Detail key={project.id} view={project} onEdit={() => go(`project/edit:${project.id}`)} onBack={() => go("project")} /></div>
              : <Projects onGo={leave} />
          )
          : listed ? <Lists key={view} view={view} query={slow} id={id} go={go} onGo={leave} onEnd={() => go(view)} />
          : <Today onOpen={(item) => leave(`all/${item}`)} onGo={leave} />}
      </div>
      <nav className="tabs" aria-label="Main">
        {tab("today", "Today", Clock, !listed && !["project", "health", "more", "activity", "import", "settings"].includes(view), data.due)}
        {tab("all", "Vault", Layers, (listed && view !== "trash") || projects)}
        <button type="button" className="tab-add" aria-label="Add something" onClick={() => leave(adding)}><Plus size={27} /></button>
        {tab("health", "Health", Heart, view === "health")}
        {tab("more", "More", Menu, ["more", "activity", "import", "settings", "trash"].includes(view))}
      </nav>
    </div>
  );
}

const TURN = 620; // the key turning in the ring before the vault appears

function Root() {
  const { ready, data } = useSnapshot();
  const { engine } = useClient();
  const [kit, setKit] = useState<Shown>();
  const [was, setWas] = useState<string>();
  useEffect(() => {
    if (ready && data.state === "locked" && location.search.includes("device")) void openWithDevice(engine).catch(() => undefined); // the button stays for another try
  }, [ready, data.state, engine]);
  const opening = was === "locked" && data.state === "open";
  useEffect(() => {
    if (!ready) return;
    if (!opening || matchMedia("(prefers-reduced-motion: reduce)").matches) return setWas(data.state);
    const timer = setTimeout(() => setWas(data.state), TURN);
    return () => clearTimeout(timer);
  }, [ready, data.state, opening]);
  // A code is shown until the next lock. Whoever found this page later could use it, also when
  // the page slept through the lock and somebody has opened CTRL since. Only the tick stays.
  const newer = data.spares?.mark !== kit?.mark && (data.spares?.made ?? 0) >= (kit?.made ?? 0);
  const over = data.state !== "new" && (newer || data.opened !== kit?.opened);
  const code = kit?.recoveryCode && !over ? kit : undefined;
  useEffect(() => {
    if (over && kit?.recoveryCode) setKit({ ...kit, recoveryCode: "" });
  }, [over, kit]);
  const left = kit && !code && data.state === "open" ? kit : undefined;
  useEffect(() => {
    if (!left) return;
    setKit(undefined);
    if (newer) return say("Another window or device has made a newer recovery code");
    if (left.kept) void engine.keptCode(left.mark).catch(() => undefined);
    // The first one can wait when there is a phone. A later one has made an old sheet worthless.
    const enough = left.kept || data.spares?.keys.length;
    if (left.first && enough) location.hash = "/import/first";
    else if (left.renewed ? !enough : !left.kept) {
      location.hash = "/settings/security";
      say("CTRL locked before you had the code. Make a new one here");
    }
  }, [left, newer, data.spares, engine]);
  if (!ready) return <main className="gate black" aria-busy="true" />;
  if (data.state !== "open" || opening) return <Gate opening={opening} onKit={(one) => setKit({ ...one, first: true })} />;
  const hold = (kept: boolean) => setKit((one) => one && { ...one, kept });
  if (code?.first || code?.renewed)
    return <KeysScreen kit={code} onKept={hold} onDone={() => { setKit(undefined); location.hash = code.first ? "/import/first" : data.sync.repo ? "/settings/sync" : "/settings/security"; }} />;
  return (
    <>
      <Shell key={data.opened} onKit={setKit} />
      {code && <NewCode kit={code} kept={Boolean(code.kept)} onKept={hold} onDone={() => setKit(undefined)} />}
    </>
  );
}

export const App = ({ live }: { live: Live }) => <LiveContext value={live}><Root /><Toaster /></LiveContext>;

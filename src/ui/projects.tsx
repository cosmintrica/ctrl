// Projects: what each one runs on, with which account, and which account opens the others.
import { ArrowUpRight, Bot, Check, FolderSearch, Plus, Search, X } from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { nameOf } from "../core/brands";
import { issuerById } from "../core/issuers";
import { placeOf } from "../core/places";
import { doorFinder, guessesFor, ideasFrom, openedBy, platformOf, projectsOf, sayPlace, treeOf, type Branch, type Door, type Idea, type NoticedView, type Used } from "../core/projects";
import { searchItems } from "../core/search";
import { cleanUrl, siteName } from "../core/sites";
import { SIGN_INS, type Issue, type ItemView } from "../core/vault";
import { LetAnAi } from "./agents";
import { useClient, useSnapshot } from "./client";
import { toneOf } from "./dial";
import { canLook } from "./folders";
import { Logo, type Pictured } from "./logo";
import { aboutItem, Dialog, Due, Field, ItemRow, say, useAction } from "./parts";
import "./projects.css";

const live = (items: ItemView[]) => items.filter((item) => !item.deletedAt);
export const allProjects = (items: ItemView[]) =>
  live(items).filter(({ kind }) => kind === "project").sort((a, b) => Number(b.favorite ?? false) - Number(a.favorite ?? false) || (a.title.toLowerCase() < b.title.toLowerCase() ? -1 : 1));

// Every platform once, with what is used there. A key belongs to whoever made it.
export interface Platform {
  name: string;
  logo: Pictured;
  has: string[];
}
export function platforms(items: ItemView[], uses: Used[] = []): Platform[] {
  const all = new Map<string, Platform>();
  for (const { item, place, name } of uses) {
    const entry = items.find(({ id, deletedAt }) => id === item && !deletedAt);
    if (!entry && !place) continue;
    const url = place ?? (entry!.kind === "key" ? issuerById(entry!.issuer)?.manage : undefined) ?? entry!.url;
    const title = nameOf(url) || entry!.title;
    const own = all.get(title) ?? { name: title, logo: entry && nameOf(entry.url) === title ? entry : { title, url }, has: [] };
    all.set(title, own);
    if (place && placeOf(place)) own.has.push(sayPlace({ name, place }));
    else if (entry && entry.kind !== "login" && entry.title !== title) own.has.push(entry.title);
  }
  return [...all.values()];
}
export function Logos({ of, size = 30, most = 7 }: { of: Pictured[]; size?: number; most?: number }) {
  const shown = of.length > most ? of.slice(0, most - 1) : of;
  return (
    <span className="slots" aria-hidden="true">
      {shown.map((one, i) => <span key={i}><Logo item={one} size={size} /></span>)}
      {of.length > shown.length && <span className="slots-more" style={{ width: size, height: size }}>+{of.length - shown.length}</span>}
    </span>
  );
}
const sayPlatforms = (all: Platform[]) => {
  const names = all.map(({ name }) => name);
  return names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ").replace(/, ([^,]*)$/, " and $1");
};

// --- What CTRL noticed ----------------------------------------------------------------

const usesOf = (places: NoticedView[]): Used[] => places.map(({ item, place, name }) => ({ ...(item && { item }), place, ...(name && { name }), at: Date.now() }));

export function IdeaRow({ idea, onOpen }: { idea: Idea; onOpen: (id: string) => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const { busy, error, run } = useAction();
  const [choosing, setChoosing] = useState(false);
  const { name, project, url, places } = idea;
  const known = data.items.find(({ id }) => id === project)?.title;
  const at = platforms([], usesOf(places));
  const keep = () =>
    run(async () => {
      const [id] = await engine.keepProjects([{ id: project, title: name, url, uses: usesOf(places) }]);
      onOpen(id!);
    });
  return (
    <div className="idea">
      <Logos of={at.map(({ logo }) => logo)} size={34} most={5} />
      <div>
        <b>{project ? [...new Set(places.map(sayPlace))].join(", ") : name || `${placeOf(places[0]!.place)?.what ?? "Project"} ${sayPlace(places[0]!)}`}</b>
        <span>{sayPlatforms(at)}{project && `. Is it part of ${known}?`}</span>
        {error && <span className="error" role="alert">{error}</span>}
      </div>
      <div className="idea-end">
        {name ? <button type="button" className="btn small" disabled={busy} onClick={() => void keep()}>{project ? "Add it" : "Make a project"}</button> : null}
        {!project && <button type="button" className={name ? "link" : "btn small"} onClick={() => setChoosing(true)}>Add to...</button>}
        <button type="button" className="icon" title="Not a project of mine" aria-label={`Not a project: ${name || sayPlace(places[0]!)}`} disabled={busy} onClick={() => void run(() => engine.dismissPlaces(places.map(({ place }) => place)))}><X size={17} /></button>
      </div>
      {choosing && <ToProject uses={usesOf(places)} name={name} url={url} onClose={() => setChoosing(false)} onDone={onOpen} />}
    </div>
  );
}

// Into one that is there, or into a new one.
export function ToProject({ uses, name = "", url, onClose, onDone }: { uses: Used[]; name?: string; url?: string; onClose: () => void; onDone?: (id: string) => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const { busy, error, run } = useAction();
  const [title, setTitle] = useState(name);
  const projects = allProjects(data.items);
  const add = (id?: string) =>
    run(async () => {
      const [made] = await engine.keepProjects([{ id, ...(!id && { title, url }), uses }]);
      say(id ? `Added to ${projects.find((one) => one.id === id)?.title}` : `${title} is a project now`);
      onClose();
      onDone?.(made!);
    });
  return (
    <Dialog title="Add to a project" onClose={onClose}>
      <div className="stack">
        {projects.length > 0 && (
          <div className="list pick">
            {projects.map((project) => <button key={project.id} type="button" className="mini" disabled={busy} onClick={() => void add(project.id)}><span>{project.title}</span><Logos of={platforms(data.items, project.uses).map(({ logo }) => logo)} size={24} most={5} /></button>)}
          </div>
        )}
        <form className="stack tight" onSubmit={(event: FormEvent) => { event.preventDefault(); void add(); }}>
          <Field label={projects.length ? "Or a new project" : "What is the project called?"} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Corner Bakery" />
          {error && <p className="error" role="alert">{error}</p>}
          <footer><button className="btn main" disabled={busy || !title.trim()}>Make the project</button></footer>
        </form>
      </div>
    </Dialog>
  );
}

// --- All projects -------------------------------------------------------------------------

const TROUBLE: Partial<Record<Issue, string>> = { expired: "has expired", invalid: "no longer works", breached: "was in a leak" };
function Plate({ project, onOpen }: { project: ItemView; onOpen: () => void }) {
  const { data } = useSnapshot();
  const used = useMemo(() => {
    const ids = new Set(project.uses?.map(({ item }) => item));
    return live(data.items).filter(({ id }) => ids.has(id));
  }, [data.items, project]);
  const all = useMemo(() => platforms(data.items, project.uses), [data.items, project]);
  const next = used.filter(({ days }) => days !== undefined).sort((a, b) => a.days! - b.days!)[0];
  const trouble = (item: ItemView) => item.issues.map((issue) => TROUBLE[issue]).find(Boolean);
  const bad = used.find(trouble);
  const tone = bad ? "late" : next && next.days! <= 30 ? toneOf(next.days!) : all.length ? "calm" : "off";
  const keys = used.filter(({ kind }) => kind === "key").length;
  const many = (n: number, word: string) => (n ? `${n} ${word}${n === 1 ? "" : "s"}` : []);
  const status = bad ? `${bad.title} ${trouble(bad)}` : next && next.days! <= 60 ? next.title : [many(all.length, "platform"), many(keys, "key")].flat().join(", ") || "Nothing in it yet";
  return (
    <button type="button" className={`plate black ${tone}`} onClick={onOpen}>
      <span className="plate-head"><i /><b>{project.title}</b></span>
      <span className="plate-site">{siteName(project.url) || "\u00a0"}</span>
      {all.length ? <Logos of={all.map(({ logo }) => logo)} size={34} most={6} /> : <span className="slots" aria-hidden="true">{[1, 2, 3].map((n) => <span key={n}><i /></span>)}</span>}
      <span className="plate-foot"><span>{status}</span>{!bad && next && next.days! <= 60 && <Due days={next.days!} />}</span>
    </button>
  );
}

// What a project looks like, for somebody who has none.
const Seat = ({ title, text }: { title: string; text: string }) => <div className="row"><div className="row-main"><Logo item={{ title }} size={42} /><span className="row-text"><b>{title}</b><span>{text}</span></span></div></div>;
const Sample = () => (
  <figure className="sample" aria-hidden="true">
    <ul>
      <li className="branch opens">
        <Seat title="GitHub" text="your account" />
        <p className="branch-word">signs in to</p>
        <ul>
          <li className="branch"><Seat title="Supabase" text="the database" /></li>
          <li className="branch"><Seat title="Netlify" text="the website" /></li>
        </ul>
      </li>
    </ul>
  </figure>
);

export function Projects({ onGo }: { onGo: (to: string) => void }) {
  const { data } = useSnapshot();
  const projects = allProjects(data.items);
  const ideas = useMemo(() => ideasFrom(live(data.items), data.places ?? []), [data.items, data.places]);
  const open = (id: string) => onGo(`project/${id}`);
  const [all, setAll] = useState(false);
  const [asks, setAsks] = useState(false);
  const { agents } = useClient();
  return (
    <div className="view projects">
      <header className="page-head">
        <h1>Projects {projects.length > 0 && <em>{projects.length}</em>}</h1>
        {projects.length > 0 && (agents || canLook()) && (
          <div className="page-actions">
            {agents && <button type="button" className="btn" onClick={() => setAsks(true)}><Bot size={17} /> Let an AI find out</button>}
            {canLook() && <button type="button" className="btn" onClick={() => onGo("project/find")}><FolderSearch size={17} /> Find in my folders</button>}
          </div>
        )}
      </header>
      {asks && <LetAnAi onClose={() => setAsks(false)} onGo={onGo} />}
      {!projects.length && (
        <section className="hero black no-projects">
          <div className="hero-text">
            <h1>Know what each project runs on</h1>
            <p>Which Supabase it has, which GitHub account signs in there, and which keys stop working when they expire.</p>
            <div className="actions">
              {canLook() && <button type="button" className="btn main" onClick={() => onGo("project/find")}><FolderSearch size={17} /> Find in my folders</button>}
              <button type="button" className={canLook() ? "btn" : "btn main"} onClick={() => onGo("project/new")}><Plus size={18} /> Make one by hand</button>
              {agents && <button type="button" className="link" onClick={() => setAsks(true)}>Or let an AI find out</button>}
            </div>
          </div>
          <Sample />
        </section>
      )}
      {(ideas.length > 0 || !projects.length) && (
        <section className="card">
          <h2>Noticed in the browser {ideas.length > 0 && <em>{ideas.length}</em>}</h2>
          {!ideas.length && <p className="quiet">Open one of your projects in Supabase, GitHub, Netlify, Vercel, Cloudflare, Firebase, Expo or another platform, and it appears here. CTRL looks at the address of the page, its title and who is signed in there, and keeps that in your vault.</p>}
          {(all ? ideas : ideas.slice(0, 3)).map((idea) => <IdeaRow key={idea.project ?? idea.places[0]!.place} idea={idea} onOpen={open} />)}
          {ideas.length > 3 && !all && <button type="button" className="link more" onClick={() => setAll(true)}>Show all {ideas.length}</button>}
        </section>
      )}
      {projects.length > 0 && <div className="plates">{projects.map((project) => <Plate key={project.id} project={project} onOpen={() => open(project.id)} />)}</div>}
    </div>
  );
}

// --- One project ------------------------------------------------------------------------------

const isMissing = ({ item, choices, opens }: Branch<ItemView>): boolean => (!item && !choices.length) || opens.some(isMissing);

function BranchRow({ branch, project, above }: { branch: Branch<ItemView>; project: ItemView; above?: ItemView }) {
  const { engine } = useClient();
  const { item, url, places, opens, isUsed, doors, choices } = branch;
  const title = item?.title ?? nameOf(url);
  // The same address for all of its links, so the account is chosen once.
  const choose = (id: string) =>
    void engine.patch(project.id, { uses: project.uses!.map((used) => (!used.item && used.place && platformOf(used.place) === platformOf(url) ? { ...used, item: id } : used)) }).catch((error: Error) => say(error.message));
  const drop = async () => {
    const gone = project.uses!.filter((used) => (item ? used.item === item.id : !used.item && used.place && (platformOf(used.place) || used.place) === (platformOf(url) || url)));
    for (const used of gone) await engine.unlink(project.id, { item: used.item, place: used.place });
    say(`${title} is no longer in ${project.title}`, () => void engine.keepProjects([{ id: project.id, uses: gone }]));
  };
  const missing = !item && !choices.length;
  const text = <><Logo item={item ?? { title, url }} size={42} /><span className="row-text"><b>{title}{missing && <ArrowUpRight size={15} />}</b><span>{item ? item.username || aboutItem(item) : missing ? "No account in CTRL" : "Which account is it?"}</span></span></>;
  return (
    <li className={opens.length ? "branch opens" : "branch"}>
      <div className={item ? "row" : "row unknown"}>
        {item ? <a className="row-main" href={`#/all/${item.id}`}>{text}</a> : missing ? <a className="row-main" href={url} target="_blank" rel="noopener noreferrer">{text}</a> : <div className="row-main">{text}</div>}
        {isUsed && <button type="button" className="icon" title={`Take ${title} out of this project`} aria-label={`Take ${title} out of this project`} onClick={() => void drop()}><X size={16} /></button>}
      </div>
      {(places.length > 0 || doors.length > 0 || choices.length > 0) && (
        <div className="branch-more">
          {!item && choices.length > 0 && <span className="chips">{choices.map((one) => <button key={one.id} type="button" className="chip" onClick={() => choose(one.id)}>{one.username || one.title}</button>)}</span>}
          {places.map((used) => {
            const what = placeOf(used.place)?.what;
            return <a key={used.place} className="place" href={used.place} target="_blank" rel="noopener noreferrer">{what && <span>{what}</span>}<b>{what ? sayPlace({ name: used.name, place: used.place! }) : nameOf(used.place)}</b><ArrowUpRight size={15} /></a>;
          })}
          {doors.map((door) => <DoorLine key={door.via} door={door} of={item!} />)}
        </div>
      )}
      {opens.length > 0 && (
        <>
          <p className="branch-word">{above ? "which signs in to" : "signs in to"}</p>
          <ul>{opens.map((one, i) => <BranchRow key={one.item?.id ?? i} branch={one} project={project} above={item} />)}</ul>
        </>
      )}
    </li>
  );
}

// "Sign in with GitHub", where nobody can tell with which one until somebody says so.
function DoorLine({ door, of }: { door: Door<ItemView>; of: ItemView }) {
  const { engine } = useClient();
  const name = SIGN_INS[door.via];
  if (door.door || !door.choices.length) return <span className="door">{`Signs in with ${name}`}</span>;
  return (
    <span className="chips">
      <span className="door">Which {name} account opens it?</span>
      {door.choices.map((one) => <button key={one.id} type="button" className="chip" onClick={() => void engine.patch(of.id, { doors: [...(of.doors ?? []).filter((id) => !door.choices.some((choice) => choice.id === id)), one.id] })}>{one.username || one.title}</button>)}
    </span>
  );
}

export function ProjectPage({ view, extra }: { view: ItemView; extra?: ReactNode }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const [adding, setAdding] = useState(false);
  const { tree, rest } = useMemo(() => treeOf(data.items, view), [data.items, view]);
  const guesses = useMemo(() => guessesFor(data.items, view).slice(0, 8), [data.items, view]);
  const idea = useMemo(() => ideasFrom(live(data.items), data.places ?? []).find(({ project }) => project === view.id), [data.items, data.places, view.id]);
  const add = (uses: Used[]) => engine.keepProjects([{ id: view.id, uses }]);
  if (view.deletedAt) return extra;
  return (
    <>
      <section className="board black">
        <header>
          <h2>{tree.length ? "What it runs on" : "Nothing in it yet"}</h2>
          <button type="button" className={tree.length || rest.length ? "btn small" : "btn main small"} onClick={() => setAdding(true)}><Plus size={16} /> Add</button>
        </header>
        {tree.length ? <ul>{tree.map((branch, i) => <BranchRow key={branch.item?.id ?? `${branch.url} ${i}`} branch={branch} project={view} />)}</ul> : null}
        {tree.some(isMissing) && <p className="quiet">Sign in once where an account is missing, and CTRL keeps it.</p>}
        {!tree.length && <p className="quiet">Add the accounts and the keys that it uses. Or open its page in Supabase, GitHub or another platform, and CTRL offers to add it.</p>}
      </section>
      {(idea || guesses.length > 0) && (
        <section className="card guesses">
          <h2>Probably also in it</h2>
          {idea?.places.map((place) => (
            <Guess key={place.place} title={sayPlace(place)} text={`${place.what} on ${nameOf(place.place)}`} logo={{ title: nameOf(place.place), url: place.place }} onAdd={() => add(usesOf([place]))} onNo={() => engine.dismissPlaces([place.place])} />
          ))}
          {guesses.map((item) => <Guess key={item.id} title={item.title} text={aboutItem(item)} logo={item} onAdd={() => add([{ item: item.id, at: Date.now() }])} />)}
        </section>
      )}
      {rest.length > 0 && (
        <section className="card rest">
          <h2>Keys and other things <em>{rest.length}</em></h2>
          <div className="list">
            {rest.map((item) => (
              <ItemRow key={item.id} item={item} onClick={() => { location.hash = `/all/${item.id}`; }}>
                <button type="button" className="icon" title={`Take ${item.title} out of this project`} aria-label={`Take ${item.title} out of this project`} onClick={() => void engine.unlink(view.id, { item: item.id }).then(() => say(`${item.title} is no longer in ${view.title}`, () => void add([{ item: item.id, at: Date.now() }])))}><X size={16} /></button>
              </ItemRow>
            ))}
          </div>
        </section>
      )}
      {extra}
      {adding && <AddPart project={view} onClose={() => setAdding(false)} />}
    </>
  );
}

function Guess({ title, text, logo, onAdd, onNo }: { title: string; text: string; logo: { title: string; url?: string }; onAdd: () => Promise<unknown>; onNo?: () => Promise<unknown> }) {
  const { busy, run } = useAction();
  return (
    <div className="row">
      <div className="row-main"><Logo item={logo} /><span className="row-text"><b>{title}</b><span>{text}</span></span></div>
      <button type="button" className="btn small" aria-label={`Add ${title}`} disabled={busy} onClick={() => void run(onAdd)}>Add</button>
      {onNo && <button type="button" className="icon" title="Not in this project" aria-label={`Not in this project: ${title}`} onClick={() => void run(onNo)}><X size={17} /></button>}
    </div>
  );
}

// Anything of the vault, or the address of a page on a platform.
function AddPart({ project, onClose }: { project: ItemView; onClose: () => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const { error, run } = useAction();
  const [query, setQuery] = useState("");
  const has = new Set(project.uses?.map(({ item }) => item));
  const url = /^\S+\.\S+$/.test(query.trim()) ? cleanUrl(query.trim()) : undefined;
  const place = placeOf(url);
  const items = live(data.items).filter(({ kind }) => kind !== "project");
  const found = useMemo(() => (query && !place ? searchItems(items, query) : [...items].sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0))).slice(0, 40), [data.items, query, place?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (item: ItemView) => void run(() => (has.has(item.id) ? Promise.all(project.uses!.filter((used) => used.item === item.id).map((used) => engine.unlink(project.id, { item: used.item, place: used.place }))) : engine.keepProjects([{ id: project.id, uses: [{ item: item.id, at: Date.now() }] }])));
  return (
    <Dialog title={`Add to ${project.title}`} onClose={onClose}>
      <form className="stack" onSubmit={(event) => event.preventDefault()}>
        <div className="field">
          <div className="control"><Search size={17} /><input value={query} aria-label="Search or paste an address" placeholder="Search, or paste the address of its page" autoComplete="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)} /></div>
          <small>The address of its page in Supabase, GitHub or another platform works too.</small>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="list pick">
          {place && (
            <div className="row">
              <div className="row-main"><Logo item={{ title: nameOf(place.url), url: place.url }} /><span className="row-text"><b>{place.name ?? sayPlace({ place: place.url })}</b><span>{place.what} on {nameOf(place.url)}</span></span></div>
              <button type="button" className="btn small" onClick={() => void run(async () => { await engine.keepProjects([{ id: project.id, uses: [{ place: place.url, ...(place.name && { name: place.name }), at: Date.now() }] }]); setQuery(""); })}>Add</button>
            </div>
          )}
          {!place && found.map((item) => (
            <button key={item.id} type="button" className="mini" aria-pressed={has.has(item.id)} onClick={() => toggle(item)}>
              <Logo item={item} size={34} /><span className="row-text"><b>{item.title}</b><span>{aboutItem(item)}</span></span><span className={has.has(item.id) ? "tickbox done" : "tickbox"}>{has.has(item.id) && <Check size={13} strokeWidth={3} />}</span>
            </button>
          ))}
          {!place && !found.length && <p className="quiet">Nothing matches.</p>}
        </div>
        <footer><button type="button" className="btn main" onClick={onClose}>Done</button></footer>
      </form>
    </Dialog>
  );
}

// --- On the page of an account ------------------------------------------------------------------

export function UsedIn({ item }: { item: ItemView }) {
  const { data } = useSnapshot();
  const [choosing, setChoosing] = useState(false);
  const projects = projectsOf(data.items, item.id);
  const places = projects.map((project) => ({ project, places: project.uses!.filter((used) => used.item === item.id && used.place).map((used) => sayPlace({ name: used.name, place: used.place! })) }));
  return (
    <div className="line">
      <dt>Projects</dt>
      <dd>
        <span className="chips">
          {places.map(({ project, places }) => <a key={project.id} className="chip" href={`#/project/${project.id}`}>{project.title}{places.length > 0 && !places.includes(project.title) && <em>{places.join(", ")}</em>}</a>)}
          <button type="button" className="chip add" onClick={() => setChoosing(true)}><Plus size={15} /> {projects.length ? "Another" : "Add to a project"}</button>
        </span>
      </dd>
      {choosing && <ToProject uses={[{ item: item.id, at: Date.now() }]} onClose={() => setChoosing(false)} />}
    </div>
  );
}

// What this account signs in to, on other sites.
export function Opens({ item }: { item: ItemView }) {
  const { data } = useSnapshot();
  const opens = useMemo(() => openedBy(data.items, item.id), [data.items, item.id]);
  if (!opens.length) return null;
  return (
    <div className="line">
      <dt>Signs in to</dt>
      <dd><span className="providers">{opens.map((one) => <a key={one.id} href={`#/all/${one.id}`}><Logo item={one} size={24} />{one.title}</a>)}</span></dd>
    </div>
  );
}

// How one signs in here: with which account of which site.
export function Doors({ item }: { item: ItemView }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const doors = useMemo(() => new Map(doorFinder(data.items)(item).map((door) => [door.via, door])), [data.items, item]);
  if (!item.via?.length) return null;
  return (
    <div className="line">
      <dt>Sign in with</dt>
      <dd>
        <span className="providers">
          {item.via.map((via) => {
            const door = doors.get(via);
            const text = <><Logo item={{ title: SIGN_INS[via] }} size={24} />{SIGN_INS[via]}</>;
            if (door?.door) return <a key={via} href={`#/all/${door.door.id}`}>{text}{door.door.username && <em>{door.door.username}</em>}</a>;
            return <span key={via}>{via === "passkey" ? SIGN_INS[via] : text}{door && door.choices.length > 1 && <span className="chips">{door.choices.map((one) => <button key={one.id} type="button" className="chip" onClick={() => void engine.patch(item.id, { doors: [...(item.doors ?? []), one.id] })}>{one.username || one.title}?</button>)}</span>}</span>;
          })}
        </span>
      </dd>
    </div>
  );
}

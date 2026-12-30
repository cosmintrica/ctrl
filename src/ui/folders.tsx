// Finds projects in a folder of this computer. The page reads settings files there by itself,
// and nothing of them leaves it: keys are only compared with those in the vault.
import { ArrowLeft, Check, FolderSearch } from "lucide-react";
import { useRef, useState } from "react";
import { ideasFromFolders, keyDraft, readFolders, type Dir, type FolderIdea } from "../core/folders";
import { useClient, useSnapshot } from "./client";
import { Logo } from "./logo";
import { say, useAction } from "./parts";
import { platforms } from "./projects";

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { id?: string; mode?: "read" }) => Promise<FileSystemDirectoryHandle>;
  }
}
// Phones have no folders to show, and neither has Firefox.
export const canLook = () => typeof window.showDirectoryPicker === "function" && !matchMedia("(pointer: coarse)").matches;

const LARGEST = 1_000_000;
const dirOf = (handle: FileSystemDirectoryHandle): Dir => ({
  name: handle.name,
  list: async () => {
    const all: Awaited<ReturnType<Dir["list"]>> = [];
    try {
      for await (const [name, entry] of (handle as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries())
        all.push(entry.kind === "directory" ? { name, dir: dirOf(entry as FileSystemDirectoryHandle) } : { name, read: async () => {
          const file = await (entry as FileSystemFileHandle).getFile();
          return file.size < LARGEST ? file.text() : "";
        } });
    } catch {
      // A folder that this user may not open says nothing.
    }
    return all.sort((a, b) => (a.name < b.name ? -1 : 1));
  },
});

export function FindProjects({ onGo }: { onGo: (to: string) => void }) {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const [ideas, setIdeas] = useState<FolderIdea[]>();
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const [names, setNames] = useState<Record<number, string>>({});
  const [withKeys, setWithKeys] = useState(false);
  const [at, setAt] = useState("");
  const stopped = useRef(false);
  const { busy, error, run } = useAction();

  const look = () =>
    run(async () => {
      const root = await window.showDirectoryPicker!({ id: "projects", mode: "read" }).catch((problem: Error) => {
        if (problem.name === "AbortError") return undefined; // they changed their mind
        throw new Error("The browser did not open this folder. Choose the one that holds your projects, not the whole drive.");
      });
      if (!root) return;
      stopped.current = false;
      let last = 0;
      const found = await readFolders(dirOf(root), (path) => {
        if (Date.now() - last > 80) setAt(path);
        last = Date.now();
        return !stopped.current;
      }).finally(() => setAt(""));
      const keys = [...new Set(found.flatMap(({ keys }) => keys.map(({ value }) => value)))];
      const who = await engine.whoHas(keys);
      const items = data.items.filter((item) => !item.deletedAt);
      const next = ideasFromFolders(items, found, new Map(Object.entries(who).map(([i, id]) => [keys[Number(i)]!, id]))).filter((idea) => !isKnown(idea, data.items));
      setIdeas(next);
      setNames({});
      // One platform alone, or code of somebody else, is no project that they would look for.
      setOff(new Set(next.flatMap(({ sure, uses, id }, i) => (sure && (uses.length > 1 || id) ? [] : [i]))));
    });
  const chosen = (ideas ?? []).map((idea, i) => ({ ...idea, title: idea.id ? idea.title : (names[i] ?? idea.title).trim(), i })).filter(({ i, title }) => !off.has(i) && title);
  const loose = new Set(chosen.flatMap(({ loose }) => loose.map(({ value }) => value)));
  const keep = () =>
    run(async () => {
      let mine: Record<string, string> = {};
      if (withKeys) {
        await engine.runImport(chosen.flatMap(({ loose, title }) => loose.map((key) => keyDraft(key, title))));
        const values = [...loose];
        mine = Object.fromEntries(Object.entries(await engine.whoHas(values)).map(([i, id]) => [values[Number(i)]!, id]));
      }
      const keys = (idea: FolderIdea) => idea.loose.flatMap(({ value }) => (mine[value] ? { item: mine[value], at: Date.now() } : []));
      await engine.keepProjects(chosen.map((idea) => ({ id: idea.id, title: idea.title, url: idea.url, uses: [...idea.uses, ...keys(idea)], folders: idea.folders })));
      say(chosen.length === 1 ? `${chosen[0]!.title} is in CTRL` : `${chosen.length} projects are in CTRL`);
      onGo("project");
    });

  return (
    <div className="view narrow finding">
      <div className="up"><button type="button" className="link" onClick={() => onGo("project")}><ArrowLeft size={17} /> Projects</button></div>
      <h1>Find my projects</h1>
      <p className="lead">Choose the folder that holds your projects. CTRL reads their settings files in this page: which repository, which Supabase or Firebase project, which keys. Nothing is sent anywhere, and nothing is saved before you say so.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {at ? (
        <section className="card looking" role="status">
          <i className="scan" /><span><b>Looking</b><span>{at}</span></span>
          <button type="button" className="btn small" onClick={() => { stopped.current = true; }}>Stop</button>
        </section>
      ) : <div className="actions"><button type="button" className={ideas?.length ? "btn" : "btn main"} disabled={busy} onClick={() => void look()}><FolderSearch size={17} /> {ideas ? "Choose another folder" : "Choose a folder"}</button></div>}
      {ideas && !at && !ideas.length && <p className="quiet">Nothing new in there. CTRL looks for folders with a repository, a .env file or the settings of a platform.</p>}
      {ideas && !at && ideas.length > 0 && (
        <>
          <ul className="finds">
            {ideas.map((idea, i) => (
              <li key={idea.folders.join()} className={off.has(i) ? "card find off" : "card find"}>
                <label className="find-tick">
                  <input type="checkbox" checked={!off.has(i)} aria-label={`Keep ${names[i] ?? idea.title}`} onChange={() => setOff((old) => { const next = new Set(old); if (!next.delete(i)) next.add(i); return next; })} />
                  <span className={off.has(i) ? "tickbox" : "tickbox done"}>{!off.has(i) && <Check size={13} strokeWidth={3} />}</span>
                </label>
                <div>
                  {idea.id ? <b className="find-name">{idea.title} <em>is there already, this adds to it</em></b> : <input className="find-name" value={names[i] ?? idea.title} aria-label="Name of the project" spellCheck={false} onChange={(e) => setNames({ ...names, [i]: e.target.value })} />}
                  <ul className="find-uses">
                    {platforms(data.items, idea.uses).map(({ name, logo, has }) => <li key={name}><Logo item={logo} size={22} /><span>{name}{has.length > 0 && <em>{has.join(", ")}</em>}</span></li>)}
                  </ul>
                  <p className="quiet">{idea.folders.length > 3 ? `${idea.folders.slice(0, 2).map(end).join(", ")} and ${idea.folders.length - 2} more folders` : idea.folders.map(end).join(", ")}{idea.loose.length > 0 && `. Not in CTRL: ${idea.loose.slice(0, 4).map(({ name }) => name).join(", ")}${idea.loose.length > 4 ? ` and ${idea.loose.length - 4} more` : ""}`}</p>
                </div>
              </li>
            ))}
          </ul>
          <footer className="find-end">
            {loose.size > 0 ? (
              <label className="find-keys">
                <input type="checkbox" checked={withKeys} onChange={() => setWithKeys(!withKeys)} />
                <span className={withKeys ? "tickbox done" : "tickbox"}>{withKeys && <Check size={13} strokeWidth={3} />}</span>
                <span>{loose.size === 1 ? "Also keep the key that CTRL does not have" : `Also keep the ${loose.size} keys that CTRL does not have`}</span>
              </label>
            ) : <span className="quiet">{chosen.length} of {ideas.length} chosen</span>}
            <button type="button" className="btn main" disabled={busy || !chosen.length} onClick={() => void keep()}>{chosen.length === 1 ? "Keep this project" : `Keep ${chosen.length} projects`}</button>
          </footer>
        </>
      )}
    </div>
  );
}
const end = (path: string) => path.split("/").slice(1).join("/") || path;

// Whether the project that is there has all of it already.
function isKnown({ id, uses, folders }: FolderIdea, items: { id: string; uses?: { item?: string; place?: string }[]; folders?: string[] }[]): boolean {
  const project = items.find((item) => item.id === id);
  return Boolean(
    project &&
      folders.every((folder) => project.folders?.includes(folder)) &&
      uses.every(({ item, place }) => project.uses?.some((used) => (place ? used.place === place : used.item === item))),
  );
}

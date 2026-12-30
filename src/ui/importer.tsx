// Bringing passwords in, with the exact steps for each source.
import { ArrowUpRight, FileUp, ShieldAlert } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { countCodes } from "../core/codelist";
import { readImport } from "../core/formats";
import type { ImportPlan } from "../core/importers";
import type { Draft } from "../core/vault";
import { useClient, useSnapshot } from "./client";
import { brought } from "./codes";
import { Logo, LogoGroup } from "./logo";
import { StepOf, useAction } from "./parts";

interface Source {
  name: string;
  logo?: string; // when the name is not the one of the app
  any?: string[]; // one entry for all of these
  open?: string; // browser page that only an extension may open
  steps: string[];
}
const SOURCES: Source[] = [
  { name: "Edge", open: "edge://settings/autofill/passwords", steps: ["Open Edge settings, then Passwords.", "Next to Passwords select the three dots, then Export passwords, and confirm that it is you.", "Bring the CSV file here."] },
  { name: "Chrome", open: "chrome://password-manager/settings", steps: ["Open Google Password Manager, then Settings.", "Next to Export passwords choose Download file.", "Bring the CSV file here."] },
  { name: "iCloud on Windows", logo: "iCloud", steps: ["Open the iCloud Passwords app and sign in.", "Turn on multiple selection, then choose Select All.", "Choose Export Passwords twice and save the file.", "Bring the CSV file here."] },
  { name: "iPhone", logo: "Safari", steps: ["Open Settings, Apps, Safari.", "Under History and Website Data choose Export.", "Keep only Passwords selected and save to Downloads.", "Bring the file here, or send it to your computer through iCloud Drive or a cable."] },
  { name: "Mac", logo: "Apple Passwords", steps: ["Open the Passwords app.", "Choose File, Export All Passwords to File.", "Bring the CSV file here."] },
  { name: "Firefox", open: "about:logins", steps: ["Open Passwords from the menu.", "In the page menu choose Export passwords.", "Bring the CSV file here."] },
  { name: "Another manager", any: ["Bitwarden", "1Password", "LastPass", "Proton Pass", "Dashlane", "NordPass", "KeePass", "RoboForm"], steps: ["Export as CSV, JSON, XML, 1PUX or ZIP, without a file password.", "A table of your own works, too: an Excel or CSV file whose first line says title, website, username and password.", "Bring the file here."] },
  { name: "API keys", any: ["OpenAI", "GitHub", "AWS", "Stripe", "Cloudflare", "Hugging Face", "Google Cloud", "Slack"], steps: ["Bring any .env file here, or the CSV that AWS gives with a new key. CTRL recognizes over 30 issuers by the shape of their keys.", "A single key is faster: use Add and paste it."] },
];

interface Picked {
  source: string;
  name: string;
  drafts: Draft[];
  skipped: string[];
  handle?: FileSystemFileHandle;
}
type Handle = FileSystemFileHandle & { remove?: (o?: object) => Promise<void> };

// What comes of the files stands below them, often below the edge of the window.
const intoView = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
};

export function Importer({ first, onDone, onCodes, onOthers }: { first?: boolean; onDone: () => void; onCodes: () => void; onOthers: () => void }) {
  const { engine, extension } = useClient();
  const { data: { settings } } = useSnapshot();
  const [source, setSource] = useState(SOURCES[0]!);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [added, setAdded] = useState<number | null>(null);
  const [cleaned, setCleaned] = useState("");
  const [over, setOver] = useState(false);
  const [codes, setCodes] = useState<{ file: File; count: number }>();
  const { busy, error, run, setError } = useAction();
  const input = useRef<HTMLInputElement>(null);

  const take = (files: { file: File; handle?: FileSystemFileHandle }[]) =>
    run(async () => {
      const next = [...picked];
      setCodes(undefined);
      for (const { file, handle } of files) {
        const given = { name: file.name, data: new Uint8Array(await file.arrayBuffer()) };
        try {
          next.push({ ...readImport(given), name: file.name, handle });
        } catch (problem) {
          const count = countCodes(given);
          if (count < 3) throw problem;
          if (files.length > 1 || picked.length) return setCodes({ file, count });
          brought.file = file; // nothing else was brought, so there is nothing to ask
          return onCodes();
        }
      }
      const preview = await engine.previewImport(next.flatMap((p) => p.drafts), next.flatMap((p) => p.skipped));
      setPicked(next);
      setPlan(preview);
      setAdded(null);
      return undefined;
    });

  // Picking through this dialog lets CTRL delete the plain-text file afterwards.
  const choose = async () => {
    const open = (window as unknown as { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
    if (!open) return input.current?.click();
    try {
      const handles = await open({ multiple: true });
      await take(await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle }))));
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    }
    return undefined;
  };
  const drop = async (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const items = [...event.dataTransfer.items].filter((i) => i.kind === "file");
    const files = items.map((item) => ({
      file: item.getAsFile()!,
      handle: (item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle?.(),
    }));
    await take(await Promise.all(files.map(async ({ file, handle }) => ({ file, handle: ((await handle) ?? undefined) as FileSystemFileHandle | undefined }))));
  };
  const apply = () =>
    run(async () => {
      setAdded(await engine.runImport(picked.flatMap((p) => p.drafts)));
      setPlan(null);
    });
  const removable = picked.filter((p) => (p.handle as Handle | undefined)?.remove);
  const erase = () =>
    run(async () => {
      for (const p of removable) {
        const handle = p.handle as Handle & { requestPermission?: (o: object) => Promise<string> };
        if ((await handle.requestPermission?.({ mode: "readwrite" })) === "denied") throw new Error("The browser did not allow deleting the file. Delete it yourself.");
        await handle.remove!();
      }
      setCleaned(removable.map((p) => p.name).join(", "));
    });

  if (added !== null)
    return (
      <div className="view narrow">
        <h1>{added} {added === 1 ? "entry" : "entries"} added</h1>
        <p className="lead">Accounts you already had were completed, not duplicated. Differing passwords wait under Do next, so you can choose the one that works.</p>
        {!cleaned && (
          <div className="banner late">
            <ShieldAlert size={22} />
            <span>The exported file still holds every password as plain text. Delete it now, and empty the Recycle Bin if you delete it yourself.</span>
            {removable.length > 0 && <button type="button" className="btn danger" disabled={busy} onClick={() => void erase()}>Delete {removable.length === 1 ? removable[0]!.name : "the files"}</button>}
          </div>
        )}
        {cleaned && <p className="ok">Deleted {cleaned}.</p>}
        {extension && !settings.toldOthers && picked.some(({ drafts }) => drafts.some(({ kind }) => kind === "login")) && (
          <div className="banner">
            <span><b>The old one is still on.</b> Your browser, or the password manager you come from, goes on with its own list and asks to save passwords too. You can turn most of that off.</span>
            <button type="button" className="btn small" onClick={() => { void engine.setSettings({ toldOthers: true }); onOthers(); }}>Show me how</button>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={() => { setPicked([]); setAdded(null); setCleaned(""); }}>Import another</button>
          <button type="button" className="btn main" onClick={onDone}>Done</button>
        </div>
      </div>
    );

  return (
    <div className="view narrow">
      {first && <StepOf step={3} />}
      <h1>Bring your passwords</h1>
      <p className="lead">Import from every browser you use. CTRL matches the same account across files, so nothing appears twice.{first && ` ${extension ? "From now on it also saves every new login by itself, so you can do this later." : "You can also do this later."}`}</p>
      {first && !picked.length && <p><button type="button" className="link" onClick={onDone}>Skip this for now</button></p>}
      <div className="sources" role="tablist" aria-label="Where from">
        {SOURCES.map((s) => <button key={s.name} type="button" role="tab" aria-selected={s === source} onClick={() => setSource(s)}>{s.any ? <LogoGroup names={s.any} size={36} /> : <Logo item={{ title: s.logo ?? s.name }} size={36} />}<span>{s.name}</span></button>)}
      </div>
      <section className="card">
        {source.any && <ul className="any" aria-label="Works with">{source.any.map((name) => <li key={name}><Logo item={{ title: name }} size={30} />{name}</li>)}</ul>}
        <ol className="how">
          {source.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
        {extension && source.open && !/^about:/.test(source.open) && (
          <button type="button" className="btn small" onClick={() => void run(async () => { await chrome.tabs.create({ url: source.open! }).catch(() => { throw new Error(`Open ${source.open} yourself: this browser does not allow the shortcut.`); }); })}>Open that page <ArrowUpRight size={16} /></button>
        )}
      </section>
      <button type="button" className={over ? "drop over" : "drop"} onClick={() => void choose()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => void drop(e)}>
        <FileUp size={28} />
        <b>{busy ? "Reading" : matchMedia("(pointer: coarse)").matches ? "Choose the files" : "Drop files here or choose them"}</b>
        <span>They are read on this device and never uploaded.</span>
      </button>
      <input ref={input} type="file" multiple hidden onChange={(e) => { void take([...(e.target.files ?? [])].map((file) => ({ file }))); e.target.value = ""; }} />
      {error && <p ref={intoView} className="error" role="alert">{error}</p>}
      {codes && (
        <div ref={intoView} className="banner">
          <span><b>{codes.file.name} holds {codes.count.toLocaleString()} codes to give away, not passwords.</b> CTRL can keep them in a pool, give them out one by one and remember who has which.</span>
          <button type="button" className="btn main small" onClick={() => { brought.file = codes.file; onCodes(); }}>Make a pool</button>
        </div>
      )}
      {plan && (
        <section ref={intoView} className="card plan">
          <h2>{picked.map((p) => `${p.source} (${p.name})`).join(", ")}</h2>
          <div className="figures">
            {([
              [plan.add.length, "new"],
              [plan.joined, "matched between files"],
              [plan.fill.length, "completed"],
              [plan.conflict.length + plan.add.filter((d) => d.history?.some((h) => h.from)).length, "with two passwords"],
              [plan.same, "already here"],
            ] as const).map(([n, text], i) => (n || !i) && <div key={text}><b>{n}</b> {text}</div>)}
          </div>
          {plan.skipped.length > 0 && (
            <details><summary>{plan.skipped.length} left out</summary><ul>{plan.skipped.slice(0, 200).map((s, i) => <li key={i}>{s}</li>)}</ul></details>
          )}
          <div className="actions">
            <button type="button" className="btn" onClick={() => { setPlan(null); setPicked([]); }}>Start over</button>
            <button type="button" className="btn main" disabled={busy || !(plan.add.length + plan.fill.length + plan.conflict.length)} onClick={() => void apply()}>Import {plan.add.length + plan.fill.length + plan.conflict.length}</button>
          </div>
        </section>
      )}
    </div>
  );
}

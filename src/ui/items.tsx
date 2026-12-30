// One entry: reading it, renewing it and editing it.
import { ArrowUpRight, CalendarPlus, Check, ChevronLeft, KeyRound, Pencil, RefreshCw, Sparkles, Star, Trash2, TriangleAlert, Undo2, UserRound } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { nameOf } from "../core/brands";
import { addDays, describeDays, daysUntil, toCalendar } from "../core/dates";
import { isCodeList } from "../core/codelist";
import { NEW_TOKEN } from "../core/github";
import { backupName, readPaste } from "../core/importers";
import { checkFor, issuerById } from "../core/issuers";
import { generatePassword } from "../core/passwords";
import { siteName } from "../core/sites";
import { inUseSince, isNameless, SIGN_INS, usualDays, type Draft, type Item, type ItemView, type Kind, type OpenItem, type SignIn } from "../core/vault";
import { Uses } from "./activity";
import { useClient, useSnapshot } from "./client";
import { inDoubt, LeakNote } from "./leaks";
import { toneOf } from "./dial";
import { Logo } from "./logo";
import { brought, PoolEditor, PoolPage } from "./codes";
import { Doors, Opens, ProjectPage, UsedIn } from "./projects";
import { aboutItem, ChangeButton, CopyButton, Dialog, Field, handOver, KIND_NAMES, Ring, say, SecretField, Sure, useAction, type Of } from "./parts";
import { ISSUES } from "./today";

const day = (at: number | undefined) =>
  at ? new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "";
const longDate = (date: string) => day(Date.parse(`${date}T12:00:00`));

function Line({ label, children, actions }: { label: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="line">
      <dt>{label}</dt>
      <dd>{children}</dd>
      <span className="line-actions">{actions}</span>
    </div>
  );
}

// Digits and signs get their own colors, so 0 and O or 1 and l are easy to tell.
const Spelled = ({ value }: { value: string }) => (
  <>{(value.match(/\d+|[\p{L}\s]+|[^\d\p{L}\s]+/gu) ?? []).map((part, i) => <span key={i} className={/^\d/.test(part) ? "digit" : /^[\p{L}\s]/u.test(part) ? undefined : "sign"}>{part}</span>)}</>
);

function Secret({ value, label, of, more }: { value: string; label: string; of: Of; more?: ReactNode }) {
  const { engine } = useClient();
  const [shown, setShown] = useState(false);
  const toggle = () => {
    setShown(!shown);
    if (!shown) void engine.touched(of[0], "shown", of[1]).catch(() => undefined);
  };
  return (
    <Line label={label} actions={<><button type="button" className="link" onClick={toggle}>{shown ? "Hide" : "Show"}</button><CopyButton label={label.toLowerCase()} get={() => value} of={of} /></>}>
      {shown ? <span className="mono secret"><Spelled value={value} /></span> : <span className="dots">{"\u2022".repeat(10)}</span>}
      {more && <span className="more">{more}</span>}
    </Line>
  );
}

function Code({ id }: { id: string }) {
  const { engine } = useClient();
  const [now, setNow] = useState<{ code: string; left: number; period: number } | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void engine.code(id).then((c) => live && setNow(c), () => undefined);
    load();
    const timer = setInterval(load, 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [engine, id]);
  if (!now) return null;
  const half = Math.ceil(now.code.length / 2);
  return (
    <Line label="Two-factor code" actions={<CopyButton label="code" get={() => now.code} of={[id, "code"]} />}>
      <span className={now.left <= 5 ? "totp ending" : "totp"}>
        <b>{now.code.slice(0, half)} {now.code.slice(half)}</b>
        <Ring part={now.left / now.period} size={30} width={3.5}>{now.left}</Ring>
      </span>
    </Line>
  );
}

// --- Dates ------------------------------------------------------------------

const SPANS = [[30, "30 days"], [90, "90 days"], [365, "1 year"]] as const;

function DateField({ label, value, never, from, onChange }: { label: string; value?: string; never?: boolean; from?: number | string; onChange: (value: string | undefined, never: boolean) => void }) {
  const base = typeof from === "string" ? Date.parse(`${from}T12:00:00`) : from;
  return (
    <div className="stack tight">
      <Field label={label} type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined, false)} hint={value ? describeDays(daysUntil(value)) : undefined} />
      <span className="chips">
        {SPANS.map(([days, text]) => <button key={days} type="button" className={value === addDays(days, base) ? "chip on" : "chip"} onClick={() => onChange(addDays(days, base), false)}>{text}</button>)}
        <button type="button" className={never ? "chip on" : "chip"} onClick={() => onChange(undefined, !never)}>Never</button>
      </span>
    </div>
  );
}

// How long it lasted before, so the next date is already filled in.
function usualDate(view: ItemView): string | undefined {
  const days = usualDays(view);
  if (!view.expires || !days) return undefined;
  // A license or a domain runs on from its old date, a new key starts today.
  const base = view.kind === "service" && daysUntil(view.expires) > -30 ? Date.parse(`${view.expires}T12:00:00`) : Date.now();
  return addDays(days, base);
}

export function RenewDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useSnapshot();
  const view = data.items.find((i) => i.id === id);
  // A key made on the issuer's page lands in the vault by itself, while this is
  // still open. Then the first step is already done, unless it is taken back.
  const [before] = useState(view);
  if (!view) return null;
  const placing = view.kind === "key" && view.changedAt !== before?.changedAt && (!view.tail || view.tail !== before?.tail);
  return (
    <Dialog title={placing ? `${view.title} is renewed` : `Renew ${view.title}`} onClose={onClose}>
      {placing ? <PlaceKey view={view} onClose={onClose} /> : <RenewForm view={view} onClose={onClose} />}
    </Dialog>
  );
}

function RenewForm({ view, onClose }: { view: ItemView; onClose: () => void }) {
  const { engine, extension, openAndFill } = useClient();
  const { data: { sync } } = useSnapshot();
  const issuer = issuerById(view.issuer);
  const url = view.forSync ? NEW_TOKEN : view.url ?? issuer?.manage;
  const [secret, setSecret] = useState("");
  const [expires, setExpires] = useState(() => usualDate(view));
  const [never, setNever] = useState(false);
  const { busy, error, run } = useAction();
  const key = view.kind === "key";
  const word = key ? "key" : "password";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await engine.patch(view.id, { ...(secret ? { secret } : {}), expires, expiresFrom: expires ? "you" : undefined, neverExpires: never || undefined });
      if (key && (await engine.item(view.id)).changedAt !== view.changedAt) return; // the second step takes over
      say(expires ? `${view.title} is good until ${longDate(expires)}` : `${view.title} is renewed`);
      onClose();
    });
  };
  return (
      <form className="stack" onSubmit={submit}>
        {url && (
          <div className="renew-go">
            <Logo item={view} size={44} />
            <span><b>{issuer ? issuer.name : nameOf(url)}</b>{!key ? "Renew it there, then set the new date here." : `Make the new key there${view.forSync && sync.repo ? `: under Repository access choose Only select repositories, then ${sync.repo.split("/")[1]}` : ""}. ${extension ? "CTRL notices it and puts it in here." : "Then paste it here."}`}</span>
            <button type="button" className="btn" onClick={() => openAndFill(view.id, url, key)}>Open <ArrowUpRight size={17} /></button>
          </div>
        )}
        {view.hasSecret && <SecretField label={`New ${word}`} value={secret} onChange={(e) => setSecret(e.target.value.trim())} hint={`Leave it empty if the ${word} stays the same. The old one is kept in the history.`} />}
        <DateField label="New date" value={expires} never={never} onChange={(date, no) => { setExpires(date); setNever(no); }} />
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn main" disabled={busy || (!secret && !never && (!expires || expires === view.expires))}>Save</button>
        </footer>
      </form>
  );
}

// A new key helps only once it is where the old one was.
function PlaceKey({ view, onClose }: { view: ItemView; onClose: () => void }) {
  const { engine } = useClient();
  const [usedBy, setUsedBy] = useState(view.usedBy ?? "");
  const [undated] = useState(!view.expires && !view.neverExpires);
  const [expires, setExpires] = useState<string>();
  const [never, setNever] = useState(false);
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const change: Partial<Item> = {};
      if (usedBy.trim() !== (view.usedBy ?? "")) change.usedBy = usedBy.trim();
      if (expires || never) Object.assign(change, { expires, expiresFrom: expires ? "you" : undefined, neverExpires: never || undefined });
      if (Object.keys(change).length) await engine.patch(view.id, change);
      onClose();
    });
  };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="renew-go done">
        <span className="tickbox done"><Check size={16} strokeWidth={3} /></span>
        <span><b>The new key is in your vault</b>{view.expires ? `Good until ${longDate(view.expires)}.` : ""} The old one stays in the history.</span>
        <CopyButton main label="new key" icon={KeyRound} text="Copy the new key" get={async () => (await engine.item(view.id)).secret ?? ""} of={[view.id, "key"]} />
      </div>
      <div className="field">
        <label htmlFor="placed">{view.usedBy ? "Put it everywhere the old one was" : "Where do you use this key?"}</label>
        <textarea id="placed" rows={2} value={usedBy} onChange={(e) => setUsedBy(e.target.value)} placeholder="The backup script on the server, the shop's settings" />
        <small>{view.usedBy ? "Change the list if it is not complete." : "Write it down once, and at the next renewal CTRL reminds you where the new one goes."}</small>
      </div>
      {undated && <DateField label="When does it expire?" value={expires} never={never} onChange={(date, no) => { setExpires(date); setNever(no); }} />}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><button className="btn main" disabled={busy}>Done</button></footer>
    </form>
  );
}

interface ExpiryProps {
  item: OpenItem;
  view: ItemView;
  busy: boolean;
  ask?: ReactNode;
  set: (change: Partial<Item>) => void;
}
// The dialog stays open while the new key arrives, which may have no date or
// never expire.
function Expiry(props: ExpiryProps) {
  const [renewing, setRenewing] = useState(false);
  return (
    <>
      <ExpiryCard {...props} onRenew={() => setRenewing(true)} />
      {renewing && <RenewDialog id={props.view.id} onClose={() => setRenewing(false)} />}
    </>
  );
}

function ExpiryCard({ item, busy, ask, set, onRenew }: ExpiryProps & { onRenew: () => void }) {
  if (item.expires) {
    const days = daysUntil(item.expires);
    const n = Math.abs(days);
    const [value, unit] = n < 60 ? [n, "day"] : n < 730 ? [Math.round(n / 30.4), "month"] : [Math.round(n / 365), "year"];
    return (
      <section className={`card expiry ${toneOf(days)}`}>
        <Ring part={days < 0 ? 0 : Math.max(0.04, days / Math.max(31, Math.min(365, daysUntil(item.expires, inUseSince(item)))))} size={84} width={8}><b>{value}</b><small>{unit}{value === 1 ? "" : "s"}</small></Ring>
        <div>
          <h2>{describeDays(days)}</h2>
          <p>{longDate(item.expires)}{item.expiresFrom === "issuer" ? ", confirmed by the issuer" : item.expiresFrom === "page" ? ", read from the page" : ""}</p>
        </div>
        <div className="actions">
          <button type="button" className={days <= 30 ? "btn main small" : "btn small"} disabled={busy} onClick={onRenew}>Renew it</button>
          <button type="button" className="btn small" onClick={() => void handOver(backupName("ics"), toCalendar([{ id: item.id, title: item.title, date: item.expires! }]), "text/calendar")}><CalendarPlus size={16} /> Add to calendar</button>
          {ask}
        </div>
      </section>
    );
  }
  if (item.kind !== "key" || item.neverExpires) return null;
  return (
    <section className="card expiry">
      <Ring part={0} size={84} width={8}><b>?</b></Ring>
      <div>
        <h2>When does it expire?</h2>
        <p>Counted from {day(inUseSince(item))}, when it was {item.changedAt ? "changed" : "added"}.</p>
      </div>
      <div className="actions">
        {SPANS.map(([days, text]) => <button key={days} type="button" className="btn small" disabled={busy} onClick={() => set({ expires: addDays(days, inUseSince(item)), expiresFrom: "you" })}>{text}</button>)}
        <button type="button" className="btn small" disabled={busy} onClick={() => set({ neverExpires: true })}>Never</button>
        {ask}
      </div>
    </section>
  );
}

// --- Reading an entry -------------------------------------------------------

// To choose, somebody has to see both. So they stand there at once, and the log says so.
function Choice({ of: [id, what], options, busy, onKeep }: { of: Of; options: { secret: string; from?: string }[]; busy: boolean; onKeep: (secret: string) => void }) {
  const { engine } = useClient();
  useEffect(() => void engine.touched(id, "shown", what).catch(() => undefined), [engine, id, what]);
  return (
    <section className="card conflict">
      <h2>Which password works?</h2>
      <p>There is a second one. Try them on the site and keep the right one.</p>
      {options.map(({ secret, from }) => (
        <div key={secret}>
          <span className="mono"><Spelled value={secret} /><small>{from}</small></span>
          <button type="button" className="btn small" disabled={busy} onClick={() => onKeep(secret)}>Keep this</button>
        </div>
      ))}
    </section>
  );
}

export function Detail({ view, onEdit, onBack }: { view: ItemView; onEdit: () => void; onBack: () => void }) {
  const { engine, extension, openAndFill } = useClient();
  const { data } = useSnapshot();
  const [item, setItem] = useState<OpenItem | null>(null);
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => {
    let live = true;
    engine.item(view.id).then((i) => live && setItem(i), () => live && setItem(null));
    return () => {
      live = false;
    };
  }, [engine, view]);
  if (!item || item.id !== view.id) return <article className="detail" aria-busy="true" />;
  const issuer = issuerById(item.issuer);
  const seen = data.found.find((one) => one.kept === item.id);
  const conflicts = item.history?.filter((h) => h.from) ?? [];
  const patch = (change: Partial<Item>) => void run(() => engine.patch(item.id, change));
  const problems = item.deletedAt ? [] : view.issues.filter((i) => !["conflict", "expired", "expiring", "noexpiry", "exposed"].includes(i));
  const secretName = item.kind === "key" ? "key" : "password";
  const own: Of = [item.id, secretName];
  const fills = extension && item.kind === "login" && Boolean(item.secret && item.url);
  // The way to a new password stands where something is wrong with this one, or else next to it.
  const wrong = problems.some((issue) => issue !== "insecure");
  const worry = wrong || view.issues.includes("exposed") || inDoubt(view);
  const change = fills && !item.deletedAt && (
    <span className="change"><ChangeButton id={item.id} text="Change it on the site" cls="btn small" /><small>CTRL fills in the old one, offers a strong new one and saves it.</small></span>
  );
  const open = (main: boolean) => <button type="button" className={main ? "btn main" : "btn"} onClick={() => openAndFill(item.id, item.url!)}>{fills ? "Open and fill" : "Open the site"} <ArrowUpRight size={17} /></button>;
  const trash = () =>
    run(async () => {
      await engine.trash(item.id);
      say(`${item.title} moved to the trash`, () => void engine.restore(item.id));
      onBack();
    });

  const page = (body: ReactNode) => (
    <article className="detail">
      <header>
        <button type="button" className="icon back" aria-label="Back to the list" onClick={onBack}><ChevronLeft size={24} /></button>
        <Logo item={item} size={56} />
        <div>
          <h1>{item.title}</h1>
          <p>{[KIND_NAMES[item.kind], view.pool ? aboutItem(view) : siteName(item.url)].filter(Boolean).join(" \u00b7 ")}</p>
        </div>
        {!item.deletedAt && (
          <div className="tools">
            <button type="button" className={item.favorite ? "icon on" : "icon"} aria-pressed={Boolean(item.favorite)} aria-label="Favorite" title="Favorite" onClick={() => patch({ favorite: !item.favorite })}><Star size={19} /></button>
            <button type="button" className="icon" aria-label="Edit" title="Edit" onClick={onEdit}><Pencil size={18} /></button>
            <button type="button" className="icon" aria-label="Move to trash" title="Move to trash" onClick={() => void trash()}><Trash2 size={18} /></button>
          </div>
        )}
      </header>
      {item.deletedAt && (
        <div className="banner">
          <span>In the trash. It is deleted for good after 30 days.</span>
          <button type="button" className="btn small" onClick={() => void run(() => engine.restore(item.id))}><Undo2 size={16} /> Restore</button>
          <button type="button" className="btn danger small" onClick={() => setSure(true)}>Delete now</button>
          {sure && <Sure title={`Delete ${item.title} for good?`} text="It leaves every synced device, and you cannot bring it back." action="Delete for good" run={() => engine.purge(item.id).then(onBack)} onClose={() => setSure(false)} />}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {body}
      <p className="meta">
        {[`Added ${day(item.createdAt)}`, item.source, item.changedAt && `${secretName} since ${day(item.changedAt)}`, item.usedAt && `last ${view.pool ? "given" : "used"} ${day(item.usedAt)}`, item.checkedAt && `checked ${day(item.checkedAt)}`].filter(Boolean).join(" \u00b7 ")}
      </p>
    </article>
  );
  if (view.pool) return page(<PoolPage key={item.id} item={item} view={{ ...view, pool: view.pool }} />);
  const tags = item.tags.length > 0 && <Line label="Tags"><span className="chips">{item.tags.map((t) => <span key={t} className="chip still">{t}</span>)}</span></Line>;
  const notes = item.notes && <Line label="Notes" actions={<CopyButton label="notes" get={() => item.notes!} of={[item.id, "notes"]} />}><span className="notes">{item.notes}</span></Line>;
  const closed = (item.noAgents || view.forSync) && <Line label="For AIs">{view.kind === "project" ? "Closed. They do not learn of the project. The accounts and keys in it stay open, unless you close each one." : "Closed. They do not learn that it exists."}{view.forSync && " This key opens the file that your devices share."}</Line>;
  if (view.kind === "project")
    return page(
      <ProjectPage key={item.id} view={view} extra={
        <dl className="card">
          {item.url && <Line label="Website" actions={<CopyButton label="address" secret={false} get={() => item.url!} />}><a className="link address" href={item.url} target="_blank" rel="noopener noreferrer">{item.url.replace(/^https?:\/\/(www\.)?|\/$/g, "")}</a></Line>}
          {item.folders && <Line label={item.folders.length > 1 ? "Folders" : "Folder"}><span className="notes">{item.folders.join("\n")}</span></Line>}
          {closed}
          {tags}
          {notes}
        </dl>
      } />,
    );
  return page(
    <>
      {!item.deletedAt && (item.url || item.secret || item.username) && (
        <div className="actions wide">
          {/* The extension fills the page itself; everywhere else the password is copied. */}
          {fills && open(true)}
          {item.secret && <CopyButton main={!fills} label={secretName} icon={KeyRound} text={`Copy ${secretName}`} get={() => item.secret!} of={own} />}
          {item.username && item.kind !== "key" && <CopyButton label="username" icon={UserRound} text="Copy username" secret={false} get={() => item.username!} />}
          {!fills && item.url && open(!item.secret)}
        </div>
      )}
      {problems.length > 0 && (
        <ul className={problems.some((i) => i === "breached" || i === "invalid") ? "flags late" : "flags"}>
          {problems.map((issue) => (
            <li key={issue}>
              <TriangleAlert size={18} />
              <span>
                <b>{ISSUES[issue].label}.</b> {ISSUES[issue].why}.
                {issue === "reused" && <span className="twins">{data.items.filter((i) => view.twins?.includes(i.id)).map((twin) => <a key={twin.id} href={`#/all/${twin.id}`}><Logo item={twin} size={24} />{twin.title}</a>)}</span>}
              </span>
            </li>
          ))}
          {wrong && change && <li>{change}</li>}
        </ul>
      )}
      <LeakNote item={view} change={!wrong && change} />
      {conflicts.length > 0 && item.secret && <Choice of={own} options={[{ secret: item.secret, from: "Current" }, ...conflicts]} busy={busy} onKeep={(secret) => void run(() => engine.resolve(item.id, secret))} />}

      {!item.deletedAt && (
        <Expiry item={item} view={view} busy={busy} set={patch} ask={issuer && checkFor(item) && (
          <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => engine.checkKey(item.id))}><RefreshCw size={15} className={busy ? "spin" : ""} /> Ask {issuer.id === "jwt" ? "the token" : issuer.name}</button>
        )} />
      )}

      <dl className="card">
        {item.username && <Line label={item.kind === "key" ? "ID or account" : "Username"} actions={<CopyButton label={item.kind === "key" ? "ID" : "username"} secret={false} get={() => item.username!} />}>{item.username}</Line>}
        {isNameless(item) && !item.deletedAt && (
          <Line label="Username" actions={seen && <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => engine.keepFound(seen.origin, seen.username))}>Use it</button>}>
            {seen ? <>{seen.username}<small className="quiet">The site shows this name.</small></> : <span className="quiet">Not known yet. Most sites show it in their account menu, so open that once.</span>}
          </Line>
        )}
        {item.secret && <Secret key={item.id} label={item.kind === "key" ? "Key" : "Password"} value={item.secret} of={own} more={change && !worry && <ChangeButton id={item.id} />} />}
        {item.usedBy && <Line label="Used by"><span className="notes">{item.usedBy}</span></Line>}
        {item.totp && <Code id={item.id} />}
        <Doors item={view} />
        {!item.deletedAt && <Opens item={view} />}
        {[item.url, ...(item.urls ?? [])].filter((u): u is string => Boolean(u)).map((url, i) => (
          <Line key={url} label={i ? "Also at" : item.kind === "key" ? "Managed at" : "Website"} actions={<CopyButton label="address" secret={false} get={() => url} />}>
            <button type="button" className="link address" onClick={() => (i ? window.open(url, "_blank", "noopener") : openAndFill(item.id, url))}>{url.replace(/^https:\/\/(www\.)?|\/$/g, "")}</button>
          </Line>
        ))}
        {item.neverExpires && <Line label="Expires">Never</Line>}
        {!item.deletedAt && <UsedIn item={view} />}
        {closed}
        {tags}
        {notes}
      </dl>

      {item.history && item.history.some((h) => !h.from) && (
        <details className="card">
          <summary>Earlier {secretName}s <em>{item.history.filter((h) => !h.from).length}</em></summary>
          <dl>{item.history.filter((h) => !h.from).map((h) => <Secret key={h.secret} label={`Until ${day(h.at)}`} value={h.secret} of={[item.id, "old"]} />)}</dl>
        </details>
      )}
      <Uses key={`uses ${item.id}`} item={view} />
    </>,
  );
}

// --- Writing an entry -------------------------------------------------------

const TEXTS: Record<Exclude<Kind, "codes">, { secret: string; user: string; url: string }> = {
  login: { secret: "Password", user: "Username or email", url: "Website" },
  key: { secret: "Key", user: "ID or account, if it has one", url: "Where it is managed" },
  service: { secret: "Password", user: "Username", url: "Address" },
  note: { secret: "", user: "", url: "" },
  project: { secret: "", user: "", url: "Its website, if it has one" },
};

export function Editor({ id, kind, onDone, onCancel }: { id?: string; kind?: Kind; onDone: (id: string) => void; onCancel: () => void }) {
  const { engine } = useClient();
  const [before, setBefore] = useState<OpenItem | null>(null);
  const [draft, setDraft] = useState<Draft | null>(id ? null : { kind: kind ?? "login", tags: [] });
  const [tags, setTags] = useState("");
  const [paste, setPaste] = useState("");
  const [heard, setHeard] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (id) void engine.item(id).then((item) => { setBefore(item); setDraft(item); setTags(item.tags.join(", ")); });
  }, [engine, id]);
  if (!draft) return <article className="detail" aria-busy="true" />;
  const set = (change: Partial<Draft>) => setDraft({ ...draft, ...change });
  const input = (key: "title" | "url" | "username" | "secret" | "totp") => ({ value: draft[key] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.value }) });
  // Neither a pool nor a project is ever made out of an account, nor the other way round.
  const apart = (kind: Kind) => kind === "codes" || kind === "project";
  const kinds = apart(draft.kind) && id ? null : (
    <div className="segments" role="radiogroup" aria-label="Type">
      {(Object.keys(KIND_NAMES) as Kind[]).filter((k) => !apart(k) || !id).map((k) => <button key={k} type="button" role="radio" aria-checked={draft.kind === k} onClick={() => set({ kind: k })}>{KIND_NAMES[k]}</button>)}
    </div>
  );
  if (draft.kind === "codes") return <PoolEditor item={before ?? undefined} kinds={kinds} onDone={onDone} onCancel={onCancel} />;
  const text = TEXTS[draft.kind];
  const plain = draft.kind === "note" || draft.kind === "project"; // nothing in it is secret or expires
  const read = (value: string) => {
    const found = readPaste(value);
    if (found?.kind !== "key" && !found?.secret && isCodeList(value)) {
      brought.text = value;
      return set({ kind: "codes" });
    }
    setPaste(found ? "" : value);
    if (!found) return setHeard("");
    // Several pastes add up: what one does not mention stays.
    setDraft({ ...draft, ...Object.fromEntries(Object.entries(found).filter(([, v]) => v)), notes: draft.notes });
    const parts = [found.secret && (found.kind === "key" ? "the key" : "the password"), found.username && (found.kind === "key" ? "its ID" : "the username"), found.totp && "the two-factor setup", found.url && "the address"].filter(Boolean);
    return setHeard(`Read ${parts.join(", ").replace(/, ([^,]*)$/, " and $1") || "it"}${found.title ? ` for ${found.title}` : ""}. Check it and save.`);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const next = { ...draft, tags: tags.split(",").map((t) => t.trim()).filter(Boolean) };
      // With the entry as it was opened, so that what another tab or device changed
      // meanwhile survives.
      onDone(await (before ? engine.save(next, before.id, before) : engine.save(next)));
    });
  };
  const web = <Field label={text.url} {...input("url")} placeholder="example.com" inputMode="url" autoCapitalize="none" />;
  const user = <Field label={text.user} {...input("username")} autoCapitalize="none" />;
  const secret = (
    <SecretField label={text.secret} meter={draft.kind === "login"} {...input("secret")} onShow={() => before?.secret && void engine.touched(before.id, "shown", before.kind === "key" ? "key" : "password").catch(() => undefined)}>
      {draft.kind !== "key" && <button type="button" className="icon" title="Generate a strong password" aria-label="Generate a strong password" onClick={() => set({ secret: generatePassword() })}><Sparkles size={18} /></button>}
    </SecretField>
  );
  return (
    <article className="detail editor">
      <form onSubmit={submit}>
        <header>
          <button type="button" className="icon back" aria-label="Back" onClick={onCancel}><ChevronLeft size={24} /></button>
          <h1>{id ? `Edit ${draft.title}` : "Add something"}</h1>
        </header>
        {!id && draft.kind !== "project" && (
          <div className="paste">
            <label htmlFor="paste">Paste anything</label>
            <textarea id="paste" rows={2} value={paste} onChange={(e) => read(e.target.value)} placeholder="An API key, a login from an email, a two-factor setup link" autoFocus />
            <p role="status">{heard || "CTRL reads it and fills the form below."}</p>
          </div>
        )}
        {kinds}
        <section className="card stack">
          <Field label="Name" {...input("title")} placeholder={nameOf(draft.url) || "What do you call it?"} />
          {draft.kind === "key" ? (
            <>
              {secret}
              <div className="field">
                <label htmlFor="used-by">Where do you use it?</label>
                <textarea id="used-by" rows={2} value={draft.usedBy ?? ""} onChange={(e) => set({ usedBy: e.target.value })} placeholder="The backup script on the server, the shop's settings" />
                <small>When it expires, CTRL reminds you where the new one goes.</small>
              </div>
              {web}
              {user}
            </>
          ) : draft.kind === "project" ? web : !plain && <>{web}{user}{secret}</>}
          {draft.kind === "login" && (
            <>
              <div className="field">
                <span className="label">Or sign in with</span>
                <div className="chips">
                  {(Object.entries(SIGN_INS) as [SignIn, string][]).map(([key, name]) => {
                    const on = draft.via?.includes(key) ?? false;
                    return <button key={key} type="button" className={on ? "chip on" : "chip"} aria-pressed={on} onClick={() => set({ via: on ? draft.via!.filter((v) => v !== key) : [...(draft.via ?? []), key] })}>{name}</button>;
                  })}
                </div>
              </div>
              <SecretField label="Two-factor setup key" {...input("totp")} open={!before?.totp} onShow={() => before?.totp && void engine.touched(before.id, "shown", "totp").catch(() => undefined)} placeholder="Setup key or otpauth link" autoCapitalize="none" />
            </>
          )}
          {!plain && <DateField label="Expires" value={draft.expires} never={draft.neverExpires} onChange={(expires, never) => set({ expires, expiresFrom: expires ? "you" : undefined, neverExpires: never || undefined })} />}
          <Field label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="work, network" />
          <div className="field">
            <label htmlFor="notes">Notes</label>
            <textarea id="notes" rows={draft.kind === "note" ? 10 : 3} value={draft.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />
          </div>
          {draft.kind !== "note" && <label className="check"><input type="checkbox" checked={Boolean(draft.noAgents)} onChange={(e) => set({ noAgents: e.target.checked || undefined })} /> Never for AIs</label>}
        </section>
        {error && <p className="error" role="alert">{error}</p>}
        {draft.kind === "project" && !id && <p className="quiet">Next you add the accounts and the keys that it uses. CTRL proposes those that carry its name.</p>}
        <footer>
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn main" disabled={busy}>Save</button>
        </footer>
      </form>
    </article>
  );
}

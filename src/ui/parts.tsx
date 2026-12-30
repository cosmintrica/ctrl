import { ArrowUpRight, Check, Copy, Eye, EyeOff, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { What } from "../core/activity";
import { describeDays } from "../core/dates";
import type { Proof } from "../core/engine";
import { KEY, LETTERS, RING, SMALL_KEY, SMALL_RING, WORD_WIDTH } from "../core/mark";
import { strength, strengthBits, STRONG_BITS } from "../core/passwords";
import { siteName } from "../core/sites";
import { SIGN_INS, type ItemView, type Kind } from "../core/vault";
import { useClient, useSnapshot } from "./client";
import { deviceName, deviceSecret, stopAsking, waiting } from "./device";
import { toneOf } from "./dial";
import { Logo } from "./logo";

export const KIND_NAMES: Record<Kind, string> = { login: "Account", key: "API key", service: "Service", codes: "Codes", note: "Note", project: "Project" };

// A locked vault shows the key turned down, inside the ring. Unlocking turns it
// into the opening, which completes the letter.
export function Mark({ locked = false, size = 24, word = false }: { locked?: boolean; size?: number; word?: boolean }) {
  const id = useId();
  const small = size < 26;
  const chrome = size > 60 ? `url(#${id})` : undefined; // large enough to see how it shines
  return (
    <svg className={`mark${locked ? " locked" : ""}${chrome ? " large" : ""}`} height={size} width={word ? (size * WORD_WIDTH) / 100 : size} viewBox={`0 0 ${word ? WORD_WIDTH : 100} 100`} role={word ? "img" : undefined} aria-label={word ? "CTRL" : undefined} aria-hidden={word ? undefined : true}>
      {chrome && <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fafbfc" /><stop offset="0.45" stopColor="#aab3bb" /><stop offset="0.75" stopColor="#59626b" /><stop offset="1" stopColor="#a7b0b8" /></linearGradient>}
      <path d={small ? SMALL_RING : RING} fill={chrome} />
      {word && <path d={LETTERS} fillRule="evenodd" />}
      <path className="mark-key" d={small ? SMALL_KEY : KEY} fillRule="evenodd" />
    </svg>
  );
}

// Where nothing is yet: what belongs here and how it gets here, in the middle of the page.
export const Blank = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className="blank">
    <Mark size={104} />
    <h1>{title}</h1>
    <p className="lead">{text}</p>
    {children && <div className="actions">{children}</div>}
  </div>
);

// How far along a new vault is: one light for each step up to this one.
export const StepOf = ({ step }: { step: 1 | 2 | 3 }) => <p className="step-of"><span aria-hidden="true">{[1, 2, 3].map((n) => <i key={n} className={n <= step ? "on" : undefined} />)}</span>Step {step} of 3</p>;

// The recurring shape: time left, a code's countdown, the health score.
export function Ring({ part, size = 18, width = 3.5, children }: { part: number; size?: number; width?: number; children?: ReactNode }) {
  const r = (size - width) / 2;
  const share = Math.max(0, Math.min(1, part)) * 100;
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} strokeWidth={width} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} />
        {share > 0 && <circle className="ring-part" cx={size / 2} cy={size / 2} r={r} pathLength="100" strokeDasharray={`${share} 100`} />}
      </svg>
      {children !== undefined && <span>{children}</span>}
    </span>
  );
}

// --- Short messages at the edge of the screen -------------------------------

interface Said { text: string; undo?: () => void; at: number }
let speak: (said: Said) => void = () => {};
export const say = (text: string, undo?: () => void) => speak({ text, undo, at: Date.now() });

export function Toaster() {
  const { data: { state } } = useSnapshot();
  const [said, setSaid] = useState<Said | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    speak = setSaid;
    return () => { speak = () => {}; };
  }, []);
  useEffect(() => {
    if (!said) return;
    // Shown again each time, it comes out on top of a dialog that is open.
    ref.current?.hidePopover?.();
    ref.current?.showPopover?.();
    const timer = setTimeout(() => setSaid(null), said.undo ? 7000 : Math.min(7000, 2000 + said.text.length * 35)); // time to read it
    return () => clearTimeout(timer);
  }, [said]);
  // It is about the open vault, so it goes with the next lock.
  useEffect(() => {
    if (state !== "open") setSaid(null);
  }, [state]);
  return (
    <div ref={ref} className="toaster" role="status" popover="manual">
      {said && (
        <div key={said.at} className="said">
          <span>{said.text}</span>
          {said.undo && <button type="button" onClick={() => { said.undo!(); setSaid(null); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}

export type Of = [item: string, what: What];

export function useCopy() {
  const client = useClient();
  const { data: { settings } } = useSnapshot();
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // `of`: the entry it belongs to and which part of it, for the log.
  const copy = async (get: () => Promise<string> | string, label: string, secret = true, of?: Of) => {
    try {
      const value = await get();
      await navigator.clipboard.writeText(value);
      if (secret) client.copied(value);
      if (of) void client.engine.touched(of[0], "copied", of[1]).catch(() => undefined);
    } catch {
      return say(`The browser did not allow copying the ${label}`);
    }
    const name = label.charAt(0).toUpperCase() + label.slice(1);
    // A web app cannot promise when: a phone lets it clear only during a tap.
    say(secret && client.extension && settings.clearClipboard ? `${name} copied. Cleared in ${settings.clearClipboard} seconds` : `${name} copied`);
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1600);
  };
  return { copy, done };
}

// Runs an action once at a time and shows what went wrong next to it.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (task: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await task();
      return true;
    } catch (e) {
      // Whoever stopped it by going back or by closing the dialog knows.
      if ((e as Error | undefined)?.name !== "AbortError") setError(e instanceof Error ? e.message : "That did not work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

export const useWaiting = () => useSyncExternalStore(waiting.hear, waiting.now);

export function CopyButton({ get, label, icon: Icon = Copy, text, secret = true, main, of }: { get: () => Promise<string> | string; label: string; icon?: LucideIcon; text?: string; secret?: boolean; main?: boolean; of?: Of }) {
  const { copy, done } = useCopy();
  return (
    <button type="button" className={text ? (main ? "btn main" : "btn") : "icon"} title={`Copy ${label}`} aria-label={text ? undefined : `Copy ${label}`} onClick={() => void copy(get, label, secret, of)}>
      {done ? <Check size={17} /> : <Icon size={17} />}{text}
    </button>
  );
}

export function Due({ days, long = false }: { days: number; long?: boolean }) {
  const brief = days < 0 ? "Expired" : days === 0 ? "Today" : days === 1 ? "1 day" : days < 60 ? `${days} days` : days < 730 ? `${Math.round(days / 30.4)} months` : `${Math.round(days / 365)} years`;
  return (
    <span className={`due ${toneOf(days)}`} title={describeDays(days)}>
      {days < 0 ? <i /> : <Ring part={Math.max(0.06, days <= 31 ? days / 31 : days / 365)} size={16} width={3} />}
      {long ? describeDays(days) : brief}
    </span>
  );
}

export const aboutItem = (item: ItemView): string =>
  (item.kind === "project" && [siteName(item.url), item.uses?.length && `${new Set(item.uses.map((used) => used.item ?? used.place)).size} in it`].filter(Boolean).join(", ")) ||
  (item.pool && `${item.pool.free ? item.pool.free.toLocaleString() : "None"} of ${item.pool.total.toLocaleString()} left`) ||
  (item.usedBy && `Used by ${item.usedBy.split("\n")[0]}`) ||
  item.username ||
  (item.tail && `Ends in ${item.tail}`) ||
  (item.via?.length && `Signed in with ${item.via.map((v) => SIGN_INS[v]).join(", ")}`) ||
  siteName(item.url) ||
  KIND_NAMES[item.kind];

const ALARMS = [["breached", "Leaked"], ["invalid", "Rejected"], ["exposed", "Hacked site"]] as const;

export function ItemRow({ item, active, onClick, onPeek, note, more, children }: { item: ItemView; active?: boolean; onClick?: () => void; onPeek?: (on: boolean) => void; note?: ReactNode; more?: string; children?: ReactNode }) {
  const alarm = ALARMS.find(([issue]) => item.issues.includes(issue));
  return (
    <div className={active ? "row active" : "row"} onPointerEnter={onPeek && ((e) => e.pointerType === "mouse" && onPeek(true))} onPointerLeave={onPeek && (() => onPeek(false))}>
      <button type="button" className="row-main" onClick={onClick} onFocus={onPeek && (() => onPeek(true))} onBlur={onPeek && (() => onPeek(false))} aria-current={active || undefined}>
        <Logo item={item} />
        <span className="row-text">
          <b>{item.title}</b>
          <span>{[aboutItem(item), more].filter(Boolean).join(" · ")}</span>
        </span>
        {note ?? (
          <>
            {item.days !== undefined && item.days <= 90 && <Due days={item.days} />}
            {alarm && <span className="note late">{alarm[1]}</span>}
          </>
        )}
      </button>
      {children}
    </div>
  );
}

export function Field({ label, hint, children, ...input }: { label: string; hint?: ReactNode; children?: ReactNode } & ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="control">
        <input id={id} autoComplete="off" spellCheck={false} {...input} />
        {children}
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function SecretField({ label, meter, hint, open = false, onShow, children, ...input }: { label: string; meter?: boolean; hint?: ReactNode; open?: boolean; onShow?: () => void; children?: ReactNode } & ComponentProps<"input">) {
  const [shown, setShown] = useState(open);
  const value = String(input.value ?? "");
  return (
    <Field {...input} label={label} className="mono" type={shown ? "text" : "password"} hint={
      meter && value ? (
        <span className={`meter ${strength(value)}`}>
          <i style={{ width: `${Math.min(100, (strengthBits(value) / STRONG_BITS) * 100)}%` }} />
          {{ weak: "Easy to guess", fair: "Fair", good: "Good", strong: "Strong" }[strength(value)]}
        </span>
      ) : hint
    }>
      {children}
      <button type="button" className="icon" aria-label={shown ? "Hide" : "Show"} title={shown ? "Hide" : "Show"} onClick={() => { setShown(!shown); if (!shown) onShow?.(); }}>
        {shown ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </Field>
  );
}

// It hangs from the page itself: opened from a black part, it would inherit
// the see-through colors meant for things that stand on black.
// One that has to `stay` holds something that is gone afterwards. It has no other way out than its buttons.
export function Dialog({ title, stay, onClose, children }: { title: string; stay?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // The second half of a double click belongs to what brought this up. In here it closes nothing and presses nothing.
  const early = useRef(true);
  useEffect(() => {
    ref.current!.showModal();
    // The browser picks the close button. On a phone the keyboard would cover
    // half of the dialog before it was read, so there nothing is picked.
    if (!matchMedia("(pointer: coarse)").matches) ref.current!.querySelector<HTMLInputElement>("form input")?.focus();
    return stopAsking;
  }, []);
  return createPortal(
    <dialog ref={ref} aria-label={title} {...(stay && { closedby: "none" })} onClose={onClose} onCancel={(e) => stay && e.preventDefault()}
      onMouseDownCapture={(e) => void (e.detail < 2 && (early.current = false))}
      onClickCapture={(e) => early.current && e.detail > 1 && (e.preventDefault(), e.stopPropagation())}
      onMouseDown={(e) => !stay && !early.current && e.target === ref.current && ref.current.close()}>
      <div className="dialog">
        <header>
          <h2>{title}</h2>
          {!stay && <button type="button" className="icon" aria-label="Close" onClick={() => ref.current?.close()}><X size={19} /></button>}
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

// One more question before something that cannot be undone.
// To the page where a site changes a password. CTRL cannot do that in its place.
export function ChangeButton({ id, text = "Change it", cls = "link" }: { id: string; text?: string; cls?: string }) {
  const { openToChange } = useClient();
  return openToChange ? <button type="button" className={cls} aria-label="Change it on the site" title="Change it on the site" onClick={() => openToChange(id)}>{text} <ArrowUpRight size={16} /></button> : null;
}

export function Sure({ title, text, action, run, onClose }: { title: string; text: string; action: string; run: () => Promise<unknown>; onClose: () => void }) {
  const { busy, error, run: go } = useAction();
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="stack">
        <p>{text}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn danger" disabled={busy} onClick={() => void go(() => run().then(onClose))}>{action}</button>
        </footer>
      </div>
    </Dialog>
  );
}

// Master password once more, before something that deserves it. With `prove` in place of
// `run`, Windows Hello is as good.
export function Confirm({ title, text, action, danger, run, prove, onClose, children }: {
  title: string; text: string; action: string; danger?: boolean; run?: (password: string) => Promise<unknown>; prove?: (proof: Proof) => Promise<unknown>; onClose: () => void; children?: ReactNode;
}) {
  const { engine, extension } = useClient();
  const { data } = useSnapshot();
  const [password, setPassword] = useState("");
  const { busy, error, run: go } = useAction();
  const waits = useWaiting();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await go(async () => (await run?.(password), await prove?.({ password })));
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p>{text}</p>
        {children}
        <SecretField label="Master password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        {prove && data.device && <button type="button" className="link" disabled={busy} onClick={() => void go(async () => prove({ prf: await deviceSecret(engine) }))}>Use {deviceName(extension)} instead</button>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className={waits ? "btn asks" : danger ? "btn danger" : "btn main"} disabled={busy || !password}>{waits ? `Waiting for ${deviceName(extension)}` : busy ? "One moment" : action}</button>
        </footer>
      </form>
    </Dialog>
  );
}

// Saves a file. A phone gets its share sheet instead, because an installed web
// app has no download list of its own. Tells whether the file went anywhere.
export async function handOver(name: string, content: string, type = "text/plain"): Promise<boolean> {
  const file = new File([content], name, { type });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if ((error as Error).name === "AbortError") return false;
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

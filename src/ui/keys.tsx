// What opens the vault besides the master password: a phone, a code on paper, and Windows
// Hello on this computer.
import { Archive, Bluetooth, Check, Eye, FileDown, FileText, Fingerprint, Globe, MonitorSmartphone, Printer, Smartphone, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Kit, Proof } from "../core/engine";
import { backupName } from "../core/importers";
import { useClient, useSnapshot } from "./client";
import { canReachPhone, canUseDevice, deviceName, makePhoneKey, setUpDevice, tryPhoneKey, type NewSpare } from "./device";
import { CopyButton, Dialog, handOver, Mark, useAction, useWaiting } from "./parts";

// A new recovery code on the screen. It comes with a new vault (`first`), with a new key for the
// whole vault (`renewed`), or alone. `kept`: the person has it on paper.
export type Shown = Kit & { first?: boolean; renewed?: boolean; kept?: boolean };

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// One that is ready is lit. In a dialog, which has a title already, only the words are left.
function Key({ icon: Icon, title, tag, only, ready, text, error, plain, children }: { icon: LucideIcon; title: string; tag?: string; only?: string; ready?: boolean; text: ReactNode; error?: string; plain?: boolean; children?: ReactNode }) {
  const problem = error && <p className="error" role="alert">{error}</p>;
  if (plain) return <div className="stack"><p>{text}</p>{problem}{children}</div>;
  return (
    <section className={ready ? "key ready" : "key"} aria-label={title}>
      <span className="key-icon"><Icon size={23} />{ready && <Check size={13} aria-label="Ready" />}</span>
      <div>
        <h2>{title}{tag && !ready && <em>{tag}</em>}{only && <small>{only}</small>}</h2>
        <p>{text}</p>
      </div>
      {(problem || children) && <div className="key-body">{problem}{children}</div>}
    </section>
  );
}

// Said before anybody scans the code. Bluetooth proves that the phone is near, so nobody far
// away can make somebody scan a code for them.
export function Reach() {
  const [near, setNear] = useState(true);
  useEffect(() => void canReachPhone().then(setNear), []);
  return (
    <ul className="reach" aria-label="What the phone needs">
      <li><MonitorSmartphone size={16} /> Right next to this computer</li>
      <li className={near ? undefined : "off"}><Bluetooth size={16} /> {near ? "Bluetooth on both" : "Turn on Bluetooth here"}</li>
      <li><Globe size={16} /> Internet on both, any network will do</li>
    </ul>
  );
}

// It counts only after it has opened the vault once.
export function PhoneKey({ proof, kept, plain, onDone }: { proof: Proof; kept?: string; plain?: boolean; onDone?: () => void }) {
  const { engine } = useClient();
  const { data: { spares } } = useSnapshot();
  const [made, setMade] = useState<NewSpare>();
  const { busy, error, run, setError } = useAction();
  const make = () => run(async () => setMade(await makePhoneKey(spares!)));
  const attempt = () => run(async () => {
    await engine.addSpare(await tryPhoneKey(made!, spares!.salt), made!, proof);
    setMade(undefined);
    onDone?.();
  });
  const about = { icon: Smartphone, title: "Your phone", tag: "Best", error, plain };
  if (kept) return <Key {...about} ready text={`The key is ${kept}, and it has opened this vault once.`} />;
  if (made)
    return (
      <Key {...about} text={`The key is ${made.name}. Now let it open the vault once, so that you know it works. The code comes again.`}>
        <div className="actions wide">
          <button type="button" className="btn main" disabled={busy} onClick={() => void attempt()}>{busy ? "Look at your phone" : "Try it now"}</button>
          {error && !busy && <button type="button" className="btn" onClick={() => { setMade(undefined); setError(""); }}>Start again</button>}
        </div>
      </Key>
    );
  return (
    <Key {...about} text="Scan a code, and Apple Passwords or another manager on the phone keeps a key to this vault. The phone calls it ctrl.alt.">
      {!error && <Reach />}
      <div className="actions wide">
        <button type="button" className="btn main" disabled={busy || !spares} onClick={() => void make()}>{busy ? "Look at your phone" : "Add my phone"}</button>
      </div>
    </Key>
  );
}

// With the hour, because this is how somebody with two sheets knows which one counts.
export const madeOn = (at: number) => `Made on ${new Date(at).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}`;
const HOW = [
  "Open CTRL. On a new computer, install it first.",
  'Choose "Forgot the master password". On a new computer, choose "Restore from a backup file". That is the newest file you saved, or vault.ctrl from your private repository on GitHub.',
  "Type the code and choose a new master password.",
];
const asFile = ({ recoveryCode, made }: Kit) => [
  "CTRL recovery code", madeOn(made), "", recoveryCode, "",
  "It opens your vault without the master password. Keep it outside this computer, and never only inside CTRL.", "",
  ...HOW.map((line, i) => `${i + 1}. ${line}`),
].join("\r\n");

const Groups = ({ code }: { code: string }) => <code>{code.split("-").map((part, i) => <span key={i}>{part}</span>)}</code>;

// What comes out of the printer. It is on the page only as long as the code is.
const Paper = ({ recoveryCode, made }: Kit) => createPortal(
  <article className="paper">
    <header><Mark word size={34} /><span>{madeOn(made)}</span></header>
    <h1>This sheet opens your vault</h1>
    <p>For the day you forget the master password. Keep it where you keep your passport, and take no photo of it.</p>
    <Groups code={recoveryCode} />
    <h2>How to use it</h2>
    <ol>{HOW.map((line) => <li key={line}>{line}</li>)}</ol>
    <h2>Where my backup is</h2>
    <i /><i />
    <footer>Whoever has this sheet and a copy of your vault can read everything in it. If it gets lost, or somebody saw it: in CTRL open Settings, Security, Recovery code, and make a new one.</footer>
  </article>,
  document.body,
);

// Whoever shows it tells the engine that the person has it, once they go on.
export function PaperKey({ kit, kept, onKept, plain }: { kit: Kit; kept: boolean; onKept: (kept: boolean) => void; plain?: boolean }) {
  const { extension } = useClient();
  const code = kit.recoveryCode;
  const [shown, setShown] = useState(false);
  const [had, setHad] = useState(kept); // on a printer, on the screen or in a file
  // A phone offers the printer together with everything else that can take a file.
  const touch = matchMedia("(pointer: coarse)").matches;
  const file = () => handOver(backupName("recovery.txt"), asFile(kit)).then((went) => went && setHad(true));
  return (
    <Key icon={FileText} title="Paper" ready={kept} plain={plain} text={`${plain ? "It has replaced the old one. Make a new backup too, because the older ones open only with the old sheet. Then throw both away. Keep this one" : "A code to keep"} where you keep your passport, or in the password manager on your phone. CTRL shows it only now.`}>
      {shown && <div className="code-block"><Groups code={code} /></div>}
      <div className="actions wide">
        {touch ? <button type="button" className="btn" onClick={() => void file()}><Printer size={17} /> Save or print</button>
          : <button type="button" className="btn" onClick={() => { print(); setHad(true); }}><Printer size={17} /> Print it</button>}
        {!shown && <button type="button" className="btn" onClick={() => { setShown(true); setHad(true); }}><Eye size={17} /> Show the code</button>}
        {shown && <CopyButton label="recovery code" text="Copy" get={() => code} />}
        {shown && !touch && <button type="button" className="btn" onClick={() => void file()}><FileDown size={17} /> Save a file</button>}
      </div>
      {had && <label className="check"><input type="checkbox" checked={kept} onChange={(e) => onKept(e.target.checked)} /> I have it on paper, or somewhere else outside this {extension ? "computer" : "device"}</label>}
      <Paper {...kit} />
    </Key>
  );
}

// A new code from the settings. It stands above every page, so going back does not take it away.
export function NewCode({ kit, kept, onKept, onDone }: { kit: Kit; kept: boolean; onKept: (kept: boolean) => void; onDone: () => void }) {
  const { engine } = useClient();
  const { busy, error, run } = useAction();
  return (
    <Dialog stay title="Your new recovery code" onClose={onDone}>
      <div className="stack">
        <PaperKey plain kit={kit} kept={kept} onKept={onKept} />
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onDone}>Remind me later</button>
          <button type="button" className="btn main" disabled={busy || !kept} onClick={() => void run(async () => { await engine.keptCode(kit.mark); onDone(); })}>Done</button>
        </footer>
      </div>
    </Dialog>
  );
}

// What was saved before the vault got its new key opens only with what opened it then.
export function BackupKey() {
  const { engine } = useClient();
  const phones = useSnapshot().data.spares?.keys.length ?? 0;
  const [opens, setOpens] = useState<number>(); // how many phones open the one that was saved
  const { busy, error, run } = useAction();
  const had = opens === phones;
  const save = () => run(async () => {
    if (await handOver(backupName("ctrl"), await engine.backup(), "application/json")) setOpens(phones);
  });
  return (
    <Key icon={Archive} title="A new backup" ready={had} error={error} text={had ? "It opens with the new keys here. Throw away the older ones." : opens === undefined ? "The ones that you have open only with the old keys. Save a new one, and throw those away together with the old sheet." : "You added the phone after that. Save it once more, so that the phone opens it too."}>
      <div className="actions wide"><button type="button" className="btn" disabled={busy} onClick={() => void save()}><FileDown size={17} /> {had ? "Save it again" : "Save a backup"}</button></div>
    </Key>
  );
}

export function DeviceKey({ proof }: { proof: Proof }) {
  const { engine, extension } = useClient();
  const { data } = useSnapshot();
  const [can, setCan] = useState<boolean>();
  const { busy, error, run } = useAction();
  const waits = useWaiting();
  useEffect(() => void canUseDevice().then(setCan), []);
  const [name, here] = [deviceName(extension), extension ? "computer" : "device"];
  const about = { icon: Fingerprint, title: cap(name), only: `This ${here} only`, error };
  if (data.device) return <Key {...about} ready text={`It opens the vault ${extension ? "in this browser" : "here"}, so you seldom type the master password.`} />;
  if (can === false) return <Key {...about} text={`This ${here} has none set up. ${name === "Windows Hello" ? "In Windows it is under Settings, Accounts, Sign-in options. " : ""}You can turn it on later.`} />;
  return (
    <Key {...about} text={extension ? "Your face, finger or PIN opens the vault in this browser. Whoever knows that PIN can open it too." : "Opens the vault here, so you seldom type the master password."}>
      <div className="actions wide"><button type="button" className={waits ? "btn asks" : "btn"} disabled={busy || !can} onClick={() => void run(() => setUpDevice(engine, extension, proof))}>{waits ? `Waiting for ${name}` : busy ? "One moment" : "Turn it on"}</button></div>
    </Key>
  );
}

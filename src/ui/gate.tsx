// Everything before the vault is open: create, join, restore, unlock, recover.
import { ArrowLeft, Fingerprint, RefreshCw, Smartphone, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MINUTE } from "../core/agents";
import { DAY } from "../core/dates";
import type { Kit, Spares } from "../core/engine";
import { checkMaster, generatePhrase } from "../core/passwords";
import { useClient, useSnapshot } from "./client";
import { askPhone, deviceName, openWithDevice, stopAsking } from "./device";
import { DemoDial, DoorDial } from "./dial";
import { BackupKey, DeviceKey, PaperKey, PhoneKey, Reach, type Shown } from "./keys";
import { CopyButton, Field, Mark, SecretField, StepOf, useAction, useWaiting } from "./parts";
import { JoinForm } from "./vaultkey";
import { openWindow } from "./window";

type Step = "start" | "create" | "join" | "restore" | "unlock" | "recover";

// A scanned setup code arrives in the address, and leaves it before anything else.
let arrived = location.hash.match(/^#join=(CTRL\d\.[\w-]+)/)?.[1] ?? "";
if (arrived) history.replaceState(null, "", location.pathname + location.search);

// On an iPhone the app on the Home Screen has storage of its own, and Safari
// forgets what a site kept after a week without a visit.
const inSafariTab = () =>
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
  !matchMedia("(display-mode: standalone)").matches;

// The popup of the toolbar stays open while the system asks for a face or the PIN. The browser
// closes it when somebody goes back to the page, and the next popup simply asks again. Should the
// question itself close it on some system, that happens at once, and no answer comes back. Then the
// next one asks in a window: for a minute, and when it happened twice in a row, for a day.
const [ASKED, CLOSES] = ["asked-in-popup", "popup-closes"];
const wasLost = () => Math.abs(Date.now() - Number(localStorage.getItem(ASKED))) < (localStorage.getItem(CLOSES) ? DAY : MINUTE);
const inPopup = (ask: () => Promise<unknown>) => {
  const holds = () => [ASKED, CLOSES].forEach((mark) => localStorage.removeItem(mark));
  if (localStorage.getItem(ASKED)) localStorage.setItem(CLOSES, "yes");
  localStorage.setItem(ASKED, String(Date.now()));
  const lives = setTimeout(holds, 3000);
  return ask().finally(() => {
    clearTimeout(lives);
    holds();
  });
};

function Frame({ title, text, step, open, typed, wrong, onBack, children }: { title: string; text?: ReactNode; step?: 1 | 2 | 3; open?: boolean; typed?: string; wrong?: boolean; onBack?: () => void; children: ReactNode }) {
  return (
    <main className="gate black">
      {onBack && <button type="button" className="icon gate-back" aria-label="Back" onClick={onBack}><ArrowLeft size={22} /></button>}
      <div className="gate-box">
        <div className="gate-lock"><DoorDial open={open} typed={typed?.length} wrong={wrong} /></div>
        {step && <StepOf step={step} />}
        <h1>{title}</h1>
        {text && <p className="lead">{text}</p>}
        {children}
      </div>
    </main>
  );
}

export function Gate({ onKit, compact, opening = false }: { onKit: (kit: Kit) => void; compact?: boolean; opening?: boolean }) {
  const { engine, extension } = useClient();
  const { data } = useSnapshot();
  const [step, setStep] = useState<Step>(() => (arrived ? "join" : data.state === "locked" ? "unlock" : "start"));
  const [tab, setTab] = useState(() => !extension && inSafariTab());
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [suggested, setSuggested] = useState("");
  const [code, setCode] = useState(arrived);
  const [backup, setBackup] = useState("");
  const [inFile, setInFile] = useState<Spares>(); // the keys of that backup
  const [together, setTogether] = useState(true); // that backup syncs again
  const [paper, setPaper] = useState(false);
  const [lost] = useState(() => compact && wasLost());
  const { busy, error, run, setError } = useAction();
  const hello = useAction(); // Windows asks beside the field for the password, and either one opens the vault
  const waits = useWaiting();

  // Once the vault is open, the code has done its work, and nobody has to be asked any more.
  useEffect(() => () => { arrived = ""; stopAsking(); }, []);
  const before = useRef(data.state);
  useEffect(() => {
    if (data.state === "locked") stopAsking();
    // This screen stays while the key turns. If the vault locks again right then, it starts anew:
    // nothing that was typed must be there any more, and no recovery code.
    if (data.state === "locked" && before.current === "open") go("unlock");
    before.current = data.state;
    setStep((s) => (data.state === "locked" && !["unlock", "recover", "join"].includes(s) ? "unlock" : data.state === "new" && ["unlock", "recover"].includes(s) ? "start" : s));
    setPassword("");
    setAgain("");
  }, [data.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (next: Step) => {
    stopAsking();
    setStep(next);
    setCode(next === "join" ? arrived : ""); // a setup code is no recovery code
    setPassword("");
    setAgain("");
    setSuggested("");
    setTogether(true);
    setError("");
    hello.setError("");
  };
  const submit = (task: () => Promise<unknown>) => (event: FormEvent) => {
    event.preventDefault();
    void run(task);
  };
  const suggest = () => {
    const phrase = generatePhrase();
    setSuggested(phrase);
    setPassword(phrase);
    setAgain("");
  };
  const wrong = error || hello.error;
  const problem = wrong && <p className="error" role="alert">{wrong}</p>;
  const newPassword = (
    <>
      <SecretField label={step === "create" ? "Master password" : "New master password"} name="ctrl-master" autoFocus meter value={password} onChange={(e) => setPassword(e.target.value)}
        hint="At least 10 characters. A few random words are easy to remember and hard to guess.">
        {(!suggested || password !== suggested) && <button type="button" className="btn small" aria-label="Suggest a master password" onClick={suggest}><Sparkles size={15} /> Suggest one</button>}
      </SecretField>
      {suggested && password === suggested && (
        <div className="stack tight">
          <div className="code-block"><code className="phrase">{suggested}</code><button type="button" className="icon" title="Suggest another" aria-label="Suggest another" onClick={suggest}><RefreshCw size={17} /></button></div>
          <p className="meta">Write it on paper until you know it by heart.{step === "create" && extension && " Your phone can keep a second key in the next step."}</p>
        </div>
      )}
      <SecretField label="Type it again" value={again} onChange={(e) => setAgain(e.target.value)} />
    </>
  );
  const mismatch = password !== again;

  if (compact && data.state === "new")
    return (
      <Frame title="Make your vault first" text="It is an encrypted place on this computer for your accounts, passwords and keys. CTRL opens a page that explains each step.">
        <button type="button" className="btn main" onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL("app.html") })}>Set up</button>
      </Frame>
    );

  if (tab && data.state === "new")
    return (
      <Frame title="Put CTRL on your Home Screen" text="The app there keeps its own vault. In a browser tab, an iPhone deletes it after a week without a visit.">
        <ol className="how">
          {arrived && <li>Copy the setup code. <CopyButton label="setup code" text="Copy the code" main get={() => arrived} /></li>}
          <li>Open the browser's Share menu and choose Add to Home Screen.</li>
          <li>{arrived ? "Open CTRL from there, choose I already use CTRL, and paste the code." : "Open CTRL from there."}</li>
        </ol>
        <button type="button" className="link" onClick={() => setTab(false)}>Use this tab anyway</button>
      </Frame>
    );

  if (step === "start")
    return (
      <main className="gate black start">
        <header><Mark word size={34} /></header>
        <DemoDial />
        <div className="gate-box">
          <h1>One vault for all your accounts and keys</h1>
          <p className="lead">{extension ? "A vault is an encrypted place on this computer, inside this browser. CTRL keeps your logins, passwords and API keys in it, fills them in for you, and tells you before anything expires." : "A vault is an encrypted place on this device. CTRL keeps your logins, passwords and API keys in it, and tells you before anything expires."}</p>
          <ol className="how">
            <li><b>Choose a master password</b><span>It opens the vault. From now on it is the only one you have to remember.</span></li>
            <li><b>Keep a second key</b><span>{extension ? "On your phone or on paper." : "On paper."} It opens the vault if you forget that password. Nobody else can.</span></li>
            <li><b>Bring your passwords</b><span>{extension ? "From Edge, Chrome, iCloud or another manager. CTRL then saves new logins by itself." : "From a browser or another password manager."}</span></li>
          </ol>
          <div className="stack">
            <button type="button" className="btn main" onClick={() => go("create")}>Create my vault</button>
            <p className="meta">{extension ? "CTRL reads the pages you open, to save and fill in logins and to notice new keys. What it keeps stays encrypted on this computer until you turn on sync. Only an API key is sent to the company that made it, to ask when it expires." : "The vault stays on this device until you turn on sync."} No email and no account.</p>
            <button type="button" className="btn" onClick={() => go("join")}>I already use CTRL on another device</button>
            <button type="button" className="link" onClick={() => go("restore")}>Restore from a backup file</button>
          </div>
        </div>
      </main>
    );

  if (step === "create")
    return (
      <Frame step={1} typed={password} title="Choose a master password" text="It opens your vault and encrypts everything in it. Nobody can reset it for you, so the next step gives you a second key for the day you forget it." onBack={() => go("start")}>
        <form className="stack" onSubmit={submit(async () => onKit(await engine.create(password)))}>
          {newPassword}
          {again && mismatch && <p className="error">The two do not match yet.</p>}
          {problem}
          <button className="btn main" disabled={busy || !password || mismatch}>{busy ? "Creating" : "Create vault"}</button>
        </form>
      </Frame>
    );

  if (step === "join")
    return (
      <Frame typed={password} title={data.state === "locked" ? "Connect this device again" : "Add this device"} onBack={() => go(data.state === "locked" ? "recover" : "start")}
        text={data.state === "locked" ? "For a master password that you changed on another device, or a new key that the vault got there. On that one, open Settings, Sync, Add a device. What only this device has saved stays." : "On the device that already has CTRL, open Settings, Sync, Add a device."}>
        <JoinForm {...{ code, setCode, password, setPassword }} action="Bring my vault here" />
      </Frame>
    );

  if (step === "restore" || step === "recover") {
    const file = step === "restore" ? backup : undefined;
    const spares = step === "restore" ? inFile : data.spares;
    const phones = spares?.keys ?? [];
    const byPhone = extension && phones.length > 0 && !paper;
    const open = async () => {
      const weak = checkMaster(password); // said before anybody gets up for the phone
      if (weak) throw new Error(weak);
      return byPhone ? engine.recoverWithSpare(await askPhone(spares!), password, file, !together) : engine.recover(code, password, file, !together);
    };
    const choose = (onPaper: boolean) => {
      stopAsking();
      setPaper(onPaper);
      setError("");
    };
    const read = async (chosen?: File) => {
      const text = (await chosen?.text()) ?? "";
      setBackup(text);
      setInFile(await engine.sparesIn(text).catch(() => undefined)); // a wrong file says so when it is opened
    };
    return (
      <Frame typed={password} title={step === "recover" ? "Use your second key" : "Restore a backup"} text={`${phones.length && extension ? "Your phone or the code on paper" : "The recovery code"} opens the vault, and it gets a new master password.${step === "recover" && data.sync.at ? " Other devices take over the new one at their next sync." : ""}`} onBack={() => go(step === "recover" ? "unlock" : "start")}>
        <form className="stack" onSubmit={submit(open)}>
          {step === "restore" && (
            <div className="field">
              <label htmlFor="backup">Backup file (.ctrl)</label>
              <input id="backup" type="file" accept=".ctrl,application/json" onChange={(e) => void read(e.target.files?.[0])} />
            </div>
          )}
          {extension && phones.length > 0 && (
            <div className="segments" role="radiogroup" aria-label="Second key">
              <button type="button" role="radio" aria-checked={!paper} onClick={() => choose(false)}>My phone</button>
              <button type="button" role="radio" aria-checked={paper} onClick={() => choose(true)}>Code on paper</button>
            </div>
          )}
          {byPhone ? <Reach /> : <Field label="Recovery code" className="mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters"
            hint={phones.length > 0 && !extension && `The key on your phone opens this vault too, in the CTRL extension on a computer.${step === "recover" ? " Then connect this device again." : ""}`} />}
          {newPassword}
          {step === "restore" && (
            <div className="field">
              <label className="check"><input type="checkbox" checked={together} onChange={(e) => setTogether(e.target.checked)} /> Sync with my other devices</label>
              <small>{together ? "If sync was on in this backup, CTRL brings in what is newer, and other devices take over the new master password." : "This backup opens alone. Nothing changes on other devices."}</small>
            </div>
          )}
          {problem}
          <button className="btn main" disabled={busy || !(byPhone || code) || !password || mismatch || (step === "restore" && !backup)}>
            {byPhone && <Smartphone size={19} />}{byPhone ? (busy ? "Look at your phone" : "Open with my phone") : busy ? "Opening" : "Open the vault"}
          </button>
          {step === "recover" && data.sync.at && <button type="button" className="link" onClick={() => go("join")}>I changed it on another device</button>}
        </form>
      </Frame>
    );
  }

  const device = () =>
    hello.run(async () => {
      if (!compact || location.search.includes("window")) return openWithDevice(engine);
      if (!lost) return inPopup(() => openWithDevice(engine));
      await openWindow("popup.html?window&device", 400, 640);
      window.close();
    });
  const news = data.waiting ? `${data.waiting} new ${data.waiting === 1 ? "thing" : "things"} noticed while locked.` : data.due ? `${data.due} ${data.due === 1 ? "date needs" : "dates need"} you this week.` : undefined;
  return (
    <Frame title={opening ? "Welcome back" : "Locked"} open={opening} typed={password} wrong={Boolean(wrong)} text={opening ? undefined : news}>
      {!opening && (
        <form className="stack" onSubmit={submit(async () => (stopAsking(), engine.unlock(password)))}>
          {navigator.webdriver && <p className="error">A program controls this browser. It can read what you type here and everything in the vault once it is open.</p>}
          <SecretField label="Master password" autoFocus value={password} onChange={(e) => { setPassword(e.target.value); setError(""); hello.setError(""); }} />
          {problem}
          <button className="btn main" disabled={busy || !password}>{busy ? "Opening" : "Unlock"}</button>
          {data.device && <button type="button" className={waits ? "btn asks" : "btn"} disabled={busy || waits || hello.busy} onClick={() => void device()}><Fingerprint size={19} /> {waits ? `Waiting for ${deviceName(extension)}` : hello.busy ? "Opening" : `Use ${deviceName(extension)}`}</button>}
          <button type="button" className="link" onClick={() => (compact ? void chrome.tabs.create({ url: chrome.runtime.getURL("app.html") }) : go("recover"))}>Forgot the master password</button>
        </form>
      )}
    </Frame>
  );
}

// The second step of a new vault, and what follows a new key for the whole one. The code proves
// that it is the person who made it.
export function KeysScreen({ kit, onKept, onDone }: { kit: Shown; onKept: (kept: boolean) => void; onDone: () => void }) {
  const { engine, extension } = useClient();
  const { data } = useSnapshot();
  const { busy, error, run } = useAction();
  useEffect(() => stopAsking, []); // whoever goes on has changed their mind
  const [paper, proof] = [Boolean(kit.kept), { code: kit.recoveryCode }];
  const phone = data.spares?.keys.at(-1)?.name;
  const next =
    !extension ? !paper && "Go on when the paper is ready."
    : phone && paper ? "You can go on. Each one opens the vault by itself, so losing one is no problem."
    : phone || paper ? `You can go on, and ${paper ? "add the phone" : "make the paper"} later in Settings, Security. With both, losing one is no problem.`
    : data.device ? `${deviceName(true)} is gone on the day this computer is. Keep the phone or the paper too.`
    : "Go on when the phone or the paper is ready. One of them is enough.";
  const go = () => run(async () => {
    if (paper) await engine.keptCode(kit.mark);
    onDone();
  });
  return (
    <Frame step={kit.renewed ? undefined : 2} open title={kit.renewed ? "Your vault has a new key" : "Keep a second key"} text={kit.renewed
      ? `Everything in it is still there. The old recovery code${extension ? `, the key on your phone and ${deviceName(true)}` : ` and ${deviceName(false)}`} do not open it any more, so set up again what you want to keep.${data.sync.repo ? " Your other devices stop syncing now. On each of them open Settings, Sync and press Connect this device again." : ""}`
      : `On the day you forget the master password, any one of these opens the vault. You can keep ${extension ? "all three" : "both"}.`}>
      <div className="keys">
        {extension && <PhoneKey proof={proof} kept={phone} />}
        <PaperKey kit={kit} kept={paper} onKept={onKept} />
        <DeviceKey proof={proof} />
        {kit.renewed && <BackupKey />}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="btn main" disabled={busy || (!phone && !paper)} onClick={() => void go()}>Continue</button>
      {next && <p className="meta">{next}</p>}
    </Frame>
  );
}

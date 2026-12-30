import { Archive, ArrowRight, Bell, Bot, Globe, Info, RefreshCw, ShieldCheck, SunMoon, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { renderSVG } from "uqr";
import { toCalendar } from "../core/dates";
import type { Proof, Settings as Values, Spares } from "../core/engine";
import { NEW_TOKEN } from "../core/github";
import { backupName } from "../core/importers";
import { cleanUrl, fullName } from "../core/sites";
import { AiSettings } from "./agents";
import { Beside, Go, inEdge } from "./beside";
import { useClient, useSnapshot } from "./client";
import { askPhone, canUseDevice, deviceName, setUpDevice, stopAsking } from "./device";
import { madeOn, PhoneKey, type Shown } from "./keys";
import { Logo } from "./logo";
import { Confirm, CopyButton, Dialog, Field, handOver, Mark, say, SecretField, useAction } from "./parts";
import { Again, NewKey } from "./vaultkey";

declare const __VERSION__: string;

const NEW_REPO = "https://github.com/new?name=ctrl-vault&visibility=private&description=Encrypted%20CTRL%20vault";

export function Row({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="setting">
      <div><b>{title}</b>{text && <span>{text}</span>}</div>
      {children && <div className="setting-control">{children}</div>}
    </div>
  );
}

// A double click is one press.
export function Switch({ on, label, set, disabled }: { on: boolean; label: string; set: (on: boolean) => void; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" disabled={disabled} onClick={({ detail }) => detail < 2 && set(!on)}><i /></button>;
}

const ago = (at: number | undefined) => {
  if (!at) return "never";
  const minutes = Math.round((Date.now() - at) / 60_000);
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : new Date(at).toLocaleDateString();
};

// Where the phone version can be. Without https, others could change it on its way to the phone.
const hosted = (typed: string) => {
  const url = cleanUrl(typed) ?? "";
  return /^https:|^http:\/\/localhost[:/]/.test(url) ? url : "";
};

function Sync({ onGo }: { onGo: (view: string) => void }) {
  const { engine, extension } = useClient();
  const { data } = useSnapshot();
  const { sync, settings } = data;
  const [repo, setRepo] = useState("");
  const [token, setToken] = useState("");
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState("");
  const web = hosted(settings.phoneUrl);
  const [phone, setPhone] = useState(web);
  const [moving, setMoving] = useState(false);
  const [again, setAgain] = useState(false);
  const next = hosted(phone);
  const { busy, error, run } = useAction();
  const connect = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await engine.connectSync(repo, token);
      setToken("");
    });
  };
  // `way`: this device cannot go on by itself, and this may be how it does.
  const back = (
    <Row title={sync.way ? "Did another device get a new key or a new token?" : "After a new key on another device"} text="A setup code from there brings this device back. What only this one has saved stays.">
      <button type="button" className={sync.way ? "btn main" : "btn"} onClick={() => setAgain(true)}>Connect this device again</button>
      {again && <Again onClose={() => setAgain(false)} />}
    </Row>
  );
  if (!sync.repo)
    return (
      <section className="card" id="sync">
        <h2>Sync</h2>
        <p className="lead">CTRL keeps one encrypted file in a private GitHub repository that belongs to you. No other server, no subscription. GitHub sees only unreadable data.</p>
        <ol className="how">
          <li>Create an empty private repository. <a className="link" href={NEW_REPO} target="_blank" rel="noreferrer">Open GitHub, already filled in</a></li>
          <li>Create a token. <a className="link" href={NEW_TOKEN} target="_blank" rel="noreferrer">Open the token page</a>. Under Repository access choose Only select repositories, then ctrl-vault.</li>
          <li>Paste both here. CTRL also reminds you before the token expires.</li>
        </ol>
        <form onSubmit={connect}>
          <Field label="Repository" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="your-name/ctrl-vault" />
          <SecretField label="Token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_" />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn main" disabled={busy || !repo || !token}>{busy ? "Connecting" : "Turn on sync"}</button>
        </form>
        {back}
      </section>
    );
  const link = web ? `${web.replace(/#.*$/, "")}#join=${code}` : code;
  return (
    <section className="card" id="sync">
      <h2>Sync</h2>
      <Row title={sync.repo} text={sync.error ? <span className="error">{sync.error}</span> : sync.busy ? "Syncing" : `${sync.pending ? "Changes waiting, last" : "Up to date, last"} sync ${ago(sync.at)}`}>
        <button type="button" className="btn" disabled={busy} onClick={() => void run(() => engine.syncNow(true))}><RefreshCw size={15} className={busy || sync.busy ? "spin" : ""} /> Sync now</button>
      </Row>
      {sync.way && back}
      {sync.way === "again" && (
        <Row title="If that was not you" text="Somebody has an old copy of your vault and a token. Delete the token on GitHub, and make a new key here.">
          <button type="button" className="btn" onClick={() => onGo("settings/security")}>Go there</button>
        </Row>
      )}
      {sync.way !== "again" && sync.error?.includes("token") && (
        <form onSubmit={connect}>
          <p>{sync.way ? "If not, make a new token." : "Make a new one."} <a className="link" href={NEW_TOKEN} target="_blank" rel="noreferrer">Open the token page</a>. Under Repository access choose Only select repositories, then {sync.repo.split("/")[1]}. Your other devices then ask for it too.</p>
          <SecretField label="New token" value={token} onChange={(e) => { setToken(e.target.value); setRepo(sync.repo!); }} />
          {error && error !== sync.error && <p className="error" role="alert">{error}</p>}
          <button className="btn main" disabled={busy || !token}>Replace token</button>
        </form>
      )}
      <Row title="Add a device" text="Shows a setup code for another browser or your phone. Only your master password opens it.">
        <button type="button" className="btn main" onClick={() => setAsking(true)}>Show setup code</button>
      </Row>
      {!sync.way && back}
      <Row title="Phone app address" text="Where you host the web version. The QR code then opens it directly.">
        <input value={phone} aria-label="Phone app address" placeholder="https://" onChange={(e) => setPhone(e.target.value)} />
        {next !== web && <button type="button" className="btn" onClick={() => setMoving(true)}>Save</button>}
      </Row>
      <Row title="Turn off sync here" text="This device keeps its vault. The file and the token stay at GitHub until you delete them there.">
        <button type="button" className="btn" onClick={() => void run(() => engine.disconnectSync())}>Turn off</button>
      </Row>
      {moving && <Confirm title="Phone app address" text={next ? `The picture with the setup code then leads to ${fullName(next)}, and you type your master password there. So show first that it is you.` : "The picture then holds only the setup code, and no address. Show first that it is you."} action="Save" onClose={() => setMoving(false)} prove={async (proof) => { await engine.movePhone(next, proof); setPhone(next); setMoving(false); }} />}
      {asking && !code && <Confirm title="Add a device" text="The setup code brings your vault to another device. It is encrypted with your master password." action="Show it" onClose={() => setAsking(false)} run={async (p) => setCode(await engine.setupCode(p))} />}
      {code && (
        <Dialog title="Add a device" onClose={() => { setCode(""); setAsking(false); }}>
          <ol className="how">
            <li>{extension ? "Install CTRL on the other computer, or open the web version on your phone. On an iPhone, add it to the Home Screen first." : "Open CTRL on the other device."}</li>
            <li>Choose I already use CTRL on another device.</li>
            <li>Paste this code, or scan it, and type the same master password.</li>
          </ol>
          <div className="qr" dangerouslySetInnerHTML={{ __html: renderSVG(link, { ecc: "L", border: 2 }) }} />
          {web && <p>The picture opens <b>{fullName(web)}</b>. If you do not know that address, do not scan it.</p>}
          <div className="code-block"><code className="long">{code}</code><CopyButton label="setup code" get={() => code} /></div>
        </Dialog>
      )}
    </section>
  );
}

function Security({ onKit }: { onKit: (kit: Shown) => void }) {
  const { engine, extension } = useClient();
  const { data } = useSnapshot();
  const [device, setDevice] = useState<boolean | null>(null);
  const [open, setOpen] = useState<"" | "password" | "code" | "device" | "no device" | "key" | "again">("");
  const [next, setNext] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => void canUseDevice().then(setDevice), []);
  const set = (change: Partial<Values>) => void engine.setSettings(change);
  const { spares } = data;
  const close = () => {
    setOpen("");
    setNext("");
  };
  return (
    <>
      <section className="card" id="security">
        <h2>What opens your vault</h2>
        {spares && !hasSpare(spares) && <p className="banner"><span>You have no second key yet. If you forget the master password, nobody can open this vault again.</span></p>}
        <Row title="Master password" text="It opens everything, on every device."><button type="button" className="btn" onClick={() => setOpen("password")}>Change</button></Row>
        <Row title="Windows Hello, Touch ID or Face ID" text={device === false ? "This device has none set up." : "Opens the vault on this device without typing the master password."}>
          <button type="button" className="btn" disabled={!device && !data.device} onClick={() => setOpen(data.device ? "no device" : "device")}>{data.device ? "Turn off" : "Set up"}</button>
        </Row>
        <Phones />
        <Row title="Recovery code" text={<>{spares && `${madeOn(spares.made)}. `}{error ? <span className="error" role="alert">{error}</span> : spares?.paper === false ? "Do you have that one on paper, or somewhere else outside this device? If not, make a new one." : "You have it on paper, for the day you forget the master password. A new one replaces it."}</>}>
          <div className="actions">
            {spares?.paper === false && <button type="button" className="btn" disabled={busy} onClick={() => void run(() => engine.keptCode(spares.mark))}>I have it</button>}
            <button type="button" className="btn" onClick={() => setOpen("code")}>Make a new one</button>
          </div>
        </Row>
        <Row title="New key for the vault" text="For the day somebody may have an old copy of it and what opened that. Everything in the vault stays."><button type="button" className="btn" onClick={() => setOpen("key")}>Make a new key</button></Row>
      </section>
      <section className="card">
        <h2>What closes by itself</h2>
        <Row title="Lock after" text={extension ? `${data.settings.lockAfter ? "Counts only while nobody uses the computer. " : ""}Locking the computer or closing the browser locks CTRL too.` : data.settings.lockAfter ? "Counts only while nobody touches CTRL. Once you have left it, five minutes are enough." : "CTRL then stays open until you lock it or close it."}>
          <select value={data.settings.lockAfter} aria-label="Lock after" onChange={(e) => set({ lockAfter: Number(e.target.value) })}>
            {[[5, "5 minutes"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"], [240, "4 hours"], [0, "No time limit"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </Row>
        <Row title="Clear the clipboard" text={extension ? "After copying a password." : "After copying a password, at your next tap in CTRL. A phone lets no web app do it sooner."}>
          <select value={data.settings.clearClipboard} aria-label="Clear the clipboard after" onChange={(e) => set({ clearClipboard: Number(e.target.value) })}>
            {[[30, "30 seconds"], [45, "45 seconds"], [120, "2 minutes"], [0, "Never"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </Row>
      </section>
      {open === "password" && (
        <Confirm title="Change the master password" text="Other devices take over the new one at their next sync. Old backups and old setup codes still open with the old one. If somebody else knows it, change it here and then make a new key for the vault too." action="Change" onClose={close} prove={async (proof) => { await engine.changePassword(proof, next); close(); say("The new master password counts from now on"); }}>
          <SecretField label="New master password" meter value={next} onChange={(e) => setNext(e.target.value)} />
        </Confirm>
      )}
      {open === "no device" && (
        <Confirm title={`Turn off ${deviceName(extension)}?`} action="Turn it off" onClose={close} run={async (password) => { await engine.disableDevice(password); close(); }}
          text={`This vault then opens here with your master password, so show that you still know it. If you do not, choose a new one first: ${deviceName(extension)} is enough for that, under Master password.`} />
      )}
      {open === "device" && (
        <Confirm title={`Open with ${deviceName(extension)}`} action="Turn it on" onClose={close} prove={async (proof) => { await setUpDevice(engine, extension, proof); close(); }}
          text={extension ? "Your face, your finger or the PIN of this computer then opens the vault, and also lets you choose a new master password. So whoever knows that PIN can do both. Show first that it is you." : "It then opens the vault on this device, and also lets you choose a new master password. Show first that it is you."} />
      )}
      {open === "code" && <Confirm title="New recovery code" text={`The old code stops working here. ${OLD_COPIES}`} action="Make it" onClose={close} prove={async (proof) => { onKit(await engine.newRecoveryCode(proof)); close(); }} />}
      {open === "key" && <NewKey onKit={(kit) => onKit({ ...kit, renewed: true })} onAgain={() => setOpen("again")} onClose={close} />}
      {open === "again" && <Again onClose={close} />}
    </>
  );
}

const hasSpare = (spares: Spares | undefined) => Boolean(spares?.paper || spares?.keys.length);

const OLD_COPIES = "Together with an old backup or an old version of the synced file it still opens everything, new entries too. If someone may have both, make a new key for the vault.";

// The keys that phones keep for the day the master password is forgotten.
function Phones() {
  const { engine, extension } = useClient();
  const { data: { spares } } = useSnapshot();
  const [adding, setAdding] = useState<"asked" | Proof>();
  const [gone, setGone] = useState<Spares["keys"][number]>();
  const { busy, error, run } = useAction();
  const done = () => setAdding(undefined);
  useEffect(() => stopAsking, []); // whoever left the page does not want to try the phone any more
  return (
    <>
      <Row title="Second key on your phone" text={error ? <span className="error">{error}</span> : extension ? "Opens the vault when you forget the master password, here and on a new computer. A security key can hold one too." : "Opens the vault when you forget the master password, in the CTRL extension on a computer. It is made there too."}>
        {extension && <button type="button" className="btn" disabled={!spares} onClick={() => setAdding("asked")}>Add a phone</button>}
      </Row>
      {spares?.keys.map((key) => (
        <Row key={key.id} title={key.name.charAt(0).toUpperCase() + key.name.slice(1)} text={`Added on ${new Date(key.at).toLocaleDateString("en-GB", { dateStyle: "long" })}`}>
          <div className="actions">
            {extension && <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => { await engine.trySpare(await askPhone({ salt: spares.salt, keys: [key] })); say("It works. This key opens your vault"); })}>Try</button>}
            <button type="button" className="btn" onClick={() => setGone(key)}>Remove</button>
          </div>
        </Row>
      ))}
      {adding === "asked" && <Confirm title="Add a key on your phone" text="Whoever holds that phone and can unlock it will be able to open this vault, so show first that it is you." action="Go on" onClose={done} prove={async (given) => { await engine.prove(given); setAdding((now) => now && given); }} />}
      {adding && adding !== "asked" && <Dialog title="Add a key on your phone" onClose={done}><PhoneKey plain proof={adding} onDone={() => { done(); say("Your phone keeps a second key now"); }} /></Dialog>}
      {gone && <Confirm danger title="Remove this key?" text={`It stops working here. ${OLD_COPIES} Afterwards delete ctrl.alt on the phone too.`} action="Remove" onClose={() => setGone(undefined)} prove={async (given) => { await engine.removeSpare(gone.id, given); setGone(undefined); }} />}
    </>
  );
}

export function WatchLeaks() {
  const { engine } = useClient();
  const { data: { settings } } = useSnapshot();
  return (
    <Row title="Watch for leaks" text="Checks new passwords at once and all of them every month, by five characters of a scrambled password. Every day it also compares your sites with the list of hacked ones, here on this device.">
      <Switch on={settings.watchLeaks === true} label="Watch for leaks" set={(watchLeaks) => void engine.setSettings({ watchLeaks })} />
    </Row>
  );
}

function Detection() {
  const { engine } = useClient();
  const { data: { settings } } = useSnapshot();
  const set = (change: Partial<Values>) => void engine.setSettings(change);
  return (
    <section className="card" id="detection">
      <h2>On every page</h2>
      <Row title="New logins and keys" text="Automatic saves after a login really worked, and every notice has Undo. Old passwords stay in history.">
        <select value={settings.capture} aria-label="New logins and keys" onChange={(e) => set({ capture: e.target.value as Values["capture"] })}>
          <option value="auto">Save automatically</option>
          <option value="ask">Ask me first</option>
          <option value="off">Do nothing</option>
        </select>
      </Row>
      <Never />
      <Row title="Fill when the page opens" text="Only over HTTPS, and for one matching account on the exact same site. Off is safer: a page then gets a password only when you choose it.">
        <Switch on={settings.fillOnLoad} label="Fill when the page opens" set={(fillOnLoad) => set({ fillOnLoad })} />
      </Row>
      <Shortcuts />
    </section>
  );
}

// Where somebody chose "Never for this site" in a notice.
const FIRST = 12;
function Never() {
  const { engine } = useClient();
  const { data: { never = [] } } = useSnapshot();
  const { busy, error, run } = useAction();
  const [all, setAll] = useState(false);
  if (!never.length) return null;
  const more = all ? 0 : never.length - FIRST;
  const back = (site: string) => void run(async () => { await engine.askAgain(site); say(`CTRL looks at ${site} again`); });
  return (
    <div className="setting">
      <div><b>Never for these sites</b><span>You chose that in a notice, so CTRL saves nothing there and asks nothing. Press a site to take it back.</span></div>
      <div className="chips">
        {never.slice(0, more > 1 ? FIRST : undefined).map((site) => (
          <button key={site} type="button" className="chip" disabled={busy} aria-label={`Take back never for ${site}`} onClick={() => back(site)}>
            <Logo item={{ title: site, url: `https://${site}` }} size={20} /> <span>{site}</span> <X size={15} />
          </button>
        ))}
        {more > 1 && <button type="button" className="chip" onClick={() => setAll(true)}>{more} more</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

const DOES: Record<string, string> = { _execute_action: "opens CTRL", fill: "fills in the login on the page", lock: "locks CTRL" };
// The browser keeps some shortcuts for itself and gives the others to whoever asks first, so CTRL may have none.
function Shortcuts() {
  const [all, setAll] = useState<chrome.commands.Command[]>([]);
  useEffect(() => {
    const look = () => void chrome.commands.getAll().then(setAll);
    look();
    addEventListener("focus", look); // back from where they are chosen
    return () => removeEventListener("focus", look);
  }, []);
  if (!all.length) return null;
  const have = all.filter(({ shortcut }) => shortcut).map(({ name, shortcut }) => `${shortcut} ${DOES[name!]}`).join(", ");
  const none = all.filter(({ name, shortcut }) => !shortcut && name !== "lock").map(({ name }) => DOES[name!]).join(" or ");
  return (
    <Row title="Shortcuts" text={[have && `${have}.`, none && `No shortcut ${none} yet. Another extension may have taken it.`].filter(Boolean).join(" ")}>
      <Go to={`${inEdge() ? "edge" : "chrome"}://extensions/shortcuts`} cls="btn">{none ? "Choose" : "Change"}</Go>
    </Row>
  );
}

function Alerts() {
  const { engine, extension } = useClient();
  const { data: { settings } } = useSnapshot();
  const set = (change: Partial<Values>) => void engine.setSettings(change);
  return (
    <section className="card" id="alerts">
      <h2>What CTRL watches for you</h2>
      {extension && (
        <Row title="Notices on the desktop" text="Before something expires, at 30, 14, 7, 3 and 1 days and on the day. When a password has to change, and when an AI comes to one of your accounts for the first time.">
          <Switch on={settings.notify} label="Notices on the desktop" set={(notify) => set({ notify })} />
        </Row>
      )}
      <WatchLeaks />
      {extension && (
        <Row title="Ask issuers when keys expire" text="When you save a key and then once a week, sends it only to the company that made it: GitHub, GitLab, Cloudflare, OpenAI, Anthropic or Hugging Face. Keys from your company's own servers are never sent.">
          <Switch on={settings.askIssuers} label="Ask issuers when keys expire" set={(askIssuers) => set({ askIssuers })} />
        </Row>
      )}
    </section>
  );
}

function Data() {
  const { engine } = useClient();
  const { data } = useSnapshot();
  const [asking, setAsking] = useState<"" | "csv" | "erase">("");
  const dated = data.items.filter((i) => i.expires && !i.deletedAt);
  return (
    <>
      <section className="card" id="data">
        <h2>Take a copy</h2>
        <Row title="Encrypted backup" text="Opens with your recovery code or your phone, on any device."><button type="button" className="btn" onClick={() => void engine.backup().then((b) => void handOver(backupName("ctrl"), b, "application/json"))}>Download</button></Row>
        <Row title="Expiry dates for your calendar" text="A file for Outlook, Google or Apple Calendar, with reminders. It holds names and dates, no secrets.">
          <button type="button" className="btn" disabled={!dated.length} onClick={() => void handOver(backupName("ics"), toCalendar(dated.map((i) => ({ id: i.id, title: i.title, date: i.expires! }))), "text/calendar")}>Download {dated.length || ""}</button>
        </Row>
        <Row title="For another password manager" text={`A plain CSV of your logins, keys and notes. Earlier passwords, projects, favourites and the trash are not in it.${data.items.some((i) => i.pool && !i.deletedAt) ? " Codes to give away are saved on their own page." : ""}`}><button type="button" className="btn" onClick={() => setAsking("csv")}>Export</button></Row>
      </section>
      <section className="card">
        <h2>Start over</h2>
        <Row title="Erase this device" text="Removes the vault from this browser. Synced copies stay."><button type="button" className="btn danger" onClick={() => setAsking("erase")}>Erase</button></Row>
      </section>
      {asking === "csv" && <Confirm title="Export without encryption" text="The file will contain every password, API key, two-factor secret and note as plain text. Delete it as soon as you are done." action="Export" danger onClose={() => setAsking("")} run={async (p) => { void handOver(backupName("csv"), await engine.exportCsv(p), "text/csv"); setAsking(""); }} />}
      {asking === "erase" && <Confirm title="Erase the vault here" text={data.sync.repo ? "You can bring it back with a setup code from another device." : "Sync is off, so this is the only copy unless you have a backup file. This cannot be undone."} action="Erase" danger onClose={() => setAsking("")} run={(p) => engine.erase(p)} />}
    </>
  );
}

const THEMES: Record<Values["theme"], string> = { dark: "Black", light: "Silver", system: "System" };
const LIGHTS: Record<Values["light"], string> = { ice: "Ice", white: "White", lime: "Lime" };
function Look() {
  const { engine } = useClient();
  const { data: { settings } } = useSnapshot();
  return (
    <section className="card" id="look">
      <h2>Appearance</h2>
      <Row title="Theme" text="System is black or silver, as your device is dark or light.">
        <div className="segments" role="radiogroup" aria-label="Theme">
          {Object.entries(THEMES).map(([theme, name]) => <button key={theme} type="button" role="radio" aria-checked={settings.theme === theme} onClick={() => void engine.setSettings({ theme: theme as Values["theme"] })}>{name}</button>)}
        </div>
      </Row>
      <Row title="Light" text="The colour of what is on.">
        <div className="segments lights" role="radiogroup" aria-label="Light">
          {Object.entries(LIGHTS).map(([light, name]) => <button key={light} type="button" role="radio" aria-checked={settings.light === light} data-light={light} onClick={() => void engine.setSettings({ light: light as Values["light"] })}><i />{name}</button>)}
        </div>
      </Row>
    </section>
  );
}

const CAME: Record<string, string> = {
  normal: "From the store of the browser. New versions come by themselves.",
  development: "From a folder on this computer. A new version starts once its files are there.",
};
// Everything that can leave the device, with what is on now, and which CTRL this is.
function About({ onGo }: { onGo: (view: string) => void }) {
  const { extension } = useClient();
  const { data: { settings, sync } } = useSnapshot();
  const [came, setCame] = useState("");
  useEffect(() => { if (extension) void chrome.management.getSelf().then(({ installType }) => setCame(CAME[installType] ?? "")); }, [extension]);
  const here = extension ? "computer" : "device";
  const out: [part: string, what: string, to: string, on: boolean][] = [
    ["sync", "Your vault, as one encrypted file", "To your own private repository on GitHub, for your other devices.", Boolean(sync.repo)],
    ["alerts", "Five characters of a scrambled password", "To Have I Been Pwned, to find out whether that password has leaked.", settings.watchLeaks === true],
    ...(extension ? [
      ["alerts", "A key", "To the company that made it, and to no other, to ask when it expires.", settings.askIssuers],
      ["agents", "What you allow an AI", "To the program that asked, and so to the company behind it.", settings.bridge > 0],
    ] as [string, string, string, boolean][] : []),
  ];
  return (
    <>
      <section className="card" id="about">
        <h2>What leaves this {here}</h2>
        {out.map(([part, what, to, on]) => <Row key={what} title={what} text={to}><button type="button" className="link" aria-label={`${what}: ${on ? "on" : "off"}`} onClick={() => onGo(`settings/${part}`)}>{on ? "On" : "Off"} <ArrowRight size={16} /></button></Row>)}
        <p className="quiet">And a login goes to its own site when you fill it in. That is all: no statistics, no error reports, no list of the pages that you visit. Nothing of it goes to whoever makes CTRL.</p>
      </section>
      <section className="card this">
        <Mark word size={34} />
        <Row title={`Version ${__VERSION__}`} text={extension ? came : "The web app. A new version comes when you open it again."} />
        <Row title="Licenses" text="Whose work is in CTRL, and on which terms."><a className="btn" href="licenses.txt" target="_blank" rel="noreferrer">Read them</a></Row>
      </section>
    </>
  );
}

// Every part has a page of its own. Above it are all of them, each with what it is set to now.
const PARTS: [id: string, name: string, icon: LucideIcon, inBrowser?: true][] = [
  ["security", "Security", ShieldCheck], ["browser", "Browser", Globe, true], ["alerts", "Alerts", Bell], ["agents", "AIs", Bot, true],
  ["sync", "Sync", RefreshCw], ["data", "Data", Archive], ["look", "Look", SunMoon], ["about", "About", Info],
];
const WITHIN: Record<string, string> = { others: "browser" }; // a link can lead to a card in one of them
const TO_DO = "1 to do";
const PROBLEM = "Problem";

function useStates(): Record<string, string> {
  const { extension } = useClient();
  const { settings, spares, sync, bridge, items } = useSnapshot().data;
  const watched = [settings.watchLeaks === true, ...(extension ? [settings.notify, settings.askIssuers] : [])];
  const on = watched.filter(Boolean).length;
  const count = items.filter((i) => !i.deletedAt).length;
  return {
    security: hasSpare(spares) ? "All set" : TO_DO,
    browser: { auto: "Automatic", ask: "Asks first", off: "Off" }[settings.capture],
    alerts: on === watched.length ? "On" : on ? `${on} of ${watched.length} on` : "Off",
    agents: !settings.bridge ? "Off" : ["missing", "broken", "old"].includes(bridge.state) ? TO_DO : "On",
    sync: !sync.repo ? "Off" : sync.error ? PROBLEM : sync.pending ? "Waiting" : "Up to date",
    data: count === 1 ? "1 entry" : `${count} entries`,
    look: THEMES[settings.theme],
    about: __VERSION__,
  };
}

export function Settings({ part = "", onKit, onGo }: { part?: string; onKit: (kit: Shown) => void; onGo: (view: string) => void }) {
  const { extension } = useClient();
  const states = useStates();
  const row = useRef<HTMLDivElement>(null);
  const parts = PARTS.filter(([, , , inBrowser]) => extension || !inBrowser);
  const [open] = parts.find(([id]) => id === (WITHIN[part] ?? part)) ?? parts[0]!;
  useEffect(() => {
    if (part in WITHIN) document.getElementById(part)?.scrollIntoView();
  }, [part]);
  const onKey = (event: KeyboardEvent) => {
    const at = parts.findIndex(([id]) => id === open);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: parts.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = (to + parts.length) % parts.length;
    onGo(`settings/${parts[next]![0]}`);
    row.current?.querySelectorAll<HTMLElement>("button")[next]?.focus();
  };
  return (
    <div className="view narrow settings">
      <h1>Settings</h1>
      <div ref={row} className="parts" role="tablist" aria-label="Settings" onKeyDown={onKey}>
        {parts.map(([id, name, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={id === open} aria-controls="part" tabIndex={id === open ? 0 : -1} onClick={() => onGo(`settings/${id}`)}>
            <Icon size={20} /><b>{name}</b><span className={[TO_DO, PROBLEM].includes(states[id]!) ? "needs" : undefined}>{states[id]}</span>
          </button>
        ))}
      </div>
      <div key={open} id="part" className="part" role="tabpanel" aria-label={parts.find(([id]) => id === open)![1]}>
        {open === "security" ? <Security onKit={onKit} />
          : open === "browser" ? <><Detection /><Beside onImport={() => onGo("import")} /></>
          : open === "alerts" ? <Alerts />
          : open === "agents" ? <AiSettings />
          : open === "sync" ? <Sync onGo={onGo} />
          : open === "data" ? <Data />
          : open === "look" ? <Look />
          : <About onGo={onGo} />}
      </div>
    </div>
  );
}

// CTRL beside others that keep passwords: the browser itself, and other extensions. Each has a list for the same fields.
// The one of CTRL comes first there, and here somebody can turn off the others for good.
import { ArrowUpRight, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isFrom, MANAGE, othersAmong, type Other } from "../core/managers";
import { useClient, useSnapshot } from "./client";
import { Logo } from "./logo";
import { Dialog, useAction } from "./parts";
import { Row, Switch } from "./settings";

// The browser gives this only after a click, and the first time after a question of its own. CTRL has it for as long as
// the list is there and not longer, because a vault should not be able to do more than it has to. See also the worker.
const RIGHT: chrome.permissions.Permissions = { permissions: [MANAGE] };
const giveBack = () => void chrome.permissions.remove(RIGHT).catch(() => undefined); // the test build always has it

const EDGE = "edge://settings/autofill/passwords/settings";
export const inEdge = () => /\bEdg\//.test(navigator.userAgent);
export const Go = ({ to, cls = "link", children }: { to: string; cls?: string; children: string }) => (
  <button type="button" className={cls} onClick={() => void chrome.tabs.create({ url: to })}>{children} <ArrowUpRight size={16} /></button>
);

const about = ({ on, fixed, known }: Other) => {
  if (fixed) return "Whoever manages this browser decides about it.";
  if (!on) return "Off. What you saved in it stays there. Reload pages that are open.";
  return known?.alone ? `To end only its list, ${known.alone}.` : "Its own settings may let you end only its list.";
};

function TurnOff({ one, onClose, onImport, run }: { one: Other; onClose: () => void; onImport: () => void; run: () => Promise<unknown> }) {
  const { data } = useSnapshot();
  const { busy, error, run: go } = useAction();
  const brought = data.items.some(({ source, deletedAt }) => !deletedAt && one.known && isFrom(one.known, source));
  return (
    <Dialog title={`Turn off ${one.name}?`} onClose={onClose}>
      <div className="stack">
        <p>It then fills in and saves nothing in this browser. It keeps what you saved in it, and you can turn it on again here.</p>
        {!brought && <p className="banner"><span>What is only in there, CTRL cannot fill in. <button type="button" className="link" onClick={onImport}>Import it first</button></span></p>}
        {one.known?.alone && <p className="quiet">It can also stay without its list: {one.known.alone}.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn main" disabled={busy} onClick={() => void go(async () => (await run(), onClose()))}>Turn it off</button>
        </footer>
      </div>
    </Dialog>
  );
}

function Extensions({ onImport }: { onImport: () => void }) {
  const { busy, error, run } = useAction();
  const [found, setFound] = useState<Other[]>();
  const [asking, setAsking] = useState<Other>();
  const open = Boolean(found);
  // From the press until the list is gone this page holds a lock. The worker looks for it when the yes comes, because the
  // question of the browser stays when CTRL locks, and even without its page.
  const drop = useRef(() => {});
  const close = useCallback(() => {
    drop.current();
    giveBack();
    setFound(undefined);
  }, []);
  // After every yes there is a list, or CTRL keeps nothing.
  const look = useCallback(async () => {
    try {
      setFound(othersAmong(await chrome.management.getAll(), chrome.runtime.id));
    } catch (error) {
      close();
      throw error;
    }
  }, [close]);
  const may = async () => {
    drop.current();
    const dropped = new Promise<void>((done) => (drop.current = done));
    await new Promise<void>((held) => void navigator.locks.request(MANAGE, { mode: "shared" }, () => (held(), dropped)));
    if (await chrome.permissions.request(RIGHT)) return;
    close(); // also what a yes to an older question gave meanwhile
    throw new Error("Without that permission of the browser CTRL cannot see your other extensions.");
  };
  const turn = async ({ id }: Other, on: boolean) => {
    await may();
    try {
      await chrome.management.setEnabled(id, on);
    } finally {
      await look(); // somebody may have removed that one meanwhile
    }
  };
  useEffect(() => close, [close]); // CTRL locks, or somebody goes to another part of it
  useEffect(() => {
    if (!open) return;
    // Somebody comes back from the settings of another one, or from the page of the browser.
    const back = () => void (document.visibilityState === "visible" && look().catch(() => undefined));
    document.addEventListener("visibilitychange", back);
    addEventListener("pagehide", giveBack);
    chrome.permissions.onRemoved.addListener(close); // the browser took it away, or the worker after ten minutes
    return () => {
      document.removeEventListener("visibilitychange", back);
      removeEventListener("pagehide", giveBack);
      chrome.permissions.onRemoved.removeListener(close);
    };
  }, [open, look, close]);
  return (
    <>
      <Row title="Other extensions" text={error ? <span className="error">{error}</span>
        : open ? "CTRL may manage your extensions until you press Done or leave this page."
        : "CTRL can find other password managers and turn them off or on. The first time, your browser asks whether CTRL may manage your extensions."}>
        {/* Both stand in the same place, and a double click is one press. */}
        {open ? <button type="button" className="btn" onClick={({ detail }) => detail < 2 && close()}>Done</button>
          : <button type="button" className="btn" disabled={busy} onClick={({ detail }) => detail < 2 && void run(async () => (await may(), await look()))}><Search size={16} /> Look for them</button>}
      </Row>
      {found && (
        <div className="ais others">
          {found.map((one) => (
            <div key={one.id}>
              <Logo item={{ title: one.name }} size={36} />
              <div><b>{one.name}</b><span>{about(one)}</span>{one.on && one.settings && <Go to={one.settings}>Its settings</Go>}</div>
              <Switch on={one.on} label={one.name} disabled={busy || one.fixed} set={(on) => (on ? void run(() => turn(one, true)) : setAsking(one))} />
            </div>
          ))}
          <p className="quiet">{found.length ? "Is one missing?" : "CTRL finds no other password manager here."} <Go to={`${inEdge() ? "edge" : "chrome"}://extensions/`}>All extensions</Go></p>
        </div>
      )}
      {asking && <TurnOff one={asking} onClose={() => setAsking(undefined)} onImport={onImport} run={() => turn(asking, false)} />}
    </>
  );
}

// Whether the browser asks to save passwords, and who decides that. It lets an extension decide nothing else here: its
// list is for the person alone.
function useSaving() {
  const [now, setNow] = useState<{ value: boolean; levelOfControl: string }>();
  const setting = typeof chrome !== "undefined" ? chrome.privacy?.services?.passwordSavingEnabled : undefined;
  useEffect(() => {
    if (!setting) return;
    void setting.get({}).then(setNow);
    setting.onChange.addListener(setNow); // also when another extension goes
    return () => setting.onChange.removeListener(setNow);
  }, [setting]);
  const { value = true, levelOfControl = "" } = now ?? {};
  return {
    setting,
    known: Boolean(now),
    on: value,
    // Of all extensions that want to decide this, the browser listens to the one that was installed or updated last.
    other: levelOfControl === "controlled_by_other_extensions",
    fixed: levelOfControl === "not_controllable",
  };
}

function Saving() {
  const { setting, known, on, other, fixed } = useSaving();
  if (!known) return null;
  return (
    <Row title="Browser asks to save passwords too" text={fixed ? "Whoever manages this browser decides about it."
      : other ? "Another extension decides this, such as iCloud Passwords. It can only be changed in the settings of that one, or by turning that off."
      : "While this is off, only CTRL asks. What the browser has saved stays there, but Edge then lets nobody add a password by hand."}>
      <Switch on={on} label="Browser asks to save passwords" disabled={other || fixed} set={(value) => void setting!.set({ value })} />
    </Row>
  );
}

export function Beside({ onImport }: { onImport: () => void }) {
  return (
    <section className="card" id="others">
      <h2>Other password managers</h2>
      <p className="lead">Where CTRL has a login, its list comes first and theirs wait behind its x. To never see theirs again, turn them off here.</p>
      <Extensions onImport={onImport} />
      {inEdge() ? <Row title="The list of Edge itself" text={'Only you can turn it off, no extension can. The switch is called "Autofill passwords and passkeys".'}><Go to={EDGE} cls="btn">Open its settings</Go></Row>
        : <Row title="The list of the browser itself" text="No extension can turn it off, and CTRL knows no switch for it. It waits while the list of CTRL is there." />}
      <Saving />
    </section>
  );
}

// Once the passwords are in CTRL, whoever still has another password manager hears once that it can go. Only such an
// extension has a reason to decide what the browser saves.
export function Another({ onGo }: { onGo: (view: string) => void }) {
  const { engine } = useClient();
  const { data: { items, settings } } = useSnapshot();
  const { other } = useSaving();
  if (!other || settings.toldOthers || !items.some(({ kind, source, deletedAt }) => !deletedAt && kind === "login" && source?.endsWith(" import"))) return null;
  const told = () => void engine.setSettings({ toldOthers: true });
  return (
    <section className="card">
      <h2>CTRL is not alone here</h2>
      <p className="quiet">Another password manager, such as iCloud Passwords, may still bring up its own list. You can turn it off, or only the list.</p>
      <div className="another">
        <button type="button" className="btn small" onClick={() => { told(); onGo("settings/others"); }}>Show me how</button>
        <button type="button" className="icon" title="Leave it" aria-label="Leave the other password manager" onClick={told}><X size={17} /></button>
      </div>
    </section>
  );
}

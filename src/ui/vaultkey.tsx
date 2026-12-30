// Another key for the whole vault, and the way back for a device that still has the old one.
import { useState, type FormEvent } from "react";
import type { Doubt, Kit, Told } from "../core/engine";
import { NEW_TOKEN } from "../core/github";
import { useClient, useSnapshot } from "./client";
import { deviceName } from "./device";
import { Dialog, say, SecretField, useAction } from "./parts";

const TOKENS = "https://github.com/settings/personal-access-tokens";
const count = (n = 0, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

// Where the vault never synced, only the password is needed. Otherwise the old tokens have to be
// gone first: with one of them, whoever has an old copy could go on reading what is synced.
export function NewKey({ onKit, onAgain, onClose }: { onKit: (kit: Kit) => void; onAgain: () => void; onClose: () => void }) {
  const { engine, extension } = useClient();
  const { data: { sync, synced } } = useSnapshot();
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [told, setTold] = useState<Told>({});
  const [doubt, setDoubt] = useState<Doubt>();
  const { busy, error, run } = useAction();
  const known = sync.repo ?? synced;
  const repo = told.notMyRepo ? undefined : known;
  const make = (more: Told = {}) => run(async () => {
    const all = { ...told, ...more };
    setTold(all);
    const got = await engine.renew(password, token, all);
    if ("doubt" in got) return setDoubt(got);
    onKit(got);
    onClose();
  });
  const problem = error && <p className="error" role="alert">{error}</p>;
  if (doubt) {
    const back = () => setDoubt(undefined);
    const wrote = { then: "If it was you, connect this device again with a setup code from there. If it was not, go on: CTRL writes over it, and the vault that is here counts.", go: "It was not me", more: { notMyFile: true }, stop: "It was me", leave: onAgain };
    const ask = {
      key: { title: "Was that you?", what: <>What is in <b>{repo}</b> has a key that this device never had. So somebody made a new key for this vault on another device.</>, ...wrote },
      moved: { title: "Did you move the sync?", what: <>Another device moved the sync of this vault to <b>{doubt.repo}</b>.</>, ...wrote },
      before: { title: "Is that repository yours?", what: <>An old token still works for <b>{doubt.repo}</b>, where this vault was synced before.</>, then: "If it is yours, delete that token on GitHub and try again. If it is not, go on without it.", go: "It is not mine", more: { notMine: [...(told.notMine ?? []), doubt.repo!] }, stop: "It is mine", leave: back },
      many: { title: "Did you delete every old token?", what: <>This vault lists <b>{count(doubt.many?.tokens, "old token")}</b>{Boolean(doubt.many?.repos) && <> and <b>{count(doubt.many?.repos, "repository", "repositories")}</b> where it was synced before</>}. CTRL cannot ask GitHub about so many, and somebody with an old copy may have written them there.</>, then: <>On GitHub, delete every token that you made for CTRL{repo && sync.repo && ", except the new one"}. Then go on.<br /><a className="link" href={TOKENS} target="_blank" rel="noreferrer">Open your tokens</a></>, go: "All are deleted", more: { allGone: true }, stop: "Not yet", leave: back },
    }[doubt.doubt];
    return (
      <Dialog title={ask.title} onClose={onClose}>
        <div className="stack">
          <p>{ask.what} Nothing has changed here yet.</p>
          <p>{ask.then}</p>
          {problem}
          <footer>
            <button type="button" className="btn" disabled={busy} onClick={() => void make(ask.more)}>{busy ? "One moment" : ask.go}</button>
            <button type="button" className="btn main" disabled={busy} onClick={ask.leave}>{ask.stop}</button>
          </footer>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="New key for the vault" onClose={onClose}>
      <form className="stack" onSubmit={(event: FormEvent) => { event.preventDefault(); void make(); }}>
        <p>For the day somebody may have an old copy of your vault and what opened it. Everything in the vault stays. But no old recovery code, backup or setup code opens what is saved from then on.</p>
        {known && (
          <ol className="how">
            <li>On GitHub, delete every token that you made for CTRL. <a className="link" href={TOKENS} target="_blank" rel="noreferrer">Open your tokens</a></li>
            {repo && sync.repo && <li>Make a new one. <a className="link" href={NEW_TOKEN} target="_blank" rel="noreferrer">Open the token page</a>. Under Repository access choose Only select repositories, then {repo.split("/")[1]}. Paste it here.</li>}
          </ol>
        )}
        {repo && !sync.repo && <p>Sync is off here. If another device of yours still syncs, make the new key there.</p>}
        {repo && sync.repo && <SecretField label="New token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_" />}
        <SecretField label="Master password" value={password} onChange={(e) => setPassword(e.target.value)} hint="If somebody may know it, change it first. The vault keeps the one you type here." />
        {known && <label className="check"><input type="checkbox" checked={Boolean(told.notMyRepo)} onChange={(e) => setTold({ ...told, notMyRepo: e.target.checked })} /> {known} is not mine. Forget it</label>}
        <p className="meta">Afterwards set up your second key and {deviceName(extension)} again, and save a new backup.{repo && sync.repo ? " Your other devices stop syncing until you connect each of them again." : ""}</p>
        {problem}
        <footer>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn main" disabled={busy || !password || Boolean(repo && sync.repo && !token)}>{busy ? "One moment" : "Make a new key"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

// A setup code and the master password: for a new device, and for one that has the vault already.
export function JoinForm({ code, setCode, password, setPassword, action, onDone }: { code: string; setCode: (code: string) => void; password: string; setPassword: (password: string) => void; action: string; onDone?: () => void }) {
  const { engine, extension } = useClient();
  const { data: { state } } = useSnapshot();
  const [elsewhere, setElsewhere] = useState("");
  const { busy, error, run } = useAction();
  const join = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const got = await engine.join(code, password, elsewhere);
      if ("elsewhere" in got) return setElsewhere(got.elsewhere);
      if (state !== "new")
        say(["This device is connected again.", got.came && `${got.came} ${got.came === 1 ? "entry" : "entries"} that you changed only here came along.`, got.hello && `Turn on ${deviceName(extension)} again in Settings, Security.`].filter(Boolean).join(" "));
      onDone?.();
    });
  };
  return (
    <form className="stack" onSubmit={join}>
      <div className="field">
        <label htmlFor="setup">Setup code</label>
        <textarea id="setup" className="mono" rows={3} value={code} onChange={(e) => { setCode(e.target.value); setElsewhere(""); }} placeholder="CTRL2." autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </div>
      <SecretField label="Master password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {elsewhere && <p className="banner"><span>This code leads to <b>{elsewhere}</b>, and this device did not sync there. Go on only if that repository is yours: everything in this vault goes there.</span></p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn main" disabled={busy || !code || !password}>{busy ? "Opening" : elsewhere ? "It is mine, go on" : action}</button>
    </form>
  );
}

export function Again({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  return (
    <Dialog title="Connect this device again" onClose={onClose}>
      <div className="stack">
        <p>On the device where you made the new key, open Settings, Sync, Add a device. Type the master password that counts there. What only this device has saved stays.</p>
        <JoinForm {...{ code, setCode, password, setPassword }} action="Connect" onDone={onClose} />
      </div>
    </Dialog>
  );
}

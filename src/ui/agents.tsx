// AIs on this computer: letting them in, what they may do now, and the end of it.
import { Bot, OctagonX, Plus, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { nameProgram, type Permission } from "../core/agents";
import { APPS, type AppId, type AppState, type AppsView } from "../core/wire";
import { useClient, useSnapshot } from "./client";
import { Logo } from "./logo";
import { Confirm, CopyButton, Dialog, say, useAction } from "./parts";
import { Row, Switch } from "./settings";
import "./activity.css";
import "./agents.css";

const short = (command = "") => (command.length > 80 ? `${command.slice(0, 77)}...` : command);
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

interface Working {
  id: string;
  name: string;
  since?: number;
  may: Permission[];
  runs?: string[]; // commands that have a key now
}
// Every program that is connected, and before them what holds for all or for a tab.
export function useWorking(): Working[] {
  const { programs, permissions } = useSnapshot().data.bridge;
  const own = programs.map((one) => ({ id: one.id, name: nameProgram(one), since: one.since, runs: one.runs, may: permissions.filter(({ program }) => program === one.id) }));
  return [
    { id: "every", name: "Every AI on this computer", may: permissions.filter((one) => one.may && !one.program) },
    { id: "tab", name: "An AI in a tab", may: permissions.filter((one) => !one.may && !one.program) },
  ]
    .filter(({ may }) => may.length)
    .concat(own.sort((a, b) => b.runs.length + b.may.length - a.runs.length - a.may.length || b.since - a.since));
}

function useStop() {
  const { agents } = useClient();
  return () => void agents!.stopAll().then(() => say("Stopped. No AI on this computer can ask until you let them in again"));
}

// `brief` leaves out who may do nothing by itself.
export function AtWork({ brief = false }: { brief?: boolean }) {
  const { agents } = useClient();
  const { items } = useSnapshot().data;
  const stop = useStop();
  const all = useWorking();
  const shown = all.filter(({ may, runs }) => !brief || may.length || runs?.length);
  const rest = all.length - shown.length;
  if (!all.length) return null;
  const about = ({ may, item, host, command, until }: Permission) => {
    const title = items.find(({ id }) => id === item)?.title;
    const what = {
      names: "see your accounts, your projects and what AIs did",
      problems: "see which passwords are weak or leaked",
      run: `run ${short(command)} with ${title ?? "a key"}`,
      signIn: `sign in to ${title ?? "an account"} on ${host}`,
    }[may ?? "signIn"];
    return `May ${what} until ${until ? clock(until) : "CTRL locks"}`;
  };
  return (
    <div className="at-work">
      <ul>
        {shown.map(({ id, name, since, may, runs = [] }) => (
          <li key={id}>
            <span className="use-bot"><Bot size={15} /></span>
            <div>
              <b>{name}</b>
              {runs.map((command, i) => <span key={i}>Runs {short(command)} now, with your key</span>)}
              {may.map((one) => <span key={one.id}>{about(one)} <button type="button" className="link" onClick={() => void agents!.end(one.id)}>End it</button></span>)}
              {!may.length && !runs.length && <span>Connected since {clock(since!)}. It asks before each thing</span>}
            </div>
          </li>
        ))}
        {rest > 0 && <li><span className="use-bot maybe"><Bot size={15} /></span><div><span>{rest === 1 ? "One AI is connected. It asks" : `${rest} AIs are connected. They ask`} before each thing</span></div></li>}
      </ul>
      <button type="button" className="btn" onClick={stop}><OctagonX size={17} /> Stop all AIs</button>
    </div>
  );
}

// In the popup there is room for one line.
export function AtWorkLine() {
  const stop = useStop();
  const all = useWorking();
  if (!all.length) return null;
  const allowed = all.filter(({ may }) => may.length).length;
  return (
    <div className="at-work-line">
      <span className="use-bot"><Bot size={15} /></span>
      <span>{all.length === 1 ? all[0]!.name : allowed ? `${all.length} AIs, ${allowed} with a permission` : `${all.length} AIs are connected`}</span>
      <button type="button" className="btn small" onClick={stop}>Stop all</button>
    </div>
  );
}

// --- Settings ---------------------------------------------------------------------------

const PICTURES: Record<AppId, string> = {
  "claude-code": "https://claude.com/", "claude-desktop": "https://claude.ai/", cursor: "https://cursor.com/", codex: "https://openai.com/", gemini: "https://gemini.google.com/", vscode: "https://code.visualstudio.com/",
};
const Text = ({ children, label = "text", words }: { children: string; label?: string; words?: boolean }) => (
  <div className="code-block"><code className={words ? "long words" : "long"}>{children}</code><CopyButton label={label} secret={false} get={() => children} /></div>
);

// Which AIs are on this computer, as the program there finds them. None while nobody knows.
function useAis() {
  const { agents } = useClient();
  const { state } = useSnapshot().data.bridge;
  const [view, setView] = useState<AppsView & { old?: boolean }>();
  useEffect(() => {
    if (state !== "on") return setView(undefined);
    // Somebody can change those settings elsewhere.
    const look = () => void (document.visibilityState === "visible" && agents!.apps().then(setView, () => setView({ apps: [], old: true })));
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [agents, state]);
  return { view, setView };
}

function Ais({ view: { apps, failed }, setView }: { view: AppsView; setView: (view: AppsView) => void }) {
  const { agents } = useClient();
  const { busy, error, run } = useAction();
  const [last, setLast] = useState<{ id: AppId; on: boolean }>();
  const set = (id: AppId, on: boolean) => {
    setLast({ id, on });
    void run(async () => setView(await agents!.setApp(id, on)));
  };
  const about = ({ id, places, has, trouble }: AppState) => {
    const mine = last?.id === id;
    if (mine && busy) return last.on ? "Adding CTRL" : "Taking CTRL out";
    if (mine && (failed || error)) return <span className="error">{failed ?? error}</span>;
    if (mine && last.on) return `Has CTRL. ${APPS[id].then}`;
    if (mine) return "Without CTRL again. What is open keeps it until it ends";
    const now = has === places ? "Has CTRL" : has ? `Has CTRL in ${has} of ${places} accounts` : `Does not have CTRL yet${places > 1 ? `. ${places} accounts` : ""}`;
    return trouble ? `${now}. ${trouble}` : now;
  };
  if (!apps.length) return <p className="quiet">CTRL finds none of these here: {Object.values(APPS).map(({ name }) => name).join(", ")}.</p>;
  return (
    <div className="ais">
      {apps.map((app) => (
        <div key={app.id}>
          <Logo item={{ title: APPS[app.id].name, url: PICTURES[app.id] }} size={36} />
          <div><b>{APPS[app.id].name}</b><span>{about(app)}</span></div>
          {app.has > 0 && <button type="button" className="link" aria-label={`Remove CTRL from ${APPS[app.id].name}`} disabled={busy} onClick={() => set(app.id, false)}>Remove</button>}
          {app.has < app.places && <button type="button" className="btn small" aria-label={`Add CTRL to ${APPS[app.id].name}`} disabled={busy} onClick={() => set(app.id, true)}>{busy && last?.id === app.id ? <RefreshCw size={15} className="spin" /> : <Plus size={15} />} Add</button>}
        </div>
      ))}
    </div>
  );
}

// For every other AI, and for whoever likes to do it themselves.
const WAYS = {
  Add: {
    where: "Paste this to the AI. It puts CTRL into its own settings.",
    what: (node: string, file: string) => `Add an MCP server called "ctrl" to your own settings, for all of my projects and not only for this one. It runs on this computer, over stdio.

Command: ${node}
Argument: ${file}

Change nothing else in your settings. Then tell me which file you changed, and whether I have to start you again.`,
  },
  Remove: {
    where: "Paste this to the AI. It takes CTRL out of its settings again.",
    what: () => `Remove the MCP server called "ctrl" from your own settings, wherever you have it. Change nothing else there. Then tell me which file you changed, and whether I have to start you again.`,
  },
  "Settings file": {
    where: "Most AIs keep this in a file with mcpServers in it. Put CTRL beside the others there.",
    what: (command: string, file: string) => JSON.stringify({ mcpServers: { ctrl: { command, args: [file] } } }, null, 2),
  },
  Terminal: {
    where: "The same as the buttons, for a terminal. The first line shows which AIs CTRL finds here.",
    what: () => "ctrl ais\nctrl add cursor\nctrl remove cursor",
  },
};
function AnotherWay({ open }: { open: boolean }) {
  const { setup } = useSnapshot().data.bridge;
  const [way, setWay] = useState<keyof typeof WAYS>("Add");
  if (!setup) return null;
  return (
    <details className="connect" open={open}>
      <summary>Another AI, or by hand</summary>
      <div className="segments" role="radiogroup" aria-label="How">
        {(Object.keys(WAYS) as (keyof typeof WAYS)[]).map((name) => <button key={name} type="button" role="radio" aria-checked={way === name} onClick={() => setWay(name)}>{name}</button>)}
      </div>
      <p>{WAYS[way].where}</p>
      <Text words={way === "Add" || way === "Remove"}>{WAYS[way].what(setup.node, setup.file)}</Text>
    </details>
  );
}

const FIND_OUT = `Find out what my projects run on, and tell CTRL.

Look into each project in this folder: the address of its Git repository, its Supabase or Firebase project, where it is hosted, its apps in the stores, and which services the names of its variables are about. Never show or repeat the value of a variable.

Then ask CTRL what it knows already, with its tool projects, and give it what is missing with link_projects, all projects in one call. Where more than one of my accounts could be meant, leave it open. I choose it in CTRL's window.`;
const ASKS: [title: string, text: string][] = [
  ["What expires soon", "Which of my keys and passwords in CTRL expire in the next 30 days?"],
  ["What this project uses", "Ask CTRL what this project runs on, and with which accounts."],
  ["A command with a key", "Run the tests of this project with my OpenAI key from CTRL, as OPENAI_API_KEY."],
  ["All of your projects", FIND_OUT],
];
const Asks = () => (
  <div className="asks">
    {ASKS.map(([title, text]) => <div key={title}><span><b>{title}</b><span>{text}</span></span><CopyButton label={`what to ask: ${title}`} secret={false} get={() => text} /></div>)}
  </div>
);
// For the page with the projects.
export function LetAnAi({ onClose, onGo }: { onClose: () => void; onGo: (view: string) => void }) {
  const { state } = useSnapshot().data.bridge;
  return (
    <Dialog title="Let an AI find out" onClose={onClose}>
      <div className="stack">
        <p>An AI such as Claude Code or Cursor can look through the folders of your projects and tell CTRL what each one runs on. You see every line in CTRL's window before it is kept. It gets no password and no key.</p>
        {state !== "on" && <p className="banner">First let AIs on this computer ask CTRL. <button type="button" className="link" onClick={() => onGo("settings/agents")}>Open settings</button></p>}
        <p>Start it in the folder that has your projects, and paste this:</p>
        <Text words>{FIND_OUT}</Text>
      </div>
    </Dialog>
  );
}

const RUN = 'ctrl run OPENAI_API_KEY="OpenAI" -- pnpm dev';
const InTerminal = () => (
  <details className="connect">
    <summary>Start a program with a key</summary>
    <p>For yourself, in a terminal, instead of a file with the key in it: first the variable that the program reads, then the name of the key in CTRL, then the command.</p>
    <Text label="example">{RUN}</Text>
  </details>
);

const COMMAND = "pnpm agents";
export function AiSettings() {
  const { engine, agents } = useClient();
  const { settings, bridge } = useSnapshot().data;
  const { busy, error, run } = useAction();
  const [sure, setSure] = useState(false);
  const { view, setView } = useAis();
  const { state, moved, behind } = bridge;
  const on = settings.bridge > 0;
  // The way there stays to its end, and is gone the next time.
  const known = !on || (state !== "starting" && (state !== "on" || Boolean(view)));
  const there = state === "on" && Boolean(view?.old || view?.apps.some(({ has }) => has));
  const [guided, setGuided] = useState(false);
  useEffect(() => { if (known && !there) setGuided(true); }, [known, there]);
  if (!/^Win/.test(navigator.platform))
    return (
      <section className="card" id="agents">
        <h2>AIs on this computer</h2>
        <p className="quiet">The program through which they ask CTRL works only on Windows for now.</p>
        <AtWork />
      </section>
    );
  const turn = (on: boolean) =>
    void run(async () => {
      // The browser asks too, and only right after a click.
      if (on && !(await chrome.permissions.request({ permissions: ["nativeMessaging"] }))) throw new Error("Without that permission of the browser CTRL cannot talk to other programs.");
      await engine.setSettings({ bridge: on ? Date.now() : 0 });
    });
  const trouble = { old: "CTRL was updated, and its program for AIs was not.", broken: "The program that AIs talk to does not run." }[state as string];
  const install = (
    <div className="install">
      <Text label="command">{COMMAND}</Text>
      <button type="button" className="btn" disabled={busy} onClick={() => void run(agents!.tryBridge)}><RefreshCw size={15} className={busy ? "spin" : ""} /> Try again</button>
      {state === "broken" && <p className="quiet">If that does not help, restart the browser.</p>}
    </div>
  );
  const step = !on ? 1 : state !== "on" ? 2 : there ? 4 : 3;
  const is = (one: number) => (one < step ? "done" : one === step ? "now" : "");
  return (
    <section className="card" id="agents">
      <h2>AIs on this computer</h2>
      <Row title="Let them ask CTRL" text={error ? <span className="error">{error}</span> : `Claude, Cursor, Codex and others can then use what you keep here, once you say yes in a window of CTRL. ${settings.showSecrets ? "They never get a note or a code." : "They never get a password, a key or a note."}`}>
        <Switch on={on} label="Let AIs on this computer ask CTRL" set={turn} />
      </Row>
      {on && (
        <Row title="Let them ask to see a password or key" text={settings.showSecrets ? "You allow each one by itself. What an AI has seen stays in its conversation, so change it afterwards." : "Off, they only use what CTRL keeps and never see it. For almost everything that is enough."}>
          <Switch on={settings.showSecrets} label="Let AIs ask to see a password or key" set={(on) => (on ? setSure(true) : void run(() => engine.allowShowing(false)))} />
        </Row>
      )}
      {sure && (
        <Confirm title="Let AIs ask to see a password or key?" action="Turn it on" onClose={() => setSure(false)} run={async (password) => { await engine.allowShowing(true, { password }); setSure(false); }}
          text="CTRL still asks you each time. But what an AI has seen stays in its conversation, on this computer and at the company behind it. To sign in or to run a command, no AI needs this." />
      )}
      {moved && <p className="quiet">You turned this on in {moved} after that, and one browser has it at a time. Turn it on here to have it back.</p>}
      {guided ? (
        <ol className="how steps">
          <li className={is(1)}><b>Turn on "Let them ask CTRL"</b>{step === 1 && <span>It is the switch above.</span>}</li>
          <li className={is(2)}><b>{trouble ?? "Put its program on this computer"}</b>{step <= 2 && <span>{step < 2 ? "One command, once." : "It comes with the source of CTRL. Open a terminal in that folder and run this, once:"}</span>}{step === 2 && state !== "starting" && install}</li>
          <li className={is(3)}><b>Give CTRL to an AI</b>{step < 3 && <span>One click for each: Claude, Cursor, Codex, Gemini, VS Code.</span>}{view && !view.old && <Ais view={view} setView={setView} />}</li>
          <li className={is(4)}><b>Ask it something</b>{step < 4 ? <span>For example what expires soon, or what a project runs on.</span> : <><span>In a new session, in your own words. Copy one of these to try it:</span><Asks /></>}</li>
        </ol>
      ) : (
        <>
          {on && known && trouble && <div className="install"><p><b>{trouble}</b> Open a terminal in the folder with the source of CTRL and run this:</p>{install}</div>}
          {view && !view.old && <Ais view={view} setView={setView} />}
        </>
      )}
      {behind && <div className="install"><p><b>CTRL was updated after its program for AIs.</b> It still works. For what is new, run this once more in the folder with the source of CTRL:</p><Text label="command">{COMMAND}</Text></div>}
      {state === "on" && (
        <>
          <AnotherWay open={Boolean(view?.old)} />
          {!(guided && step === 4) && <details className="connect"><summary>What you can ask an AI</summary><Asks /></details>}
          <InTerminal />
        </>
      )}
      <AtWork />
    </section>
  );
}

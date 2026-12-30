// How screens reach the vault. The extension sends messages to its service
// worker; the web app calls the engine directly. Screens cannot tell.
import { createContext, use, useEffect, useSyncExternalStore } from "react";
import type { BridgeView, Question, Reply } from "../core/agents";
import { DEFAULT_SETTINGS, type Api, type Proof, type Snapshot } from "../core/engine";
import type { AppId, AppsView } from "../core/wire";
import { browserIcon } from "./favicon";

export interface Client {
  extension: boolean;
  engine: Api;
  onChange(run: () => void): void;
  copied(value: string): void;
  openAndFill(id: string, url: string, renew?: boolean): void; // renew: the next key made there replaces this one
  openToChange?(id: string): void; // to where the site changes the password. Only the extension helps there
  fillTab?(id: string): Promise<void>;
  icon?(pages: string[]): Promise<string | null>; // what the browser has for one of these
  agents?: Agents;
}
// AIs and other programs, in the browser and on this computer. Only the extension meets them.
export interface Agents {
  questions(): Promise<Question[]>;
  answer(id: string, reply: Reply, proof?: Proof): Promise<void>;
  decide(id: string, action: string): Promise<void>; // any other word than its actions means no
  show(): void;
  leave(): Promise<boolean>; // whether the window of the questions can close
  bridge(): Promise<BridgeView>;
  tryBridge(): Promise<void>;
  apps(): Promise<AppsView>; // the AIs on this computer, and whether CTRL is in their settings
  setApp(app: AppId, on: boolean): Promise<AppsView>;
  end(permission: string): Promise<void>;
  stopAll(): Promise<void>;
}

type Data = Snapshot & { asks: Question[]; bridge: BridgeView };
const NO_BRIDGE: BridgeView = { state: "off", programs: [], permissions: [] };
const EMPTY: Data = {
  state: "new", settings: DEFAULT_SETTINGS, device: false, waiting: 0, due: 0, items: [], found: [], sync: {}, asks: [], bridge: NO_BRIDGE,
};

export class Live {
  private value: Data | null = null;
  private readonly listeners = new Set<() => void>();
  private loading = false;
  private again = false;

  constructor(readonly client: Client) {
    client.onChange(() => void this.load());
    void this.load();
  }
  load = async () => {
    if (this.loading) {
      this.again = true;
      return;
    }
    this.loading = true;
    try {
      const { engine, agents } = this.client;
      const [snapshot, asks = [], bridge = NO_BRIDGE] = await Promise.all([engine.snapshot(), agents?.questions(), agents?.bridge()]);
      this.value = { ...snapshot, asks, bridge };
      for (const run of this.listeners) run();
    } catch (error) {
      if (!this.again) throw error; // else CTRL locked in the middle, and has said so
    } finally {
      this.loading = false;
    }
    if (this.again) {
      this.again = false;
      await this.load();
    }
  };
  get = () => this.value;
  subscribe = (run: () => void) => {
    this.listeners.add(run);
    return () => this.listeners.delete(run);
  };
}

const dark = () => matchMedia("(prefers-color-scheme: dark)");
const watchSystem = (run: () => void) => {
  const query = dark();
  query.addEventListener("change", run);
  return () => query.removeEventListener("change", run);
};

export const LiveContext = createContext<Live | null>(null);
export const useClient = () => use(LiveContext)!.client;
export function useSnapshot(): { ready: boolean; data: Data } {
  const live = use(LiveContext)!;
  const data = useSyncExternalStore(live.subscribe, live.get);
  const { theme: chosen, light } = data?.settings ?? DEFAULT_SETTINGS;
  const system = useSyncExternalStore(watchSystem, () => (dark().matches ? "dark" : "light"));
  const theme = chosen === "system" ? system : chosen;
  useEffect(() => {
    Object.assign(document.documentElement.dataset, { theme, light });
  }, [theme, light]);
  return { ready: data !== null, data: data ?? EMPTY };
}

// A message leaves out what is undefined, so a cleared field would keep its old
// value. As null it arrives.
const sendable = (arg: unknown) =>
  arg && typeof arg === "object" && !Array.isArray(arg)
    ? Object.fromEntries(Object.entries(arg).map(([key, value]) => [key, value ?? null]))
    : arg;

export function extensionClient(): Client {
  const call = async (to: string, method: string, args: unknown[]) => {
    const reply = (await chrome.runtime.sendMessage({ to, method, args: args.map(sendable) })) as
      | { ok: true; value: unknown }
      | { ok: false; error: string }
      | undefined;
    if (!reply) throw new Error("CTRL did not answer. Reload the extension and try again.");
    if (!reply.ok) throw new Error(reply.error);
    return reply.value;
  };
  return {
    extension: true,
    engine: new Proxy({} as Api, {
      get: (_, method: string) => (...args: unknown[]) => call("engine", method, args),
    }),
    onChange: (run) => {
      chrome.runtime.onMessage.addListener((message) => {
        if (message?.to === "screens") run();
      });
    },
    copied: (value) => void call("worker", "copied", [value]),
    openAndFill: (id, _, renew) => void call("worker", "openAndFill", [id, Boolean(renew)]),
    openToChange: (id) => void call("worker", "openToChange", [id]),
    fillTab: async (id) => void (await call("worker", "fillTab", [id])),
    icon: browserIcon,
    agents: {
      questions: () => call("worker", "questions", []) as Promise<Question[]>,
      answer: async (...args) => void (await call("worker", "answer", args)),
      decide: async (...args) => void (await call("worker", "decide", args)),
      show: () => void call("worker", "showQuestions", []),
      leave: () => call("worker", "leaveQuestions", []) as Promise<boolean>,
      bridge: () => call("worker", "bridge", []) as Promise<BridgeView>,
      tryBridge: async () => void (await call("worker", "tryBridge", [])),
      apps: () => call("worker", "apps", []) as Promise<AppsView>,
      setApp: (...args) => call("worker", "setApp", args) as Promise<AppsView>,
      end: async (id) => void (await call("worker", "endPermission", [id])),
      stopAll: async () => void (await call("worker", "stopPrograms", [])),
    },
  };
}

// What the extension, the program that the browser starts for it, and the AIs that
// reach that program say to each other. No side trusts what comes in.
import type { Heard } from "./agents";
import type { Ended } from "./commands";

// Goes up when an older program would no longer understand a newer extension.
export const WIRE = 1;
// How many programs can be connected at a time.
export const GUESTS = 50;
// What the usual ones call themselves, and how people know them. Any other can say so too.
export const CLIENTS: Record<string, string> = { "claude-code": "Claude Code", "claude-ai": "Claude Desktop", "cursor-vscode": "Cursor" };
// The AIs to which CTRL can add itself, and what a person has to do after that.
export const APPS = {
  "claude-code": { name: "Claude Code", then: "New sessions have it." },
  "claude-desktop": { name: "Claude Desktop", then: "Quit Claude, also beside the clock, and start it again." },
  cursor: { name: "Cursor", then: "Start Cursor again. Its settings show CTRL under MCP." },
  codex: { name: "Codex", then: "New sessions have it." },
  gemini: { name: "Gemini CLI", then: "New sessions have it." },
  vscode: { name: "VS Code", then: "It asks once whether you trust CTRL." },
} as const;
export type AppId = keyof typeof APPS;
export const isApp = (id: unknown): id is AppId => typeof id === "string" && Object.hasOwn(APPS, id);
// One that is on this computer. It can have settings for each of several accounts.
export interface AppState {
  id: AppId;
  places: number;
  has: number; // in how many of them CTRL is
  trouble?: string; // why CTRL does not touch one of them
}
export interface AppsView {
  apps: AppState[];
  failed?: string; // why the last change did not work
}
export const TERMINAL = "A terminal"; // only for a person's own `ctrl run`, which is another tool
// The same whatever stands there. Else an AI that may not read a file could learn from the
// answers what it holds.
export const sayNotFound = (names: string, file: string) => `CTRL finds no clear value for ${names} in ${file}. The name may be another one there, or it stands there more than once. Else ask the person to save the key in CTRL by hand.`;

// `why` is for a program that has words of its own for it.
export type Why = Exclude<Heard, "yes"> | "locked" | "away" | "old";
export type Answer = { ok: true; data: unknown } | { ok: false; say: string; why?: Why };

// `who` is one connection, under a name that nobody had before it.
export type FromProgram =
  | { type: "ready"; wire: number; node: string; file: string; version?: string } // since 2.4
  | { type: "moved"; to: string } // another browser has the bridge now
  | { type: "open"; who: string; name: string; folder: string }
  | { type: "close"; who: string }
  | { type: "call"; who: string; id: number; tool: string; args: unknown; wait: number }
  | { type: "cancel"; who: string; id: number }
  | ({ type: "apps"; id: number } & AppsView)
  | ({ type: "ran"; who: string; id: number } & Ended);

export type ToProgram =
  // `shows`: the person lets AIs ask to see a password or a key itself.
  | { type: "start"; wire: number; since: number; browser: string; shows: boolean }
  | { type: "shows"; on: boolean }
  // Which AIs have CTRL in their settings, once one of them got it or lost it.
  | { type: "apps"; id: number; set?: { app: string; on: boolean } }
  | ({ type: "answer"; who: string; id: number } & Answer)
  // Starts what that program asked for with this call, and nothing else can be started. CTRL
  // only adds the keys. `secrets` are those that must not come back.
  | { type: "run"; who: string; id: number; keys: Record<string, string>; secrets: string[] }
  | { type: "stop"; who: string; id: number };

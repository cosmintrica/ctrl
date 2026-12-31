import type { Driver, Need } from "../core/agents";
import type { SignIn } from "../core/vault";
import type { Ask, Last } from "./robots";

export interface Match {
  id: string;
  title: string;
  username: string;
  hasSecret: boolean;
  hasTotp: boolean;
  via: string[];
  noAgents: boolean;
  projects: string[]; // what it is used for
}
export interface Creds {
  username: string;
  secret: string;
  code: string;
  go?: boolean; // allowed for a program: press the button, then empty the field
}
// What a notice can offer. "apart": keep the new key as an entry of its own.
// "replace": let it take the place of an older one. "open": show the entry.
// "ask": answer in CTRL's own window, where no program can press.
export type Action = "undo" | "save" | "never" | "apart" | "replace" | "open" | "renew" | "ask";
export interface Toast {
  token: string;
  tone: "saved" | "ask" | "note";
  title: string;
  detail: string;
  until: number;
  actions: { id: Action; label: string }[];
  expiry?: { usual?: number }; // ask when a key expires, first the days the old one had
}

// What a page is waiting to find out. Changing a password counts as "signup".
export type Pending = "login" | "signup" | "sso";

// What the form in front of somebody asks for. `change`: it changes the password. `to`:
// it sends what is in it to this other address. `inside`: somebody is signed in on that
// page already. `came`: the page that led to it. `around`: the pages that hold it as a frame.
export interface Step {
  need: Need;
  change: boolean;
  to?: string;
  out?: string[]; // where each button of the form sends it, for a person who may press any of them
  inside: boolean;
  came: string;
  around: string[];
}

// How the password came into its field: CTRL filled it, somebody typed or pasted it,
// the browser had kept it, or something else put it there, such as a page script.
export type From = "ctrl" | "typed" | "browser" | "other";

// Page script to service worker. The worker takes the address from the browser,
// never from the message. `hand`: a person's hand did this, as far as one can see.
export type PageMessage =
  // `shut`: a login whose fields the page opens only when somebody comes there.
  | { type: "hello"; login: boolean; step?: Step; shut?: boolean; first: boolean }
  | { type: "driver"; by: Driver | null; busy: boolean } // busy: it works in this page right now
  | { type: "verdict"; failed: boolean }
  // Nobody sees a page that is hidden, so no hand is at work in it. `hand`: one was seen here.
  // `way`: how to get to this frame from the top of the tab, by the number of each one.
  | { type: "match"; hidden: boolean; hand: boolean; step: Step; way?: number[]; since?: number }
  // What the other pages of the tab know, see `Around`. `since`: when somebody did something in this page last, and no
  // frame could miss that. `after`: ms to wait first, because a page can call off every timer that is set in it. For
  // the rest see `Ask`.
  | ({ type: "stood" } & Omit<Ask, "site">)
  | { type: "left"; last?: Last; hit: number } // this page goes, and that was the last press in it
  | { type: "away" } // somebody goes from here while a list waits for their keys: whether to another program, or to CTRL
  | { type: "fill"; id: string; step: Step; hand: boolean }
  | { type: "ask"; step: Step }
  | { type: "aside" } // somebody closed the list, because they want that of another program
  | { type: "list" } // whether it comes, see `Comes`
  | { type: "generate"; username: string; hand: boolean }
  | { type: "identity"; username: string }
  // `keys`: how many keys a finger held for it, less the ones that no finger did.
  | { type: "attempt"; kind: "login" | "signup"; username: string; secret: string; from: From; keys: number; fresh: boolean; renews: boolean; old?: string }
  | { type: "sso"; via: SignIn; hand: boolean }
  | { type: "idp"; via: SignIn; username: string }
  | { type: "seen"; username: string }
  // A page of a platform where projects live. `mine`: it is not one that anybody can open.
  | { type: "place"; username: string; mine: boolean }
  | { type: "key"; secret: string; username?: string; issuer?: string; expires?: string }
  | { type: "act"; token: string; action: Action | "expires"; value?: string; hand: boolean }
  | { type: "unlock" };

// Whether the list of CTRL comes when somebody presses a field of the login in a page, which has to know that before,
// so that others wait. `more`: once a hand was seen. Nothing: it does not come, not even for a new password.
export type Comes = { any: boolean; more: boolean; locked: boolean } | undefined;
export interface HelloReply {
  list?: Comes;
  pending?: Pending;
  toast?: Toast;
  fillItem?: string;
  next?: string; // the entry whose allowed sign-in goes on here
  wake?: boolean; // something is on its way to a login that is still shut
  creds?: Creds;
}
export interface MatchReply {
  state: "new" | "locked" | "open";
  items: Match[];
  list?: Comes;
  more?: boolean; // there are others, which only a hand gets to see
  to?: string; // the other place to which the form sends what is in it
  // A program works in this tab. It gets no names, only what it may ask for.
  agent?: Record<Need, boolean>;
}
// What a frame shows, for as long as CTRL signs in for a program. The page script leaves a
// function under this name in its own world, which no page can see.
export interface Glance {
  url: string;
  need?: Need; // of its login form, if it has one
  to?: string; // where that one sends what is in it, if not to its own address
  refused: boolean; // the last login did not work
  tabOnly: boolean; // it seems to keep a sign-in for this one tab
  signedIn: boolean;
}
export const glanceName = () => `ctrl-${chrome.runtime.id}`;
export const handName = () => `${glanceName()}-hand`;

// Whether the person is being asked now, was asked too often, or said yes before.
export type Asked = "asked" | "quiet" | "given";

// Service worker to page script.
export type WorkerMessage =
  | { type: "toast"; toast?: Toast } // none: the one that is there goes
  | { type: "fill-item"; id: string }
  // From the keyboard. Only the page that has the focus fills anything. When that one has
  // no login form, `anywhere` lets the frames in it show their list.
  | { type: "fill-now"; anywhere?: boolean }
  | { type: "unlocked" }
  | { type: "changed" } // in the vault, or that is locked now. The list may come where it did not, or the other way round
  | { type: "refused" }
  | { type: "driver" }
  | { type: "alive" };

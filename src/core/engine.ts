// Owns the unlocked vault. In the extension it runs in the service worker and
// the screens talk to it by messages; in the web app it runs in the page.
import { addUse, canBeYou, isFirst, pickUses, place, tidyUses, type Filter, type Happening, type Use, type What } from "./activity";
import { MINUTE, type Need } from "./agents";
import { leakFinder, readBreaches, type Breach } from "./breaches";
import { fromBase64, hex, random, textOf, toBase64, type Bytes } from "./bytes";
import { addCodes, changeCodes, findCodes, giveCodes, markCodes, nextLoss, settleTwice, viewAll, viewPool, type Added, type Code, type CodeChange, type FoundCode, type NewCode } from "./codes";
import * as C from "./crypto";
import { DAY, isDate } from "./dates";
import { ConflictError, GitHubFile, parseRepo, TokenError, type Remote } from "./github";
import { applyImport, planImport, toCsv, type ImportPlan } from "./importers";
import { nameOf } from "./brands";
import type { Wanted } from "./commands";
import { keepIcons, viewIcons, wantsIcon } from "./icons";
import { asksItself, checkFor } from "./issuers";
import { holdersOf, keepNewKey, type NewKey } from "./newkey";
import { checkMaster, generatePassword } from "./passwords";
import { projectsOf, type NoticedView, type ProjectDraft, type Used } from "./projects";
import { parseSite } from "./sites";
import { parseTotp, totpCode } from "./totp";
import * as V from "./vault";

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  set(values: Record<string, unknown>): Promise<void>;
  remove(...keys: string[]): Promise<void>;
}

export interface Settings {
  lockAfter: number; // minutes without touching the device, 0 = never
  capture: "auto" | "ask" | "off";
  fillOnLoad: boolean;
  askIssuers: boolean;
  notify: boolean;
  watchLeaks: boolean | null; // null until the first look for leaks, which turns it on
  clearClipboard: number; // seconds, 0 = never
  theme: "system" | "dark" | "light";
  light: "ice" | "white" | "lime"; // the colour of what is on
  phoneUrl: string;
  bridge: number; // when the person let AIs on this computer ask CTRL, 0 = they may not
  showSecrets: boolean; // they may also ask to see a password or a key itself
  toldOthers: boolean; // the person knows that other password managers can go
}
export const DEFAULT_SETTINGS: Settings = {
  lockAfter: 30,
  capture: "auto",
  fillOnLoad: false,
  askIssuers: true,
  notify: true,
  watchLeaks: null,
  clearClipboard: 45,
  theme: "dark",
  light: "ice",
  phoneUrl: "",
  bridge: 0,
  showSecrets: false,
  toldOthers: false,
};

export interface SyncState {
  repo?: string;
  at?: number;
  error?: string;
  way?: "token" | "again"; // out of that error: a new token may do, or only connecting this device again
  busy?: boolean;
  pending?: boolean;
}

export interface Snapshot {
  state: "new" | "locked" | "open";
  opened?: string; // another one after every lock
  settings: Settings;
  device: boolean; // unlocking with Windows Hello, Touch ID or Face ID is set up
  spares?: Spares; // known even while locked, because they are for the day the password is gone
  waiting: number; // captures sealed while locked
  due: number; // dates within 7 days, known even while locked
  items: V.ItemView[];
  found: V.FoundView[];
  places?: NoticedView[]; // on platforms, and in no project yet, newest first
  made?: V.MadeView[]; // generated passwords no entry holds yet, newest first
  never?: string[]; // the sites where somebody chose "Never for this site"
  icons?: Record<string, string>; // by host, for sites without a logo
  watched?: Watched;
  sync: SyncState;
  synced?: string; // the repository of before sync was turned off here
}
// When CTRL last looked for leaked passwords and for hacked sites.
export interface Watched {
  passwords?: number;
  sites?: number;
}

// What opens a vault on the day the password is gone: keys on phones, with what to ask them,
// and a code, of which CTRL knows only when it was made.
export interface Spares {
  salt: string;
  keys: { id: string; name: string; via: string[]; at: number }[];
  mark: string; // which code it is
  made: number;
  paper: boolean; // the person has it outside this computer
}
export interface Kit {
  recoveryCode: string;
  mark: string;
  made: number;
  opened?: string; // a screen shows the code no longer than the vault stays open
}
// What only the person knows, before CTRL writes over the shared file: whether they themselves gave
// the vault a new key on another device, or moved the sync from there. Or whether a repository of
// before is theirs, when an old token still gets to it. Or whether every old token is deleted, when
// there are too many to ask about.
export interface Doubt {
  doubt: "key" | "moved" | "before" | "many";
  repo?: string; // where it moved to, or was before
  many?: { tokens: number; repos: number }; // how many old ones there are
}
// What the person said about it. None of that was them.
export interface Told {
  notMyRepo?: boolean; // the one this device syncs with
  notMyFile?: boolean; // what is in there
  notMine?: string[]; // the ones of before
  allGone?: boolean; // they deleted every old token on GitHub
}
// How a device came back: how many entries only this one had like that, and whether Windows Hello
// was on. Or the other repository that the code leads to, and nothing has changed yet.
export type Joined = { came: number; hello: boolean } | { elsewhere: string };
// What a phone said. Some managers count in one of two ways, so there can be two answers.
export interface SpareAnswer {
  id: string;
  answers: string[];
}
async function viewSpares(header: C.Header): Promise<Spares> {
  const keys = Object.entries(header.spares ?? {}).flatMap(([id, { boxes, ...about }]) => (boxes.length ? [{ id, ...about }] : []));
  return { salt: toBase64(await C.spareSalt(header)), keys: keys.sort((a, b) => a.at - b.at), ...C.codeOf(header), paper: C.hasPaper(header) };
}

interface DeviceUnlock {
  id: string;
  salt: string;
  box: C.Box;
}

interface Breaches {
  latest: string; // the newest one, to see whether another came
  whole: number; // when all of it was fetched
  list: Breach[];
}

interface SealedUse {
  box: string;
  vague: boolean; // a program on a site that may mean nothing to the person
}

// Who did something: the person, or which program.
export type Who = Pick<Happening, "by" | "name" | "beside">;
const driverIn = ({ by }: Who) => (by === "you" || by === "ctrl" || by === "program" ? undefined : by);

// How a person shows that the vault is theirs, while it is open.
export type Proof = { password: string } | { prf: string } | { code: string };

export class LockedError extends Error {
  constructor() {
    super("CTRL is locked.");
  }
}

// The shared file is behind a key that this device has never had.
class OtherKeyError extends Error {
  constructor() {
    super("This vault got a new key on another device. Connect this device again. If that was not you, delete the token on GitHub and make a new key here.");
  }
}

// Somebody who has an old copy can have put that into the shared file: a repository with a token of
// their own that works for good, or so many of both that nobody ever gets to the end. Neither may stop
// a new key, so there the person decides.
class DoubtError extends Error {
  constructor(readonly doubt: Doubt, message: string) {
    super(message);
  }
}

const MONTH = 30 * DAY;
async function askPwned(url: string, headers: Record<string, string> = {}): Promise<string> {
  try {
    const response = await fetch(url, { headers, credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30_000) });
    if (response.ok) return await response.text();
  } catch {
    // Offline, or too slow: the same for the person.
  }
  throw new Error("The leak service did not answer. Try again later.");
}

// Another device may have set it by a clock that is ahead. Then an old token would come back.
const laterSync = (...known: (V.Vault | null)[]) => Math.max(Date.now(), ...known.map((vault) => V.syncAt(vault?.sync) + 1));
// Whoever has an old copy of the vault can write into the shared file while the token works. So no
// device goes to another repository because of what is in there. A person does that on each of them.
// Where two vaults meet, this looks at what comes out, because the merge decides which sync counts.
const movedFrom = (repo: string, { sync }: V.Vault) =>
  sync && !sync.off && sync.repo.toLowerCase() !== repo.toLowerCase() ? parseRepo(sync.repo) : undefined;
// Once the sync does not use a token any more, nothing else keeps AIs away from the entries that have
// it, and it can still work.
const closeToken = (vault: V.Vault, token?: string) => {
  for (const item of V.live(vault)) if (token && item.secret === token) V.saveItem(vault, { ...item, noAgents: true }, item.id);
};
// The token of the sync has an entry of its own, which says when it ends. Whoever puts a new one in
// there means the sync.
const renewSync = (before: V.Vault, after: V.Vault) => {
  const { sync } = after;
  if (!sync || sync.off || sync.token !== before.sync?.token) return;
  const renewed = V.live(before).filter((item) => V.isForSync(before, item)).map(({ id }) => after.items[id]).find((item) => item?.secret && !item.deletedAt && item.secret !== sync.token);
  if (!renewed) return;
  after.sync = { ...sync, token: renewed.secret!, expires: renewed.expires, at: laterSync(after) };
  closeToken(after, sync.token);
};
const leaveSync = (vault: V.Vault) => {
  closeToken(vault, vault.sync?.token);
  if (vault.sync) vault.sync = { ...vault.sync, off: true, token: "", at: laterSync(vault) };
};

const SYNC_TOKEN = "CTRL sync token";
const SYNC_NOTE = "Lets CTRL save its encrypted vault in ";
// Somebody can have given it another name.
const isToken = ({ kind, title, notes }: V.Item) => kind === "key" && (title === SYNC_TOKEN || Boolean(notes?.startsWith(SYNC_NOTE)));
// The sync token expires too, so it gets its own entry and reminder. CTRL can have saved it a moment ago
// by itself, where GitHub showed it. Unless somebody has made something of that one, it is one too many.
function keepToken(vault: V.Vault, { repo, token, expires }: V.SyncConfig) {
  const old = V.live(vault).find((item) => item.kind === "key" && item.title === SYNC_TOKEN) ?? V.live(vault).find(isToken);
  const twice = V.live(vault).find((item) => item !== old && item.secret === token && item.source === "Detected" && item.title === "GitHub key" && !item.notes && !item.tags.length && !item.uses?.length);
  if (twice) {
    V.saveItem(vault, { ...twice, noAgents: true }, twice.id); // for whoever takes it out of the trash later
    V.trashItem(vault, twice.id);
  }
  V.saveItem(
    vault,
    {
      ...(old ?? { tags: ["CTRL"], title: SYNC_TOKEN, notes: `${SYNC_NOTE}${repo}.` }),
      kind: "key",
      url: "https://github.com/settings/personal-access-tokens",
      issuer: "github",
      secret: token,
      expires,
      expiresFrom: "issuer",
    },
    old?.id,
  );
}
// Every token that this vault has had for its file, the one in use first. Whoever has an old copy
// has them too. What cannot stand in a request is none, however it got in there.
function tokensOf(vault: V.Vault): string[] {
  const entries = Object.values(vault.items).filter((i) => isToken(i) || (i.kind === "key" && V.isForSync(vault, i)));
  const all = [vault.sync?.token, ...entries.map((i) => i.secret), ...entries.flatMap((i) => (i.history ?? []).map((h) => h.secret))];
  return [...new Set(all)].filter((one): one is string => /^[!-~]{20,}$/.test(one ?? ""));
}

const same = (a: Bytes, b: Bytes) => toBase64(a) === toBase64(b);
// That a key does not fit is an answer. Anything else went wrong.
const noFit = (error: unknown) => {
  if (!(error instanceof C.WrongKeyError)) throw error;
};
// The first of these keys that opens it, and what is inside.
async function openAny(container: C.Container, keys: Bytes[]) {
  for (const key of keys) {
    const vault = await C.unsealVault<V.Vault>(container, key).catch(noFit);
    if (vault) return { key, vault };
  }
}
// What this device has, while it is open.
interface Own {
  vault: V.Vault;
  key: Bytes;
  header: C.Header;
}
// What GitHub had to give before this vault gets a new key.
interface Taken {
  sync?: Omit<V.SyncConfig, "at">;
  theirs?: V.Vault;
}
const had = ({ former }: V.Vault, key: Bytes) => V.formerKeys(former).includes(toBase64(key));
// The shared file. One that opens only with a former key is `old`: from before this vault got the
// key it has. Nothing opens it when it is behind a key that nobody here knows, or damaged. Two devices
// can each have taken the new key of the other one. Then neither is from before the other, and a
// person has to say which of them counts. Nobody can write that who does not know today's key.
async function openShared(remote: Remote, own: Own, other = "The repository holds a different vault.") {
  const container = C.parseContainer(remote.container);
  const header = C.parseHeader(container);
  if (header.vaultId !== own.header.vaultId) throw new Error(other);
  const found = await openAny(container, [own.key, ...V.formerKeys(own.vault.former).map(fromBase64)]);
  const old = Boolean(found && !same(found.key, own.key));
  return old && had(found!.vault, own.key) ? { header, old: false } : { header, vault: found?.vault, old };
}
// What comes along from behind a former key. Whoever has that key can have written it. So where to
// sync, and which keys count, never comes from there.
const contentOf = ({ sync: _, former: __, ...content }: V.Vault): V.Vault => content;
const withFormer = (key: Bytes, ...vaults: V.Vault[]) => V.formerKeys(toBase64(key), ...vaults.map(({ former }) => former));
// How many entries are new in the one, or not as they are in the other. What a check or a visit
// changes by itself does not count.
const FACTS = ["usedAt", "madeAfter", "checkedAt", "breached", "invalid", "updatedAt"];
const news = (vault: V.Vault, than: V.Vault) => V.live(vault).filter((item) => !V.isForSync(vault, item) && textOf(item, FACTS) !== textOf(than.items[item.id], FACTS)).length;

const UNSURE = "The new key did not open everything, so nothing has changed. Try again.";
const SEALED_PER_OWNER = 10;
const SEALED_USES = 300;

export class Engine {
  private vault: V.Vault | null = null;
  private key: Bytes | null = null;
  private header: C.Header | null = null;
  private rev = -1;
  private queue: Promise<unknown> = Promise.resolve();
  private syncing: Promise<void> | null = null;
  private pushTimer: ReturnType<typeof setTimeout> | undefined;
  private known: { at?: number; leakOf: ReturnType<typeof leakFinder> } | undefined; // made from the list once
  private looking: Promise<unknown> | undefined;
  private rest = 0; // after a look that failed, none starts by itself until then
  private stop = new AbortController(); // for the look that is under way
  private refused: { token: string; until: number } | undefined; // GitHub does not take it, so nothing asks again by itself until then

  constructor(
    private readonly store: Store,
    private readonly session: Store,
    private readonly hooks: {
      changed?: () => void;
      locked?: () => void;
      unlocked?: () => void;
      leaked?: (items: V.ItemView[]) => void; // what turned up without anybody asking
      met?: (use: Use) => void; // a program came to an account for the first time, while CTRL was locked
      kdf?: Omit<C.KdfParams, "salt">;
    } = {},
  ) {}

  // One writer at a time, in order, also across the tabs of the web app.
  private run<T>(task: () => Promise<T>): Promise<T> {
    const alone = () =>
      globalThis.navigator?.locks
        ? (navigator.locks.request("ctrl-vault", task) as Promise<T>)
        : task();
    const next = this.queue.then(alone, alone);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async open(): Promise<V.Vault> {
    if (!this.key) {
      const saved = await this.session.get<string>("key");
      if (!saved) throw new LockedError();
      this.key = fromBase64(saved);
    }
    const rev = (await this.store.get<number>("rev")) ?? 0;
    if (!this.vault || rev !== this.rev) {
      const container = C.parseContainer(await this.store.get("vault"));
      const found = await openAny(container, [this.key]);
      if (!found) {
        // The vault got a new key in another tab, or CTRL was stopped right after that. The master
        // password opens it as before.
        await this.shut();
        throw new LockedError();
      }
      this.vault = found.vault;
      this.header = C.parseHeader(container);
      this.rev = rev;
    }
    return this.vault;
  }

  // What belongs together goes to disk in one step: the browser can stop the
  // worker between two. `sure`: only once it has opened and nothing is missing in it.
  private async persist(
    vault: V.Vault,
    extra: Record<string, unknown> = {},
    header = this.header!,
    key = this.key!,
    sure = false,
  ) {
    V.tidy(vault);
    const own: C.Header = { ...header, v: 1 }; // only a shared file asks for more, see `uploadable`
    const container = await C.sealVault(own, key, vault);
    if (sure && textOf((await openAny(container, [key]))?.vault) !== textOf(vault)) throw new Error(UNSURE);
    const rev = ((await this.store.get<number>("rev")) ?? 0) + 1;
    await this.store.set({
      ...extra,
      vault: container,
      rev,
      inboxKey: own.inbox,
      // Only dates are readable while locked, never what they belong to.
      due: V.live(vault).flatMap((i) => (i.expires ? [i.expires] : [])),
      // When free codes expire, for each pool. Once over, nothing is left to do.
      wasting: V.live(vault).flatMap((i) => (i.codes ? [viewPool(i).dates.slice(0, 100)] : [])).filter((dates) => dates.length),
    });
    Object.assign(this, { vault, header: own, key, rev });
  }

  private mutate<T>(
    change: (vault: V.Vault) => T | Promise<T>,
    options: { push?: boolean; note?: Happening | Happening[] | ((result: T) => Happening) } = {},
  ): Promise<T> {
    return this.run(async () => {
      const before = await this.open();
      const vault = structuredClone(before);
      const result = await change(vault);
      renewSync(before, vault);
      const note = typeof options.note === "function" ? options.note(result) : options.note;
      await this.persist(vault, note && (await this.noted(vault, ...[note].flat())).save);
      if (options.push !== false) await this.changedForSync();
      this.hooks.changed?.();
      return result;
    });
  }

  private async changedForSync() {
    if (!this.vault?.sync || this.vault.sync.off) return;
    await this.store.set({ dirty: true });
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => void this.syncNow(), 4000);
  }

  // --- Opening and closing -------------------------------------------------

  async isOpen(): Promise<boolean> {
    return Boolean(this.key ?? (await this.session.get("key")));
  }

  async settings(): Promise<Settings> {
    const saved = await this.store.get<Partial<Settings>>("settings");
    // CTRL 2.3 looked like the computer, and with any other change it wrote that down as well.
    // So where no light is saved, nobody has asked for that theme.
    const unasked = saved && !saved.light && saved.theme === "system";
    return { ...DEFAULT_SETTINGS, ...saved, ...(unasked && { theme: DEFAULT_SETTINGS.theme }) };
  }

  // Whoever lets no AI ask any more ends that one too. Only `allowShowing` turns it on, and only
  // `movePhone` says where the phone version is.
  async setSettings({ showSecrets: _, phoneUrl: __, ...change }: Partial<Settings>) {
    await this.changeSettings({ ...change, ...(change.bridge === 0 && { showSecrets: false }) });
  }
  // A click can come from a program, so it takes more than one.
  async allowShowing(on: boolean, proof?: Proof | null) {
    if (on) await this.prove(proof);
    await this.changeSettings({ showSecrets: on });
  }
  // The setup code leads there, and somebody types the master password on that page. So whoever
  // only passes by an open vault must not choose it.
  async movePhone(phoneUrl: string, proof?: Proof | null) {
    await this.prove(proof);
    await this.changeSettings({ phoneUrl });
  }
  private async changeSettings(change: Partial<Settings>) {
    if (change.watchLeaks === false) this.stop.abort(new Error("Watching for leaks was turned off."));
    await this.run(async () =>
      this.store.set({ settings: { ...(await this.settings()), ...change } }),
    );
    this.hooks.changed?.();
  }

  async snapshot(): Promise<Snapshot> {
    const [settings, device, inbox, due, wasting, saved, open] = await Promise.all([
      this.settings(),
      this.store.get("device"),
      this.store.get<string[]>("inbox"),
      this.store.get<string[]>("due"),
      this.store.get<string[][]>("wasting"),
      this.store.get("vault"),
      this.isOpen(),
    ]);
    const soon = Date.now() + 7 * DAY;
    const base = {
      settings,
      device: Boolean(device),
      waiting: inbox?.length ?? 0,
      due: [...(due ?? []), ...(wasting ?? []).flatMap((dates) => nextLoss(dates) ?? [])].filter((d) => Date.parse(d) <= soon).length,
      items: [],
      found: [],
      sync: {},
    };
    if (!saved) return { ...base, state: "new" };
    // A vault from a newer version says so when it is opened.
    const locked = async () => ({
      ...base,
      state: "locked" as const,
      spares: await this.sparesIn(saved).catch(() => undefined),
      sync: { at: (await this.store.get<SyncState>("syncState"))?.at },
    });
    if (!open) return locked();
    return this.run(async () => {
      if (!(await this.isOpen())) return locked(); // it was locked while this waited for its turn
      const vault = await this.open().catch((error) => {
        if (!(error instanceof LockedError)) throw error;
      });
      if (!vault) return locked();
      const state = await this.store.get<SyncState>("syncState");
      const watched = await this.store.get<Watched>("watched");
      // Another tab may have brought a newer list.
      if (!this.known || this.known.at !== watched?.sites)
        this.known = { at: watched?.sites, leakOf: leakFinder((await this.store.get<Breaches>("breaches"))?.list ?? []) };
      return {
        ...base,
        state: "open" as const,
        opened: await this.session.get<string>("opened"),
        spares: await viewSpares(this.header!),
        items: V.viewItems(vault, Date.now(), this.known.leakOf),
        found: V.openFound(vault),
        places: V.openPlaces(vault),
        made: V.viewMade(vault),
        never: V.neverSites(vault),
        icons: viewIcons(vault.icons),
        watched,
        sync:
          vault.sync && !vault.sync.off
            ? {
                ...state,
                repo: vault.sync.repo,
                busy: Boolean(this.syncing),
                pending: Boolean(await this.store.get("dirty")),
              }
            : {},
        ...(vault.sync?.off && { synced: vault.sync.repo }),
      };
    });
  }

  async create(password: string): Promise<Kit> {
    const problem = checkMaster(password);
    if (problem) throw new Error(problem);
    return this.run(async () => {
      if (await this.store.get("vault"))
        throw new Error("This browser already has a vault.");
      const keys = await C.createKeys(password, this.hooks.kdf);
      const opened = await this.adopt(
        keys.header,
        keys.vaultKey,
        keys.secretKey,
        V.emptyVault(keys.inboxPrivate),
      );
      return { recoveryCode: keys.recoveryCode, ...C.codeOf(keys.header), opened };
    });
  }

  private async adopt(
    header: C.Header,
    vaultKey: Bytes,
    secretKey: Uint8Array,
    vault: V.Vault,
  ) {
    if (secretKey.length !== C.SECRET_KEY_BYTES)
      throw new Error("The setup code is incomplete. Copy it again.");
    await this.persist(vault, { secretKey: toBase64(secretKey) }, header, vaultKey);
    const opened = await this.keepOpen(vaultKey);
    this.hooks.unlocked?.();
    this.hooks.changed?.();
    return opened;
  }

  private async keepOpen(key: Bytes) {
    const opened = (await this.session.get<string>("opened")) ?? crypto.randomUUID();
    await this.session.set({ key: toBase64(key), opened });
    return opened;
  }

  private async localContainer() {
    const saved = await this.store.get("vault");
    if (!saved) throw new Error("There is no vault in this browser yet.");
    const container = C.parseContainer(saved);
    return { container, header: C.parseHeader(container) };
  }

  private async secretKey(): Promise<Bytes> {
    return fromBase64((await this.store.get<string>("secretKey")) ?? "");
  }

  // Sets the master password. Runs inside `run`. A missing or cut secret key is
  // replaced here, because it would leave the vault behind the password alone.
  private async relock(vault: V.Vault, password: string, header: C.Header, key: Bytes) {
    const stored = await this.secretKey();
    const secret = stored.length === C.SECRET_KEY_BYTES ? stored : random(C.SECRET_KEY_BYTES);
    vault.secretKey = toBase64(secret);
    const locked = await C.rewrapPassword(header, key, secret, password);
    await this.persist(vault, { secretKey: vault.secretKey }, locked, key);
    await this.changedForSync();
  }

  async unlock(password: string) {
    const { header } = await this.localContainer();
    const secret = await this.secretKey();
    await this.unlockWith(await C.openWithPassword(header, password, secret));
    // The first version could lock a vault with an empty secret key.
    if (secret.length !== C.SECRET_KEY_BYTES)
      await this.run(async () => this.relock(structuredClone(await this.open()), password, this.header!, this.key!));
  }

  async deviceChallenge(): Promise<{ id: string; salt: string } | null> {
    const device = await this.store.get<DeviceUnlock>("device");
    return device ? { id: device.id, salt: device.salt } : null;
  }

  async unlockWithDevice(prf: string) {
    const device = await this.store.get<DeviceUnlock>("device");
    if (!device) throw new Error("Device unlock is not set up here.");
    await this.unlockWith(await C.openWithDevice(device.box, fromBase64(prf)));
  }

  private async unlockWith(key: Bytes) {
    await this.run(async () => {
      const { container } = await this.localContainer();
      await C.unsealVault(container, key); // proves the key before keeping it
      this.key = key;
      this.vault = null;
      await this.enter(key);
    });
    this.entered();
  }

  private async enter(key: Bytes) {
    await this.keepOpen(key);
    // A full disk must not keep the vault shut. The captures then wait.
    await this.drainInbox().catch((error) => console.warn("CTRL left sealed captures for later:", error));
    await this.drainUses().catch((error) => console.warn("CTRL left sealed rows of the log for later:", error));
    await this.emptyOverdue().catch((error) => console.warn("CTRL left the trash for later:", error));
  }

  // Every save empties the trash of what is too old. Here somebody may not have saved for months.
  private async emptyOverdue() {
    const vault = await this.open();
    if (!V.hasOverdue(vault)) return;
    await this.persist(structuredClone(vault));
    await this.changedForSync();
  }

  private entered() {
    this.hooks.unlocked?.();
    this.hooks.changed?.();
    void this.syncNow();
  }

  lock(): Promise<void> {
    this.stop.abort(new LockedError());
    return this.run(() => this.shut());
  }

  // Runs inside `run`.
  private async shut() {
    this.key = null;
    this.vault = null;
    this.header = null;
    clearTimeout(this.pushTimer);
    await this.session.remove("key", "opened");
    this.hooks.locked?.();
    this.hooks.changed?.();
  }

  // Forgotten master password, on this device or from a backup file. Every device takes over the
  // new one with the next sync. Somebody may only want to see what is in a backup, so that one can
  // also open alone, and then the others hear nothing of it.
  async recover(code: string, newPassword: string, backup?: string, alone = false) {
    // Whoever typed the code has it.
    await this.reopen(async (header) => [await C.openWithRecovery(header, code), C.keepPaper(header)], newPassword, backup, alone);
  }
  async recoverWithSpare({ id, answers }: SpareAnswer, newPassword: string, backup?: string, alone = false) {
    await this.reopen(async (header) => [await C.openWithSpare(header, id, answers.map(fromBase64)), header], newPassword, backup, alone);
  }

  private async reopen(open: (header: C.Header) => Promise<[Bytes, C.Header]>, newPassword: string, backup?: string, alone?: boolean) {
    const problem = checkMaster(newPassword);
    if (problem) throw new Error(problem);
    await this.run(async () => {
      const container = backup
        ? C.parseContainer(backup)
        : (await this.localContainer()).container;
      const header = C.parseHeader(container);
      if (backup && (await this.store.get("vault"))) {
        const own = (await this.localContainer()).header;
        if (own.vaultId !== header.vaultId)
          throw new Error("This browser holds a different vault.");
        // It would bring an old key back, or throw away what only this device has.
        if ((header.keyAt ?? 0) !== (own.keyAt ?? 0))
          throw new Error("That backup has another key of this vault than this browser. Open the vault that is here, and connect this device again in Settings, Sync.");
      }
      const [key, next] = await open(header);
      const vault = await C.unsealVault<V.Vault>(container, key);
      if (alone) leaveSync(vault);
      await this.relock(vault, newPassword, next, key);
      await this.enter(key);
    });
    this.entered();
    await this.note({ by: "you", did: "changed", what: "master" });
  }

  // Windows Hello is enough for this one and the next. Whoever comes in with it every day
  // may well have forgotten the password.
  async changePassword(proof: Proof, next: string) {
    const problem = checkMaster(next);
    if (problem) throw new Error(problem);
    await this.prove(proof);
    await this.run(async () =>
      this.relock(structuredClone(await this.open()), next, this.header!, this.key!),
    );
    await this.note({ by: "you", did: "changed", what: "master" });
  }

  async newRecoveryCode(proof: Proof): Promise<Kit> {
    await this.prove(proof);
    await this.note({ by: "you", did: "exported", what: "recovery" });
    const kit = await this.run(async () => {
      const vault = await this.open();
      const { header, recoveryCode } = await C.rewrapRecovery(this.header!, this.key!);
      await this.persist(vault, {}, header);
      await this.changedForSync();
      return { recoveryCode, ...C.codeOf(header), opened: await this.session.get<string>("opened") };
    });
    this.hooks.changed?.();
    return kit;
  }

  // --- Another key for the whole vault ----------------------------------------------------

  // For the day somebody may have an old copy and what opened it. A new password or a new code only
  // changes a lock: the key behind it stays, and so do the secret key, the inbox and the token that
  // are in that copy. Here all of them are new at once. GitHub is asked first, while this device can
  // still lock at any moment. Then everything changes in one step, or nothing does.
  async renew(password: string, token = "", told: Told = {}): Promise<Kit | Doubt> {
    // Read before the password is checked. One that changes in between, here or with a sync, is seen
    // below. Else the vault would silently go back to the one that was just typed.
    const [own, opened] = await this.run(async () => [{ vault: await this.open(), key: this.key!, header: this.header! }, await this.session.get<string>("opened")] as const);
    await this.prove({ password });
    const shared: Taken | Doubt = await this.takeOver(own, token.trim(), told).catch((error) => {
      if (error instanceof DoubtError) return error.doubt;
      throw error;
    });
    if ("doubt" in shared) return shared;
    const keys = await C.createKeys(password, this.hooks.kdf, own.header);
    const opens = await Promise.all([C.openWithPassword(keys.header, password, keys.secretKey), C.openWithRecovery(keys.header, keys.recoveryCode)]);
    if (!opens.every((key) => same(key, keys.vaultKey))) throw new Error(UNSURE);
    const kit = await this.run(async () => {
      await this.open();
      // Whoever opened it again since then does not wait for this any more.
      if ((await this.session.get<string>("opened")) !== opened) throw new LockedError();
      if (!same(this.key!, own.key) || this.header!.password.ct !== own.header.password.ct || textOf(this.vault!.sync) !== textOf(own.vault.sync))
        throw new Error("What opens this vault has just changed somewhere else, so nothing changed here. Try again.");
      // What waits there is sealed for the old inbox, which is gone after this.
      await this.drainInbox();
      await this.drainUses();
      const now = await this.open(); // with everything that was saved here meanwhile
      const vault = shared.theirs ? V.mergeVaults(now, contentOf(shared.theirs)) : structuredClone(now);
      if (told.notMyRepo) leaveSync(vault);
      delete vault.sync;
      if (shared.sync) {
        vault.sync = { ...shared.sync, at: Date.now() };
        keepToken(vault, vault.sync);
      } else if (now.sync && !told.notMyRepo) vault.sync = { repo: now.sync.repo, token: "", off: true, at: 0 }; // 0: not since this key
      Object.assign(vault, { inboxPrivate: keys.inboxPrivate, secretKey: toBase64(keys.secretKey), former: withFormer(own.key, now) });
      const row = place(vault, { by: "you", did: "changed", what: "vault" })!;
      await this.exchange(vault, keys.header, keys.vaultKey, addUse(await this.uses(), row));
      return { recoveryCode: keys.recoveryCode, ...C.codeOf(keys.header), opened };
    });
    this.hooks.changed?.();
    if (shared.sync) void this.syncNow(true).catch(() => undefined); // the code is on the screen before that is done
    return kit;
  }

  // The part of it that asks GitHub, and changes nothing here. A device that still has an old token
  // would go on under the old key, and whoever has that key reads what it saves. So no old token may
  // get to the file any more. What other devices left in there comes along.
  private async takeOver(own: Own, token: string, { notMyRepo, notMyFile, notMine = [], allGone }: Told): Promise<Taken | Doubt> {
    if (!own.vault.sync) return {};
    const { repo, off } = own.vault.sync;
    const old = tokensOf(own.vault);
    const places = (theirs?: V.Vault) => [notMyRepo ? "" : repo, ...V.formerRepos(repo, own.vault.sync!.before, theirs?.sync?.before).filter((one) => !notMine.includes(one))];
    if (off || notMyRepo) {
      await this.mustBeGone(places(), old, "", allGone);
      return {};
    }
    if (!token) throw new Error("Paste the new token first.");
    const target = new GitHubFile(repo, token);
    const sync = { repo, token, ...(await target.inspect()) };
    await this.mustBeGone(places(), old, token, allGone);
    for (let attempt = 0; attempt < 5; attempt++) {
      const remote = await target.read();
      const { header = own.header, vault: found, old: past } = remote ? await openShared(remote, own) : {};
      const theirs = past ? undefined : found;
      const moved = theirs && movedFrom(repo, V.mergeVaults(own.vault, theirs));
      if (remote && !notMyFile && (!found || moved)) return moved ? { doubt: "moved", repo: moved } : { doubt: "key" };
      if (theirs) await this.mustBeGone(places(theirs), [...new Set([...old, ...tokensOf(theirs)])], token, allGone);
      // The same goes back, still behind the old key. That shows that the token can write, and that
      // nobody wrote after this was read. Where there is nothing to give back, it is an empty vault.
      const back = await C.sealVault(theirs ? header : own.header, own.key, theirs ?? V.emptyVault(own.vault.inboxPrivate));
      try {
        await target.write(back, remote?.sha);
        return { sync, theirs };
      } catch (error) {
        if (!(error instanceof ConflictError)) throw error;
      }
    }
    throw new Error("Other devices keep saving. Nothing has changed. Try again in a minute.");
  }

  // GitHub has to say of each token that it does not get there. One that it does not know is not
  // asked about twice: whoever comes with many of those is shut out for a while. So whoever has to
  // try again goes on from there. The first repository is the one in use, the others are of before.
  // Without the first one, because it is not theirs, nobody has to wait for an answer of GitHub: that
  // is the way out for whoever gets none.
  private async mustBeGone([repo, ...before]: string[], tokens: string[], fresh = "", allGone = false) {
    if (tokens.includes(fresh)) throw new Error("This vault has had that token before, so old copies hold it too. Make a new one on GitHub.");
    // Nobody has had that many. Whoever says that all are deleted is believed, but for the one in use.
    if (allGone) [before, tokens] = [[], tokens.slice(0, 1)];
    const many = { tokens: tokens.length, repos: before.length };
    if (many.tokens > 50 || many.repos > 5) throw new DoubtError({ doubt: "many", many }, "What is in that repository names more old tokens or repositories than CTRL can ask GitHub about, so somebody else wrote there. Turn on sync with a new one instead.");
    const known = (await this.session.get<Record<string, number>>("gone")) ?? {};
    for (const token of tokens) {
      const mark = await hex("SHA-256", token);
      if (Date.now() - (known[mark] ?? 0) < 60 * MINUTE) continue;
      for (const one of [repo!, ...before].filter(Boolean)) {
        const reaches = await new GitHubFile(one, token).reaches().catch(async (error) => {
          if (!(error instanceof TokenError)) {
            if (!repo) return false;
            throw new Error("GitHub did not say whether an old token still works, so nothing has changed. Wait a few minutes and try again.");
          }
          known[mark] = Date.now();
          await this.session.set({ gone: known });
        });
        if (reaches === undefined) break; // it gets nowhere any more
        if (reaches && one !== repo) throw new DoubtError({ doubt: "before", repo: one }, `An old token still works for ${one}, where this vault was synced before. Delete that token on GitHub and try again. If that repository is not yours, turn on sync with a new one instead.`);
        if (reaches) throw new Error("An old token still works, so nothing has changed. Delete every token on GitHub that was made for CTRL, except the new one, and try again.");
      }
    }
  }

  // Runs inside `run`. Puts the vault behind another key, and with it everything here that hangs on
  // the old one. It has to open and to be whole before anything is written, and then it is one step:
  // whatever stops CTRL, the vault is the old one or the new one, and the same password opens it.
  private async exchange(vault: V.Vault, header: C.Header, key: Bytes, uses: Use[]) {
    const rows = tidyUses(uses);
    const log = await C.sealLog(key, rows);
    if (textOf(await C.openLog(key, log)) !== textOf(rows)) throw new Error(UNSURE);
    const { at } = (await this.store.get<SyncState>("syncState")) ?? {};
    const synced = vault.sync && !vault.sync.off ? { dirty: true, syncState: { at } } : { dirty: false, syncState: null };
    await this.persist(vault, { secretKey: vault.secretKey, log, inbox: [], uses: [], device: null, ...synced }, header, key, true);
    await this.keepOpen(key);
    await this.session.remove("sealed", "sealedUses");
  }

  // Asks for the master password again before showing anything that matters.
  private async confirm(password: string) {
    const { header } = await this.localContainer();
    await C.openWithPassword(header, password, await this.secretKey());
  }

  // A click can come from a program, this cannot. What the person gives has to open
  // the very key that is in use.
  async prove(proof?: Proof | null) {
    const { password = "", prf = "", code = "" } = (proof ?? {}) as { password?: string; prf?: string; code?: string };
    const device = prf ? await this.store.get<DeviceUnlock>("device") : undefined;
    let key: Bytes | undefined;
    if (password) key = await C.openWithPassword((await this.localContainer()).header, password, await this.secretKey());
    else if (device) key = await C.openWithDevice(device.box, fromBase64(prf)).catch(() => undefined);
    else if (code) key = await C.openWithRecovery((await this.localContainer()).header, code);
    await this.run(() => this.open());
    if (!key || toBase64(key) !== toBase64(this.key!)) throw new C.WrongKeyError();
  }

  // From then on it proves as much as the password does. So whoever only sits down at an open
  // vault, and knows the PIN of Windows, must not be able to turn it on.
  async enableDevice(id: string, salt: string, prf: string, proof?: Proof | null) {
    await this.prove(proof);
    await this.run(async () => {
      await this.open();
      const box = await C.wrapForDevice(this.key!, fromBase64(prf));
      await this.store.set({ device: { id, salt, box } satisfies DeviceUnlock });
    });
    await this.note({ by: "you", did: "changed", what: "device" });
    this.hooks.changed?.();
  }

  // Whoever comes in with it every day may have forgotten the password, and would lock themselves
  // out with one click. So this asks for the password, and nothing else will do.
  async disableDevice(password: string) {
    await this.prove({ password });
    await this.store.remove("device");
    this.hooks.changed?.();
  }

  // Works while locked, and for a backup file from another computer.
  sparesIn = async (vault: unknown): Promise<Spares> => viewSpares(C.parseHeader(C.parseContainer(vault)));

  // Whoever passes by an open vault must not leave a key of their own in it, so this takes
  // more than a click.
  async addSpare({ id, answers }: SpareAnswer, { name, via }: { name: string; via: string[] }, proof?: Proof | null) {
    await this.prove(proof);
    if (!id || !answers.length) throw new Error("The phone gave no key.");
    await this.changeHeader((header) => C.addSpare(header, this.key!, id, { name: name.slice(0, 60), via: via.slice(0, 6) }, answers.map(fromBase64)));
    await this.note({ by: "you", did: "exported", what: "spare" });
  }
  async removeSpare(id: string, proof?: Proof | null) {
    await this.prove(proof);
    await this.changeHeader((header) => C.dropSpare(header, id));
    await this.note({ by: "you", did: "changed", what: "spare" });
  }
  // CTRL shows a recovery code once and keeps none. So only the person knows whether they
  // have it, and until they say so CTRL reminds them. They say it about one code: a sheet
  // whose code was replaced since then opens nothing.
  async keptCode(mark: string) {
    await this.changeHeader((header) => {
      if (header.recovery.iv !== mark) throw new Error("A newer code has replaced that one. Look at the date again.");
      return C.keepPaper(header);
    });
  }
  private async changeHeader(change: (header: C.Header) => C.Header | Promise<C.Header>) {
    await this.run(async () => {
      const vault = await this.open();
      await this.persist(vault, {}, await change(this.header!));
      await this.changedForSync();
    });
    this.hooks.changed?.();
  }
  async trySpare({ id, answers }: SpareAnswer) {
    const key = await this.run(async () => (await this.open(), C.openWithSpare(this.header!, id, answers.map(fromBase64))));
    if (toBase64(key) !== toBase64(this.key!)) throw new C.WrongKeyError("That key does not open this vault.");
  }

  async erase(password: string) {
    await this.confirm(password);
    await this.lock();
    await this.setSettings({ bridge: 0 }); // whoever starts anew decides about AIs anew
    await this.run(() =>
      this.store.remove(
        "vault", "rev", "secretKey", "inboxKey", "inbox", "device", "due", "wasting", "dirty", "syncState", "log", "uses", "breaches", "watched",
      ),
    );
    this.hooks.changed?.();
  }

  // --- Items ------------------------------------------------------------------

  item(id: string): Promise<V.OpenItem> {
    return this.run(async () => {
      const item = (await this.open()).items[id];
      if (!item) throw new Error("This entry no longer exists.");
      const { codes, ...rest } = item;
      return { ...structuredClone(rest), ...(codes && { codes: viewAll(item) }) };
    });
  }

  async code(id: string) {
    const totp = parseTotp((await this.item(id)).totp);
    return totp ? totpCode(totp) : null;
  }

  // `opened` is the entry as the editor got it from `item`. What changed since then
  // stays, as if the editor had been another device.
  save(draft: V.Draft, id?: string, opened?: Omit<V.Item, "codes">): Promise<string> {
    return this.mutate((vault) => {
      const now = id ? vault.items[id] : undefined;
      if (!now) return V.saveItem(vault, draft, id).id;
      if (!opened && (draft.updatedAt ?? now.updatedAt) < now.updatedAt)
        throw new Error("This entry changed while it was open. Open it again.");
      if (opened) vault.items[now.id] = opened;
      const edited = V.saveItem(vault, draft, now.id);
      if (opened) vault.items[now.id] = V.mergeItem(edited, now);
      return now.id;
    });
  }

  patch(id: string, change: Partial<V.Item>): Promise<void> {
    return this.mutate((vault) => {
      const old = vault.items[id];
      if (!old) throw new Error("This entry no longer exists.");
      V.saveItem(vault, { ...old, ...change }, id);
    });
  }

  // When a second password turned up: keep one, drop the question.
  resolve(id: string, secret: string): Promise<void> {
    return this.mutate((vault) => {
      const old = vault.items[id];
      if (!old) throw new Error("This entry no longer exists.");
      const item = V.saveItem(vault, { ...old, secret }, id);
      item.history = item.history?.map(({ from: _, ...old }) => old);
      item.updatedAt++;
    });
  }

  trash = (id: string) => this.mutate((vault) => V.trashItem(vault, id));
  restore = (id: string) => this.mutate((vault) => V.restoreItem(vault, id));
  purge = (id: string) => this.mutate((vault) => V.purgeItem(vault, id));
  emptyTrash = () =>
    this.mutate((vault) => {
      for (const item of Object.values(vault.items))
        if (item.deletedAt) V.purgeItem(vault, item.id);
    });

  used = (id: string) =>
    this.mutate(
      (vault) => {
        if (vault.items[id]) vault.items[id].usedAt = Date.now();
      },
      { push: false },
    );

  // The person has read the name and says that it is theirs. By then a page can have another one.
  keepFound = (origin: string, username = "") =>
    this.mutate((vault) => {
      const found = V.openFound(vault).find((f) => f.origin === origin);
      if (!found) throw new Error("This suggestion is gone.");
      if ((found.username ?? "") !== username) throw new Error("The site shows another name now. Look at it again.");
      if (found.kept) return V.saveItem(vault, { ...vault.items[found.kept]!, username: found.username }, found.kept).id;
      return V.saveItem(vault, {
        kind: "login",
        title: nameOf(found.origin),
        url: found.origin,
        username: found.username,
        noAgents: V.staysClosed(vault, found.origin),
        source: V.FOUND,
        tags: [],
      }).id;
    });

  dismissFound = (origin: string) =>
    this.mutate((vault) => {
      for (const found of Object.values(vault.found))
        if (found.origin === origin) found.dismissed = true;
    });

  // --- Projects -----------------------------------------------------------------------

  // Most pages are known already, and then nothing is written.
  notePlace = (seen: Omit<V.Sighting, "at">): Promise<void> =>
    this.run(async () => {
      const vault = structuredClone(await this.open());
      if (!V.notePlace(vault, { ...seen, at: Date.now() })) return;
      await this.persist(vault);
      await this.changedForSync();
      this.hooks.changed?.();
    });
  dismissPlaces = (places: string[]) => this.mutate((vault) => V.dismissPlaces(vault, places));
  // All in one step, and so in one upload. Returns their ids.
  keepProjects = (list: ProjectDraft[]): Promise<string[]> => this.mutate((vault) => list.map((project) => V.keepProject(vault, project)));
  // Which entry has each of these keys now, for those that CTRL knows.
  whoHas = (keys: string[]): Promise<Record<string, string>> =>
    this.run(async () => {
      const mine = new Map(V.live(await this.open()).flatMap(({ id, secret }) => (secret ? [[secret, id]] : [])));
      return Object.fromEntries(keys.flatMap((key, i) => (mine.has(key) ? [[i, mine.get(key)!]] : [])));
    });
  unlink = (id: string, used: Pick<Used, "item" | "place">) => this.mutate((vault) => V.dropUse(vault, id, used));

  // --- Codes to give away -----------------------------------------------------------

  // Into a new pool, or into the one with this id.
  addCodes = (draft: V.Draft, codes: NewCode[], id?: string): Promise<Added & { id: string }> =>
    this.mutate((vault) => {
      const pool = id ?? V.saveItem(vault, draft).id;
      const result = addCodes(vault, pool, codes);
      if (!result.added.length && !result.dated && !result.told && codes.length) throw new Error("All of these codes are in CTRL already.");
      return { id: pool, ...result };
    });

  // One for each name. What another device gave a moment ago must not go out again,
  // so this looks there first, but it does not wait long for a slow network.
  async giveCodes(id: string, people: string[]): Promise<Code[]> {
    await this.askOthers();
    return this.mutate((vault) => giveCodes(vault, id, people));
  }
  private askOthers = () => Promise.race([this.syncNow().catch(() => undefined), new Promise((done) => setTimeout(done, 2500))]);

  async changeCodes(id: string, codes: string[], change: CodeChange): Promise<number> {
    if (change.given === true) await this.askOthers();
    return this.mutate((vault) => changeCodes(vault, id, codes, change));
  }

  async markCodes(id: string, list: NewCode[]): Promise<string[]> {
    await this.askOthers();
    return this.mutate((vault) => markCodes(vault, id, list));
  }

  async settleTwice(id: string, code: string): Promise<Code[]> {
    await this.askOthers();
    return this.mutate((vault) => settleTwice(vault, id, code));
  }

  // The screens know how many codes there are, not which. So the search asks here.
  findCodes = (text: string): Promise<FoundCode[]> => this.run(async () => findCodes(await this.open(), text));

  // --- Passwords CTRL made --------------------------------------------------------

  // It is in the vault before the page gets it, so no closed tab or refusing site
  // can lose it.
  make = (url: string, username?: string, who: Who = { by: "you" }): Promise<string> =>
    this.mutate(
      (vault) => {
        const secret = generatePassword();
        V.addMade(vault, url, { secret, username, at: Date.now(), by: driverIn(who) });
        return secret;
      },
      { note: { ...who, did: "made", url } },
    );

  private made(vault: V.Vault, id: string): V.Made {
    const made = vault.made?.[id];
    if (!made) throw new Error("This password is gone.");
    return made;
  }

  // To copy it. No entry has it, so the row says for which site it is.
  madeSecret = async (id: string): Promise<string> => {
    const { secret, origin, typed } = await this.run(async () => this.made(await this.open(), id));
    await this.note({ by: "you", did: "copied", what: typed ? "password" : "new", url: origin });
    return secret;
  };

  // Saves it like a login on its site: a new entry, or the new password of the
  // entry that is already there. Returns the entry's id.
  keepMade = (id: string, username?: string): Promise<string | undefined> =>
    this.mutate((vault) => {
      const { origin, secret, at, ...made } = this.made(vault, id);
      const name = username?.trim() || made.username;
      const plan = V.planCapture(vault, { type: "login", url: origin, username: name, secret, at });
      return V.applyPlan(vault, plan, at)?.id;
    });

  dismissMade = (id: string) => this.mutate((vault) => V.dropMade(vault, id));

  // --- Captures -----------------------------------------------------------------

  // What a page may add by itself. With detection off, or on a "never" site, only
  // a password CTRL made is worth a question.
  async mayCapture(event: V.Capture): Promise<"auto" | "ask" | "no"> {
    const { capture } = await this.settings();
    if (!(await this.isOpen())) return capture === "off" ? "no" : capture;
    const vault = await this.run(() => this.open());
    if (capture !== "off" && !V.isNever(vault, event.url)) return capture;
    return event.type === "login" && V.isMade(vault, event.secret) ? "ask" : "no";
  }

  // For pages: which saved logins fit, without any secret. Where no hand was seen, a project that
  // is closed to AIs has no name.
  match(url: string, hand = true) {
    return this.run(async () => {
      const vault = await this.open();
      const items = V.live(vault);
      return V.forPage(vault, url).map((item) => ({
        id: item.id,
        title: item.title,
        username: item.username ?? "",
        hasSecret: Boolean(item.secret),
        hasTotp: Boolean(item.totp),
        via: (item.via ?? []).map((v) => V.SIGN_INS[v]),
        noAgents: Boolean(item.noAgents),
        projects: projectsOf(items, item.id).filter(({ noAgents }) => hand || !noAgents).map(({ title }) => title),
      }));
    });
  }

  // Only answers for an item that belongs to the asking page, and only with what
  // this step of the login needs.
  async fill(id: string, url: string, need: Need, who: Who = { by: "you" }) {
    const result = await this.mutate(
      (vault) => {
        const item = V.forPage(vault, url).find((i) => i.id === id);
        if (!item || (who.by !== "you" && item.noAgents)) throw new Error("This login belongs to another site.");
        vault.items[id]!.usedAt = Date.now();
        return {
          username: item.username ?? "",
          secret: (need === "password" && item.secret) || "",
          totp: need === "code" ? item.totp : undefined,
        };
      },
      { push: false, note: { ...who, did: "filled", what: need, item: id, url } },
    );
    const totp = parseTotp(result.totp);
    return {
      username: result.username,
      secret: result.secret,
      code: totp ? (await totpCode(totp)).code : "",
    };
  }

  // For a command that the person allowed: its variables, and which of them must not come
  // back in what it writes. Only keys, never the password of an account.
  useKeys(wanted: { id: string; variables: Wanted["variables"] }[], note: Pick<Happening, "by" | "name" | "did" | "command">): Promise<{ keys: Record<string, string>; secrets: string[] }> {
    return this.mutate(
      (vault) => {
        const [keys, secrets]: [Record<string, string>, string[]] = [{}, []];
        for (const { id, variables } of wanted) {
          const item = vault.items[id];
          if (item?.kind !== "key" || !item.secret || item.deletedAt || V.isClosed(vault, item)) throw new Error("This key is not for programs.");
          item.usedAt = Date.now();
          for (const { name, part } of variables) {
            if (part === "key") secrets.push(item.secret);
            keys[name] = (part === "key" ? item.secret : item.username) ?? "";
          }
        }
        return { keys, secrets };
      },
      { push: false, note: [...new Set(wanted.map(({ id }) => id))].map((item) => ({ ...note, what: "key", item })) },
    );
  }

  // A password or a key itself, for an AI that the person let see it. Only while that is
  // turned on, whatever was asked before.
  async reveal(id: string, by: Pick<Happening, "by" | "name">): Promise<{ title: string; username?: string; password?: string; key?: string }> {
    const { kind } = await this.item(id);
    return this.mutate(
      async (vault) => {
        const item = vault.items[id];
        if (!(await this.settings()).showSecrets || !item?.secret || item.deletedAt || V.isClosed(vault, item)) throw new Error("This entry is not for programs.");
        item.usedAt = Date.now();
        return { title: item.title, username: item.username, [item.kind === "key" ? "key" : "password"]: item.secret };
      },
      { push: false, note: { ...by, did: "took", what: kind === "key" ? "key" : "password", item: id } },
    );
  }

  isForSync = (id: string) => this.run(async () => V.isForSync(await this.open(), this.vault?.items[id] ?? {}));

  // Which entries have this key already, or had it once.
  holders = (key: string) => this.run(async () => holdersOf(await this.open(), key));

  // A key that a program brought, after the person said yes: as a new entry, or in place of
  // the key of another one.
  keepKey(fresh: NewKey, into: string | undefined, by: { by: "program"; name: string }): Promise<{ id: string; title: string }> {
    return this.mutate(
      (vault) => {
        const { id, title } = keepNewKey(vault, fresh, { into, by: by.name });
        return { id, title };
      },
      { note: ({ id }) => ({ ...by, did: into ? "changed" : "saved", what: "key", item: id, ...(!fresh.place && { seen: true }) }) },
    );
  }

  // `renewing` is the entry somebody is making a new key for.
  plan(event: V.Capture, renewing?: string): Promise<V.Plan> {
    return this.run(async () => {
      const vault = await this.open();
      const renewal = renewing && event.type === "key" ? V.planRenewal(vault, event, renewing) : null;
      return renewal ?? V.planCapture(vault, event);
    });
  }

  outworn = (event: V.KeyEvent) =>
    this.run(async () => {
      const old = V.outworn(await this.open(), event);
      return old && { id: old.id, title: old.title };
    });

  replaceKey = (id: string, by: string): Promise<{ id: string; before: V.Item; after: V.Item }> =>
    this.mutate((vault) => {
      const before = structuredClone(vault.items[id]!);
      return { id, before, after: structuredClone(V.replaceKey(vault, id, by)) };
    });

  // Applies a capture and returns what is needed to undo it.
  apply(plan: V.Plan): Promise<{ id: string; before: V.Item | null; after: V.Item } | null> {
    return this.mutate(
      (vault) => {
        const before =
          plan.action === "update" ? structuredClone(vault.items[plan.id] ?? null) : null;
        const item = V.applyPlan(vault, plan);
        return item ? { id: item.id, before, after: structuredClone(vault.items[item.id]!) } : null;
      },
      { push: Boolean(plan.draft) },
    );
  }

  undo = (id: string, before: V.Item | null, after?: V.Item) =>
    this.mutate((vault) => V.undoItem(vault, id, before, after));

  seen = (event: V.SeenEvent) =>
    this.run(async () => {
      const vault = structuredClone(await this.open());
      if (!V.noteSeen(vault, event)) return;
      await this.persist(vault);
      await this.changedForSync();
      this.hooks.changed?.();
    });

  never = (url: string) => this.mutate((vault) => V.setNever(vault, url));
  askAgain = (site: string) => this.mutate((vault) => V.askAgain(vault, site));

  // --- Icons of sites without a logo ------------------------------------------------

  wantsIcon = (url: string) => this.run(async () => wantsIcon(await this.open(), url));

  keepIcons = (found: Record<string, string>) =>
    this.run(async () => {
      const vault = structuredClone(await this.open());
      if (!keepIcons(vault, found)) return;
      await this.persist(vault);
      this.hooks.changed?.();
    });

  // While locked: encrypt to the vault's public key and keep only that. What is
  // sealed cannot be compared, so every owner of sites gets a few places, and
  // suggestions never take one from a login. Tells whether it was kept.
  async seal(event: V.Capture): Promise<boolean> {
    const owner = parseSite(event.url)?.owner;
    if (!owner || !(await this.store.get("inboxKey"))) return false;
    const [place, places] = event.type === "seen" ? [`seen ${owner}${event.username ? " by name" : ""}`, 1] : [owner, SEALED_PER_OWNER];
    // A page can make its address as long as it likes. Only the beginning says something.
    const { origin, pathname } = new URL(event.url);
    const kept = await this.run(async () => {
      const key = (await this.store.get<string>("inboxKey"))!; // in this turn, because a new key for the vault brings another one
      const counts = (await this.session.get<Record<string, number>>("sealed")) ?? {};
      const count = counts[place] ?? 0;
      if (count >= places) return false;
      const sealed = await C.sealToInbox(key, { ...event, url: pathname.length > 1_000 ? origin : origin + pathname });
      const inbox = (await this.store.get<string[]>("inbox")) ?? [];
      await this.store.set({ inbox: [...inbox, sealed].slice(-300) });
      await this.session.set({ sealed: { ...counts, [place]: count + 1 } });
      if (await this.isOpen()) await this.drainInbox(); // it opened while this was sealed
      return true;
    });
    this.hooks.changed?.();
    return kept;
  }

  // Runs inside `run`. The captures and the empty inbox are saved in one step, so
  // none is lost and none counts twice.
  private async drainInbox() {
    const inbox = (await this.store.get<string[]>("inbox")) ?? [];
    if (!inbox.length) return;
    const { capture } = await this.settings();
    const vault = structuredClone(await this.open());
    const rows: Happening[] = [];
    for (const sealed of inbox) {
      try {
        const event = await C.openFromInbox<V.Capture>(vault.inboxPrivate, sealed);
        if (event.type === "seen") V.noteSeen(vault, event);
        else if (capture !== "off") {
          const saved = V.applySealed(vault, event, capture === "ask");
          // What somebody typed has its row already.
          if (saved && event.type === "key") rows.push({ by: event.by ?? "you", did: saved.isNew ? "saved" : "changed", what: "key", item: saved.id, url: event.url, at: event.at });
        }
      } catch (error) {
        // One damaged entry must not block the unlock or the others.
        console.warn("CTRL skipped a sealed capture:", error);
      }
    }
    await this.persist(vault, { inbox: [], ...(await this.noted(vault, ...rows)).save });
    await this.session.remove("sealed");
    await this.changedForSync();
  }

  // --- What was used, and by whom ---------------------------------------------------

  // Runs inside `run`. A log that does not open belonged to another vault.
  private async uses(): Promise<Use[]> {
    const log = await this.store.get<C.Box>("log");
    return log ? tidyUses(await C.openLog<Use[]>(this.key!, log).catch(() => [])) : [];
  }

  // Runs inside `run`. What to save, so that a row is on disk in the same step as
  // what it tells about, and the rows themselves.
  private async noted(vault: V.Vault, ...events: Happening[]): Promise<{ save: { log?: C.Box }; rows: { use: Use; first: boolean }[] }> {
    const added = events.flatMap((event) => place(vault, event) ?? []);
    if (!added.length) return { save: {}, rows: [] };
    let uses = await this.uses();
    const rows = added.map((row) => {
      const before = uses;
      uses = addUse(uses, row);
      const use = uses.at(-1)!;
      return { use, first: isFirst(before, use) };
    });
    return { save: { log: await C.sealLog(this.key!, tidyUses(uses)) }, rows };
  }

  // Returns the row, and whether a program came to this account for the first time.
  note(event: Happening): Promise<{ use?: Use; first?: boolean }> {
    return this.run(async () => {
      if (!(await this.isOpen())) return this.sealUse(event);
      const { save, rows: [row] } = await this.noted(await this.open(), event);
      if (!row) return {};
      await this.store.set(save);
      this.hooks.changed?.();
      return row;
    });
  }

  // While locked, rows wait like captures do. The first ones stay, so that nothing
  // that comes later can push them out. A site that may turn out to mean nothing
  // takes no place from one that does, and no site takes more than a few.
  private async sealUse(event: Happening) {
    const key = await this.store.get<string>("inboxKey");
    if (!key) return {};
    const { by, name, did, what, signedIn, at = Date.now() } = event;
    const [page, user] = [parseSite(event.url), event.user?.slice(0, 200)];
    const site = `${page?.owner ?? ""} `;
    // These marks are not sealed, so nobody may read a name in them.
    const mark = site + (await hex("SHA-256", JSON.stringify([key, by, name, did, what, user, page?.host, Math.floor(at / (60 * MINUTE))])));
    const marks = (await this.session.get<string[]>("sealedUses")) ?? [];
    const sealed = (await this.store.get<SealedUse[]>("uses")) ?? [];
    const vague = did === "worked" && !signedIn;
    if (marks.includes(mark) || (page && marks.filter((one) => one.startsWith(site)).length >= SEALED_USES / 10) || sealed.filter((one) => one.vague === vague).length >= SEALED_USES) return {};
    await this.store.set({ uses: [...sealed, { vague, box: await C.sealToInbox(key, { ...event, url: page?.origin, user, at }) }] });
    await this.session.set({ sealedUses: [...marks, mark] });
    return {};
  }

  private async drainUses() {
    const sealed = (await this.store.get<SealedUse[]>("uses")) ?? [];
    if (!sealed.length) return;
    const vault = await this.open();
    const events: Happening[] = [];
    for (const { box } of sealed)
      await C.openFromInbox<Happening>(vault.inboxPrivate, box).then(
        (event) => events.push(event),
        (error) => console.warn("CTRL skipped a sealed row of the log:", error),
      );
    const { save, rows } = await this.noted(vault, ...events);
    await this.store.set({ ...save, uses: [] });
    await this.session.remove("sealedUses");
    // Nobody could hear of these while CTRL was locked. Each account counts once.
    const known = new Set((await this.uses()).map(({ id }) => id));
    for (const { use, first } of rows) if (first && known.has(use.id)) this.hooks.met?.(use);
  }

  // Newest first.
  activity = (filter: Filter = {}): Promise<Use[]> =>
    this.run(async () => {
      await this.open();
      return pickUses(await this.uses(), filter);
    });

  // Somebody looked at a secret on a screen of CTRL, or copied it.
  touched = async (item: string, did: "copied" | "shown", what: What): Promise<void> => {
    await this.note({ by: "you", did, what, item });
  };

  // The person says that it was not a program. The row keeps what CTRL thought.
  itWasMe = (...ids: string[]): Promise<void> =>
    this.run(async () => {
      await this.open();
      const uses = (await this.uses()).map((use) => (ids.includes(use.id) && canBeYou(use) ? { ...use, mine: true as const } : use));
      await this.store.set({ log: await C.sealLog(this.key!, uses) });
      this.hooks.changed?.();
    });

  // One row stays, and it says that the others are gone.
  async clearActivity(password: string) {
    await this.confirm(password);
    await this.run(async () => {
      const row = place(await this.open(), { by: "you", did: "cleared" })!;
      await this.store.set({ log: await C.sealLog(this.key!, [row]) });
    });
    this.hooks.changed?.();
  }

  // --- Import and export ----------------------------------------------------------

  previewImport(drafts: V.Draft[], skipped: string[]): Promise<ImportPlan> {
    return this.run(async () => planImport(await this.open(), drafts, skipped));
  }

  runImport(drafts: V.Draft[]): Promise<number> {
    return this.mutate((vault) => applyImport(vault, planImport(vault, drafts)));
  }

  async backup(): Promise<string> {
    await this.note({ by: "you", did: "exported", what: "backup" });
    return JSON.stringify((await this.localContainer()).container);
  }

  async exportCsv(password: string): Promise<string> {
    await this.confirm(password);
    await this.note({ by: "you", did: "exported", what: "csv" });
    return this.run(async () => toCsv(await this.open()));
  }

  // --- Keys and leaks ---------------------------------------------------------------

  async checkKey(id: string): Promise<{ state: string; expires?: string | null }> {
    const item = await this.item(id);
    const check = checkFor(item);
    if (!check) throw new Error("Nobody can be asked about this key.");
    const status = await check(item.secret!);
    await this.mutate((vault) => {
      const now = vault.items[id];
      if (!now || now.secret !== item.secret) return;
      const before = now.expires ?? now.neverExpires;
      now.checkedAt = Date.now();
      if (status.state === "invalid") now.invalid = true;
      else delete now.invalid;
      if (isDate(status.expires)) {
        now.expires = status.expires;
        now.expiresFrom = "issuer";
        delete now.neverExpires;
      } else if (status.expires === null && !now.expires) now.neverExpires = true;
      now.updatedAt++; // a fact, not an edit: must not beat a real change
      if ((now.expires ?? now.neverExpires) !== before) V.touch(now, "expires");
    });
    return status;
  }

  // Whoever made a new key may know when it expires.
  async learnExpiry(id: string) {
    const item = await this.item(id);
    if (item.kind !== "key" || item.expires || !asksItself(item) || !(await this.settings()).askIssuers) return item;
    await this.checkKey(id).catch(() => undefined); // offline: only the person can tell
    return this.item(id);
  }

  // Keys the issuer can answer for that were not checked in the last week.
  async checkStaleKeys(now = Date.now()) {
    if (!(await this.settings()).askIssuers) return;
    const keys = await this.run(async () => ((await this.isOpen()) ? V.live(await this.open()).filter((i) => i.kind === "key") : []));
    // CTRL 2.0.0 also asked issuers that could not know the key. Their "no" is void.
    const wronged = keys.filter((i) => i.invalid && !checkFor(i, true)).map((i) => i.id);
    if (wronged.length)
      await this.mutate((vault) => {
        for (const id of wronged) {
          const item = vault.items[id];
          if (!item) continue;
          delete item.invalid;
          item.updatedAt++;
        }
      });
    // Where nobody answered, CTRL asks again after an hour, and after the others had their turn.
    const tried = (await this.session.get<Record<string, number>>("tried")) ?? {};
    const last = ({ id }: V.Item) => tried[id] ?? 0;
    // A rejected key is asked about again too: it may have been switched back on.
    const stale = keys.filter((i) => asksItself(i) && now - (i.checkedAt ?? 0) > 7 * DAY && Math.abs(now - last(i)) > 60 * MINUTE);
    for (const { id } of stale.sort((a, b) => last(a) - last(b)).slice(0, 10)) {
      if (!(await this.settings()).askIssuers) return; // turned off meanwhile
      tried[id] = now;
      await this.session.set({ tried });
      await this.checkKey(id).catch(() => undefined); // offline: next time
    }
  }

  // --- Leaks, with Have I Been Pwned ---------------------------------------------------

  // Only the first five characters of a hash leave the device.
  private async checkPasswords(items: V.Item[], stop: AbortSignal) {
    const hashes = new Map<string, string>();
    for (const { secret } of items)
      if (!hashes.has(secret!)) hashes.set(secret!, (await hex("SHA-1", secret!)).toUpperCase());
    const prefixes = [...new Set([...hashes.values()].map((h) => h.slice(0, 5)))];
    const counts = new Map<string, number>();
    const worker = async () => {
      for (let p = prefixes.pop(); p; p = prefixes.pop()) {
        stop.throwIfAborted(); // what nobody was asked about must not count as fine
        for (const line of (await askPwned(`https://api.pwnedpasswords.com/range/${p}`, { "Add-Padding": "true" })).split("\n")) {
          const [suffix, n] = line.trim().split(":");
          if (Number(n) > 0) counts.set(p + suffix, Number(n));
        }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    await this.run(async () => {
      const vault = structuredClone(await this.open());
      let news = false;
      for (const { id, secret } of items) {
        const item = vault.items[id];
        const count = counts.get(hashes.get(secret!)!) ?? 0;
        // The number grows by itself. Only whether there is one is worth a change.
        if (item?.secret !== secret || (item!.breached !== undefined && !item!.breached === !count)) continue;
        Object.assign(item!, { breached: count, updatedAt: item!.updatedAt + 1 });
        news = true;
      }
      if (!news) return;
      await this.persist(vault);
      await this.changedForSync();
    });
  }

  // Everybody asks the same two questions, and the answers are compared here. So
  // nobody learns where somebody has accounts.
  private async learnBreaches(now: number) {
    const ask = async (path: string) => JSON.parse(await askPwned(`https://haveibeenpwned.com/api/v3/${path}`)) as unknown;
    const old = await this.store.get<Breaches>("breaches");
    const { Name, AddedDate } = ((await ask("latestbreach")) ?? {}) as Record<string, unknown>;
    const latest = `${Name} ${AddedDate}`;
    // Older ones are corrected too, so now and then all of it comes anew.
    if (old?.latest !== latest || Math.abs(now - old.whole) > MONTH)
      await this.store.set({ breaches: { latest, whole: now, list: readBreaches(await ask("breaches")) } satisfies Breaches });
  }

  // Looks for some passwords and, if wanted, for hacked sites. What one of them
  // finds counts even if the other fails.
  private async look(wanted: (item: V.Item) => boolean, sites: boolean, now: number): Promise<number> {
    const { signal } = (this.stop = new AbortController());
    const all = await this.passwords();
    const items = all.filter(wanted);
    const [passwords, list] = await Promise.allSettled([this.checkPasswords(items, signal), sites && this.learnBreaches(now)]);
    await this.run(async () =>
      this.store.set({
        watched: {
          ...(await this.store.get<Watched>("watched")),
          ...(passwords.status === "fulfilled" && items.length === all.length && { passwords: now }),
          ...(list.status === "fulfilled" && sites && { sites: now }),
        } satisfies Watched,
      }),
    );
    this.hooks.changed?.();
    for (const one of [passwords, list]) if (one.status === "rejected") throw one.reason;
    return items.length;
  }
  private passwords = () => this.run(async () => V.live(await this.open()).filter((i) => i.kind === "login" && i.secret));

  // One look at a time, because what it saves would start the next one.
  private async alone<T>(look: () => Promise<T>): Promise<T> {
    while (this.looking) await this.looking;
    const mine = look();
    this.looking = mine.catch(() => undefined).then(() => (this.looking = undefined));
    return mine;
  }

  // Somebody pressed the button. The first time, that also turns on the watch.
  checkLeaks = (now = Date.now()): Promise<{ checked: number; leaked: number; hacked: number }> =>
    this.alone(async () => {
      if ((await this.settings()).watchLeaks === null) await this.setSettings({ watchLeaks: true });
      const checked = await this.look(() => true, true, now);
      const { items } = await this.snapshot();
      const count = (issue: V.Issue) => items.filter((i) => !i.deletedAt && i.issues.includes(issue)).length;
      return { checked, leaked: count("breached"), hacked: count("exposed") };
    });

  // By itself, when that is turned on: new passwords soon after they were saved, all
  // of them once a month, and once a day whether another site was hacked.
  async watchLeaks(now = Date.now()): Promise<void> {
    if (this.looking || now < this.rest) return;
    await this.alone(() => this.watch(now)).catch(() => {
      this.rest = now + 10 * MINUTE; // offline: later
    });
  }
  private async watch(now: number) {
    if (!(await this.settings()).watchLeaks || !(await this.isOpen())) return;
    const last = (await this.store.get<Watched>("watched")) ?? {};
    const over = (days: number, at = 0) => Math.abs(now - at) > days * DAY;
    const wanted = (item: V.Item) => item.breached === undefined || over(30, last.passwords);
    const sites = over(1, last.sites);
    if (!sites && !(await this.passwords()).some(wanted)) return;
    // What is wrong with each entry. A site that joins the list later is worth a word
    // even if only the person knows whether the password is newer, but not the many
    // old ones of the first look.
    const signs = async () =>
      (await this.snapshot()).items.flatMap((item) => {
        const { id, leak, issues, deletedAt } = item;
        const hacked = leak?.password === "yes" || (leak?.password === "maybe" && last.sites);
        const found = [issues.includes("breached") && "leaked", hacked && `${leak!.domain} ${leak!.date}`];
        return deletedAt ? [] : found.filter(Boolean).map((sign) => ({ item, sign: `${id} ${sign}` }));
      });
    const before = new Set((await signs()).map((one) => one.sign));
    try {
      await this.look(wanted, sites, now);
    } finally {
      const found = new Set((await signs()).filter((one) => !before.has(one.sign)).map((one) => one.item));
      if (found.size) this.hooks.leaked?.([...found]);
    }
  }

  // --- Sync -----------------------------------------------------------------------------

  async connectSync(repoName: string, token: string) {
    const repo = parseRepo(repoName);
    const clean = token.trim();
    const target = new GitHubFile(repo, clean);
    const { expires } = await target.inspect();
    const remote = await target.read();
    const shared = remote && await this.run(async () => {
      const vault = await this.open();
      const found = await openShared(remote, { vault, key: this.key!, header: this.header! }, "That repository already holds another vault. Join it with its setup code instead.");
      if (found.vault) return found;
      const error = this.unknown(found.header);
      // With sync off, a new key here leaves the file alone. So that would be no way out.
      if (error instanceof OtherKeyError && (!vault.sync || vault.sync.off)) throw new Error("What is in that repository has a key that this device never had. If another device of yours made it, connect this one again with a setup code from there. If not, choose another repository, or delete vault.ctrl in this one on GitHub.");
      throw error;
    });
    // Whoever has the key from before has the tokens that are in there.
    if (shared?.old) await this.mustBeGone([repo, ...V.formerRepos(repo, shared.vault!.sync?.before)], tokensOf(shared.vault!), clean);
    const secret = await this.secretKey();
    if (secret.length !== C.SECRET_KEY_BYTES)
      throw new Error("Lock CTRL and open it once with your master password. Then turn on sync.");
    await this.mutate((vault) => {
      // The vault got its key while sync was off here, so other devices can have saved more after that.
      if (shared?.old && !vault.sync?.at) Object.assign(vault, V.mergeVaults(vault, contentOf(shared.vault!)));
      const theirs = shared && !shared.old ? shared.vault! : null;
      const before = V.formerRepos(repo, vault.sync?.before, theirs?.sync?.before, vault.sync?.repo);
      const last = vault.sync?.token;
      vault.sync = { repo, token: clean, expires, at: laterSync(vault, theirs), ...(before.length && { before }) };
      vault.secretKey = toBase64(secret);
      keepToken(vault, vault.sync);
      if (last !== clean) closeToken(vault, last);
    });
    await this.syncNow(true);
  }
  // The same key, and yet it does not open: damaged.
  private unknown = (header: C.Header) => ((header.keyAt ?? 0) === (this.header!.keyAt ?? 0) ? new C.WrongKeyError() : new OtherKeyError());

  disconnectSync = () =>
    this.mutate(async (vault) => {
      leaveSync(vault);
      await this.store.remove("syncState", "dirty");
    }, { push: false });

  syncNow(loud = false): Promise<void> {
    // Somebody waits for this one, and the run in progress may have read too early.
    if (loud && this.syncing) return this.syncing.catch(() => undefined).then(() => this.syncNow(true));
    this.syncing ??= this.syncOnce(loud).then(
      async (done) => {
        this.syncing = null;
        if (done) await this.store.set({ syncState: { at: Date.now() } satisfies SyncState });
        this.hooks.changed?.();
      },
      async (error: Error) => {
        this.syncing = null;
        if (error instanceof LockedError) return;
        const last = await this.store.get<SyncState>("syncState");
        const way = error instanceof TokenError ? "token" : error instanceof OtherKeyError ? "again" : undefined;
        await this.store.set({ syncState: { at: last?.at, error: error.message, way } satisfies SyncState });
        this.hooks.changed?.();
        if (loud) throw error;
      },
    );
    return this.syncing;
  }

  private async syncOnce(loud: boolean): Promise<boolean> {
    if (!(await this.isOpen())) return false;
    const config = (await this.run(() => this.open())).sync;
    if (!config || config.off || !config.token) return false;
    // GitHub did not take this token a moment ago. It shuts out for a while whoever keeps trying.
    if (!loud && this.refused?.token === config.token && Date.now() < this.refused.until) return false;
    try {
      const done = await this.syncLoop(config);
      this.refused = undefined;
      return done;
    } catch (error) {
      const now = (await this.run(() => this.open())).sync;
      if (now?.repo !== config.repo || now.token !== config.token) return false; // another one counts since then
      if (!(error instanceof TokenError)) throw error;
      this.refused = { token: config.token, until: Date.now() + 20 * MINUTE };
      throw new TokenError("GitHub rejected the sync token. It may have expired, or this vault got a new key on another device.");
    }
  }

  private async syncLoop(config: V.SyncConfig): Promise<boolean> {
    const target = new GitHubFile(config.repo, config.token);
    await target.inspect(); // somebody can have made it public since the last time
    for (let attempt = 0; attempt < 5; attempt++) {
      const remote = await target.read();
      const push = await this.run(async () => {
        const local = await this.open();
        // Turned off or moved to another repository while this was running.
        if (!local.sync || local.sync.off || local.sync.repo !== config.repo) return "stop";
        const shared = remote && (await openShared(remote, { vault: local, key: this.key!, header: this.header! }));
        if (shared && !shared.vault) throw this.unknown(shared.header);
        // What is from before this vault got its key came along when it did. Since then only somebody
        // who still has the old key writes such a file. So nothing in it counts, and today's vault goes there.
        if (!shared || shared.old) return { container: await this.uploadable(), mark: V.fingerprint(local), locks: this.header! };
        const { header, vault: theirs } = shared as { header: C.Header; vault: V.Vault };
        const mine = this.header!;
        // The secret key belongs to the password lock that was made with it. One
        // that is damaged would shut this device too, so its lock stays there.
        const whole = fromBase64(theirs.secretKey ?? "").length === C.SECRET_KEY_BYTES;
        const next = C.mergeHeaders(mine, whole ? header : { ...header, kdf: mine.kdf, password: mine.password });
        const adopt = next.password.ct !== mine.password.ct;
        // Only a mistake of the first version uploads this. Sync stays on here.
        if (theirs.sync?.off) delete theirs.sync;
        const merged = V.mergeVaults(local, theirs);
        const moved = movedFrom(config.repo, merged);
        if (moved)
          throw new Error(`Another device moved the sync to ${moved}. If that was you, turn off sync here and connect it there. If not, delete the token on GitHub and paste a new one here.`);
        merged.secretKey = (adopt ? theirs : local).secretKey;
        V.tidy(merged);
        const mark = V.fingerprint(merged);
        if (mark !== V.fingerprint(local) || !C.sameLocks(next, mine)) {
          await this.persist(merged, adopt ? { secretKey: theirs.secretKey } : {}, next);
          this.hooks.changed?.();
        }
        const same = mark === V.fingerprint(theirs) && C.sameLocks(next, header) && header.v === V.formatOf(merged, next.spares);
        return { ...(!same && { container: await this.uploadable() }), mark, locks: next };
      });
      if (push === "stop") return false;
      if (push.container) {
        try {
          await target.write(push.container, remote?.sha);
        } catch (error) {
          if (error instanceof ConflictError) continue;
          throw error;
        }
      }
      await this.run(async () => {
        if (V.fingerprint(await this.open()) === push.mark && C.sameLocks(this.header!, push.locks)) await this.store.remove("dirty");
      });
      return true;
    }
    throw new Error("Other devices keep saving. CTRL will try again shortly.");
  }

  // What the other devices get. The header is sealed together with the rest, so another
  // number in it takes a seal of its own.
  private async uploadable() {
    const vault = await this.open();
    const v = V.formatOf(vault, this.header!.spares);
    return v === 1 ? C.parseContainer(await this.store.get("vault")) : C.sealVault({ ...this.header!, v }, this.key!, vault);
  }

  // Everything a second device needs except the master password.
  async setupCode(password: string): Promise<string> {
    await this.confirm(password);
    const { sync } = await this.run(() => this.open());
    if (!sync || sync.off) throw new Error("Turn on sync first.");
    // The other device reads the shared file, and what this code opens has to be in there.
    if (await this.store.get("dirty")) await this.syncNow(true);
    await this.note({ by: "you", did: "exported", what: "setup" });
    return C.sealSetup([sync.repo, sync.token, (await this.store.get<string>("secretKey"))!], password);
  }

  // For a new device, for one that is locked with a password which was changed on another one
  // because nobody knew it any more, and for one whose vault got a new key on another one.
  // `elsewhere`: the person has seen that the code leads to this repository, and wants to go there.
  async join(code: string, password: string, elsewhere?: string): Promise<Joined> {
    const has = Boolean(await this.store.get("vault"));
    const [name, token, secret] = (await C.openSetup(code, password)) as [string, string, string];
    const repo = parseRepo(name);
    const target = new GitHubFile(repo, token);
    await target.inspect(); // somebody can have made it public since the code was made
    const remote = await target.read();
    if (!remote) throw new Error("Nothing was synced to that repository yet.");
    const container = C.parseContainer(remote.container);
    const header = C.parseHeader(container);
    if (has && (await this.localContainer()).header.vaultId !== header.vaultId)
      throw new Error("This browser holds a different vault.");
    const secretKey = fromBase64(secret);
    const key = await C.openWithPassword(header, password, secretKey);
    const vault = await C.unsealVault<V.Vault>(container, key);
    vault.secretKey = secret; // it has just opened that lock
    const moved = movedFrom(repo, vault);
    if (moved)
      throw new Error(`The sync moved to ${moved} after that code was made. If that was you, make a new code. If not, look at Sync in the settings of your other device first.`);
    const open = await this.isOpen();
    const joined = await this.run(async (): Promise<Joined> => {
      if (has) return this.comeBack({ vault, key, header }, repo, password, elsewhere);
      await this.adopt(header, key, secretKey, vault);
      return { came: 0, hello: false };
    });
    if ("elsewhere" in joined) return joined;
    await this.store.set({ syncState: { at: Date.now() } });
    if (has && !open) this.entered();
    else this.hooks.changed?.();
    if (open) void this.syncNow();
    return joined;
  }

  // Runs inside `run`. The vault is here already, behind the key of the shared file or behind an
  // older one. What was saved only here stays. The password is the one that somebody just typed.
  private async comeBack(shared: Own, repo: string, password: string, elsewhere?: string): Promise<Joined> {
    const own = await this.localContainer();
    const open = await this.isOpen();
    if (open) await this.open();
    const typed = async () => C.openWithPassword(own.header, password, await this.secretKey()).catch(noFit);
    let mine = await openAny(own.container, [...(open ? [this.key!] : []), shared.key, ...V.formerKeys(shared.vault.former).map(fromBase64)]);
    if (!mine) {
      const key = await typed();
      if (key) mine = await openAny(own.container, [key]);
    }
    if (!mine) throw new Error("This device has a key that the other one never had. Open it here first, and connect it again in Settings, Sync.");
    if (!same(mine.key, shared.key) && had(mine.vault, shared.key) && !had(shared.vault, mine.key)) throw new Error("That code is from before this vault got its new key. Make a new one on the device that has it.");
    // An old device or an old backup has a key of this vault too. Whoever got one can put it behind a
    // password of their own, in a repository of their own. But not into the one that this device syncs
    // with. So any other one takes the password of this device as well, and a yes to its name.
    const here = mine.vault.sync?.off ? undefined : mine.vault.sync?.repo.toLowerCase();
    if (here !== repo.toLowerCase()) {
      const way = open ? "First change the master password here to the one of the other device." : "Open it with its own master password or your second key.";
      if (!(await typed())) throw new Error(`That code is for a repository which this device does not sync with. ${way}`);
      if (elsewhere?.toLowerCase() !== repo.toLowerCase()) return { elsewhere: repo };
    }
    // Only this device may know where it was synced until now, and an old token may still get there. But
    // what was known in the same repository was asked about when the vault got a new key.
    const { repo: was = repo, before } = mine.vault.sync ?? {};
    if (same(mine.key, shared.key) || was.toLowerCase() !== repo.toLowerCase()) {
      const all = V.formerRepos(repo, shared.vault.sync?.before, before, was);
      if (all.length) shared.vault.sync = { ...shared.vault.sync!, before: all };
    }
    if (same(mine.key, shared.key)) {
      const both = V.mergeVaults(mine.vault, shared.vault);
      const { sync, secretKey } = shared.vault;
      await this.persist(Object.assign(both, { sync, secretKey }), { secretKey }, C.takePassword(own.header, shared.header), shared.key);
      await this.enter(shared.key);
      return { came: news(both, shared.vault), hello: false };
    }
    const hello = Boolean(await this.store.get("device"));
    try {
      Object.assign(this, { key: mine.key, vault: null });
      await this.open();
      // What waits there is sealed for the old inbox, which is gone after this.
      await this.drainInbox();
      await this.drainUses();
      const now = await this.open();
      const both = V.mergeVaults(shared.vault, contentOf(now));
      both.former = withFormer(mine.key, shared.vault, now).filter((key) => key !== toBase64(shared.key));
      await this.exchange(both, shared.header, shared.key, await this.uses());
      return { came: news(both, shared.vault), hello };
    } catch (error) {
      if (!open) Object.assign(this, { key: null, vault: null, header: null });
      throw error;
    }
  }
}

// What screens may call. Anything not listed is refused by the message router.
export const API = [
  "snapshot", "create", "unlock", "deviceChallenge", "unlockWithDevice", "lock",
  "recover", "changePassword", "newRecoveryCode", "renew", "enableDevice", "disableDevice",
  "prove", "sparesIn", "addSpare", "removeSpare", "trySpare", "recoverWithSpare", "keptCode",
  "erase", "setSettings", "allowShowing", "movePhone", "item", "code", "save", "patch", "resolve", "trash",
  "restore", "purge", "emptyTrash", "used", "keepFound", "dismissFound", "never", "askAgain",
  "keepProjects", "unlink", "dismissPlaces", "whoHas",
  "make", "madeSecret", "keepMade", "dismissMade", "keepIcons",
  "addCodes", "giveCodes", "changeCodes", "markCodes", "settleTwice", "findCodes",
  "previewImport", "runImport", "backup", "exportCsv", "checkKey", "checkLeaks",
  "connectSync", "disconnectSync", "syncNow", "setupCode", "join",
  "activity", "touched", "itWasMe", "clearActivity",
] as const satisfies readonly (keyof Engine)[];
export type ApiName = (typeof API)[number];
export type Api = Pick<Engine, ApiName>;

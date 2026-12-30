import { describe, expect, it } from "vitest";
import { applyImport, planImport } from "../src/core/importers";
import { matchLevel, pageAt, parseSite } from "../src/core/sites";
import * as V from "../src/core/vault";
import { login } from "./helpers";

// A password goes to every address of its account. So a file may tie an address of another site to a
// password only when it knows that password, in whichever order the files come and also days apart.
const REAL = "Xy7!kLm2@pQr9";
const OLD = "Before-That-4";
const WRONG = "Wrong-Guess-1";
const CODE = "JBSWY3DPEHPK3PXP";
const OWN = "https://github.com/login";
const OTHER = "https://somewhere.example/login";
const DAY = 86_400_000;

const mine = (more: Partial<V.Draft> = {}) => login({ secret: REAL, changedAt: 100 * DAY, ...more });
const theirs = (more: Partial<V.Draft> = {}) => login({ secret: undefined, url: OWN, urls: [OTHER], source: "CSV import", ...more });
const everything = (vault: V.Vault) => JSON.stringify(vault.items);
// All that could go to a page once somebody picks it there, also after they chose between two passwords.
const open = (vault: V.Vault, url: string) =>
  V.forPage(vault, url).flatMap(({ secret, totp, history = [] }) => [secret, totp, ...history.flatMap((h) => (h.from ? h.secret : []))]);

const bring = (kept: V.Draft[], ...imports: V.Draft[][]) => {
  const vault = V.emptyVault({});
  for (const draft of kept) V.saveItem(vault, draft);
  for (const drafts of imports) applyImport(vault, planImport(vault, structuredClone(drafts)));
  return vault;
};
const inEveryOrder = (own: V.Draft, row: V.Draft) => {
  const known = { ...own, source: "Chrome import" };
  return {
    "the vault has it": bring([own], [row]),
    "the file comes first": bring([], [row, known]),
    "the file comes last": bring([], [known, row]),
    "the file comes twice": bring([], [row, known, row]),
    "the file comes a day later": bring([], [known], [row]),
    "the file came the day before": bring([], [row], [known]),
    "the file came the day before, and again": bring([], [row], [known, row], [row, known]),
  };
};

const FILES: [string, V.Draft][] = [
  ["no password", theirs()],
  ["a wrong one", theirs({ secret: WRONG })],
  ["a wrong one from long ago", theirs({ secret: WRONG, changedAt: DAY })],
  ["a wrong one from tomorrow", theirs({ secret: WRONG, changedAt: 900 * DAY })],
  ["the one from before", theirs({ secret: OLD })],
  ["the one from before, as a new one", theirs({ secret: OLD, changedAt: 900 * DAY })],
  ["the other address first", theirs({ url: OTHER, urls: [OWN] })],
  ["the other address first, and a wrong password", theirs({ url: OTHER, urls: [OWN], secret: WRONG, changedAt: DAY })],
];
const ACCOUNTS: [string, V.Draft][] = [
  ["", mine()],
  [", which has another one behind it", mine({ history: [{ secret: OLD, at: 50 * DAY }] })],
  [", with an address as its user", mine({ username: "me@mail.example" })],
  [", and a code", mine({ totp: CODE })],
];

describe("addresses that a file brings", () => {
  for (const [name, file] of FILES)
    for (const [how, own] of ACCOUNTS) {
      const row = { ...file, username: own.username };
      it(`get no password that the file does not know: ${name}${how}`, () => {
        for (const [order, vault] of Object.entries(inEveryOrder(own, row))) {
          expect(open(vault, OTHER), order).not.toContain(REAL);
          expect(open(vault, OTHER), order).not.toContain(CODE);
          expect(open(vault, OWN), order).toContain(REAL);
          for (const one of [OTHER, row.secret, own.totp]) if (one) expect(everything(vault), order).toContain(one); // nothing is lost
        }
      });
    }

  it("get none of an account without an address", () => {
    for (const [order, vault] of Object.entries(inEveryOrder(mine({ url: undefined }), theirs({ url: OTHER, urls: [] })))) expect(open(vault, OTHER), order).not.toContain(REAL);
  });

  it("get none of an account whose password comes later", () => {
    // A name alone, with a code, or also with an old password. The password comes without an address,
    // so it goes by the name as well.
    const later = mine({ url: undefined, source: "Chrome import" });
    const name = login({ url: undefined, secret: undefined });
    for (const own of [name, { ...name, totp: CODE }, { ...name, totp: CODE, history: [{ secret: REAL, at: DAY }] }])
      for (const row of [theirs({ url: OTHER, urls: [] }), theirs({ url: OTHER, urls: [], secret: WRONG })])
        for (const files of [[[row], [later]], [[row, later]], [[later, row]], [[later], [row]]]) {
          expect(open(bring([own], ...files), OTHER)).not.toContain(REAL);
          expect(open(bring([], [{ ...own, source: "Old import" }], ...files), OTHER)).not.toContain(REAL);
        }
    // And with one, as the second row of the same file.
    const code = login({ url: undefined, secret: undefined, totp: CODE });
    for (const row of [theirs(), theirs({ url: OTHER, urls: [], secret: WRONG })])
      for (const rows of [[mine({ source: "Chrome import" }), row], [row, mine({ source: "Chrome import" })]]) {
        const both = bring([code], rows);
        expect(open(both, OTHER)).not.toContain(REAL);
        expect(open(both, OWN)).toContain(REAL);
      }
  });

  it("get no code of an account without a password", () => {
    for (const [order, vault] of Object.entries(inEveryOrder(login({ secret: undefined, totp: CODE }), theirs()))) {
      expect(open(vault, OTHER), order).not.toContain(CODE);
      expect(open(vault, OWN), order).toContain(CODE);
    }
  });

  it("hold for any mix of files", () => {
    let seed = 7;
    const chance = () => {
      let t = (seed = (seed + 0x6d2b79f5) | 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const any = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)]!;
    const some = <T>(most: number, make: () => T) => Array.from({ length: Math.floor(chance() * (most + 1)) }, make);
    const sites = [OWN, "https://github.com/", "https://gist.github.com/", OTHER, "https://third.example/", undefined];
    const levelOf = (url: string, known: (string | undefined)[]) => Math.max(0, ...known.map((one) => matchLevel(one, parseSite(url)!)));
    const pagesOf = (list: V.Draft[]) => list.flatMap((one) => [one.url, ...(one.urls ?? [])]);
    const hadBy = ({ secret, history = [] }: V.Draft) => [secret, ...history.flatMap((h) => (h.from ? [] : h.secret))];
    const row = (source?: string) => {
      const pages = chance() < 0.3 ? [] : sites; // some know no address at all
      return login({
        title: any(["GitHub", "github.com", "My GitHub"]), username: any(["martin", "martin", "me@mail.example", undefined]), url: any(pages), urls: [any(pages)].flatMap((one) => one ?? []),
        secret: any([REAL, OLD, WRONG, undefined]), totp: any([undefined, undefined, CODE]), changedAt: any([undefined, DAY, 100 * DAY, 900 * DAY]), history: any([undefined, [{ secret: any([OLD, REAL]), at: DAY }]]), source,
      });
    };
    let seen = 0;
    for (let round = 0; round < 3000; round++) {
      const kept = some(1, () => any([{ ...row(), url: any([OWN, "https://gist.github.com/"]) }, { ...row(), url: undefined, urls: [], secret: undefined, totp: any([CODE, undefined]) }]));
      const imports = some(3, () => some(3, () => row("CSV import")));
      const vault = bring(kept, ...imports);
      const all = [...kept, ...imports.flat()];
      for (const item of V.live(vault)) {
        // Somebody who knew this password, or one that it has replaced, or the code, said that it goes
        // there or to another page of that site.
        const knew = all.filter((one) => (one.totp && one.totp === item.totp) || hadBy(one).some((secret) => secret && hadBy(item).includes(secret)));
        for (const url of [item.url, ...(item.urls ?? [])]) {
          if (!url || !item.secret) continue;
          expect(levelOf(url, pagesOf([...knew, ...kept])), JSON.stringify({ round, url, item, kept, imports })).toBeGreaterThan(0);
          seen++;
        }
      }
      // Nothing is lost on the way.
      const pages = pagesOf(V.live(vault));
      for (const one of all) {
        for (const value of [one.secret, one.totp]) if (value) expect(everything(vault), `${round}: ${value}`).toContain(value);
        if (one.url) expect(levelOf(one.url, pages), `${round}: ${one.url}`).toBe(3);
      }
    }
    expect(seen).toBeGreaterThan(5000);
  });
});

// A browser that was used for years has the same login from before and after the site had HTTPS.
describe("addresses without HTTPS that a file brings", () => {
  const SAFE = "https://bank.example/login";
  const BARE = "http://bank.example/login";
  const PRINTER = "http://printer.bank.example/";
  const LOCAL = "http://192.168.1.1/";
  const pagesOf = ({ url, urls = [] }: V.Draft) => [url, ...urls];
  const own = mine({ title: "Bank", url: SAFE, username: "me@mail.example" });
  const row = (more: Partial<V.Draft> = {}) => login({ title: "bank.example", url: BARE, username: "me@mail.example", secret: undefined, source: "Chrome import", ...more });

  for (const [name, file] of [["no password", row()], ["an old one", row({ secret: OLD, changedAt: DAY })], ["one from tomorrow", row({ secret: OLD, changedAt: 900 * DAY })], ["the same one", row({ secret: REAL })], ["www", row({ url: "http://www.bank.example/", secret: REAL })]] as const)
    it(`get no password that was saved with HTTPS: ${name}`, () => {
      for (const [order, vault] of Object.entries(inEveryOrder(own, file))) {
        for (const page of [BARE, "http://bank.example/", "http://any.bank.example/"]) expect(V.forPage(vault, page), `${order}: ${page}`).toEqual([]);
        expect(open(vault, SAFE), order).toContain(REAL);
        expect(V.live(vault), order).toHaveLength(1); // and nobody has it twice
        if (file.secret) expect(everything(vault), order).toContain(file.secret);
      }
    });

  it("stay an entry of their own on another part of the site, unless the file knows the password", () => {
    for (const secret of [undefined, OLD])
      for (const [order, vault] of Object.entries(inEveryOrder(own, row({ url: PRINTER, secret })))) {
        expect(open(vault, PRINTER), order).not.toContain(REAL);
        expect(V.live(vault), order).toHaveLength(2);
      }
    // The page without HTTPS that an older CTRL put into the entry does not open the site for others.
    for (const secret of [undefined, OLD]) expect(open(bring([{ ...own, urls: [BARE] }], [row({ url: PRINTER, secret })]), PRINTER)).not.toContain(REAL);
    // Nor does one that the person put there, or a file that knew the password.
    for (const secret of [undefined, OLD]) {
      const vault = bring([{ ...own, urls: [PRINTER] }], [row({ url: "http://old.bank.example/", secret })]);
      expect(open(vault, "http://old.bank.example/")).not.toContain(REAL);
      expect(open(vault, PRINTER)).toContain(REAL);
    }
    for (const [order, vault] of Object.entries(inEveryOrder(own, row({ url: PRINTER, secret: REAL })))) {
      expect(open(vault, PRINTER), order).toContain(REAL);
      expect(V.live(vault), order).toHaveLength(1);
    }
  });

  it("keep the one with HTTPS, also at another port and whichever comes first", () => {
    const [bare, safe] = ["http://nas.bank.example:5000/", "https://nas.bank.example:5001/"];
    for (const both of [[bare, safe], [safe, bare]]) {
      const vault = bring([], both.map((url) => row({ url, secret: REAL })));
      expect(V.live(vault).map(pagesOf)).toEqual([both]);
      for (const page of [bare, safe]) expect(open(vault, page), page).toContain(REAL);
      for (const page of [BARE, "http://any.bank.example/", "http://nas.bank.example/"]) expect(open(vault, page), page).toEqual([]);
    }
  });
  it("get none by way of an entry that had no password yet, whoever made it", () => {
    for (const source of [V.FOUND, undefined])
      for (const url of ["http://bank.example:8080/", "http://old.bank.example/"]) {
        const vault = bring([{ ...own, url, secret: undefined, source }], [row({ url: SAFE, secret: REAL })]);
        for (const page of [url, BARE, "http://any.bank.example/"]) expect(open(vault, page), `${source} ${url} ${page}`).not.toContain(REAL);
        expect(open(vault, SAFE)).toContain(REAL);
        expect(V.live(vault)).toHaveLength(2);
      }
    // The very same page is that one, and has HTTPS from then on.
    const same = bring([{ ...own, url: "http://bank.example/", secret: undefined, source: V.FOUND }], [row({ url: SAFE, secret: REAL })]);
    expect(V.live(same).map(pagesOf)).toEqual([["https://bank.example/"]]);
    expect(open(same, BARE)).toEqual([]);
  });

  it("of a device on the own network count where the file knows the password", () => {
    const router = { ...own, title: "Router", url: "https://192.168.1.1/" };
    const browsers = (secret: string) => Object.entries(inEveryOrder(router, row({ title: "Router", url: LOCAL, secret })));
    for (const [order, vault] of browsers(OLD)) expect(open(vault, LOCAL), order).not.toContain(REAL);
    for (const [order, vault] of browsers(REAL)) {
      expect(open(vault, LOCAL), order).toContain(REAL);
      expect(V.live(vault), order).toHaveLength(1);
    }
  });

  it("change nothing for a site that has none", () => {
    for (const vault of Object.values(inEveryOrder(mine({ url: BARE, username: "me@mail.example" }), row({ secret: OLD })))) {
      expect(open(vault, BARE)).toContain(REAL);
      expect(V.live(vault)[0]!.url).toBe(BARE);
    }
  });

  it("keep the page of the entry, and change nothing the second time", () => {
    const vault = bring([own], [row({ secret: REAL })]);
    expect(pagesOf(V.live(vault)[0]!)).toEqual([SAFE]);
    const old = bring([{ ...own, url: BARE }], [row({ url: "https://bank.example/", secret: REAL })]);
    expect(pagesOf(V.live(old)[0]!)).toEqual([SAFE]);
    // An older CTRL put both into one entry.
    const both = V.emptyVault({});
    V.saveItem(both, { ...own, urls: [BARE] });
    expect(V.forPage(both, BARE)).toEqual([]);
    applyImport(both, planImport(both, [row({ secret: REAL })]));
    expect(pagesOf(V.live(both)[0]!)).toEqual([SAFE]);
    expect(planImport(both, [row({ secret: REAL })])).toMatchObject({ add: [], fill: [], conflict: [], same: 1 });
  });

  it("stay closed to AIs with the rest of the site", () => {
    const vault = bring([{ ...own, noAgents: true }], [row({ url: PRINTER, secret: OLD }), row({ username: "ana", secret: OLD })]);
    expect(V.live(vault).map((item) => item.noAgents)).toEqual([true, true, true]);
  });

  it("hold for any mix of files", () => {
    let seed = 11;
    const chance = () => {
      let t = (seed = (seed + 0x6d2b79f5) | 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const any = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)]!;
    const some = <T>(most: number, make: () => T) => Array.from({ length: Math.floor(chance() * (most + 1)) }, make);
    const safe = [SAFE, "https://mail.bank.example/", "https://192.168.1.1/"];
    const bare = [BARE, "http://mail.bank.example/", "http://bank.example:8080/", PRINTER, LOCAL];
    const make = (from: string[], source?: string) =>
      row({
        title: any(["Bank", "bank.example"]), username: any(["me@mail.example", "me@mail.example", "martin", undefined]), url: any([...from, undefined]), urls: some(1, () => any(from)),
        secret: any([REAL, OLD, WRONG, undefined]), changedAt: any([undefined, DAY, 100 * DAY, 900 * DAY]), history: any([undefined, [{ secret: any([OLD, REAL]), at: DAY }]]), source,
      });
    const hadBy = ({ secret, history = [] }: V.Draft) => [secret, ...history.flatMap((h) => (h.from ? [] : h.secret))];
    let seen = 0;
    for (let round = 0; round < 2000; round++) {
      const kept = some(1, () => make(safe));
      const imports = some(3, () => some(3, () => make([...safe, ...bare], "Chrome import")));
      const vault = bring(kept, ...imports);
      const all = [...kept, ...imports.flat()];
      for (const url of [...bare, "http://other.bank.example/"]) {
        const page = parseSite(url)!;
        for (const item of V.forPage(vault, url)) {
          if (!item.secret) continue;
          // Somebody who knew this password, or one that it has replaced, had it for a page without HTTPS.
          const knew = all.filter((one) => hadBy(one).some((secret) => secret && hadBy(item).includes(secret)));
          // Whoever knew HTTPS on that site as well had it for exactly this page.
          const hadIt = (one: V.Draft) => {
            const both = !page.local && pagesOf(one).some((at) => at?.startsWith("https:") && matchLevel(at, { ...page, secure: true }) > 0);
            return pagesOf(one).some((at) => at?.startsWith("http:") && (both ? pageAt(parseSite(at)!) === pageAt(page) : matchLevel(at, page) > 0));
          };
          expect(knew.some(hadIt), JSON.stringify({ round, url, item, kept, imports })).toBe(true);
          seen++;
        }
      }
      for (const one of all) {
        if (one.secret) expect(everything(vault), `${round}: ${one.secret}`).toContain(one.secret);
        const page = parseSite(one.url);
        if (page) expect(V.live(vault).some((item) => pagesOf(item).some((at) => matchLevel(at, { ...page, secure: true }) === 3)), `${round}: ${one.url}`).toBe(true);
      }
    }
    expect(seen).toBeGreaterThan(1000);
  });
});

// And then somebody signs in where the site has HTTPS by now.
describe("an entry that knows a page only without HTTPS", () => {
  const SAFE = "https://bank.example/login";
  const BARE = "http://bank.example/login";
  const PRINTER = "http://printer.bank.example/";
  const NAS = "http://nas.example.org:5000/";
  const PLAIN = [BARE, "http://bank.example/", "http://www.bank.example/"];
  const ME = "me@mail.example";
  const old = (more: Partial<V.Draft> = {}) => bring([login({ title: "Bank", url: BARE, username: ME, secret: OLD, ...more })]);
  const signIn = (vault: V.Vault, url = SAFE, more: Partial<V.LoginEvent> = {}) => {
    const plan = V.planCapture(vault, { type: "login", url, username: ME, secret: REAL, at: Date.now(), ...more });
    return { ...plan, saved: V.applyPlan(vault, plan) };
  };
  const pagesOf = (vault: V.Vault) => V.live(vault).map(({ url, urls = [] }) => [url, ...urls]);
  const isSafe = (vault: V.Vault, ...more: string[]) => {
    for (const page of [...PLAIN, ...more]) expect(open(vault, page), page).not.toContain(REAL);
    expect(open(vault, SAFE)).toContain(REAL);
  };

  it("is for the page with it from the first sign-in there", () => {
    for (const vault of [old(), old({ username: undefined, secret: undefined }), old({ secret: undefined })]) {
      expect(signIn(vault).action).toBe("update");
      isSafe(vault, "http://any.bank.example/");
      expect(pagesOf(vault)).toEqual([[SAFE]]);
    }
    const nameless = old();
    signIn(nameless, SAFE, { username: undefined });
    isSafe(nameless);
    for (const ask of [false, true]) {
      const locked = old({ changedAt: DAY });
      V.applySealed(locked, { type: "login", url: SAFE, username: ME, secret: REAL, old: OLD, at: Date.now() + 1000 }, ask);
      const [item] = V.live(locked);
      expect([item!.secret, item!.history?.[0]]).toMatchObject(ask ? [OLD, { secret: REAL, from: "Noticed while locked" }] : [REAL, { secret: OLD }]);
      V.saveItem(locked, { ...item!, secret: REAL }, item!.id); // the answer, if there was a question
      isSafe(locked);
    }
    const made = old();
    V.addMade(made, SAFE, { secret: REAL, username: ME, at: Date.now() });
    signIn(made, SAFE, { fresh: true });
    isSafe(made);
  });

  it("moves there in silence when the password is still the same", () => {
    const vault = old({ secret: REAL, url: PRINTER, urls: [BARE, "http://www.bank.example/"] });
    expect(signIn(vault, `${SAFE}?from=mail`)).toMatchObject({ action: "used", saved: null });
    expect(pagesOf(vault)).toEqual([[PRINTER, SAFE]]);
    isSafe(vault);
    expect(signIn(vault).draft).toBeUndefined(); // only once
  });

  it("gets its address back when somebody takes the change back", () => {
    const vault = old();
    const [before] = structuredClone(V.live(vault));
    const { saved } = signIn(vault);
    V.undoItem(vault, before!.id, before!, structuredClone(saved!));
    expect(V.live(vault)[0]).toMatchObject({ url: BARE, secret: OLD });
  });

  it("stays as it is without HTTPS, on the own network and where somebody saved both", () => {
    const bare = old();
    signIn(bare, "http://bank.example/account");
    expect(pagesOf(bare)).toEqual([[BARE]]);
    for (const url of ["http://192.168.1.1/", "http://nas.local:5000/", "http://router/"]) {
      const device = old({ url });
      signIn(device, url.replace("http:", "https:"));
      expect(pagesOf(device)[0], url).toContain(url);
      expect(open(device, url)).toContain(REAL);
    }
    const safe = "https://nas.example.org:5001/";
    const both = old({ url: safe, urls: [NAS] });
    signIn(both, safe);
    expect(pagesOf(both)).toEqual([[safe, NAS]]);
    expect(open(both, NAS)).toContain(REAL);
    const one = old({ url: NAS });
    signIn(one, safe);
    expect(pagesOf(one)).toEqual([[safe]]);
  });

  it("is closed there after a sync as well, whoever was first", () => {
    const [here, there] = [old(), V.emptyVault({})];
    Object.assign(there, structuredClone(here));
    signIn(here);
    const [item] = V.live(there);
    V.saveItem(there, { ...item!, urls: [PRINTER] }, item!.id);
    for (const vault of [V.mergeVaults(here, there), V.mergeVaults(there, here)]) {
      isSafe(vault);
      expect(open(vault, PRINTER)).toContain(REAL);
    }
  });

  it("takes no other page of the site without it from a file that does not know the password", () => {
    const row = login({ title: "bank.example", url: PRINTER, username: ME, secret: WRONG, source: "Chrome import" });
    const vault = bring([], [login({ title: "bank.example", url: BARE, username: ME, secret: OLD, source: "Chrome import" }), row]);
    signIn(vault);
    expect(open(vault, PRINTER)).toContain(WRONG);
    expect(open(vault, PRINTER)).not.toContain(REAL);
    isSafe(vault);
  });

  it("stays apart from another page of the site with it, unless the file knows the password", () => {
    const MAIL = "https://mail.bank.example/";
    const row = (secret: string) => login({ title: "mail.bank.example", url: MAIL, username: ME, secret, source: "Chrome import" });
    for (const vault of [bring([login({ title: "Bank", url: BARE, username: ME, secret: OLD })], [row(WRONG)]), bring([row(WRONG)], [login({ title: "bank.example", url: BARE, username: ME, secret: OLD, source: "Chrome import" })])]) {
      signIn(vault, MAIL);
      expect(open(vault, MAIL)).toContain(REAL);
      expect(open(vault, BARE).filter(Boolean)).toEqual([OLD]);
    }
    expect(pagesOf(bring([login({ title: "Bank", url: BARE, username: ME, secret: OLD })], [row(OLD)]))).toEqual([[BARE, MAIL]]);
  });

  it("is one entry where the file has no page that is new to it, only another password", () => {
    for (const [url, ...urls] of [[SAFE, PRINTER], ["http://192.168.1.1/"]]) {
      const page = url!.replace("http:", "https:");
      const vault = bring([login({ title: "Bank", url, urls, username: ME, secret: OLD })], [login({ title: "", url: page, username: ME, secret: WRONG, source: "Chrome import" })]);
      expect([V.live(vault).length, open(vault, page).filter(Boolean)]).toEqual([1, [OLD, WRONG]]);
    }
  });
});

describe("one account in several files", () => {
  const only = (vault: V.Vault) => {
    expect(V.live(vault)).toHaveLength(1);
    return V.live(vault)[0]!;
  };
  it("is still one when the file knows the password", () => {
    for (const vault of Object.values(inEveryOrder(mine(), theirs({ secret: REAL })))) expect(open(vault, OTHER)).toContain(only(vault).secret);
  });
  it("is still one when the file knows it as an old one", () => {
    for (const vault of Object.values(inEveryOrder(mine(), theirs({ secret: "Newer-One-2", changedAt: 200 * DAY, history: [{ secret: REAL, at: 200 * DAY }] })))) expect(only(vault).urls).toEqual([OTHER]);
  });
  it("is still one when the file knows the code, and there is no password", () => {
    for (const vault of Object.values(inEveryOrder(login({ secret: undefined, totp: CODE }), theirs({ totp: CODE })))) expect(only(vault)).toMatchObject({ totp: CODE, urls: [OTHER] });
  });
  it("is still one when the browser has an old password of it", () => {
    const now = theirs({ secret: REAL, history: [{ secret: OLD, at: 50 * DAY }], source: "Bitwarden import" });
    const vault = bring([], [now], [login({ secret: OLD, source: "Chrome import" })]);
    expect(only(vault)).toMatchObject({ secret: REAL, urls: [OTHER] });
  });
  it("is still one with two passwords for the same site", () => {
    for (const vault of Object.values(inEveryOrder(mine(), theirs({ secret: "Newer-One-2", urls: ["https://gist.github.com/"] })))) {
      expect(only(vault).history?.some((h) => h.from) || only(vault).secret === "Newer-One-2").toBe(true);
      expect(open(vault, OWN)).toEqual(expect.arrayContaining([REAL, "Newer-One-2"]));
    }
  });
  it("gets the code of an authenticator, which knows no address", () => {
    const code = login({ url: undefined, secret: undefined, totp: CODE, source: "Two-factor import" });
    for (const vault of Object.values(inEveryOrder(mine(), code))) expect(only(vault)).toMatchObject({ secret: REAL, totp: CODE, url: OWN });
    const two = theirs({ secret: REAL, source: "Chrome import" });
    for (const files of [[[code], [two]], [[two], [code]], [[code, two]], [[two, code]]]) expect(only(bring([], ...files))).toMatchObject({ secret: REAL, totp: CODE, url: OWN, urls: [OTHER] });
  });
  it("gives no address to a code that the person wrote down, as every later password would go there", () => {
    const code = login({ url: undefined, secret: undefined, totp: CODE });
    const vault = bring([code], [mine({ source: "Chrome import" })]);
    expect(V.live(vault).map(({ url, totp }) => [url, totp])).toEqual(expect.arrayContaining([[undefined, CODE], [OWN, undefined]]));
    expect(only(bring([code], [mine({ url: undefined, source: "Chrome import" })]))).toMatchObject({ secret: REAL, totp: CODE });
    expect(only(bring([code], [mine({ totp: CODE, source: "Chrome import" })]))).toMatchObject({ secret: REAL, totp: CODE, url: OWN });
  });
  it("keeps the addresses that the person gave it, and asks about another password", () => {
    const vault = bring([mine({ urls: [OTHER] })], [login({ secret: "Newer-One-2", source: "Chrome import" })]);
    expect(only(vault)).toMatchObject({ secret: REAL, urls: [OTHER] });
    expect(only(vault).history).toEqual([expect.objectContaining({ secret: "Newer-One-2", from: expect.any(String) })]);
  });
});

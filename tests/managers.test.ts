import { describe, expect, it } from "vitest";
import { isFrom, MANAGERS, othersAmong, type Installed } from "../src/core/managers";

const OWN = "nkmdaajmncaneejhihapbamgallgcaik";
const id = (letter: string) => letter.repeat(32);
const one = (name: string, more: Partial<Installed> = {}): Installed => ({ id: id("a"), name, type: "extension", enabled: true, mayDisable: true, optionsUrl: "", ...more });
const found = (...all: Installed[]) => othersAmong(all, OWN).map(({ name }) => name);

describe("other password managers", () => {
  it("knows each by ids that a browser can give, and none twice", () => {
    const ids = MANAGERS.flatMap((it) => it.ids);
    for (const it of ids) expect(it).toMatch(/^[a-p]{32}$/);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(OWN);
    // It stands in the middle of a sentence and in front of a full stop.
    for (const { alone } of MANAGERS) if (alone) expect(alone).toMatch(/^[a-z].*[^.]$/);
  });

  it("finds one by its id, whatever it calls itself, and names it shorter", () => {
    const all = [one("Bitwarden Password Manager", { id: "nngceckbapebfimnlniiiahkandclblb" }), one("Etwas ganz anderes", { id: "mfbcdcnpokpoajjciilocoachedjkima" })];
    expect(othersAmong(all, OWN)).toEqual([
      expect.objectContaining({ name: "Bitwarden", on: true, fixed: false, settings: undefined }),
      expect.objectContaining({ name: "iCloud Passwords", known: MANAGERS[0] }),
    ]);
  });

  it("knows one from elsewhere by its name, and leaves it the name that the browser shows", () => {
    const [it] = othersAmong([one("Proton Pass: Free Password Manager")], OWN);
    expect(it).toMatchObject({ name: "Proton Pass: Free Password Manager", known: { name: "Proton Pass" } });
    expect(othersAmong([one("My Bitwarden Password Manager")], OWN)[0]!.known).toBeUndefined();
  });

  it("finds others that say what they are, and nobody else", () => {
    expect(found(one("Kee - Password Manager"), one("Secret password vault"), one("Passkeys for you"))).toEqual(["Kee - Password Manager", "Passkeys for you", "Secret password vault"]);
    expect(found(one("Keeper of tabs"), one("Password generator"), one("Show password on focus"), one("uBlock Origin"), one("Dashlane colors"))).toEqual([]);
  });

  it("knows what was brought from there, by the names that the import gives", () => {
    const from = (source?: string) => MANAGERS.filter((it) => isFrom(it, source)).map(({ name }) => name);
    for (const name of ["iCloud Passwords", "Bitwarden", "1Password", "LastPass", "Dashlane", "Proton Pass", "NordPass", "RoboForm"]) expect(from(`${name} import`)).toEqual([name]);
    expect(from("KeePass import")).toEqual(["KeePassXC"]);
    for (const other of ["Browser import", "Firefox import", ".env import", "Detected", "Bitwarden", undefined]) expect(from(other)).toEqual([]);
  });

  it("leaves out CTRL itself, apps and themes", () => {
    expect(found(one("CTRL passwords", { id: OWN }), one("Passwords", { type: "theme" }), one("Passwords", { type: "hosted_app" }))).toEqual([]);
  });

  it("says what is on, where the settings are, and what nobody can change here", () => {
    const [a, b] = othersAmong([one("B passwords", { enabled: false, mayDisable: false }), one("A passwords", { id: id("b"), optionsUrl: "chrome-extension://b/options.html" })], OWN);
    expect([a!.name, a!.on, a!.fixed, a!.settings]).toEqual(["A passwords", true, false, "chrome-extension://b/options.html"]);
    expect([b!.name, b!.on, b!.fixed, b!.settings]).toEqual(["B passwords", false, true, undefined]);
  });
});

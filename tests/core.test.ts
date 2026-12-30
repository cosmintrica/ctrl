import { describe, expect, it, vi } from "vitest";
import * as C from "../src/core/crypto";
import { addDays, daysUntil, findExpiry, isDate, parseDate, toCalendar } from "../src/core/dates";
import { asksItself, checkFor, findKey, looksRandom, readJwt, withoutKeys } from "../src/core/issuers";
import { checkMaster, generatePassword, generatePhrase, strength, strengthBits } from "../src/core/passwords";
import { cleanUrl, elsewhere, fullName, itemMatch, matchLevel, parseSite, siteName } from "../src/core/sites";
import { parseTotp, totpCode } from "../src/core/totp";
import { FAST, MASTER } from "./helpers";

const NOW = new Date(2026, 11, 27, 12);

describe("crypto", () => {
  it("opens with the password, the recovery code and the device secret", async () => {
    const k = await C.createKeys(MASTER, FAST);
    expect(await C.openWithPassword(k.header, MASTER, k.secretKey)).toEqual(k.vaultKey);
    expect(await C.openWithRecovery(k.header, k.recoveryCode)).toEqual(k.vaultKey);
    expect(await C.openWithRecovery(k.header, k.recoveryCode.toLowerCase().replace(/-/g, " "))).toEqual(k.vaultKey);
    const prf = crypto.getRandomValues(new Uint8Array(32));
    expect(await C.openWithDevice(await C.wrapForDevice(k.vaultKey, prf), prf)).toEqual(k.vaultKey);
  });
  it("rejects a wrong password, secret key or recovery code", async () => {
    const k = await C.createKeys(MASTER, FAST);
    const other = crypto.getRandomValues(new Uint8Array(32));
    await expect(C.openWithPassword(k.header, `${MASTER}x`, k.secretKey)).rejects.toThrow(C.WrongKeyError);
    await expect(C.openWithPassword(k.header, MASTER, other)).rejects.toThrow(C.WrongKeyError);
    await expect(C.openWithRecovery(k.header, C.newRecoveryCode())).rejects.toThrow(C.WrongKeyError);
  });
  it("merges the two locks of a header on their own", async () => {
    const k = await C.createKeys(MASTER, FAST);
    const old: C.Header = { ...k.header, passwordAt: undefined, recoveryAt: undefined }; // the first version
    const password = await C.rewrapPassword(old, k.vaultKey, k.secretKey, "bokari-lunefa-" + "tosemi-12");
    const { header: recovery, recoveryCode } = await C.rewrapRecovery(old, k.vaultKey);
    const merged = C.mergeHeaders(password, recovery);
    expect(C.mergeHeaders(recovery, password)).toEqual(merged);
    expect(C.mergeHeaders(merged, password)).toEqual(merged);
    expect(await C.openWithPassword(merged, "bokari-lunefa-tosemi-12", k.secretKey)).toEqual(k.vaultKey);
    expect(await C.openWithRecovery(merged, recoveryCode)).toEqual(k.vaultKey);
    // A later change by the first version moves only `at`. It may be either lock.
    const later = { ...merged, recovery: old.recovery, at: merged.at + 5 };
    expect(C.mergeHeaders(merged, later).recovery).toEqual(old.recovery);
    // Both locks changed at the same moment on two devices: one of them, everywhere the same one.
    const twin = { ...password, password: { iv: "x", ct: "zz" } };
    expect(C.mergeHeaders(password, twin).password).toEqual(C.mergeHeaders(twin, password).password);
  });
  it("detects any change to the header or the body", async () => {
    const k = await C.createKeys(MASTER, FAST);
    const box = await C.sealVault(k.header, k.vaultKey, { hello: "world" });
    expect(await C.unsealVault(box, k.vaultKey)).toEqual({ hello: "world" });
    const header = JSON.stringify({ ...k.header, at: 1 });
    await expect(C.unsealVault({ ...box, header }, k.vaultKey)).rejects.toThrow();
    const ct = (box.ct[0] === "A" ? "B" : "A") + box.ct.slice(1);
    await expect(C.unsealVault({ ...box, ct }, k.vaultKey)).rejects.toThrow();
  });
  it("refuses absurd key settings from a synced header", async () => {
    const k = await C.createKeys(MASTER, FAST);
    const header = { ...k.header, kdf: { ...k.header.kdf, m: 9_000_000 } };
    expect(() => C.parseHeader({ app: "ctrl", v: 1, header: JSON.stringify(header), iv: "", ct: "" })).toThrow();
  });
  it("seals captures that only the vault can open", async () => {
    const k = await C.createKeys(MASTER, FAST);
    const sealed = await C.sealToInbox(k.header.inbox, { secret: "hunter2" });
    expect(sealed).not.toContain("hunter2");
    expect(await C.openFromInbox(k.inboxPrivate, sealed)).toEqual({ secret: "hunter2" });
    const other = await C.createKeys(MASTER, FAST);
    await expect(C.openFromInbox(other.inboxPrivate, sealed)).rejects.toThrow();
  });
});

describe("two-factor codes", () => {
  it("matches the RFC 6238 vectors", async () => {
    const uri = `otpauth://totp/x?secret=${("GEZDGNBV" + "GY3TQOJQ").repeat(2)}&digits=8`;
    const totp = parseTotp(uri)!;
    expect((await totpCode(totp, 59_000)).code).toBe("94287082");
    expect((await totpCode(totp, 1_111_111_109_000)).code).toBe("07081804");
    expect((await totpCode(totp, 20_000_000_000_000)).code).toBe("65353130");
  });
  it("accepts plain keys and rejects nonsense", () => {
    expect(parseTotp("jbsw y3dp ehpk 3pxp")?.period).toBe(30);
    expect(parseTotp("not a key!")).toBeNull();
    expect(parseTotp("otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP")).toBeNull();
  });
});

describe("sites", () => {
  const page = (url: string) => parseSite(url)!;
  it("matches the same site and never a lookalike", () => {
    expect(matchLevel("https://github.com/login", page("https://github.com/x"))).toBe(3);
    expect(matchLevel("https://www.emag.ro", page("https://auth.emag.ro/user"))).toBe(2);
    expect(matchLevel("https://github.com", page("https://github.com.evil.ro"))).toBe(0);
    expect(matchLevel("https://github.com", page("https://evilgithub.com"))).toBe(0);
    expect(matchLevel("https://accounts.google.com", page("https://www.youtube.com"))).toBe(1);
  });
  it("keeps shared hosting accounts apart", () => {
    expect(matchLevel("https://me.github.io", page("https://other.github.io"))).toBe(0);
    expect(matchLevel("https://a.vercel.app", page("https://b.vercel.app"))).toBe(0);
  });
  it("never trusts a host that anyone can rent under a known name", () => {
    const microsoft = "https://login.live.com/";
    expect(matchLevel(microsoft, page("https://login.microsoftonline.com"))).toBe(1);
    for (const host of ["evil.westeurope.cloudapp.azure.com", "evil.azure.com", "evil.azurewebsites.net", "evil.z6.web.core.windows.net"])
      expect(matchLevel(microsoft, page(`https://${host}/login`)), host).toBe(0);
    expect(matchLevel("https://id.atlassian.com", page("https://evil.atlassian.net"))).toBe(0);
    // Virtual machines, tunnels, dynamic DNS and company portals the suffix list misses.
    for (const shared of [
      "westeurope.cloudapp.azure.com", "env.westeurope.azurecontainerapps.io", "z6.web.core.windows.net",
      "bc.googleusercontent.com", "ip.linodeusercontent.com", "vultrusercontent.com", "clients.your-server.de",
      "loca.lt", "serveo.net", "euw.devtunnels.ms", "app.github.dev", "nip.io", "go.ro", "mooo.com",
      "sharepoint.com", "eu.auth0.com", "my.salesforce.com", "atlassian.net",
    ])
      expect(matchLevel(`https://mine.${shared}/`, page(`https://evil.${shared}/`)), shared).toBe(0);
    // The very same host still matches, and the companies' own pages are untouched.
    expect(matchLevel("https://vm1.westeurope.cloudapp.azure.com/a", page("https://vm1.westeurope.cloudapp.azure.com/b"))).toBe(3);
    expect(matchLevel("https://www.wordpress.com", page("https://wordpress.com/log-in"))).toBe(3);
    expect(siteName("https://firma.atlassian.net/jira")).toBe("firma.atlassian.net");
    expect(siteName("https://portal.azure.com")).toBe("azure.com");
  });
  it("takes only real addresses for private ones", () => {
    for (const name of ["10.evil.ro", "192.168.evil.ro", "127.0.0.1.evil.ro", "172.16.evil.ro"])
      expect(parseSite(`http://${name}/`), name).toMatchObject({ local: false, site: "evil.ro" });
    for (const name of ["10.0.0.1", "192.168.1.1:8443", "127.0.0.1", "172.31.0.9", "[::1]", "[fd00::1]", "[fe80::1]", "nas.lan", "router"])
      expect(parseSite(`http://${name}/`), name).toMatchObject({ local: true, site: name });
    expect(parseSite("http://172.32.0.1/")).toMatchObject({ local: false });
  });
  it("does not offer an HTTPS login on plain HTTP", () => {
    expect(matchLevel("https://example.com", page("http://example.com"))).toBe(0);
    expect(matchLevel("https://192.168.1.1", page("http://192.168.1.1"))).toBe(0);
    expect(matchLevel("http://192.168.1.1", page("http://192.168.1.1/ui"))).toBe(3);
  });
  it("does not offer it there either when the entry has the address without HTTPS as well", () => {
    const [safe, open] = ["https://example.com/login", "http://www.example.com/login"];
    for (const entry of [{ url: safe, urls: [open] }, { url: open, urls: [safe] }, { urls: ["https://other.example.com/", open, safe] }]) {
      for (const at of ["http://example.com/", "http://www.example.com/login", "http://any.example.com/", "http://other.example.com/"]) expect(itemMatch(entry, page(at)), at).toBe(0);
      expect(itemMatch(entry, page("https://example.com/"))).toBe(3);
    }
    // What has no HTTPS at all stays, also next to another part of the site that has it.
    expect(itemMatch({ url: open }, page("http://example.com"))).toBe(3);
    expect(itemMatch({ url: safe, urls: ["http://printer.example.com/"] }, page("http://printer.example.com/ui"))).toBe(3);
    for (const at of ["http://example.com/", "http://www.example.com/"]) expect(itemMatch({ url: safe, urls: ["http://printer.example.com/"] }, page(at)), at).toBe(0);
    expect(itemMatch({ url: safe, urls: ["http://example.com:8080/"] }, page("http://example.com:8080/ui"))).toBe(3);
    expect(itemMatch({ url: "https://192.168.1.1", urls: ["http://192.168.1.1"] }, page("http://192.168.1.1"))).toBe(3);
    // But only for that very page. Whoever can answer for one of them can answer for its neighbours.
    for (const one of ["http://example.com:8080/", "http://printer.example.com/"])
      for (const at of ["http://example.com/", "http://any.example.com/", "http://example.com:81/", "http://a.printer.example.com/"]) expect(itemMatch({ url: safe, urls: [one] }, page(at)), `${one} on ${at}`).toBe(0);
    expect(itemMatch({ url: "https://google.com", urls: ["http://google.com:8080/"] }, page("http://google.ro/"))).toBe(0);
    expect(itemMatch({ url: "http://example.com:8080/" }, page("http://any.example.com/"))).toBe(2);
    expect(itemMatch({}, page("http://example.com"))).toBe(0);
  });
  it("separates local devices by port", () => {
    expect(matchLevel("https://10.0.0.5:8443", page("https://10.0.0.5:9443"))).toBe(0);
    expect(matchLevel("http://localhost:3000", page("http://localhost:3000/a"))).toBe(3);
  });
  it("says where a form leads, when that is another place", () => {
    const login = "https://emag-demo.ro/login";
    for (const same of [undefined, "", login, "https://www.emag-demo.ro/", "https://id.emag-demo.ro/session"]) expect(elsewhere(login, same), same).toBeUndefined();
    expect(elsewhere("https://login.live.com/", "https://login.microsoftonline.com/x")).toBeUndefined(); // one company
    expect(elsewhere(login, "https://evil.ro/login?from=emag-demo.ro")).toBe("evil.ro");
    expect(elsewhere(login, "https://emag-demo.ro.evil.ro/")).toBe("emag-demo.ro.evil.ro");
    expect(elsewhere(login, "http://emag-demo.ro/login")).toBe("emag-demo.ro without encryption");
    for (const program of ["mailto:a@evil.ro", "tel:1", "data:text/html,x", "not an address"]) expect(elsewhere(login, program), program).toBe("another program");
  });
  it("names a page with all of its address, on one line", () => {
    expect([fullName("https://www.emag-demo.ro/"), fullName("https://emag-demo.ro/login/")]).toEqual(["emag-demo.ro", "emag-demo.ro/login"]);
    expect(fullName("https://emag-demo.ro/?p=66")).toBe("emag-demo.ro/?p=66");
    expect(fullName("http://www.emag-demo.ro/login")).toBe("http://emag-demo.ro/login");
    expect(fullName("https://emag-demo.ro/#/login")).toBe("emag-demo.ro/#/login");
    expect(fullName("https://emag-demo.ro/a\u202eb?c=\u200bd e")).toMatch(/^emag-demo\.ro\/a%E2%80%AEb\?c=%E2%80%8Bd%20e$/);
    expect(fullName(`https://emag-demo.ro/?p=${"x".repeat(900)}`)).toHaveLength(300);
    expect(["", undefined, "about:blank"].map(fullName)).toEqual(["", "", ""]);
  });
  it("cleans typed addresses", () => {
    expect(cleanUrl("github.com")).toBe("https://github.com/");
    expect(cleanUrl("10.0.0.5:8443/ui")).toBe("https://10.0.0.5:8443/ui");
    expect(cleanUrl("https://user:" + "pass@site.com/")).toBe("https://site.com/");
    expect(cleanUrl("javascript:alert(1)")).toBeUndefined();
  });
});

describe("dates", () => {
  it("reads dates in English and Romanian", () => {
    for (const text of ["2027-03-14", "Mar 14, 2027", "14 March 2027", "14 martie 2027", "14.03.2027", "14/03/2027", "March 14th 2027"])
      expect(parseDate(text, NOW), text).toBe("2027-03-14");
    expect(parseDate("30 days", NOW)).toBe("2027-01-26");
    expect(parseDate("03/04/2027", NOW)).toBeNull(); // ambiguous
  });
  it("finds an expiry only next to the right words", () => {
    expect(findExpiry("This token expires on Sun, Mar 14 2027.", NOW)).toBe("2027-03-14");
    expect(findExpiry("Expiră la 14 mai 2027", NOW)).toBe("2027-05-14");
    expect(findExpiry("Created on Mar 14, 2027", NOW)).toBeNull();
    expect(findExpiry("Expires: never. Created Mar 14, 2027", NOW)).toBeNull();
  });
  it("counts calendar days", () => {
    expect(daysUntil("2026-12-27", NOW)).toBe(0);
    expect(daysUntil(addDays(400, NOW), NOW)).toBe(400);
    expect(isDate("2027-02-29")).toBe(false);
  });
  it("writes a calendar file", () => {
    const ics = toCalendar([{ id: "1", title: "GitHub; key", date: "2027-03-14" }], NOW);
    expect(ics).toContain("DTSTART;VALUE=DATE:20270314");
    expect(ics).toContain("SUMMARY:GitHub\\; key expires");
  });
});

describe("API keys", () => {
  const body = (n: number) => "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9dE2fG4hJ6kL8mN1pQ3rS5tU7vW9xY2zA4".slice(0, n);
  it("recognizes issuers by prefix", () => {
    const cases: Record<string, string> = {
      anthropic: `sk-ant-api03-${body(40)}`,
      openai: `sk-proj-${body(48)}`,
      github: `ghp_${body(36)}`,
      gitlab: `glpat-${body(20)}`,
      google: `AIza${body(35)}`,
      npm: `npm_${body(36)}`,
      telegram: `1234567809:AA${body(33)}`,
      supabase: `sbp_v0_${"0a1b2c3d4e".repeat(4)}`,
      stripe: `sk_org_live_${body(24)}`,
    };
    for (const [id, key] of Object.entries(cases)) {
      expect(findKey(`token: ${key} `)?.issuer.id, id).toBe(id);
      expect(findKey(`token: ${key} `)?.key).toBe(key);
    }
    expect(findKey(`github_pat_${body(22)}_${body(59)}`)?.issuer.id).toBe("github");
    expect(findKey(`AQ.${body(44)}`)?.issuer.id).toBe("google");
  });
  it("takes keys out of a text, wherever they stand in it", () => {
    const [github, openai] = [`ghp_${body(36)}`, `sk-proj-${body(48)}`];
    expect(withoutKeys(`curl -H "Authorization: Bearer ${github}" https://api.github.com?again=${github}&k=${openai}`)).toBe('curl -H "Authorization: Bearer [a key]" https://api.github.com?again=[a key]&k=[a key]');
    expect(withoutKeys("pnpm test --filter=web")).toBe("pnpm test --filter=web");
    const long = Date.now();
    withoutKeys("-eyJ-".repeat(20_000));
    expect(Date.now() - long).toBeLessThan(500);
  });
  it("ignores sample keys and ordinary words", () => {
    expect(findKey("sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxxxxxxx")).toBeNull();
    expect(findKey("AKIAIOSFODNN7EXAMPLE")).toBeNull();
    expect(findKey("risk-assessment-for-the-quarterly-report")).toBeNull();
    expect(looksRandom("a-perfectly-normal-slug-here")).toBe(false);
    expect(looksRandom("9f8b2c7d" + "1e6a4f3b0c5d")).toBe(true);
  });
  it("asks only the company that made the key", () => {
    const asked = (issuer: string, secret: string, url?: string, everywhere = true) => Boolean(checkFor({ issuer, secret, url }, everywhere));
    expect(asked("gitlab", `glpat-${body(20)}`)).toBe(true);
    expect(asked("gitlab", `glpat-${body(20)}`, "https://gitlab.com/-/user_settings/personal_access_tokens")).toBe(true);
    expect(asked("gitlab", `glpat-${body(20)}`, "https://gitlab.firma.ro/-/user_settings")).toBe(false);
    expect(asked("github", `ghp_${body(36)}`, "https://github.firma.ro/settings/tokens")).toBe(false);
    expect(asked("openai", `sk-${body(48)}`, "https://platform.moonshot.ai/console")).toBe(false);
    // Kinds of key that would only get the answer of a wrong one.
    expect(asked("anthropic", `sk-ant-admin01-${body(40)}`)).toBe(false);
    expect(asked("openai", `sk-admin-${body(40)}`)).toBe(false);
    expect(asked("cloudflare", `cfat_${body(40)}`)).toBe(false);
    expect(asked("github", `ghr_${body(36)}`)).toBe(false);
    // The web app's page rules leave only GitHub.
    expect(asked("openai", `sk-proj-${body(48)}`, undefined, false)).toBe(false);
    expect(asked("github", `ghp_${body(36)}`, undefined, false)).toBe(true);
  });
  it("asks nobody by itself about a key that may be from somewhere else", () => {
    const asks = (extra: object, secret = `glpat-${body(20)}`, issuer = "gitlab") => asksItself({ issuer, secret, ...extra }, true);
    expect(asks({})).toBe(false);
    expect(asks({ url: "https://gitlab.com/-/user_settings" })).toBe(true);
    expect(asks({ url: "https://gitlab.firma.ro/-/user_settings" })).toBe(false);
    // Once the issuer knew it, it is theirs.
    expect([asks({ checkedAt: 1 }), asks({ checkedAt: 1, invalid: true })]).toEqual([true, false]);
    // Nobody else makes keys of this shape.
    expect(asks({}, `hf_${body(34)}`, "huggingface")).toBe(true);
  });
  it("calls a key rejected only when the issuer says so", async () => {
    const answer = async (issuer: string, secret: string, status: number, json: unknown, headers = {}) => {
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify(json), { status, headers }));
      try {
        return await checkFor({ issuer, secret }, true)!(secret);
      } catch (error) {
        return (error as Error).message;
      } finally {
        vi.unstubAllGlobals();
      }
    };
    const openai = `sk-proj-${body(48)}`;
    expect(await answer("openai", openai, 401, { error: { code: "invalid_api_key" } })).toEqual({ state: "invalid" });
    expect(await answer("openai", openai, 401, { error: { code: "ip_not_authorized" } })).toContain("401");
    expect(await answer("openai", openai, 403, { error: { code: "missing_scope" } })).toEqual({ state: "ok" });
    const github = `ghp_${body(36)}`;
    expect(await answer("github", github, 401, {})).toEqual({ state: "invalid" });
    expect(await answer("github", github, 403, {})).toContain("does not let it");
    expect(await answer("github", github, 200, {}, { "github-authentication-token-expiration": "2027-03-03 21:16:09 UTC" })).toEqual({ state: "ok", expires: "2027-03-03" });
    // A web page cannot see that header, so its absence proves nothing there.
    expect(await answer("github", github, 200, {})).toEqual({ state: "ok", expires: undefined });
    vi.stubGlobal("location", { protocol: "chrome-extension:" });
    expect(await answer("github", github, 200, {})).toEqual({ state: "ok", expires: null });
    const gitlab = `glpat-${body(20)}`;
    expect(await answer("gitlab", gitlab, 200, { active: true, expires_at: "2027-01-05" })).toEqual({ state: "ok", expires: "2027-01-05" });
    expect(await answer("gitlab", gitlab, 200, { active: false })).toEqual({ state: "invalid" });
    expect(await answer("gitlab", gitlab, 403, { error: "insufficient_scope" })).toContain("does not let it");
    const cloudflare = `cfut_${body(40)}`;
    expect(await answer("cloudflare", cloudflare, 200, { result: { status: "active" } })).toEqual({ state: "ok", expires: null });
    expect(await answer("cloudflare", cloudflare, 200, { result: { status: "expired", expires_on: "2026-01-02T00:00:00Z" } })).toMatchObject({ state: "invalid" });
    expect(await answer("cloudflare", cloudflare, 200, "maintenance")).toContain("200");
  });
  it("finds a JWT, and takes no time for a text that only looks like one", () => {
    const jwt = "eyJhbGci" + "OiJIUzI1NiJ9.eyJleHAiOjE4MDAwMDAwMDB9.c2lnbmF0dXJl";
    for (const text of [jwt, `Bearer ${jwt}`, `token="${jwt}"`]) expect(findKey(text)).toMatchObject({ key: jwt, issuer: { id: "jwt" } });
    const start = performance.now();
    expect(findKey("eyJ".repeat(30_000))).toBeNull();
    expect(performance.now() - start).toBeLessThan(1_000);
  });
  it("reads the expiry inside a JWT", () => {
    expect(readJwt("eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE4MDAwMDAwMDB9" + ".c2ln")?.exp).toBe(1_800_000_000);
  });
});

describe("passwords", () => {
  it("generates strong ones", () => {
    const made = Array.from({ length: 200 }, () => generatePassword());
    expect(new Set(made).size).toBe(200);
    for (const p of made) {
      expect(p).toHaveLength(20);
      expect(strength(p)).toBe("strong");
    }
    // What CTRL itself suggests has to stand at the top of its own scale.
    for (let i = 0; i < 300; i++) expect(strength(generatePhrase())).toBe("strong");
    // Chance can also give "bababa-bababa-bababa-bababa". Then it draws once more.
    const real = crypto.getRandomValues.bind(crypto);
    let draws = 0;
    const chance = vi.spyOn(crypto, "getRandomValues").mockImplementation((out) => (++draws > 24 ? real(out) : out));
    expect(strength(generatePhrase())).toBe("strong");
    expect(draws).toBeGreaterThanOrEqual(48);
    // "Qwertyuiopa2!" has all that is asked for, and would be the first to be tried.
    const ALL = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_=+?.";
    const drawn = [..."Qwertyuiopa2!"];
    chance.mockImplementation((out) => {
      const sign = drawn.shift();
      return sign ? ((out as Uint32Array)[0] = ALL.indexOf(sign), out) : real(out);
    });
    const second = generatePassword(13);
    expect([second.length, drawn.length]).toEqual([13, 0]);
    expect(strengthBits(second)).toBeGreaterThanOrEqual(52);
    chance.mockRestore();
  });
  it("is not fooled by common tricks", () => {
    for (const p of ["parola123", "Password2024!", "P@ssw0rd1", "qwerty123", "aaaaaaaaaaaa", "Steaua1986", "12345678",
      "Casa2024!", "Ana-are-mere", "parola.mea.secreta", "casa-masa-casa-masa", "hahaha-hahaha-hahaha-hahaha", "aB3$aB3$aB3$aB3$",
      "Ana are mere!", "correct horse battery staple",
      // Along the keys, up and down, in turn, backwards, and with a name before it.
      "Mihai1234567890", "1q2w3e4r5t6y7u8i", "q1w2e3r4t5y6u7i8", "a1b2c3d4e5f6g7h8", "1qaz2wsx3edc4rfv5tgb", "!@#$%^&*()",
      "zyxwvutsrqponmlkjihgfedcba", "abcdefghijklmnopqrstuvwxyz0123456789", "1Q2W3E4R5T6Y7U8I", "aaabbbcccdddeee",
      // With Shift held down, from key to key in a crooked line, with something between the signs.
      "!QAZ@WSX#EDC$RFV", "1Q@w3E$r5T^y", "1qw23er45ty67ui8", "1 2 3 4 5 6 7 8 9 10 11 12", "abc def ghi jkl mno pqr stu vwx yz", "p-a-s-s-w-o-r-d",
      // What everybody knows.
      "January February March April", "one two three four five six", "unu doi trei patru cinci sase", "the quick brown fox jumps over the lazy dog", "3.14159265358979", "https://www.google.com",
      // Words with many consonants together, and two words written as one.
      "Girlfriend1!", "Transformers1!", "Volkswagen1!", "Frankfurt2024!", "Pittsburgh1!", "Optsprezece18!", "casafrumoasa12",
      // A word is worth no more because a well-known one is a part of it.
      "Attention1!", "Attestation1!", "Untested1!", "Beloved1!", "zqpasswordxk", "correcthorsebatterystaples",
      // Three keys and three more, and lines that go up to the right.
      "qweasdzxc123", "123qweasdzxc", "Qazwsxedcrfvtgb1", "QWEasdZXCrtyFGHvbn", "zse4xdr5cft6", "plmoknijbuhv", "qpalzmwoskxn",
      "qwertyuiop[]asdfghjkl;'zxcvbnm,./", "147258369963852741", "2026-12-31 23:59:59",
      // Signs in the place of letters, and signs between them.
      "S3cr3t2024!!", "Adm1n1strat0r!", "tr0ub4dor&3", "B4rc3l0na!99", "1+2+3+4+5+6+7+8+9", "a!b!c!d!e!f!g!h!", "[1][2][3][4][5][6]", "111222333444555666777888999",
    ]) expect([p, strength(p)]).toEqual([p, "weak"]);
    // Sentences of short words, as long as they look, are no master password.
    for (const p of ["to be or not to be", "to be or not 2 be", "2 be or not 2 be", "a fi sau a nu fi", "tu-si-eu-pe-veci", "luni marti miercuri joi vineri", "Ioana-Maria-1234567890",
      "ToBeOrNotToBe", "07700900461", "07700 900 461", "07700-900-461", "(07700)900461", "12.05.1987 14.07.1990", "campionatmondial12", "dog-cat-sun-sky-red-one"]) expect([p, checkMaster(p)]).toEqual([p, "Too easy to guess. Add another word or two."]);
    expect(strength("Martin07700900461!")).toBe("fair"); // a name and a phone number
    // Words that belong together are not as good as words that chance has put side by side.
    for (const p of ["bună-ziua-țară-frumoasă", "birthday-nightmare-landscape", "cireasa-munte-lampa-verde", MASTER]) expect([p, strength(p)]).toEqual([p, "good"]);
    for (const p of ["lepoku-labeva-fepava-laketu", "cireasamuntelampaverdepisicasoare", "Xy7!kLm2@pQr9", "x7Kq!Casa9#v", "x7Kq-9vLm-2pQr-8nTz", "שלוםעולםמהנשמעהיום"]) expect([p, strength(p)]).toEqual([p, "strong"]);
    // Dice also throw letters that look like a word. That does not make them easy to guess.
    for (const p of ["x7Kq!Casa", "tR9#dan2Vk", "8fGmuz3!Lq", "qzvkxwjhfpgt", "medkmeusexyq", "98v53c7w3tc6", "9l4lydxdc962", "HQkOdQkynixv"]) expect([p, strength(p) === "weak"]).toEqual([p, false]);
    const SIGNS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const thrown = Array.from({ length: 3000 }, () => Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => SIGNS[n % SIGNS.length]).join(""));
    expect(thrown.filter((p) => strength(p) === "weak").length).toBeLessThan(60); // about 15 are
    // Nobody waits for a page that hands over a million signs.
    const long = Array.from({ length: 1_000_000 }, (_, i) => String.fromCharCode(33 + ((i * i) % 89))).join("");
    const began = performance.now();
    expect(strength(long)).toBe("strong");
    expect(performance.now() - began).toBeLessThan(200);
  });
});

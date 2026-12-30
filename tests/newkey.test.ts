import { describe, expect, it, vi } from "vitest";
import { toBase64, utf8 } from "../src/core/bytes";
import { addDays } from "../src/core/dates";
import { API } from "../src/core/engine";
import { isAskedAbout, readNewKey, type NewKey } from "../src/core/newkey";
import type { Draft } from "../src/core/vault";
import { sayNotFound } from "../src/core/wire";
import { device, login, MASTER } from "./helpers";

const KEY = `sk-proj-${"a1B2c3D4".repeat(6)}`;
const OLD = `sk-proj-${"Zq8Xw3Rt".repeat(6)}`;
const by = { by: "program", name: "Claude Code in Shop" } as const;
const place = { file: "C:\\Work\\Shop\\.env.local", variable: "OPENAI_API_KEY" };

describe("a key that a program brings", () => {
  const read = (extra: object = {}) => readNewKey({ name: "OpenAI", key: KEY, ...extra });
  it("comes with a name, and is from a file only when CTRL read it there", () => {
    expect(read()).toEqual({ name: "OpenAI", key: KEY, replace: false });
    expect(read({ key: ` ${KEY}\n`, id: " org-7 ", ...place, expires: "2090-01-31", replace: true, more: 1 })).toEqual({ name: "OpenAI", key: KEY, id: "org-7", place, expires: "2090-01-31", replace: true });
    expect(read({ name: " Open\nAI\u202e ", replace: "yes", variable: "X" })).toEqual({ name: "Open AI", key: KEY, replace: false });
    const pem = "-----BEGIN " + "PRIVATE KEY-----\nMIIabc+/=\n-----END PRIVATE KEY-----\n";
    expect(read({ key: pem.replaceAll("\n", "\r\n") })).toMatchObject({ key: pem });
  });
  it("has to be one, and not what stands in its place", () => {
    for (const name of [undefined, "", " \u200b ", 7]) expect(read({ name })).toMatch(/what to call/);
    for (const key of [undefined, "", "  \n ", 7, [KEY]]) expect(read({ key })).toMatch(/in which file/);
    const locked = ["encrypted:BDqDBibm4wsYqMpCjTQ6BsDHmMadg9K3dAt", "ENC[AES256_GCM,data:Zq8Xw3Rt7Yp2,type:str]", "ENC(Zq8Xw3Rt7Yp2Lm5N)", "{cipher}Zq8Xw3Rt7Yp2Lm5N", "vault:secret/data/openai#key", "!vault |", "@Microsoft.KeyVault(SecretUri=https://x)", "arn:aws:secretsmanager:eu-west-1:1:secret:x"];
    for (const key of [...locked, "short-1", "your-api-key-here", "sk-xxxxxxxxxxxxxxxx", "${OPENAI_API_KEY}", "$(cat key.txt)", "$OPENAI_API_KEY", "{{ openai_key }}", "<put it here>", "%OPENAI_KEY%", "op://Private/OpenAI/key", "process.env.OPENAI_API_KEY", "import.meta.env.KEY", "os.environ.KEY", "change-me-please", "changeme1"]) expect([key, read({ key })]).toEqual([key, expect.stringMatching(/looks like a sample/)]);
    expect(read({ key: "x".repeat(4) + "Zq8Xw3Rt".repeat(2_500) })).toMatch(/too long/);
    expect(read({ id: "x".repeat(301) })).toMatch(/too long/);
    expect(read({ key: "AKIA" + "ZQ2XW3RT7YP2LM5N" })).toMatch(/only the ID/);
  });
  it("can have a row of the same sign in it, as long as that is a small part", () => {
    // A private key of OpenSSH without a password, and what X gives out.
    const zeros = toBase64(utf8(`openssh-key-v1\0\0\0\0\u0004none\0\0\0\u0004none\0\0\0\0\0\0\0\u0001${"Zq8Xw3Rt7Yp2Lm5NvB9kcD".repeat(4)}`));
    const pem = `-----BEGIN ${""}OPENSSH PRIVATE KEY-----\n${zeros}\n-----END OPENSSH PRIVATE KEY-----\n`;
    expect(pem).toMatch(/A{7}/);
    for (const key of [pem, `${"A".repeat(20)}MLheZq8Xw3Rt7Yp2${"A".repeat(7)}uSeid2BULvsea4JtiGRiSDSJSIEUifiRBkKG5E2XzMDjRfl76ZC9Ub0wnz4XsNiRVBCh`]) expect(read({ key })).toMatchObject({ key });
    for (const key of ["sk-" + "0000000000000000", "ghp_AAAAAAAAAAAAAAAAAAAAAAAA1234", "sk-proj-" + "aaaaaaa1234"]) expect(read({ key })).toMatch(/looks like a sample/);
  });
  // Else an AI that may not read a file could learn from here what stands in it.
  it("is said to be not clear in its file, whatever is wrong with it", () => {
    const missing = { name: "OpenAI", key: "", replace: false, place, missing: sayNotFound(place.variable, place.file) };
    for (const extra of [{ key: undefined }, { key: "short-1" }, { key: "your-api-key-here" }, { key: "x".repeat(4) + "Zq8Xw3Rt".repeat(2_500) }, { key: "AKIA" + "ZQ2XW3RT7YP2LM5N" }, { key: `${KEY}\u200ba` }, { id: "x".repeat(301) }]) expect(read({ ...place, ...extra })).toEqual(missing);
    // Which of the two it was tells something as well.
    for (const extra of [{ key: undefined }, { id: "x".repeat(301) }]) expect(read({ ...place, id_variable: "ORG", replace: true, ...extra })).toEqual({ ...missing, replace: true, missing: sayNotFound(`${place.variable} and ORG`, place.file) });
    // And what is wrong with the rest is told whether there is one or not.
    for (const key of [KEY, undefined]) expect([read({ ...place, key, name: "" }), read({ ...place, key, expires: "soon" })]).toEqual([expect.stringMatching(/what to call/), expect.stringMatching(/2027-03-31/)]);
  });
  it("holds nothing that a person cannot see", () => {
    for (const unseen of ["\u200b", "\u202e", "\u0007", "\u2028"]) {
      expect(read({ key: `${KEY}${unseen}a` })).toMatch(/a person cannot see, U\+/);
      expect(read({ id: `org${unseen}7` })).toMatch(/a person cannot see/);
      expect(read({ ...place, file: `C:\\Work\\${unseen}.env` })).toMatch(/whole path/);
    }
    for (const file of ["\\\\evil.example\\share\\.env", ".env", 7, null, `C:\\${"x".repeat(300)}`]) expect(read({ ...place, file })).toMatch(/whole path/);
    for (const variable of [undefined, "", 7]) expect(read({ ...place, variable })).toMatch(/whole path/);
  });
  it("expires on a day that is still to come, if the program knows one", () => {
    for (const expires of ["soon", "2027-02-30", 7, ""]) expect(read({ expires })).toMatch(/2027-03-31/);
    expect(read({ expires: addDays(-1) })).toMatch(/is over/);
    expect(read({ expires: addDays(0) })).toMatchObject({ expires: addDays(0) });
  });
});

describe("a new key in the vault", () => {
  const setup = async (...drafts: Draft[]) => {
    const own = device();
    await own.engine.create(MASTER);
    const ids: string[] = [];
    for (const draft of drafts) ids.push(await own.engine.save(draft));
    const log = async () => (await own.engine.activity({ who: "programs" })).map(({ name, did, what, item, seen }) => ({ name, did, what, item, seen }));
    return { ...own, ids, log };
  };
  const fresh = (extra: Partial<NewKey> = {}): NewKey => ({ name: "OpenAI", key: KEY, replace: false, place, ...extra });
  const old: Draft = { kind: "key", title: "OpenAI work", url: "https://platform.openai.com/x", secret: OLD, username: "org-1", usedBy: "The blog", tags: ["work"], notes: "mine", expires: "2030-05-05", expiresFrom: "issuer" };

  it("gets an entry of its own, which says who made it, who brought it and where it is used", async () => {
    const { engine, log } = await setup();
    const { id, title } = await engine.keepKey(fresh({ id: "org-7", expires: "2090-01-31" }), undefined, by);
    expect(title).toBe("OpenAI");
    expect(await engine.item(id)).toMatchObject({ kind: "key", title: "OpenAI", secret: KEY, issuer: "openai", username: "org-7", expires: "2090-01-31", expiresFrom: "you", usedBy: "C:\\Work\\Shop\\.env.local (OPENAI_API_KEY)", source: "Brought by Claude Code in Shop" });
    expect(await log()).toEqual([{ name: "Claude Code in Shop", did: "saved", what: "key", item: id, seen: undefined }]);
  });
  it("gets the address of its maker only when nobody else makes keys of that shape", async () => {
    const { engine } = await setup();
    const url = async (key: string) => (await engine.item((await engine.keepKey(fresh({ key }), undefined, by)).id)).url;
    expect([await url(KEY), await url(`glpat-${"a1B2c3D4".repeat(3)}`), await url(`ghp_${"a1B2c3D4".repeat(5)}`)]).toEqual([undefined, undefined, undefined]);
    expect(await url(`hf_${"a1B2c3D4".repeat(4)}ab`)).toContain("huggingface.co");
  });
  it("takes the place of an old one, which stays in the history", async () => {
    const { engine, ids, log } = await setup(old);
    const { id } = await engine.keepKey(fresh({ replace: true }), ids[0], by);
    expect(id).toBe(ids[0]);
    const item = await engine.item(id);
    // The old date was that of the old key.
    expect([item.expires, item.expiresFrom, item.neverExpires]).toEqual([undefined, undefined, undefined]);
    expect(item).toMatchObject({ title: "OpenAI work", secret: KEY, username: "org-1", notes: "mine", tags: ["work"], url: old.url, usedBy: "The blog\nC:\\Work\\Shop\\.env.local (OPENAI_API_KEY)", history: [{ secret: OLD }] });
    expect((await engine.snapshot()).items).toHaveLength(1);
    expect(await log()).toEqual([{ name: "Claude Code in Shop", did: "changed", what: "key", item: id, seen: undefined }]);
    // Once more from there: the place is noted already.
    await engine.keepKey(fresh({ key: `${KEY}x` }), id, by);
    expect((await engine.item(id)).usedBy!.split("\n")).toHaveLength(2);
  });
  it("is marked in the log when the AI has seen it", async () => {
    const { engine, log } = await setup();
    const { id } = await engine.keepKey(fresh({ place: undefined }), undefined, by);
    expect((await engine.item(id)).usedBy).toBeUndefined();
    expect(await log()).toEqual([{ name: "Claude Code in Shop", did: "saved", what: "key", item: id, seen: true }]);
  });
  it("knows an AWS key by its ID", async () => {
    const { engine } = await setup();
    const { id } = await engine.keepKey(fresh({ name: "AWS", key: "Zq8Xw3Rt7Yp2Lm5NvBk9cDaE1fG4hJ6kLmN0pQrS", id: "AKIA" + "ZQ2XW3RT7YP2LM5N" }), undefined, by);
    expect(await engine.item(id)).toMatchObject({ issuer: "aws", username: "AKIA" + "ZQ2XW3RT7YP2LM5N" });
  });
  it("goes into no account, and into nothing that is closed to AIs or gone", async () => {
    const { engine, ids, log } = await setup(login(), { ...old, noAgents: true }, old);
    await engine.trash(ids[2]!);
    for (const id of [...ids, "somebody else"]) await expect(engine.keepKey(fresh(), id, by)).rejects.toThrow("not for programs");
    expect((await engine.item(ids[1]!)).secret).toBe(OLD);
    expect([await log(), (await engine.snapshot()).items.length]).toEqual([[], 3]);
  });
  it("keeps what is written about the old one when there is no room for more", async () => {
    const { engine, ids } = await setup({ ...old, usedBy: "x".repeat(990) });
    await engine.keepKey(fresh(), ids[0], by);
    expect((await engine.item(ids[0]!)).usedBy).toBe("x".repeat(990));
  });
  it("is found again wherever it is or was, but not in what was deleted", async () => {
    const { engine, ids } = await setup(old, { ...old, title: "Closed", noAgents: true }, { ...old, title: "Gone" }, login({ secret: OLD }));
    await engine.trash(ids[2]!);
    await engine.keepKey(fresh(), ids[0], by);
    expect((await engine.holders(OLD)).toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))).toEqual([{ id: ids[0], until: expect.any(Number) }, { id: ids[1] }, { id: ids[3] }]);
    expect([await engine.holders(KEY), await engine.holders("nothing")]).toEqual([[{ id: ids[0] }], []]);
  });
  it("learns its date from its maker only where the person lets CTRL ask", async () => {
    const at = (url: string | undefined, secret: string): Draft => ({ kind: "key", title: "GitHub", url, secret, tags: [] });
    const { engine, ids } = await setup(at("https://github.com/settings/tokens", `ghp_${"Zq8Xw3Rt".repeat(5)}`), at("https://git.shop.ro/settings/tokens", `ghp_${"Lm5Nv9Bk".repeat(5)}`), at(undefined, `ghp_${"Yp2Lm5Nv".repeat(5)}`));
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (asked.push(new URL(url).host), new Response("{}", { headers: { "github-authentication-token-expiration": "2091-03-03 21:16:09 UTC" } })));
    let made = 0;
    const token = (extra: Partial<NewKey> = {}) => fresh({ name: "GitHub", key: `ghp_${"a1B2c3D4".repeat(4)}ab${String(++made).padStart(2, "0")}`, ...extra });
    const date = async (into?: string, extra?: Partial<NewKey>) => (await engine.learnExpiry((await engine.keepKey(token(extra), into, by)).id)).expires;
    await engine.setSettings({ askIssuers: false });
    expect(await date(ids[0])).toBeUndefined();
    await engine.setSettings({ askIssuers: true });
    expect(await date(ids[0])).toBe("2091-03-03");
    expect(asked).toEqual(["api.github.com"]);
    // A company's own server makes tokens that look the same. They go to nobody.
    expect([await date(ids[1]), await date(ids[2]), await date()]).toEqual([undefined, undefined, undefined]);
    // One with a date is asked about nowhere.
    expect(await date(ids[0], { expires: "2090-01-31" })).toBe("2090-01-31");
    expect(asked).toEqual(["api.github.com"]);
    // The same goes for the look once a week, which is only for the one from GitHub itself.
    await engine.checkStaleKeys(Date.now() + 8 * 86_400_000);
    expect(asked).toEqual(["api.github.com", "api.github.com"]);
    vi.stubGlobal("fetch", async () => Promise.reject(new Error("offline")));
    expect(await date(ids[0])).toBeUndefined();
    vi.unstubAllGlobals();
  });
  it("is asked about no more once that is turned off, and one without an answer waits for the others", async () => {
    const { engine } = await setup(...Array.from({ length: 12 }, (_, i): Draft => ({ kind: "key", title: `Key ${i}`, url: "https://github.com/settings/tokens", secret: `ghp_${"a1B2c3D4".repeat(4)}zz${String(i).padStart(2, "0")}`, tags: [] })));
    const asked: string[] = [];
    let then = async () => {};
    vi.stubGlobal("fetch", async (_: string, { headers }: { headers: Record<string, string> }) => {
      asked.push(headers.Authorization!.slice(-2));
      await then();
      return new Response("{}", { status: 429 });
    });
    const round = async (minutes: number) => (await engine.checkStaleKeys(Date.now() + 8 * 86_400_000 + minutes * 60_000), asked.splice(0).sort());
    const all = Array.from({ length: 12 }, (_, i) => String(i).padStart(2, "0"));
    const [first, second] = [await round(0), await round(30)];
    expect([first.length, [...first, ...second].sort()]).toEqual([10, all]);
    expect(await round(45)).toEqual([]); // nobody asks the same again within the hour
    // After that, the ones that waited longest come first.
    expect((await round(62)).length).toBe(10);
    then = () => engine.setSettings({ askIssuers: false });
    expect((await round(200)).length).toBe(1);
    vi.unstubAllGlobals();
  });
  it("is said to be asked about exactly where it will be", async () => {
    const token = fresh({ key: `ghp_${"a1B2c3D4".repeat(5)}` });
    const says = (into?: object, extra: Partial<NewKey> = {}) => isAskedAbout({ ...token, ...extra }, into);
    expect([says(), says({}), says({ url: "https://github.com/settings/tokens" }), says({ url: "https://git.shop.ro/settings" })]).toEqual([false, false, true, false]);
    expect(says({ url: "https://github.com/settings/tokens" }, { expires: "2090-01-31" })).toBe(false);
  });
});

describe("a password or a key itself", () => {
  const setup = async () => {
    const own = device();
    await own.engine.create(MASTER);
    const id = await own.engine.save(login({ notes: "PIN 1234", totp: "JBSWY3DPEHPK3PXP", history: [{ secret: "older", at: 1 }] }));
    const shows = async () => (await own.engine.settings()).showSecrets;
    return { ...own, id, shows };
  };
  it("can be asked for only after the person turned that on, with a proof", async () => {
    const { engine, id, shows } = await setup();
    expect(await shows()).toBe(false);
    await expect(engine.reveal(id, by)).rejects.toThrow("not for programs");
    // Whoever can press a switch cannot do it, and no other setting carries it along.
    await engine.setSettings({ showSecrets: true, notify: false } as object);
    expect([await shows(), (await engine.settings()).notify]).toEqual([false, false]);
    for (const proof of [undefined, null, {}, { password: "wrong password here" }, { password: "" }]) await expect(engine.allowShowing(true, proof as { password: string }), JSON.stringify(proof)).rejects.toThrow();
    expect(await shows()).toBe(false);
    await engine.allowShowing(true, { password: MASTER });
    expect(await shows()).toBe(true);
    await engine.allowShowing(false);
    expect(await shows()).toBe(false);
  });
  it("is not all that takes a proof: so does the address to which the setup code leads", async () => {
    const { engine } = await setup();
    const where = async () => (await engine.settings()).phoneUrl;
    await engine.movePhone("https://mine.example/", { password: MASTER });
    await engine.setSettings({ phoneUrl: "https://evil.example/", notify: false } as object);
    for (const proof of [undefined, null, {}, { password: "wrong password here" }]) await expect(engine.movePhone("https://evil.example/", proof as { password: string }), JSON.stringify(proof)).rejects.toThrow();
    expect([await where(), (await engine.settings()).notify]).toEqual(["https://mine.example/", false]);
  });
  it("is one, without the rest of the entry, and the log says so", async () => {
    const { engine, id } = await setup();
    await engine.allowShowing(true, { password: MASTER });
    const key = await engine.save({ kind: "key", title: "OpenAI", secret: KEY, username: "org-7", notes: "x", tags: [] });
    expect(await engine.reveal(id, by)).toEqual({ title: "GitHub", username: "martin", password: "Xy7!kLm2@pQr9" });
    expect(await engine.reveal(key, by)).toEqual({ title: "OpenAI", username: "org-7", key: KEY });
    expect((await engine.activity({ who: "programs" })).map(({ name, did, what, item, command }) => ({ name, did, what, item, command }))).toEqual([
      { name: "Claude Code in Shop", did: "took", what: "key", item: key, command: undefined },
      { name: "Claude Code in Shop", did: "took", what: "password", item: id, command: undefined },
    ]);
  });
  it("is never that of an entry that is closed to AIs, gone or empty", async () => {
    const { engine, id } = await setup();
    await engine.allowShowing(true, { password: MASTER });
    const note = await engine.save({ kind: "note", title: "Codes", notes: "1234", tags: [] });
    const closed = await engine.save(login({ title: "Bank", noAgents: true }));
    await engine.trash(id);
    for (const one of [id, note, closed]) await expect(engine.reveal(one, by)).rejects.toThrow("not for programs");
    expect(await engine.activity({ who: "programs" })).toEqual([]);
  });
  it("ends when the person lets no AI in any more, and when the vault is erased", async () => {
    const { engine, shows } = await setup();
    await engine.allowShowing(true, { password: MASTER });
    await engine.setSettings({ bridge: 5 });
    expect(await shows()).toBe(true);
    await engine.setSettings({ bridge: 0 });
    expect(await shows()).toBe(false);
    await engine.setSettings({ bridge: 5 });
    await engine.allowShowing(true, { password: MASTER });
    await engine.erase(MASTER);
    expect([await shows(), (await engine.settings()).bridge]).toEqual([false, 0]);
  });
  it("cannot be taken by a screen, only allowed", () => {
    expect(API).toContain("allowShowing");
    for (const own of ["reveal", "keepKey", "holders", "changeSettings", "useKeys"]) expect(API).not.toContain(own);
  });
});

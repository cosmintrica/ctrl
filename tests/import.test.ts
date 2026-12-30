import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readImport } from "../src/core/formats";
import { applyImport, planImport, readPaste, toCsv } from "../src/core/importers";
import * as V from "../src/core/vault";
import { login } from "./helpers";

const read = (text: string, name = "export.csv") => readImport({ name, data: strToU8(text) });
const first = (text: string, name?: string) => read(text, name).drafts[0]!;

describe("recognizing exports", () => {
  it("Chrome and Edge", () => {
    const r = read(
      'name,url,username,password,note\ngithub.com,https://github.com/login,martin,"a,""b""\nc",hello\n',
      "Microsoft Edge Passwords.csv",
    );
    expect(r.source).toBe("Edge");
    expect(r.drafts[0]).toMatchObject({ url: "https://github.com/login", username: "martin", secret: 'a,"b"\nc', notes: "hello" });
    expect(read("name,url,username,password\nx,https://x.ro,u,p").source).toBe("Chrome or Edge");
  });
  it("iCloud Passwords, with two-factor codes", () => {
    const r = read(
      "\uFEFFTitle,URL,Username,Password,Notes,OTPAuth\r\nApple (me),https://apple.com/,me@icloud.com,pw,,otpauth://totp/Apple?secret=JBSWY3DPEHPK3PXP\r\n",
    );
    expect(r.source).toBe("iCloud Passwords");
    expect(r.drafts[0]).toMatchObject({ title: "Apple (me)", secret: "pw", totp: "otpauth://totp/Apple?secret=JBSWY3DPEHPK3PXP" });
  });
  it("Firefox, with last use", () => {
    const r = read('"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n"https://a.ro","u","p","","","{x}","1700000000000","1710000000000","1705000000000"');
    expect(r.source).toBe("Firefox");
    expect(r.drafts[0]).toMatchObject({ usedAt: 1710000000000, changedAt: 1705000000000 });
  });
  it("Bitwarden, LastPass, 1Password, KeePass, Proton and Dashlane CSV", () => {
    expect(first("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nWork,1,login,Jira,n,,0,https://jira.com,u,p,JBSWY3DPEHPK3PXP"))
      .toMatchObject({ title: "Jira", tags: ["Work"], favorite: true, secret: "p", totp: "JBSWY3DPEHPK3PXP" });
    expect(read("url,username,password,totp,extra,name,grouping,fav\nhttps://a.ro,u,p,,note,A,Shop,0")).toMatchObject({ source: "LastPass", drafts: [{ title: "A", notes: "note", tags: ["Shop"] }] });
    expect(read("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nA,https://a.ro,u,p,,true,false,x;y,n")).toMatchObject({ source: "1Password", drafts: [{ tags: ["x", "y"] }] });
    expect(read('"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"\n"Root/Servers","A","u","p","https://a.ro","","","0","2026-01-01T00:00:00Z",""')).toMatchObject({ source: "KeePass", drafts: [{ tags: ["Servers"] }] });
    expect(read("type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\nlogin,A,https://a.ro,me@a.ro,,p,,,1700000000,1710000000,Personal")).toMatchObject({ source: "Proton Pass", drafts: [{ username: "me@a.ro", changedAt: 1710000000000 }] });
    expect(read("username,username2,username3,title,password,note,url,category,otpUrl\nu,,,A,p,,https://a.ro,,")).toMatchObject({ source: "Dashlane" });
  });
  it("a table that somebody made in Excel or by hand", () => {
    expect(read("Site;Utilizator;Parolă;Observații\nemag.ro;ana@mail.ro;Secret1;cardul firmei\n").drafts[0]).toMatchObject({ url: "https://emag.ro/", username: "ana@mail.ro", secret: "Secret1", notes: "Observații: cardul firmei" });
    const row = (...cells: string[]) => `<row>${cells.map((v) => `<c t="inlineStr"><is><t>${v}</t></is></c>`).join("")}</row>`;
    const book = (...rows: string[]) => zipSync({ "[Content_Types].xml": strToU8("<x/>"), "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${rows.join("")}</sheetData></worksheet>`) });
    const table = readImport({ name: "Parole.xlsx", data: book(row("Conturile mele"), row("Nume", "Adresa", "Utilizator", "Parola"), row("eMAG", "https://www.emag.ro", "ana", "Secret1"), row("Wifi", "", "", "Casa2020")) });
    expect(table).toMatchObject({ source: "Excel", drafts: [{ title: "eMAG", username: "ana", secret: "Secret1" }, { title: "Wifi", secret: "Casa2020" }] });
    expect(() => readImport({ name: "x.xlsx", data: book(row("Lapte", "7.5")) })).toThrow("what each column is");
    expect(() => readImport({ name: "x.xls", data: Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0) })).toThrow("without a password");
  });
  it("several addresses in one field", () => {
    const read = (field: string) => {
      const [{ url, urls = [] } = {}] = readImport({ name: "accounts.csv", data: new TextEncoder().encode(`Title,Website,Username,Password\nTwo,"${field}",ana,Some-Pass-3\nShop,https://shop.example/,ana,Other-Pass-7\n`) }).drafts;
      return [url, ...urls];
    };
    const [one, two] = ["https://one.example/a", "https://two.example/b"];
    for (const between of [", ", "\n", "\n\n \n", ",\n ", " , , "]) expect(read(one + between + two), JSON.stringify(between)).toEqual([one, two]);
    expect(read("https://one.example/a,b,,c?x=1,2")).toEqual(["https://one.example/a,b,,c?x=1,2"]); // a part of the address
    expect(read(`${one}, ${two},c`)).toEqual([one, `${two},c`]);
    for (const between of [", ", "\n\n"]) expect(read(`one.example${between}two.example/b`)).toEqual(["one.example", "two.example/b"].map((host) => expect.stringContaining(host)));
  });
  it("Bitwarden and 1Password archives", () => {
    const bw = JSON.stringify({ encrypted: false, folders: [{ id: "f", name: "Work" }], items: [{ type: 1, name: "A", folderId: "f", login: { username: "u", password: "p", uris: [{ uri: "https://a.ro" }, { uri: "https://b.ro" }], fido2Credentials: [{}] } }, { type: 3, name: "Visa" }] });
    const r = read(bw, "bw.json");
    expect(r.drafts[0]).toMatchObject({ urls: ["https://b.ro/"], tags: ["Work"], via: ["passkey"] });
    expect(r.skipped).toHaveLength(1);
    expect(() => read('{"encrypted":true,"items":[]}')).toThrow("encrypted");
    const pux = zipSync({ "export.data": strToU8(JSON.stringify({ accounts: [{ vaults: [{ items: [{ categoryUuid: "001", overview: { title: "A", url: "https://a.ro" }, details: { loginFields: [{ designation: "username", value: "u" }, { designation: "password", value: "p" }] } }] }] }] })) });
    expect(readImport({ name: "x.1pux", data: pux })).toMatchObject({ source: "1Password", drafts: [{ username: "u", secret: "p" }] });
  });
  it("an iPhone export archive, ignoring browsing history", () => {
    const zip = zipSync({ "Passwords.csv": strToU8("Title,URL,Username,Password,Notes,OTPAuth\nA,https://a.ro,u,p,,"), "History.json": strToU8('{"history":[]}') });
    expect(readImport({ name: "Safari Export.zip", data: zip })).toMatchObject({ source: "iCloud Passwords", drafts: [{ username: "u" }] });
  });
  it(".env files", () => {
    const r = read('# keys\nexport ANTHROPIC_API_KEY="sk-ant-api03-' + 'aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7"\nNEXT_PUBLIC_API_URL=https://x.ro\nPORT=3000\nJWT_SECRET=9f8b2c7d' + '1e6a4f3b0c5d # rotate\n', ".env.local");
    expect(r.drafts.map((d) => [d.title, d.issuer])).toEqual([["Anthropic (ANTHROPIC_API_KEY)", "anthropic"], ["JWT_SECRET", undefined]]);
    expect(r.drafts[1]!.secret).toBe("9f8b2c7d" + "1e6a4f3b0c5d");
    expect(r.skipped).toHaveLength(2);
  });
  it("both halves of an AWS key", () => {
    const key = { kind: "key", issuer: "aws", username: "AKIA" + "Q7XWZ3JKLM2NPR5T", secret: "wJ4lrXUtnFEMI" + "bK7MDENGbPxRfiCYzz9QpLmNo8t" };
    expect(read(`AWS_ACCESS_KEY_ID=${key.username}\nAWS_SECRET_ACCESS_KEY=${key.secret}\nAWS_REGION=eu-central-1`, ".env").drafts).toMatchObject([key]);
    expect(read(`\uFEFFAccess key ID,Secret access key\r\n${key.username},${key.secret}`, "ana_accessKeys.csv")).toMatchObject({ source: "AWS", drafts: [key] });
  });
  it("NOC Cockpit backups and browser bookmarks", () => {
    const old = JSON.stringify({ app: "noc-cockpit", version: 1, categories: [{ id: "c", name: "Network" }], accounts: [{ id: "a", username: "noc" }], bookmarks: [{ title: "FortiGate", url: "https://10.0.0.1", categoryId: "c", accountId: "a", tags: ["fw"], expiresOn: "2027-01-05", favorite: true }] });
    expect(first(old, "x.json")).toMatchObject({ username: "noc", tags: ["Network", "fw"], expires: "2027-01-05" });
    const html = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>Work</H3><DL><p><DT><A HREF="https://a.ro/?x=1&amp;y=2">A &amp; B</A></DL><p></DL>';
    expect(first(html, "b.html")).toMatchObject({ kind: "service", title: "A & B", url: "https://a.ro/?x=1&y=2", tags: ["Work"] });
  });
  it("KeePass, both of its exports", () => {
    // The 1.x file marks quotes and backslashes with a backslash.
    const csv = '"Account","Login Name","Password","Web Site","Comments"\r\n"A","DOM\\\\ana","x\\"y,\\\\z","https://a.ro",""\r\n"B","ana","ends\\\\","https://b.ro",""\r\n';
    expect(read(csv).drafts.map((d) => [d.username, d.secret])).toEqual([["DOM\\ana", 'x"y,\\z'], ["ana", "ends\\"]]);
    const field = (k: string, v: string) => `<String><Key>${k}</Key><Value ProtectInMemory="True">${v}</Value></String>`;
    const xml = `<?xml version="1.0"?><KeePassFile><Meta><RecycleBinEnabled>True</RecycleBinEnabled><RecycleBinUUID>bin=</RecycleBinUUID></Meta><Root><Group><Name>Root</Name>
      <Entry><UUID>${btoa("0123456789abcdef")}</UUID>${field("Title", "Router &amp; co")}${field("UserName", "admin")}${field("Password", "&lt;p1&gt;  ")}${field("URL", "https://10.0.0.1")}${field("Notes", "")}${field("PIN", "4821")}<Times><Expires>True</Expires><ExpiryTime>2027-02-03T10:00:00Z</ExpiryTime></Times><History><Entry>${field("Password", "p0")}<Times><LastModificationTime>2025-01-01T00:00:00Z</LastModificationTime></Times></Entry></History></Entry>
      <Group><Name>Work</Name><Entry>${field("Title", "Same as router")}${field("Password", "{REF:P@I:30313233343536373839616263646566}")}</Entry></Group>
      <Group><UUID>bin=</UUID><Name>Recycle Bin</Name><Entry>${field("Title", "Old")}${field("Password", "gone")}</Entry></Group></Group></Root></KeePassFile>`;
    const r = read(xml, "x.xml");
    expect(r).toMatchObject({ source: "KeePass", drafts: [{ title: "Router & co", secret: "<p1>  ", notes: "PIN: 4821", expires: "2027-02-03", history: [{ secret: "p0" }] }, { secret: "<p1>  ", tags: ["Work"] }] });
    expect(r.skipped).toEqual(["Old: it was in the trash"]);
  });
  it("keeps what has no field of its own, and says what stays behind", () => {
    const bitwarden = read(JSON.stringify({ items: [
      { type: 1, name: "Bank", fields: [{ name: "PIN", value: "4821" }], login: { username: "u", password: "p", uris: [{ uri: "androidapp://com.bank" }, { uri: "^https://.*bank" }, { uri: "https://bank.ro" }] }, passwordHistory: [{ password: "old", lastUsedDate: "2026-01-02T00:00:00Z" }] },
      { type: 3, name: "Visa", card: { number: "4111111111111111", expMonth: "2", expYear: "2030" } },
      { type: 5, name: "Server", sshKey: { privateKey: "-----BEGIN", publicKey: "ssh-ed25519 AAAA" } },
      { type: 1, name: "Deleted", deletedDate: "2026-01-01", login: { password: "x" } },
    ] }));
    expect(bitwarden.drafts).toMatchObject([
      { url: "https://bank.ro/", notes: "PIN: 4821\nApp: com.bank\nAddress: ^https://.*bank", history: [{ secret: "old" }] },
      { kind: "note", expires: "2030-02-28", notes: expect.stringContaining("4111111111111111") },
      { kind: "key", secret: "-----BEGIN", notes: "Public key: ssh-ed25519 AAAA" },
    ]);
    expect(bitwarden.skipped).toEqual(["Deleted: it was in the trash"]);
    const field = (title: string, value: object, id = title) => ({ title, id, value });
    const pux = JSON.stringify({ accounts: [{ vaults: [{ items: [
      { categoryUuid: "112", overview: { title: "Payments" }, details: { sections: [{ fields: [field("username", { string: "svc" }), field("credential", { concealed: "key-1" }), field("expires", { date: 1830254400 }), field("hostname", { string: "api.pay.ro" })] }] } },
      { categoryUuid: "001", overview: { title: "Shop", url: "shop.ro" }, details: { loginFields: [{ designation: "password", value: "p" }], sections: [{ fields: [field("backup codes", { string: "1111-2222" }), field("email", { email: { email_address: "b@a.ro" } })] }] } },
    ] }] }] });
    expect(read(pux).drafts).toMatchObject([
      { kind: "key", username: "svc", secret: "key-1", expires: "2027-12-31", url: "https://api.pay.ro/" },
      { kind: "login", url: "https://shop.ro/", notes: expect.stringMatching(/1111-2222[\s\S]*b@a\.ro/) },
    ]);
    const proton = read(JSON.stringify({ vaults: { a: { name: "Personal", items: [
      { state: 1, data: { type: "login", metadata: { name: "Exact" }, content: { itemEmail: "me@a.ro", password: "p", urls: [], autofillUrls: [{ url: "https://exact.a.ro/", mode: 2 }] } } },
      { state: 2, data: { type: "login", metadata: { name: "Trashed" }, content: { password: "x" } } },
    ] } } }));
    expect(proton).toMatchObject({ drafts: [{ url: "https://exact.a.ro/", username: "me@a.ro" }], skipped: ["Trashed: it was in the trash"] });
    const nord = read('name,url,additional_urls,username,password,note,cardholdername,cardnumber,folder,type,custom_fields\nWork,,,,,,,,,folder,\nA,https://a.ro,"[""https://b.ro""]",u,p,,,,Work,password,"[{""label"":""PIN"",""value"":""4821""}]"\nVisa,,,,,,Ana,4111,,credit_card,');
    expect(nord.drafts).toMatchObject([{ title: "A", urls: ["https://b.ro/"], notes: "PIN: 4821", tags: ["Work"] }, { kind: "note", notes: expect.stringContaining("4111") }]);
    expect(read("url,username,password,totp,extra,name,grouping,fav\nhttp://sn,,,,the phrase,Recovery,,0").drafts).toMatchObject([{ kind: "note", url: undefined, notes: "the phrase" }]);
    const dashlane = zipSync({ "credentials.csv": strToU8("username,username2,username3,title,password,note,url,category,otpUrl\nu,second,,A,p,,https://a.ro,,"), "payments.csv": strToU8("type,account_name,cc_number,code\npayment_card,Visa,4111,123"), "files/scan.pdf": strToU8("x") });
    expect(readImport({ name: "d.zip", data: dashlane })).toMatchObject({ drafts: [{ notes: "Username2: second" }, { kind: "note", title: "Visa", notes: expect.stringContaining("4111") }], skipped: ["scan.pdf: files stay in the export"] });
  });
  it("explains unknown files", () => {
    expect(() => read("just some text\nwithout structure")).toThrow("not a known export");
  });
});

describe("combining several browsers", () => {
  it("adds once, fills gaps and keeps conflicting passwords", () => {
    const v = V.emptyVault({});
    V.saveItem(v, login());
    const drafts = [
      login({ url: "https://github.com/signin", totp: "JBSWY3DPEHPK3PXP" }), // fills the code
      login({ username: "MARTIN", secret: "older-password", source: "Chrome import" }), // conflict
      login({ title: "eMAG", url: "https://www.emag.ro", secret: "p1", changedAt: 1 }),
      login({ title: "eMAG", url: "https://auth.emag.ro/login", secret: "p2", changedAt: 2 }), // newer wins
      login({ title: "", url: "", secret: "x" }), // no name
    ];
    const plan = planImport(v, drafts);
    expect([plan.add.length, plan.fill.length, plan.conflict.length, plan.skipped.length]).toEqual([1, 1, 1, 1]);
    applyImport(v, plan);
    const items = V.live(v);
    expect(items).toHaveLength(2);
    const github = items.find((i) => i.title === "GitHub")!;
    expect(github).toMatchObject({ secret: "Xy7!kLm2@pQr9", totp: "JBSWY3DPEHPK3PXP" });
    expect(github.history).toMatchObject([{ secret: "older-password", from: "Chrome import" }]);
    const emag = items.find((i) => i.title === "eMAG")!;
    expect(emag.secret).toBe("p2");
    expect(emag.history![0]!.secret).toBe("p1");
    // Importing the same files again changes nothing.
    const again = planImport(v, drafts.slice(0, 4));
    expect([again.add.length, again.conflict.length]).toEqual([0, 0]);
  });
  it("tells one account from two", () => {
    const two = (a: object, b: object) => {
      const plan = planImport(V.emptyVault({}), [login(a), login(b)]);
      return [plan.add.length, plan.joined, plan.add.flatMap((d) => d.history ?? []).filter((h) => h.from).length];
    };
    const root = { title: "", username: "root" };
    // Two servers of one company, then the same password on both.
    expect(two({ ...root, url: "https://fw1.firma.ro", secret: "p1" }, { ...root, url: "https://fw2.firma.ro", secret: "p2" })).toEqual([2, 0, 0]);
    expect(two({ ...root, url: "https://fw1.firma.ro", secret: "p1" }, { ...root, url: "https://fw2.firma.ro", secret: "p1" })).toEqual([1, 1, 0]);
    // The sign-in page of a site is the site, and an email address is one person.
    expect(two({ title: "", username: "ana", url: "https://firma.ro", secret: "p1" }, { title: "", username: "ana", url: "https://login.firma.ro", secret: "p2" })).toEqual([1, 1, 1]);
    expect(two({ title: "", username: "a@b.ro", url: "https://mail.firma.ro", secret: "p1" }, { title: "", username: "a@b.ro", url: "https://shop.firma.ro", secret: "p2" })).toEqual([1, 1, 1]);
    // Names somebody chose keep entries apart, and so does a missing address.
    expect(two({ ...root, title: "System", url: "https://s.firma.ro", secret: "p1" }, { ...root, title: "Console", url: "https://s.firma.ro", secret: "p2" })).toEqual([2, 0, 0]);
    expect(two({ ...root, title: "Router", url: undefined, secret: "p1" }, { ...root, title: "Router", url: undefined, secret: "p2" })).toEqual([2, 0, 0]);
    // One browser did not save the user name.
    expect(two({ title: "", username: "", url: "https://a.ro", secret: "p1" }, { title: "", username: "ana", url: "https://a.ro", secret: "p1" })).toEqual([1, 1, 0]);
    // One manager knows which password is the old one, so there is nothing to ask.
    expect(two({ title: "", url: "https://a.ro", secret: "new", history: [{ secret: "old", at: 5 }] }, { title: "", url: "https://a.ro", secret: "old", changedAt: 9 })).toEqual([1, 1, 0]);
    const services = [{ kind: "service", title: "One", url: "https://a.ro/1", tags: [] }, { kind: "service", title: "Two", url: "https://a.ro/2", tags: [] }] as V.Draft[];
    expect(planImport(V.emptyVault({}), services).add).toHaveLength(2);
  });
  it("loses nothing while completing an entry, and asks only once", () => {
    const v = V.emptyVault({});
    const { id } = V.saveItem(v, login({ notes: "mine" }));
    const drafts = [
      login({ url: "https://github.com/session", secret: "other", notes: "PIN: 4821", totp: "JBSWY3DPEHPK3PXP", changedAt: 1 }),
      { kind: "login", title: "GitHub", username: "martin", totp: "otpauth://totp/GitHub:martin?secret=GEZDGNBV" + "GY3TQOJQ", tags: [] } as V.Draft,
    ];
    const plan = planImport(v, drafts);
    expect([plan.add.length, plan.fill.length, plan.conflict.length]).toEqual([0, 1, 1]);
    applyImport(v, plan);
    const item = v.items[id]!;
    expect(item).toMatchObject({ secret: "Xy7!kLm2@pQr9", totp: "otpauth://totp/GitHub:martin?secret=GEZDGNBV" + "GY3TQOJQ", history: [{ secret: "other", from: expect.any(String) }] });
    expect(item.notes).toMatch(/mine\n[\s\S]*PIN: 4821/);
    expect(item.notes).toContain("JBSWY3DPEHPK3PXP");
    expect(planImport(v, drafts)).toMatchObject({ add: [], fill: [], conflict: [], same: 2 });
  });
  it("keeps one address where a site is there with encryption and without", () => {
    const [plain, safe] = ["http://bank.example/login", "https://bank.example/login"].map((url) => login({ url, title: "bank.example" })) as [V.Draft, V.Draft];
    const known = (...drafts: V.Draft[]) => {
      const v = V.emptyVault({});
      for (const draft of drafts) applyImport(v, planImport(v, [structuredClone(draft)]));
      return V.live(v).map(({ url, urls, secret, history }) => [url, urls, secret, history?.map((h) => h.secret)]);
    };
    const one = [[safe.url, undefined, safe.secret, undefined]];
    expect([known(plain, safe), known(safe, plain)]).toEqual([one, one]);
    const v = V.emptyVault({});
    applyImport(v, planImport(v, structuredClone([plain, safe])));
    expect(V.live(v).map(({ url, urls }) => [url, urls])).toEqual([[safe.url, undefined]]);
    // Two passwords for it: both wait at the address with encryption.
    expect(known(plain, { ...safe, secret: "Other-1" })).toEqual([[safe.url, undefined, plain.secret, ["Other-1"]]]);
    // A device at home has no name that anybody could check.
    const router = login({ url: "http://192.168.1.1/", title: "Router" });
    expect(known(router, { ...router, url: "https://192.168.1.1/" })[0]![0]).toBe("http://192.168.1.1/");
  });
  describe("an account that was kept before anybody knew whose it is", () => {
    const site = "https://garage.example";
    const row = (more: Partial<V.Draft> = {}) => login({ title: "garage.example", url: `${site}/login`, username: "ana@mail.example", secret: "Import-Pass-1", source: "Edge import", ...more });
    const bring = (kept: Partial<V.Draft>, ...drafts: V.Draft[]) => {
      const v = V.emptyVault({});
      const { id } = V.saveItem(v, { kind: "login", title: "garage.example", url: site, source: V.FOUND, tags: [], ...kept });
      const plan = planImport(v, structuredClone(drafts));
      applyImport(v, plan);
      return { v, id, plan, all: V.live(v).map((i) => [i.username, i.secret]).sort() };
    };
    it("takes the login of that site, and only one", () => {
      const { v, id, plan, all } = bring({}, row());
      expect(all).toEqual([["ana@mail.example", "Import-Pass-1"]]);
      expect([plan.fill.length, plan.add.length]).toEqual([1, 0]);
      expect(v.items[id]).toMatchObject({ url: `${site}/`, source: V.FOUND });
      const two = bring({}, row(), row({ username: "bob@mail.example", secret: "Import-Pass-2" }), row({ source: "Chrome import" }));
      expect(two.all).toEqual([["ana@mail.example", "Import-Pass-1"], ["bob@mail.example", "Import-Pass-2"]]);
      expect(two.plan.add).toHaveLength(1);
    });
    it("takes none from another door or another site, and no address with it", () => {
      expect(bring({}, row({ url: "https://other.example/login" })).all).toHaveLength(2);
      expect(bring({ url: "https://one.slack.com" }, row({ url: "https://two.slack.com/login" })).all).toHaveLength(2);
      const tied = bring({}, row({ urls: ["https://evil.example/login"] }));
      expect(tied.all).toHaveLength(2);
      expect(tied.v.items[tied.id]!.urls).toBeUndefined();
    });
    it("gives its password to no address without encryption", () => {
      const { all, v, id } = bring({ url: "http://garage.example" }, row());
      expect([all, v.items[id]!.url, v.items[id]!.urls]).toEqual([[["ana@mail.example", "Import-Pass-1"]], `${site}/`, undefined]);
      expect(V.forPage(v, "http://garage.example/login")).toEqual([]);
    });
    it("stays what it is once it has a name, or when a person wrote it", () => {
      expect(bring({ username: "bob@mail.example" }, row()).all).toHaveLength(2);
      expect(bring({ username: "ana@mail.example" }, row()).all).toHaveLength(1);
      expect(bring({ source: undefined }, row()).all).toHaveLength(2);
      expect(bring({ source: undefined, url: undefined }, row()).all).toHaveLength(2);
      expect(bring({ totp: "JBSWY3DPEHPK3PXP" }, row()).all).toHaveLength(2);
    });
  });
  it("continues very long notes in a second entry", () => {
    const long = Array.from({ length: 5000 }, (_, i) => `line ${i}`).join("\n");
    const v = V.emptyVault({});
    const drafts = [login({ notes: long }), login({ url: "https://github.com/login", notes: "x".repeat(19_990) })];
    applyImport(v, planImport(v, drafts));
    const notes = V.live(v).map((i) => i.notes!);
    expect(notes.every((n) => n.length <= 20_000)).toBe(true);
    const letters = (text: string) => text.replace(/\s/g, "").length;
    expect(letters(notes.join(""))).toBe(letters(long) + 19_990);
    expect(planImport(v, drafts)).toMatchObject({ add: [], fill: [], conflict: [] });
  });
  it("round-trips through its own CSV", () => {
    const v = V.emptyVault({});
    const own = { secret: 'q"u,o\nte', notes: "line 1\nline 2", tags: ["a", "b"], urls: ["https://a.ro/", "https://b.ro/x,y"], via: ["google"] };
    V.saveItem(v, login(own as Partial<V.Draft>));
    expect(read(toCsv(v)).drafts).toMatchObject([own]);
  });
  it("keeps what is closed to AIs closed", () => {
    const v = V.emptyVault({});
    V.saveItem(v, login({ noAgents: true }));
    V.saveItem(v, login({ title: "Shop", url: "https://shop.ro", username: "ana" }));
    expect(read(toCsv(v)).drafts.map((d) => [d.title, d.noAgents])).toEqual([["GitHub", true], ["Shop", undefined]]);
    const marks = (vault: V.Vault) => Object.fromEntries(V.live(vault).map((i) => [`${i.title} ${i.username}`, i.noAgents]));
    // A file that says so closes an entry, and one that says nothing opens none.
    const next = V.emptyVault({});
    V.saveItem(next, login({ title: "GitHub", secret: undefined }));
    applyImport(next, planImport(next, read(toCsv(v)).drafts));
    expect(marks(next)).toEqual({ "GitHub martin": true, "Shop ana": undefined });
    // Also one about which it has nothing else to say.
    const known = V.emptyVault({});
    for (const item of V.live(v)) V.saveItem(known, { ...item, noAgents: undefined });
    const plan = planImport(known, read(toCsv(v)).drafts);
    applyImport(known, plan);
    expect([plan.fill.length, plan.same, marks(known)]).toEqual([1, 1, { "GitHub martin": true, "Shop ana": undefined }]);
    // From another program comes a second account of a site where one is closed.
    applyImport(v, planImport(v, read("name,url,username,password\nGitHub,https://github.com/login,second,pw1\nShop,https://shop.ro,second,pw2\nGitHub,https://github.com/login,martin,other").drafts));
    expect(marks(v)).toEqual({ "GitHub martin": true, "GitHub second": true, "Shop ana": undefined, "Shop second": undefined });
    // So it is with the keys of one maker, wherever they are managed.
    const key = (n: string) => `gsk_${n.repeat(40)}`;
    V.saveItem(v, { kind: "key", title: "Groq", secret: key("a1"), noAgents: true });
    applyImport(v, planImport(v, [{ kind: "key", title: "Groq 2", secret: key("b2"), tags: [] }]));
    expect(marks(v)).toMatchObject({ "Groq undefined": true, "Groq 2 undefined": true });
  });
});

describe("smart paste", () => {
  it("understands keys, setup codes and pasted logins", () => {
    expect(readPaste("export KEY=ghp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7")).toMatchObject({ kind: "key", issuer: "github" });
    expect(readPaste("otpauth://totp/ACME:me@acme.com?secret=JBSWY3DPEHPK3PXP")).toMatchObject({ title: "ACME", username: "me@acme.com" });
    expect(readPaste("Site: https://portal.ro/login\nUtilizator: noc\nParola: abc 123")).toMatchObject({ url: "https://portal.ro/login", username: "noc", secret: "abc 123", title: "portal.ro" });
    expect(readPaste("hello there")).toBeNull();
  });
});

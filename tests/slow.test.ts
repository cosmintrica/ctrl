import { describe, expect, it } from "vitest";
import { readCodeText } from "../src/core/codelist";
import { readImport } from "../src/core/formats";
import { readPaste } from "../src/core/importers";

// A file can come from anybody. One that is made to be slow must not stop CTRL, so nothing may
// take longer than the file is long. With a pattern that looks twice at the same place, each of
// these takes many seconds, and a file ten times as long takes a hundred times that.
const LONG = 300_000;
const file = (name: string, text: string) => () => readImport({ name, data: new TextEncoder().encode(text) });
const run = (piece: string) => piece.repeat(LONG / piece.length);
const table = (address: string) => file("logins.csv", `name,url,username,password\nShop,"${address}",ana,Real-Pass-1\n`);
const FILES: Record<string, () => unknown> = {
  ...Object.fromEntries(["\n", " ", ",", "\n ", ", ", "a,", "a:"].map((piece) => [`an address with ${JSON.stringify(piece)}`, table(`https://a.example/${run(piece)}https://b.example/`)])),
  "a table with returns": file("logins.csv", `name,url,username,password\nShop,https://a.example/,ana,a${run("\r")}x\n`),
  "a bookmark with open brackets": file("b.html", `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><A HREF="https://a.example/">x${run("<")}</A></DL>`),
  "many bookmarks with open brackets": file("b.html", `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>${`<A HREF="https://a.example/">x${"<".repeat(1_990)}</A>`.repeat(1_500)}</DL>`),
  "bookmarks without an end": file("b.html", `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>${run('<a href="x">')}`),
  "folders without an end": file("b.html", `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL>${run("<h3 ")}`),
  ...Object.fromEntries(["<!--", "<?", "<![CDATA[", "<!DOCTYPE"].map((piece) => [`${piece} without an end`, file("a.xml", `<KeePassFile>${run(piece).repeat(3)}`)])),
  "a value with spaces": file(".env", `API_KEY=a${run(" ")}x\n`),
  "a list with dots": () => readCodeText(`a${run(".")}x\nABCD1234EFGH\n`),
  "a list with signs after the code": () => readCodeText(`ABCD1234EFGH ${run("=")}\nABCD1234EFGX ana\n`),
  "a list with signs in a name": () => readCodeText(`ABCD1234EFGH a${run("=")}x\nABCD1234EFGX ana\n`),
  "a list with @": () => readCodeText(`${run("@")}x\nABCD1234EFGH\n`),
  "a text with @": () => readPaste(`https://a.example/\n${run("@")}`),
};

describe("a file that is made to be slow", () => {
  for (const [name, read] of Object.entries(FILES))
    it(`is read in a moment: ${name}`, () => {
      const start = performance.now();
      try {
        read();
      } catch {
        // It may well refuse the file.
      }
      expect(performance.now() - start).toBeLessThan(1500);
    });
  it("reads ordinary files as before", () => {
    const { drafts } = readImport({ name: "b.html", data: new TextEncoder().encode('<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3 ADD_DATE="1">Work &amp; more</H3><DL><p><DT><A HREF="https://a.example/?x=1&amp;y=2" ICON="data:image/png;base64,AAAA">The <b>first</b> &lt;one&gt;</A></DL></DL>') });
    expect(drafts).toMatchObject([{ title: "The first <one>", url: "https://a.example/?x=1&y=2", tags: ["Work & more"] }]);
    const env = readImport({ name: ".env", data: new TextEncoder().encode('export STRIPE_KEY = "a b c # d e"  \nMAIL_TOKEN=abcdefabcdef   # the old one\nOTHER_SECRET=  spaces-around-it  \n') });
    expect(env.drafts.map(({ title, secret }) => [title, secret])).toEqual([["STRIPE_KEY", "a b c # d e"], ["MAIL_TOKEN", "abcdefabcdef"], ["OTHER_SECRET", "spaces-around-it"]]);
    expect(readCodeText("ABCD1234EFGH - Ana Pop\nABCD1234EFGX => ion@a.example\nABCD1234EFGY to Maria \nABCD1234EFGZ ---\n").codes.map(({ code, to }) => [code, to])).toEqual([["ABCD1234EFGH", "Ana Pop"], ["ABCD1234EFGX", "ion@a.example"], ["ABCD1234EFGY", "Maria"], ["ABCD1234EFGZ", undefined]]);
    expect(readCodeText("Your code: ABCD1234EFGH!\nYour code: ABCD1234EFGX.\n").codes.map(({ code }) => code)).toEqual(["ABCD1234EFGH", "ABCD1234EFGX"]);
    expect(readCodeText('"ABCD1234EFGH - Ana\nand more"\nABCD1234EFGX - Ion\n').codes.map(({ code, to }) => [code, to])).toEqual([["ABCD1234EFGH", undefined], ["ABCD1234EFGX", "Ion"]]);
    expect(readPaste("https://a.example/\nana@mail.example")).toMatchObject({ url: "https://a.example/", username: "ana@mail.example" });
  });
});

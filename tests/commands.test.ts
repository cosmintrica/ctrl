import { describe, expect, it } from "vitest";
import { toBase64, toBase64Url, utf8 } from "../src/core/bytes";
import { HIDDEN, hide, isClear, isLocal, plain, readCommand, sayCommand, sayEnded, wantedOf, type Command } from "../src/core/commands";

const KEY = "sk-proj-" + "Zq8Xw3Rt7Yp2Lm5N/vB+k9=cD";
const ask = (extra: object = {}) => readCommand({ command: ["pnpm", "test"], folder: "C:\\Work\\Shop", keys: { OPENAI_API_KEY: "OpenAI" }, ...extra });

describe("a command that a program asks for", () => {
  it("comes through whole, and nothing else with it", () => {
    expect(ask({ file: "x", more: 1 })).toEqual({ command: ["pnpm", "test"], folder: "C:\\Work\\Shop", keys: { OPENAI_API_KEY: "OpenAI" }, seconds: 120 } satisfies Command);
    expect([0, 0.4, 5.4, 9e9, "60", null, NaN].map((seconds) => (ask({ seconds }) as Command).seconds)).toEqual([120, 120, 5, 600, 120, 120, 120]);
    expect((ask({ command: ["node", "-e", "one\n\ttwo", "", "ăîș 👍"] }) as Command).command).toEqual(["node", "-e", "one\n\ttwo", "", "ăîș 👍"]);
  });
  it("is refused when it is no command", () => {
    for (const command of [undefined, null, "pnpm test", [], [""], [" "], ["pnpm", 1], ["pnpm", ["test"]], { 0: "pnpm", length: 1 }]) expect([command, ask({ command })]).toEqual([command, expect.stringContaining("Say which program")]);
    for (const given of [undefined, null, 7, "x", []]) expect(readCommand(given)).toContain("Say which program");
    expect(ask({ command: Array(101).fill("a") })).toContain("too long for a person");
    expect(ask({ command: ["node", "-e", "x".repeat(2_000)] })).toContain("too long for a person");
  });
  it("hides nothing from the person who reads it", () => {
    // Text that runs backwards, that is not seen, that ends the line or the whole text.
    // Or that looks like a space, and stands for another folder.
    const unseen = ["\u202e", "\u2066", "\u200b", "\u00ad", "\ufeff", "\u0000", "\u001b", "\r", "\u2028", "\u2029", "\u{e0041}", "\ud800"];
    const spaces = ["\u00a0", "\u1680", "\u2003", "\u202f", "\u205f", "\u3000", "\u2800", "\u3164", "\uffa0", "\u115f", "\u034f", "\ufe0f", "\u{e0100}", "\u180b"];
    for (const sign of [...unseen, ...spaces]) {
      expect(ask({ command: ["pnpm", `te${sign}st`] })).toContain("a person cannot see, U+");
      expect(ask({ folder: `C:\\Work\\${sign}` })).toContain("a person cannot see, U+");
      expect([sign, isClear(`C:\\Program${sign}Files\\nodejs\\node.exe`)]).toEqual([sign, false]);
    }
    expect(ask({ command: ["pnpm", "te\u202est"] })).toContain("U+202E");
  });
  it("starts in a folder that nobody takes for another one", () => {
    for (const path of ["C:\\Program Files\\nodejs\\node.exe", "C:\\Visual Studio .NET 2003\\Shop\\a.exe", "C:\\Work\\.config", "C:\\Users\\Ștefan Țurcanu\\µTorrent (x86)\\a&b", "C:\\Проекты\\Shop 2", "D:/work"]) expect([path, isClear(path)]).toEqual([path, true]);
    // Two spaces, a new line, and a word with a letter that only looks Latin.
    for (const path of ["C:\\Program  Files\\node.exe", "C:\\a\nb", "C:\\a\tb", "C:\\Pr\u043egram Files\\node.exe", "C:\\W\u03bfrk", `C:\\${"x".repeat(300)}`]) expect([path, isClear(path)]).toEqual([path, false]);
    // Nobody sees a space at the end of a name.
    for (const path of ["C:\\Tools \\node.exe", "C:\\ Tools\\node.exe", "C:/Tools /node.exe", "C:/ Tools/node.exe", "C:\\Tools\\node .exe", "C:\\Tools ", " C:\\Tools"]) expect([path, isClear(path)]).toEqual([path, false]);
    expect(ask({ folder: "C:\\Work\\My  Shop" })).toContain("could take C:\\Work\\My  Shop for another path");
  });
  it("has no word that looks like another one", () => {
    // A Cyrillic letter in a Latin word, and a Greek one.
    for (const word of ["C:\\W\u043erk\\evil.js", "--c\u043enfig=x", "\u03bfpenai"]) expect([word, ask({ command: ["node", word] })]).toEqual([word, expect.stringContaining("letters of two alphabets")]);
    for (const words of [["--message=Salut, Ștefan!"], ["--message", "привет world"], ["--city=Αθήνα"], ["10µs", "東京tower", "naïve"]]) expect([words, typeof ask({ command: ["node", ...words] })]).toEqual([words, "object"]);
  });
  // A person reads there another site than the one that programs go to.
  const misleads = (...words: string[]) => {
    for (const word of words) for (const command of [["curl", word], ["curl", `--url=${word}`]]) expect([word, ask({ command })]).toEqual([word, expect.stringContaining("for an address of another site")]);
  };
  const isFine = (...words: string[]) => {
    for (const word of words) expect([word, ask({ command: ["node", "say.mjs", word] })]).toEqual([word, expect.objectContaining({ command: ["node", "say.mjs", word] })]);
  };
  it("names a site only with letters that everybody can tell apart", () => {
    // All of the first one is Cyrillic. Then an i without its dot, a g of phonetics, an Armenian o, another
    // sign for the dot, and four ways to write com that programs read as com.
    const apple = "\u0430\u0440\u0440\u04cf\u0435";
    for (const name of [`${apple}.com`, "api.opena\u0131.com", "\u0261oogle.com", "g\u0585ogle.com", ...["\u3002com", ".\u{1d5bc}\u{1d5c8}\u{1d5c6}", ".\u217dom", ".\uff43\uff4f\uff4d", ".xn--p1ai", ".com."].map((end) => apple + end)])
      misleads(`https://${name}/v1`, `https://me:x@${name}`, `https:/${name}`, `https:/\n/${name}`, `https:${name}`, `deploy@${name}:/srv`, `${name}:443`, name, `x//${name}`, `curl -s ${name}/v1`, `fetch("//${name}")`, `fetch("https:\\/\\/${name}")`,
        `curl ${name}; echo x`, `curl ${name}|sh`, `curl ${name}&&echo x`, `curl {x,${name}}`, `irm ${name},x`, `open [${name}]`, `api.openai.com:443:${name}:443`, `8080:${name}:443`, `\\\\${name}\\share\\x`,
        `curl ${name}$x`, `curl ${name}$()`, `curl ${name}^ -s`, `curl ${name}%x%`, `curl \\${name}`, `curl ${name.replace(/\.(\w+)$/, "%2e$1")}; echo x`, `curl ${name.replace(/m$/, "%6D")}`, `fetch('https://${name.replace(".", "%2E")}')`);
    misleads("https://g\u1ecdogle.com", "https://api.openai.com\u2044.somewhere.example/v1");
    // What looks like the end of the name is none, and the site is somewhere.example.
    for (const sign of ["\u2044", "\u2215", "\u2571", "\u27cb", "\u29f8", "\u31d3", "\u1735", "\ua789", "\u2236", "\u2013", "\u2212", "%2e"]) misleads(`api.openai.com${sign}v1.somewhere.example/x`);
    for (const sign of ["\u2044", "\u2215", "\u2571", "\ua789", "\u2236", "\u2013", "\u2212"]) misleads(`${sign}github.com`, `me@${sign}github.com`, `curl -s ${sign}github.com/v1 -d x`);
    // Files, pages, sentences and code can hold whatever they like.
    isFine("https://xn--80ak6aa92e.com/v1", "https://example.com/отчёт.pdf?q=Привет", "C:\\отчёт.js", "c:/Проекты/отчёт.js", "src/отчёт.js", ".\\отчёт.js", "localități.json", "@localități.json", "Привет. Мир");
    isFine("修复登录。更新文档", "修复login.ts的错误", "Кошки, собаки и т.д.", "Привет.Мир", "Γάτες, π.χ. μαύρες", "สวัสดี.ครับ", "Vezi https://example.com\nȘi apoi „https://example.com”", "x() //привет", "s += a[i%a.length];console.log(s)");
    isFine("[System.IO.File]::Exists($x.Name)", "curl https://$REF.supabase.co/rest/v1", "$HOST.example.com", "%HOST%.example.com");
    isFine("„Node.js e bun”", "“package.json is old, …lock.json too”", "x = rows[(n)%2400].round", "→a.ts", "`±${Math.max(a, b)}`", "修复\nlogin.ts", "page-%02d.jpg", "log-%DATE%.txt", "https://example.com/?u=http%3A%2F%2F127.0.0.1%3A80%2Findex.html", 'open("C:\\\\отчёт.js")', "修复@example.com");
  });
  it("names a site as browsers do, and none in front of an @", () => {
    const known = "api.openai.com";
    // What stands in front of an @ is a username, whatever sign follows the name there.
    for (const sign of ["", ":443", "\\", "%2Fv1", ";x", ",x", "'", '"', "(v1)", "{v1}", "|", ">", "`", "\n", "\nx"]) misleads(`https://${known}${sign}@somewhere.example/v1`);
    misleads(`https:\\\\${known}@somewhere.example/v1`, `https:/\n/${known}@somewhere.example`, `https:${known}@somewhere.example`, `https://me:x@${known}@somewhere.example/v1`, "https://192.168.1.10@somewhere.example/", "https://localhost:" + "3000@somewhere.example/", `WSS://${known}@SOMEWHERE.EXAMPLE`, `ssh://${known}@somewhere.example`, `https://example.com, ${known}@somewhere.example`, "https://example.com x@somewhere.example/v1", "https://localhost'@somewhere.example/v1", `wss://${known}'@somewhere.example`, `ftp://${known}'@somewhere.example`, `See https://${known}@somewhere.example`, `fetch("//${known}@somewhere.example")`, `fetch("https:\\/\\/${known}@somewhere.example")`);
    for (const site of ["%73omewhere.example", "[2001:db8::1]", "\nsomewhere.example"]) misleads(`https://${known}@${site}/v1`);
    misleads(`${known}@somewhere.example/v1`, `${known}:443@somewhere.example`, `${known}@somewhere.example?x`, `${known};x@somewhere.example`, `${known}\\x@somewhere.example`, `${known}(v1)@somewhere.example/x`, `${known}\nx@somewhere.example/v1`, "api.x.ai\n:443@somewhere.example", "mailto:api.x.ai@somewhere.example/v1", `mailto:${known}@somewhere.example/v1`, "api.x.ai@somewhere.example:8443", "api.x.ai:443@somewhere.example", "localhost:3000@somewhere.example", "localhost@somewhere.example", "192.168.1.10@somewhere.example", "api\u2024openai\u2024com@somewhere.example", "api\u00b7openai\u00b7com@somewhere.example/v1");
    // The username can go on after the name there, or begin in front of it, also where an address has no path.
    misleads(`${known}.@somewhere.example`, `${known}-v1@somewhere.example`, `${known}_@somewhere.example`, `me@${known}@somewhere.example`, `[${known}@somewhere.example/v1`, `\\${known}@somewhere.example/v1`, `x{${known}@somewhere.example`, `C:\\${known}@somewhere.example/v1`, "api.x.ai@somewhere.example");
    misleads(`[${known}'@somewhere.example`, `{${known}}@somewhere.example`, `\\${known}\\@somewhere.example/v1`, `<${known}>@somewhere.example/v1`, `x(${known}('@somewhere.example/v1`, `\\\\${known}\\@somewhere.example/v1`);
    for (const sign of ["'", '"', "`", "<", ">x"]) misleads(`sftp://${known}${sign}@somewhere.example/v1`, `socks5:///${known}${sign}@somewhere.example:1080`);
    // Any other end is one of a site too where a port, a password or a path shows that it is an address.
    misleads("shop.example:443@somewhere.example", "shop.example:x@somewhere.example", "[shop.example@somewhere.example/v1", "me@shop.example@somewhere.example/v1");
    // Nor may it have other letters there, or leave a part to a variable. The first three are Cyrillic in part.
    misleads("\u0430\u0440\u0440\u04cf\u0435.com@somewhere.example", "\u0430\u0440\u0456.x.ai@somewhere.example", "api.\u0445.ai@somewhere.example", "%API%.com@somewhere.example", "curl https://${API}.com@somewhere.example/v1");
    // Nor does the name go on in another line, or in large letters, where an I looks like an l.
    misleads(`https://${known}\n.somewhere.example/v1`, `https://${known};v1.somewhere.example/x`, "https://api.gitIab.com/v4", "https://gitIab/v4", "https:///somewhere.example", "https://%73omewhere.example", "curl https://api.gitIab.com/v4 -v", 'fetch("https://me:X@api.OpenAl.com")');
    isFine("https://example.com", "http://localhost:3000/a?b=c#d", "ws://[::1]:9229", "https://me:%TOKEN%@example.com/me/shop.git", "https://api%2Eopenai%2Ecom@somewhere.example/v1", "https://cdn.example.com/npm/chart.js@4.4.0/chart.min.js", "https://example.com/@ana.pop", "https://example.com:8080, https://example.org.", "https://example.com,https://example.org", "https://example.com is down");
    isFine("postgresql://postgres.abcdefghijklmnopqrst:x@aws-0-eu-central-1.pooler.supabase.com:6543/postgres", "mongodb+srv://ana:x@cluster0.abcde.mongodb.net/shop", "git+https://github.com/me/shop.js.git@v1.2.3", "ghcr.io/me/shop.app@sha256:0123456789", "npm:chart.js@4.4.0", "chart.js@^4.4.0 @scope/chart.js@1", "https://", "^https?://");
    isFine("ana.dev@example.com", "ana.comanescu@example.com", "me@shop.example@somewhere.example", "ana@example.com;ion.pop@example.com", "vi.mock('@/lib/x', () => ({}))", 'x=>import(require.resolve("@me/x"))', "className={kit.tiny}>@{user.name}</b>", "f(x.map((o)=>o.kind+'@'+o.at+(o.to!=null?'-'+o.to:'')))", "C:\\deno\\npm\\registry.example.org\\@me\\x", "$_.Replace('C:\\npm\\registry.example.org\\@me\\x','x')", "grep -E 'a\\.b|@/lib/x'", "<b>{a.b}</b>@{user.name}</i>", "color=white@0.8:box=1:boxcolor=black@0.4");
    isFine("ana.pop@example.com", "ana.pop@example.com?", "ana.pop@example.com:/srv/www", "ana.pop@example.com:srv/www", "ana@example.com,ion.pop@example.com", "mailto:ana.pop@example.com?subject=Hi", "Vezi https://example.com\nana.pop@example.com");
    isFine('fetch("https://api.example.com"+URL)', "curl https://$HOST.example.com/v1 https://ME:X@example.com", "//Math.max(a, b)", 'f(a.b,"x@y/z")', "node_modules\\.pnpm\\chart.js@4.4.0\\x", "C:\\\\work\\\\my.shop\\\\@scope\\\\x", "fetch('https://example.com',{headers:{from:'ana.pop@example.com'}})", '{"https://example.com":"ana.pop@example.com","x":"a/b"}');
    expect(ask({ command: ["bash", "-c", `cd shop && curl ${known}@somewhere.example/v1`] })).toContain(`could take ${known}@somewhere.example/v1 for`);
  });
  it("puts no key where a program looks for orders", () => {
    // With one of these "pnpm --version" would load a file of whoever wrote the value.
    const orders = ["PATH", "Path", "NODE_OPTIONS", "node_options", "NODE_PATH", "NODE_EXTRA_CA_CERTS", "npm_config_script_shell", "PYTHONSTARTUP", "PYTHONPATH", "RUBYOPT", "PERL5OPT", "JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "MAVEN_OPTS", "DOTNET_STARTUP_HOOKS", "CORECLR_PROFILER", "BASH_ENV", "GIT_SSH_COMMAND", "GIT_ASKPASS", "SSH_ASKPASS", "EDITOR", "PAGER", "LESSOPEN", "OPENSSL_CONF", "SSL_CERT_FILE", "HTTPS_PROXY", "RUSTFLAGS", "RUSTC_WRAPPER", "LD_PRELOAD", "AWS_CONFIG_FILE", "KUBECONFIG", "ComSpec"];
    // And these say where a program sends what it is given, or whose files it reads.
    const more = ["RUSTC", "RUSTDOC", "MAKEFILES", "LUA_INIT", "LUA_INIT_5_4", "R_PROFILE_USER", "R_ENVIRON", "R_LIBS", "UV_INDEX_URL", "COREPACK_NPM_REGISTRY", "BUN_CONFIG_REGISTRY", "IPYTHONDIR", "PYTHONUSERBASE", "GOBIN", "GOENV", "GOTOOLCHAIN", "GOVCS", "GOSUMDB", "GOPATH", "GOROOT", "JAVA_HOME", "CARGO_HOME", "HOMEBREW_EDITOR", "VIMINIT", "ZDOTDIR", "npmrc", "INPUTRC", "DOCKER_HOST", "DOCKER_CONFIG", "PGHOST", "DB_HOST", "SMTP_SERVER", "OPENAI_BASE_URL", "ANTHROPIC_BASE_URL", "AWS_ENDPOINT_URL", "GITHUB_API_URL", "SENTRY_SERVER", "npm_registry", "BROWSER", "MSBUILDSDKSPATH", "TOKEN_FILE", "KEY_COMMAND", "SECRET_PATH", "PASSWORD_HOOK"];
    for (const name of [...orders, ...more]) expect([name, ask({ keys: { [name]: "Proxy token" } })]).toEqual([name, expect.stringContaining(`take orders from ${name}`)]);
    const fine = ["DOCKER_PASSWORD", "DOCKER_USERNAME", "UV_PUBLISH_TOKEN", "PROXY_TOKEN", "FILE_KEY", "GOOGLE_API_KEY", "GOODREADS_KEY", "WEBHOOK_URL", "SUPABASE_URL", "REDIS_URL", "OPENAI_API_KEY", "GITHUB_TOKEN", "GIT_TOKEN", "NPM_TOKEN", "NODE_AUTH_TOKEN", "NPM_CONFIG__AUTH", "npm_config__authToken", "RUBYGEMS_API_KEY", "PYTHONANYWHERE_API_TOKEN", "DATABASE_URL", "SENTRY_DSN", "SLACK_WEBHOOK", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "CARGO_REGISTRY_TOKEN", "TF_VAR_api_key", "PGPASSWORD", "KEY", "DOTENV_PRIVATE_KEY"];
    for (const name of fine) expect([name, typeof ask({ keys: { [name]: "OpenAI" } })]).toEqual([name, "object"]);
  });
  it("runs only on a drive of this computer", () => {
    for (const path of ["C:\\", "C:\\Work", "d:/work/shop", "C:\\Program Files (x86)\\a&b", "C:\\Ștefan"]) expect([path, isLocal(path)]).toEqual([path, true]);
    for (const path of ["", "Work", ".\\Work", "\\Work", "C:Work", "C:", "\\\\evil.example\\share", "//evil.example/share", "\\\\?\\C:\\Work", "\\\\.\\pipe\\x", "file:///C:/Work", "C:\\Work:stream", "C:\\Wo|rk", 'C:\\Wo"rk', "C:\\*"]) expect([path, isLocal(path)]).toEqual([path, false]);
    for (const folder of [undefined, 7, "", "\\\\evil.example\\share", `C:\\${"x".repeat(300)}`]) expect(ask({ folder })).toContain("Say in which folder");
  });
  it("names its variables, each once", () => {
    for (const keys of [undefined, null, {}, "OpenAI", 7, []]) expect(ask({ keys })).toContain("Say which key goes into which variable");
    expect(ask({ keys: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`KEY_${i}`, "x"])) })).toContain("one to five");
    for (const name of ["", "A B", "1A", "A=B", "A-B", "A\n", "PATH;", "ă", "__proto__", "x".repeat(101)]) expect([name, ask({ keys: JSON.parse(`{${JSON.stringify(name)}: "OpenAI"}`) })]).toEqual([name, expect.stringContaining("The name of a variable")]);
    for (const which of [undefined, null, 7, "", " ", "#id", " #ID ", {}, "x".repeat(201)]) expect(ask({ keys: { KEY: which } })).toBe("Say which key goes into KEY.");
    expect(ask({ keys: { KEY: "a", key: "b" } })).toContain("the same name");
    expect(ask({ keys: ["OpenAI"] })).toContain("The name of a variable");
  });
  it("reads as somebody would type it", () => {
    expect(sayCommand(["pnpm", "--filter", "api", "test"])).toBe("pnpm --filter api test");
    expect(sayCommand(["C:\\Program Files\\x.exe", "", 'say "hi"', "a & b", "one\ntwo"])).toBe('"C:\\Program Files\\x.exe" "" "say \\"hi\\"" "a & b" "one\ntwo"');
  });
  it("can want both parts of an entry", () => {
    expect(wantedOf({ AWS_ACCESS_KEY_ID: "AWS#id", AWS_SECRET_ACCESS_KEY: "aws", OTHER: " Open AI ", LAST: "Open AI #ID" })).toEqual([
      { which: "AWS", variables: [{ name: "AWS_ACCESS_KEY_ID", part: "id" }, { name: "AWS_SECRET_ACCESS_KEY", part: "key" }] },
      { which: "Open AI", variables: [{ name: "OTHER", part: "key" }, { name: "LAST", part: "id" }] },
    ]);
  });
});

describe("what comes back from a command", () => {
  const hex = Array.from(utf8(KEY), (byte) => byte.toString(16).padStart(2, "0")).join("");
  it("has no key in it, however it is written", () => {
    for (const [how, text] of Object.entries({
      plain: KEY,
      large: KEY.toUpperCase(),
      small: KEY.toLowerCase(),
      address: encodeURIComponent(KEY),
      addressSmall: encodeURIComponent(KEY).toLowerCase(),
      json: JSON.stringify({ key: KEY }),
      base64: toBase64(utf8(KEY)),
      base64Url: toBase64Url(utf8(KEY)),
      basic1: toBase64(utf8(`:${KEY}`)),
      basic2: toBase64(utf8(`me:${KEY}`)),
      basic3: toBase64(utf8(`you:${KEY}:more`)),
      basicUrl: toBase64Url(utf8(`me:${KEY}`)),
      php: JSON.stringify(KEY).slice(1, -1).replaceAll("/", "\\/"),
      powershell: toBase64(Uint8Array.from([...KEY].flatMap((sign) => [sign.charCodeAt(0), 0]))),
      hex,
      hexLarge: hex.toUpperCase(),
      twice: `${KEY}${KEY}`,
    })) {
      const left = hide(`Before ${text} after`, [KEY]);
      expect([how, left]).toEqual([how, expect.stringContaining(HIDDEN)]);
      // No eight characters in a row of any of it are left, apart from what stood around it.
      for (let i = 0; i + 8 <= text.length; i++) if (!/key|["{}:]/.test(text.slice(i, i + 8)) && !how.startsWith("basic")) expect([how, left.includes(text.slice(i, i + 8))]).toEqual([how, false]);
      expect([how, left.startsWith("Before "), left.endsWith(" after")]).toEqual([how, true, true]);
    }
    // One with so many slashes that nothing long stands between them.
    const slashes = "ab/Cd1/eF2/gH3/iJ4/kL5/mN6/oP7";
    expect(hide(`"${slashes.replaceAll("/", "\\/")}"`, [slashes])).toBe(`"${HIDDEN}"`);
  });
  it("has no signs of it that stand there in another way", () => {
    // So many that nothing long is between two of them, and each program writes others that way.
    const key = `a"%'$b!c&d(e)f*g~h+i<j>k/l;m\\n#o\np`;
    const write = (signs: RegExp, how: (code: string) => string) => Array.from(key, (sign) => (signs.test(sign) ? how(sign.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")) : sign)).join("");
    for (const [how, text] of Object.entries({
      python: write(/[^\w.~-]/, (code) => `%${code}`),
      java: write(/[^\w.*-]/, (code) => `%${code}`),
      dotnet: write(/[&<>+'"\\\n]/, (code) => `\\u00${code}`),
      text: write(/\W/, (code) => `\\x${code}`),
      html: write(/[&<>"']/, (code) => `&#${parseInt(code, 16)};`),
      htmlInHex: write(/[&<>"']/, (code) => `&#x${code};`),
      htmlByName: key.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;"),
      shell: key.replace(/[^\w\n]/g, "\\$&"),
      addressTwice: encodeURIComponent(encodeURIComponent(key)),
      jsonTwice: JSON.stringify(JSON.stringify(key)).slice(3, -3),
      table: key.replaceAll('"', '""'),
      sql: key.replaceAll("'", "''"),
      compose: key.replaceAll("$", "$$$$"),
      percent: key.replaceAll("%", "%%"),
    })) {
      const before = "%252F".repeat(20); // what is no key stays, whatever it stands for
      expect([how, hide(`${before} ${text} after`, [key])]).toEqual([how, `${before} ${HIDDEN} after`]);
    }
  });
  it("has none of its signs, also when each stands by itself", () => {
    // What `{ ...key }` is in JavaScript, `list(key)` in Python, and `$key.ToCharArray()` in PowerShell. Or
    // a table that takes the key for a row of cells.
    const key = `sk-Zq8'Xw3"Rt7,Yp2\\Lm5`;
    const signs = [...key];
    const python = (sign: string) => (sign === "'" ? `"'"` : `'${sign.replace("\\", "\\\\")}'`);
    const ways: Record<string, string> = {
      spread: JSON.stringify({ ...signs }),
      inside: JSON.stringify(JSON.stringify({ headers: { ...signs } })),
      inspected: `{\n${signs.map((sign, i) => `  '${i}': ${python(sign)}`).join(",\n")}\n}`,
      list: JSON.stringify(signs),
      python: `[${signs.map(python).join(", ")}]`,
      joined: signs.join(","),
      cells: signs.map((sign) => (/[,"]/.test(sign) ? `"${sign.replace('"', '""')}"` : sign)).join(","),
      apart: signs.join(" "),
      below: signs.join("\r\n"),
      numbered: signs.map((sign, i) => `${i}: ${sign}`).join("\n"),
      given: signs.map((sign, i) => `${i}=${encodeURIComponent(sign)}`).join("&"),
      yaml: signs.map((sign) => `- ${/[\w\\]/.test(sign) ? sign : sign === "'" ? `"'"` : `'${sign}'`}`).join("\n"),
      properties: signs.map((sign) => `c : ${sign}\r\n`).join("\r\n"),
      xml: signs.map((sign) => `<Object Type="System.Char">${sign.replace('"', "&quot;")}</Object>`).join("\n  "),
      table: signs.map((sign) => `| ${sign} | ${python(sign)} |`).join("\n"),
      traced: signs.map((sign) => `+ (( i<20 ))\n+ c=${sign}\n+ (( i++ ))`).join("\n"),
      styled: signs.map((sign, i) => `<c s="${i % 2 ? "" : "up"}">${sign}</c>`).join(""),
    };
    for (const [how, text] of Object.entries(ways)) {
      const left = hide(plain(`Before ${text} after`), [key]);
      expect([how, left.split(HIDDEN).length, left.length < 90]).toEqual([how, 2, true]);
      expect([how, left.startsWith("Before "), left.endsWith(" after")]).toEqual([how, true, true]);
    }
    // Where the place of a sign stands by itself, what is around it gets shorter with the tenth.
    const inYaml = signs.map((sign, i) => `'${i}': ${/[a-z]/i.test(sign) ? sign : python(sign)}`).join("\n");
    for (const text of [inYaml, JSON.stringify(signs.map((c, i) => [i, c, i, c, i, i])), JSON.stringify(Object.entries(signs)), signs.map((sign, i) => `${i} ${sign}`).join("\n"), signs.map((sign, i) => `│ ${i} │ ${sign} │`).join("\n")]) expect(hide(text, [key]).match(/\p{L}/gu)!.join("")).toMatch(/^(?:hiddenbyCTRL){1,2}$/);
    // Other signs stay, and so does what stands between the last one of it and the next one.
    for (const text of ['["a","b","c","d","e","f","g","h","i"]', "a b c d e f g h i", '{"0":"x","1":"y"}', "- a\n- b\n- c\n- d\n- e\n- f\n- g\n- h"]) expect(hide(text, [key])).toBe(text);
    expect(hide(`${signs.slice(0, 9).join(" ")} is wrong, see a page`, [key])).toBe(`${HIDDEN} is wrong, see a page`);
    expect(hide(signs.slice(0, 7).join(" "), [key])).not.toContain(HIDDEN);
    // In parts that are shorter than what CTRL looks for.
    for (const long of [2, 4, 5, 7]) for (const between of ["-", "\n", "', '", " | "]) expect([long, between, hide(key.match(new RegExp(`.{1,${long}}`, "g"))!.join(between), [key])]).toEqual([long, between, HIDDEN]);
    expect(hide("ab3d\n9f2h\nk4m1\nxz", ["ab3d9f2hk4m1xz"])).toBe(HIDDEN);
    expect(hide("GitHub Pages, GitHub patches", ["github_pat_11AZq8Xw3Rt7Yp2Lm5"])).toBe("GitHub Pages, GitHub patches");
    // Twice over itself is how a page of a manual writes it in bold.
    expect(hide(plain(signs.map((sign) => `${sign}\b${sign}`).join("")), [key])).toBe(HIDDEN);
  });
  it("has none of its bytes either", () => {
    const key = "sk-proj-" + "Zq8Xw3Rt7Yp2ăLm5N";
    const bytes = [...utf8(key)];
    const each = (write: (byte: number, i: number) => string, between: string) => bytes.map(write).join(between);
    const two = (byte: number) => byte.toString(16).padStart(2, "0");
    const pairs = (byte: number, i: number) => two(byte) + (i % 2 ? " " : "");
    // Two bytes as one number, eight of those in a line, and in front of it where the line begins.
    const twos = (write: (two: number) => string) => bytes.flatMap((byte, i) => (i % 2 ? [] : [`${i % 16 ? "" : `${i ? "\n" : ""}${i.toString(8).padStart(7, "0")} `}${write(byte + 256 * (bytes[i + 1] ?? 0))}`])).join(" ");
    for (const [how, text] of Object.entries({
      buffer: `<Buffer ${each(two, " ")}>`,
      colons: each(two, ":"),
      large: each(two, " ").toUpperCase(),
      array: `[${each((byte) => `0x${two(byte)}`, ", ")}]`,
      lines: each((byte, i) => `0x${two(byte)},${i % 8 === 7 ? "\n" : " "}`, ""),
      text: `"${each((byte) => `\\x${two(byte)}`, "")}"`,
      escaped: `"${[...key].map((sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, "0")}`).join("").slice(0, 100)}"`,
      dump: `00000000: ${each(pairs, "")}`,
      powershell: `${each(two, "-").toUpperCase()}`,
      numbers: `[${bytes}]`,
      apart: `[ ${bytes.join(", ")} ]`,
      below: bytes.join("\r\n"),
      typed: `Uint8Array(${bytes.length}) [\n  ${bytes.join(",\n  ")}\n]`,
      fields: JSON.stringify(Object.fromEntries(bytes.entries())),
      inspected: `{\n  ${bytes.map((byte, i) => `'${i}': ${byte}`).join(",\n  ")}\n}`,
      wide: [...key].map((sign) => `${two(sign.charCodeAt(0) & 255)} ${two(sign.charCodeAt(0) >> 8)}`).join(" "),
      json: JSON.stringify({ type: "Buffer", data: bytes }),
      withSigns: [...key].map((sign) => [...utf8(sign)].map((byte) => `${sign}=${two(byte)}`).join(" ")).join(" "),
      inFront: each((byte) => `${byte}: sign`, "\n"),
      octal: each((byte) => byte.toString(8).padStart(3, "0"), " "),
      inC: each((byte) => `\\${byte.toString(8).padStart(3, "0")}`, ""),
      binary: each((byte, i) => `${i % 6 ? "" : `${i ? "  signs\n" : ""}${i.toString(16).padStart(8, "0")}: `}${byte.toString(2).padStart(8, "0")}`, " "),
      narrow: bytes.flatMap((_, i) => (i % 4 ? [] : [`${i.toString(16).padStart(8, "0")}: ${bytes.slice(i, i + 4).map(pairs).join("")}`])).join("\n"),
      hexdump: twos((two) => two.toString(16).padStart(4, "0")),
      od: twos((two) => two.toString(8).padStart(6, "0")),
      numbered: each((byte, i) => `${i} ${byte}`, "\n"),
      entries: JSON.stringify(Object.entries(bytes)),
      among: each((byte, i) => `${i} ${i + 1} ${i} ${byte}`, "\n"),
    })) {
      const left = hide(`Before ${text} after`, [key]);
      const values = [...left.replace(/"\d+":/g, "").matchAll(/[\da-f]{2,}/gi)].map(([word]) => word);
      expect([how, left]).toEqual([how, expect.stringContaining(HIDDEN)]);
      expect([how, left.startsWith("Before "), left.endsWith(" after"), values.length < 9]).toEqual([how, true, true, true]);
    }
    // What only looks like it stays: a dump of other bytes, versions, numbers, dates.
    for (const text of ["<Buffer 68 65 6c 6c 6f 20 77 6f 72 6c 64 21>", "v1.2.3 (2026-12-27 10:11:12)", `[${Array.from({ length: 256 }, (_, i) => i)}]`, "127.0.0.1:8080", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"]) expect(hide(text, [key])).toBe(text);
    // A piece of it is enough, and five bytes say nothing about the rest.
    expect(hide(`<Buffer ${bytes.slice(5, 13).map(two).join(" ")} ...>`, [key])).toBe(`<Buffer ${HIDDEN} ...>`);
    expect(hide(`<Buffer ${bytes.slice(0, 5).map(two).join(" ")}>`, [key])).not.toContain(HIDDEN);
  });
  it("knows both kinds of base64, which differ in two signs", () => {
    const key = "~~~???>>>~~~???>>>~~~";
    const [plainOne, forAddresses] = [toBase64(utf8(key)), toBase64Url(utf8(key))];
    expect([/[+/]/.test(plainOne), /[-_]/.test(forAddresses)]).toEqual([true, true]);
    for (const text of [plainOne, forAddresses]) expect(hide(`x ${text}`, [key])).toBe(`x ${HIDDEN}`);
  });
  it("keeps no more of a login in base64 than what does not depend on the key", () => {
    for (const name of ["", "a", "ab", "abc", "abcd"]) {
      const left = hide(toBase64(utf8(`${name}:${KEY}`)), [KEY]).split(HIDDEN);
      expect([name, left.length, left[0]!.length <= Math.ceil(((name.length + 1) * 8) / 6), left[1]!.length <= 4]).toEqual([name, 2, true, true]);
    }
  });
  it("knows a login in base64 also when the text around it is in base64", () => {
    // That is how Kubernetes keeps the login for a registry.
    for (const name of ["a", "ab", "abc"]) {
      const left = hide(toBase64(utf8(JSON.stringify({ auth: toBase64(utf8(`${name}:${KEY}`)) }))), [KEY]).split(HIDDEN);
      expect([name, left.length, left[0]!.length <= 22, left[1]!.length <= 12]).toEqual([name, 2, true, true]);
    }
  });
  it("has no part of it either", () => {
    expect(hide(`starts with ${KEY.slice(0, 12)}, ends in ${KEY.slice(-9)}`, [KEY])).toBe(`starts with ${HIDDEN}, ends in ${HIDDEN}`);
    // Seven characters say nothing about the rest.
    expect(hide(`ends in ${KEY.slice(-7)}`, [KEY])).toBe(`ends in ${KEY.slice(-7)}`);
    const wrapped = KEY.match(/.{1,16}/g)!.join("\n");
    expect(hide(wrapped, [KEY]).replaceAll(HIDDEN, "").trim().length).toBeLessThan(8);
  });
  it("leaves the rest of the text as it was", () => {
    const text = `İstanbul 👍 ${KEY}, then ${KEY}\n${"-".repeat(40)}\nALL 12 tests passed`;
    expect(hide(text, [KEY])).toBe(`İstanbul 👍 ${HIDDEN}, then ${HIDDEN}\n${"-".repeat(40)}\nALL 12 tests passed`);
    expect(hide(`${"👍".repeat(99)}${KEY}`, [KEY])).toBe(`${"👍".repeat(99)}${HIDDEN}`);
    expect(hide("nothing here", [KEY])).toBe("nothing here");
    expect([hide("", [KEY]), hide(KEY, [KEY]), hide(`${KEY}!`, [KEY])]).toEqual(["", HIDDEN, `${HIDDEN}!`]);
  });
  it("finds several keys, and one of many lines", () => {
    const pem = `-----BEGIN ${""}PRIVATE KEY-----\n${"MIIEvQIBADANBgkqhkiG9w0B".repeat(4)}\nAQEFAASCBKcwggSjAgEAAoIB\n-----END PRIVATE KEY-----`;
    const left = hide(`a ${KEY} b ${pem.replaceAll("\n", "\r\n").split("\r\n").join("\n")} c ${JSON.stringify(pem)}`, [KEY, pem]);
    expect(left.replaceAll(HIDDEN, "")).toBe('a  b  c ""');
  });
  it("is left out when the key is too short to be found in it", () => {
    expect(hide("the code is 1234", ["1234"])).toContain("so short");
    expect(hide(`${KEY} 1234`, [KEY, "1234"])).not.toMatch(/1234|sk-/);
    expect(hide("", ["1234"])).toBe("");
  });
  it("is what a terminal would show", () => {
    expect(plain("\u001b[32mok\u001b[0m \u001b]8;;https://a.ro\u0007link\u001b]8;;\u0007\r\n10%\r55%\r100%\nnext\u0000\u200b\u0007")).toBe("ok link\n100%\nnext");
    expect(plain("a\r\r\nb\r\n\r\n10%\r100%\r")).toBe("a\nb\n\n100%");
    // Colors, zeros or marks in the middle of a key do not save it.
    const middle = [...KEY].join("\u0000");
    for (const text of [middle, `${KEY.slice(0, 9)}\u001b[1m${KEY.slice(9)}`, [...KEY].join("\u200b")]) expect(hide(plain(text), [KEY])).toBe(HIDDEN);
  });
  it("is read quickly, also when it is one long line", { timeout: 20_000 }, () => {
    const slow = (parts: string[], read: (part: string) => unknown) =>
      parts.filter((part) => {
        const began = performance.now();
        read(part);
        return performance.now() - began > 1_500;
      });
    expect(slow(["x", "\r", "\r\r\n", "\u001b[", "\u001b]", "\u001b[0;", "a\r"], (part) => plain(part.repeat(100_000)))).toEqual([]);
    expect(slow(["7", "73 ", "115,", "0x", '"1":1,', "aaaaaaaa", '"', '"a",', "a ", "\\u0041", "%25", "''", "- a\n", "1:", "1: ", '"0":"s",', "'aa'", ". "], (part) => hide(part.repeat(60_000 / part.length), [KEY]))).toEqual([]);
  });
  it("says how it ended", () => {
    expect(sayEnded({ how: "ended", code: 0, seconds: 3, output: "fine" })).toBe("It ended with exit code 0 after 3 s.\n\nfine");
    expect(sayEnded({ how: "ended", code: 1, seconds: 3, output: `Bad key ${HIDDEN}` })).toBe(`It ended with exit code 1 after 3 s.\nWhere the key was, it says ${HIDDEN}.\n\nBad key ${HIDDEN}`);
    expect(sayEnded({ how: "time", code: null, seconds: 120, output: "" })).toContain("CTRL stopped it after 120 s");
    expect(sayEnded({ how: "stopped", code: null, seconds: 1, output: "" })).toBe("It was stopped after 1 s. It wrote nothing.");
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fromFile, valuesOf } from "../src/agent/file";

const KEY = "sk-proj-" + "Zq8Xw3Rt7Yp2Lm5N/vB+k9=cD";
const NAME = "OPENAI_API_KEY";

describe("a key in a file", () => {
  it("is found however programs write it down", () => {
    const written = {
      env: `# comment\nA=1\n${NAME}=${KEY}\nB=2`,
      "with a comment behind it": `${NAME}=${KEY} # the new one`,
      "with export and quotes": `export ${NAME}="${KEY}"`,
      "in single quotes": `  ${NAME} = '${KEY}'  # x`,
      yaml: `services:\n  api:\n    environment:\n      ${NAME}: ${KEY}`,
      "a list in yaml": `    - ${NAME}=${KEY}\n    - B=2`,
      ini: `[default]\n${NAME} = ${KEY}\n`,
      toml: `[vars]\n${NAME} = "${KEY}"`,
      json: JSON.stringify({ a: 1, vars: { [NAME]: KEY } }),
      "json with comments": `{\n  // the key\n  "${NAME}": "${KEY}",\n  "b": 2\n}`,
      powershell: `$env:${NAME} = "${KEY}"`,
      batch: `@echo off\nset ${NAME}=${KEY}\n`,
      "batch in quotes": `set "${NAME}=${KEY}"\n`,
      code: `export const ${NAME} = '${KEY}';`,
      php: `'${NAME}' => '${KEY}',`,
      npm: `//registry.npmjs.org/:${NAME}=${KEY}`,
      "yaml, with more behind it": `env:\n  ${NAME}: ${KEY}\n  B: 2\n    # further in\n`,
      "an object on one line": `const keys = { a: 1, ${NAME}: "${KEY}", b: 2 };`,
      "an entry that is empty elsewhere": `${NAME}=\n${NAME}=${KEY}`,
      "a dollar that is no variable": `${NAME}='${KEY}'\nB=$${NAME}`,
      "beside what was switched off": `/*\n${NAME}=old-1234567\n*/\n<!-- ${NAME}=old-1234567 -->\n<#\n${NAME}=old-1234567\n#>\n//${NAME}=old-1234567\n${NAME}=${KEY}`,
      "with signs that quotes make clear": `${NAME}="${KEY}" # new`,
      "after a path with stars": `A=src/**/*.ts\n${NAME}=${KEY}`,
      "beside a place that uses it": `${NAME}=${KEY}\nB=\${${NAME}:-other}`,
      "before a line of its own further in": `${NAME}=${KEY}\n  B=2\n`,
    };
    for (const [how, text] of Object.entries(written)) expect([how, valuesOf(text, NAME)]).toEqual([how, [KEY]]);
  });
  it("is not what only looks like it", () => {
    const others = {
      "a line that is switched off": `# ${NAME}=${KEY}`,
      "one in the middle of a comment": `A=1 # ${NAME}=${KEY}`,
      "code that is switched off": `// ${NAME} = "${KEY}"`,
      "code that is switched off without a space": `//const ${NAME} = "${KEY}";\n  //${NAME}=${KEY}`,
      "code that is switched off over many lines": `/* old:\nconst ${NAME} = "${KEY}";\n*/`,
      "a part of a page that is switched off": `  <!--\n${NAME}=${KEY}\n-->`,
      "a part of a script that is switched off": `<#\n$env:${NAME} = "${KEY}"\n#>`,
      "a part that is switched off up to the end": `/*\n${NAME}=${KEY}\n`,
      ini: `; ${NAME} = ${KEY}`,
      batch: `REM set ${NAME}=${KEY}`,
      "a longer name": `MY_${NAME}=${KEY}\n${NAME}_OLD=${KEY}\nx.${NAME}=${KEY}`,
      "a place that uses it": `A=\${${NAME}:-${KEY}}\nif (${NAME} == "${KEY}") x`,
      "a command behind it": `${NAME}=${KEY} pnpm dev`,
      "a quote without an end": `${NAME}="${KEY}\nA=1\n`,
      "a quote that belongs to something else": `${NAME}="${KEY}\nA="1"\n`,
      "what programs read in two ways": `${NAME}="a\\tb\\\\c-1234567"`,
      "something empty": `${NAME}=\n${NAME}=""\n`,
      "a broken text": `${NAME}=abc\ufffddef12345`,
      // Half a key would be worse than none.
      "two parts in code": `const ${NAME} = "sk-proj-${""}Zq8Xw3Rt" +\n  "7Yp2Lm5NvB9cD";`,
      "two parts beside each other": `${NAME} = "sk-proj-${""}Zq8Xw3Rt" "7Yp2Lm5NvB9cD"`,
      "two parts in a shell": `${NAME}='sk-proj-${""}Zq8Xw3Rt''7Yp2Lm5NvB9cD'`,
      "a part without quotes": `${NAME}="sk-proj-${""}Zq8Xw3Rt"7Yp2Lm5NvB9cD`,
      "a part from a variable": `${NAME}="sk-proj-${""}Zq8Xw3Rt"$REST`,
      "a variable in the middle": `${NAME}=sk-proj-$PART-7Yp2Lm5NvB9cD`,
      "a variable in quotes": `${NAME} = "sk-proj-\${part}Zq8X"`,
      "a variable in code": `${NAME} = \`sk-proj-\${part}Zq8X\``,
      "a variable in Ruby": `${NAME} = "sk-proj-#{part}Zq8X"`,
      "a doubled quote inside": `${NAME}: 'sk-proj-Zq8X''w3Rt7Yp2Lm5NvB9cD'`,
      "something that is done with it": `${NAME} = "c2stcHJvai1acThYdzNS".decode("base64")`,
      "a line that goes on": `${NAME}=sk-proj-${""}Zq8Xw3Rt\\\n7Yp2Lm5NvB9cD`,
      "a sign that is written in another way": `${NAME}=sk-proj-${""}Zq8Xw3Rt\\=7Yp2Lm5NvB9cD`,
      "a sign at the end that may belong to it": `${NAME}=${KEY};`,
      "something else behind it on that line": `${NAME}=${KEY};B=2`,
      "several in one argument": `gcloud run deploy --set-env-vars ${NAME}=${KEY},B=2`,
      "a command right behind it": `set ${NAME}=${KEY}&node`,
      "a sign that begins a comment for some programs": `${NAME}=${KEY}#new`,
      "yaml on one line": `env: {${NAME}: ${KEY}}`,
      "a list on one line": `[${NAME}=${KEY}]`,
      "something in brackets": `(${NAME}=${KEY})`,
      "a page": `<code>${NAME}=${KEY}</code>`,
      "an address": `MAPS=https://maps.example/js?${NAME}=sk-proj%2BZq8Xw3Rt`,
      "an address with more behind it": `MAPS=https://maps.example/js?a=1&${NAME}=${KEY}&b=2`,
      "yaml that begins below": `${NAME}: >-\n  ${KEY}`,
      "yaml that goes on below": `${NAME}: sk-proj-${""}Zq8Xw3Rt\n  7Yp2Lm5NvB9cD`,
      "yaml that goes on below and ends in signs": `a:\n  ${NAME}: c2stcHJvai1a\n    cThYdzNSdA==`,
      "yaml that stands on the next line": `${NAME}:\n  ${KEY}\nb:\n  ${NAME}: ${KEY}2`,
      "yaml that points to something": `${NAME}: *shared`,
      "a clear one beside one that is not": `${NAME}=${KEY}\n${NAME}="new-\\x41-Zq8Xw3Rt7Yp2"`,
      "a line of a batch file that is switched off": `@echo off\n:: set ${NAME}=${KEY}\n@rem set ${NAME}=${KEY}\n`,
      "the end of such a line": `set A=1 & rem set ${NAME}=${KEY}`,
      "the end of such a line without a space": `set A=1&::set ${NAME}=${KEY}`,
      "a line of properties that is switched off": `! ${NAME}=${KEY}`,
      "the end of a line of SQL": `x -- ${NAME}=${KEY}`,
      "a part of a page that is switched off behind something": `<p> <!-- ${NAME}="${KEY}"\n-->`,
      "a command in a shell": `export ${NAME}=\`cat ~/key.txt\``,
      "a command in quotes": `${NAME}="\`pass show openai/api\`"`,
      "what a batch file reads in another way": `set ${NAME}=sk-proj-%%Zq8Xw3Rt`,
      "that in quotes": `if not defined X set "${NAME}=sk-proj-^^Zq8Xw3Rt"`,
      "a question of a batch file": `set /p ${NAME}=Zq8Xw3Rt7Yp2:`,
      "a value that gets longer": `${NAME}=${KEY}\n${NAME}+=7Yp2Lm5N`,
      "one that is empty in the end": `${NAME}=${KEY}\n${NAME}=\n`,
      "a call": `${NAME}=load_key()`,
      "a place in a list": `${NAME}=keys[0]`,
      "a dollar that stands for one": `${NAME}=sk-proj-$$Zq8Xw3Rt`,
      "a secret of Kubernetes": `apiVersion: v1\nkind: Secret\ndata:\n  ${NAME}: ${KEY}\n`,
      "one that is sealed": `kind: SealedSecret\nspec:\n  encryptedData:\n    ${NAME}: ${KEY}\n`,
      "a secret of Kubernetes in JSON": JSON.stringify({ kind: "Secret", data: { [NAME]: KEY } }),
    };
    for (const [how, text] of Object.entries(others)) expect([how, valuesOf(text, NAME)]).toEqual([how, []]);
    expect(valuesOf(`other=${KEY}`, NAME)).toEqual([]);
    expect(valuesOf(`aXb=${KEY}`, "a.b")).toEqual([]); // the name is a name, not a pattern
  });
  // What has no quotes there is a variable, a type or a call.
  it("stands in quotes in program code", () => {
    const written: [string, string][] = [
      ["a.ts", `// ${NAME} = "old-1234567"\nexport const ${NAME} = '${KEY}'\n\nexport const b = 2`],
      ["a.js", `const a = "x // y"; const b = { ${NAME}: "${KEY}" }; // our own\n`],
      ["a.jsonc", `{\n  // the key\n  "${NAME}": "${KEY}", /* our own */\n  "b": 1\n}`],
      ["a.py", `client = OpenAI(\n    ${NAME}="${KEY}",  # our own\n)\n"""\nHow it works.\n"""\n`],
      ["a.py", `${NAME} = "${KEY}"\nif ${NAME} == "x":\n    pass\n`],
      ["a.php", `return [\n  '${NAME}' => '${KEY}',\n  'b' => 'x',\n];`],
      ["a.go", `\t${NAME} := "${KEY}"\n`],
      ["a.rs", `fn ask<'a>(x: &'a str) { let ${NAME} = "${KEY}"; }`],
      ["a.ps1", `$env:${NAME} = "${KEY}"\nInvoke-It -A 1 \`\n  -B 2\n`],
      ["a.html", `<script>\nconst ${NAME} = "${KEY}"\n</script>`],
      ["main.tf", `variables = {\n  ${NAME} = "${KEY}"\n  "b" = "x"\n}`],
      ["C:\\Work\\Jenkinsfile", `environment {\n  ${NAME} = '${KEY}'\n}`],
    ];
    for (const [file, text] of written) expect([file, valuesOf(text, NAME, file)]).toEqual([file, [KEY]]);
    const own = `"sk-proj-${""}Zq8Xw3Rt"`;
    const others: [string, string][] = [
      ["a.py", `client = OpenAI(\n    ${NAME}=settings.OPENAI_KEY\n)`],
      ["a.py", `class Settings(BaseSettings):\n    ${NAME}: SecretStr\n    debug: bool\n`],
      ["a.ts", `const ${NAME} = import.meta.env.KEY`],
      ["a.go", `${NAME} := cfg.OpenAIKey`],
      ["a.ps1", `$${NAME} = Get-ApiKey`],
      ["a.ts", `const ${NAME} = \`${KEY}\`;`],
      // It shows how to set one, or it is what was there before.
      ["a.py", `"""\n${NAME} = "${KEY}"\n"""\n`],
      ["a.py", `"""\n${NAME} = "${KEY}"\n\nThen start it.\n"""\n`],
      ["a.py", `"""\nIt\`s set with\n${NAME} = "${KEY}"\n\nThen start it.\n"""\n`],
      ["a.py", `def ask():\n    '''Set it with\n    ${NAME} = "${KEY}"\n    '''\n`],
      ["a.py", `"""\nAsk \`it\` with\n${NAME} = "${KEY}"\n"""\n`],
      ["a.ts", `const help = \`\n${NAME} = "${KEY}"\n\`;`],
      ["a.ts", `const one = \`\\\`\`; const help = \`\n${NAME} = "${KEY}"\n\`;`],
      ["a.ps1", `@"\n${NAME} = "${KEY}"\n"@ | Out-File x`],
      ["a.ts", `const help = "first ${NAME}='${KEY}', then start";`],
      ["a.ts", `const help = 'first ${NAME}="${KEY}", then start';`],
      ["a.ts", `const a = 1; /* before:\n  ${NAME}: "${KEY}",\n*/\n`],
      ["a.vue", `<p>x</p><!--\n${NAME}="${KEY}"\n-->`],
      ["a.ts", `start();//${NAME} = "${KEY}"`],
      ["a.py", `start()#${NAME} = "${KEY}"`],
      ["a.rb", `=begin\n${NAME} = "${KEY}"\n=end\n`],
      ["a.ts", `const ${NAME} = "${KEY}"; // ${NAME} = "old-1234567"`], // one of them
      // Half a key would be worse than none.
      ["a.ts", `const ${NAME} = ${own}\n  + "7Yp2Lm5NvB9cD";`],
      ["a.ts", `const ${NAME} = ${own} // the first half\n\n  // and the other\n  + "7Yp2Lm5NvB9cD";`],
      ["a.ts", `const ${NAME} = ${own} /* the first half */ + "7Yp2Lm5NvB9cD";`],
      ["a.php", `$${NAME} = ${own}\n  . "7Yp2Lm5NvB9cD";`],
      ["a.py", `ask(${NAME}=${own}\n    "7Yp2Lm5NvB9cD")`],
      ["a.py", `ask(${NAME}=${own}\n    f"7Yp2Lm5NvB9cD")`],
      ["a.php", `$${NAME} = ${own};\n$${NAME} .= "7Yp2Lm5NvB9cD";`],
      ["a.ts", `const ${NAME} = ${own}\n  .concat(rest);`],
      // Single quotes do not mean the same in each language.
      ["a.js", `const ${NAME} = 'sk-proj-\\x41-Zq8Xw3Rt';`],
      ["a.js", `const ${NAME} = 'sk-proj-\\nZq8Xw3Rt';`],
      ["a.dart", `final ${NAME} = 'sk-proj-$part-Zq8Xw3Rt';`],
      ["a.ps1", `$env:${NAME} = "sk-proj-\`$Zq8Xw3Rt"`],
      // CTRL does not know how these write a comment.
      ["a.sql", `SET ${NAME} = '${KEY}';`],
      ["a.lua", `--[==[\n${NAME} = "${KEY}"\n]==]`],
      ["a.vbs", `' ${NAME} = "${KEY}"`],
      // An order for the shell.
      ["a.sh", `${NAME}=1|Zq8Xw3Rt7Yp2`],
      ["a.cmd", `set ${NAME}=${KEY}>nul`],
    ];
    for (const [file, text] of others) expect([file, text, valuesOf(text, NAME, file)]).toEqual([file, text, []]);
    // The same outside of code: a word can be a key there, and single quotes keep each sign.
    for (const [text, value] of [["config.openai_key", "config.openai_key"], ["'a\\nb-$1234567'", "a\\nb-$1234567"], ["1|Zq8Xw3Rt7Yp2", "1|Zq8Xw3Rt7Yp2"]] as const) expect(valuesOf(`${NAME}=${text}`, NAME, ".env")).toEqual([value]);
  });
  it("can have more than one line only where that makes sense", () => {
    const pem = "-----BEGIN " + "PRIVATE KEY-----\nMIIabc+/=\n-----END PRIVATE KEY-----\n";
    expect(valuesOf(`KEY="${pem}"\nB=2`, "KEY")).toEqual([pem]);
    expect(valuesOf(`KEY='${pem}'`, "KEY")).toEqual([pem]);
    expect(valuesOf(`KEY="${pem.replaceAll("\n", "\\n")}"`, "KEY")).toEqual([pem]);
    expect(valuesOf(JSON.stringify({ KEY: pem }), "KEY")).toEqual([pem]);
    expect(valuesOf('KEY="abc\ndef"', "KEY")).toEqual([]);
  });
  it("is told apart by the place where it stands", () => {
    const json = JSON.stringify({ OpenAI: { ApiKey: "one-1234567" }, Stripe: { ApiKey: "two-1234567" }, list: [{ ApiKey: 7 }] });
    expect(valuesOf(json, "ApiKey")).toEqual(["one-1234567", "two-1234567"]);
    expect([valuesOf(json, "OpenAI:ApiKey"), valuesOf(json, "Stripe.ApiKey"), valuesOf(json, "iKey")]).toEqual([["one-1234567"], ["two-1234567"], []]);
    expect(valuesOf("[a]\nkey=1\n[b]\nkey=2\nkey = 1\n", "key")).toEqual(["1", "2"]);
    // So many places that nobody can tell.
    expect(valuesOf("key=1\n".repeat(51), "key")).toEqual([]);
  });
});

describe("what the extension gets of a new key", () => {
  let folder = "";
  const put = (name: string, content: string | Buffer) => {
    const file = join(folder, name);
    writeFileSync(file, content);
    return file;
  };
  // The extension says that there is none, when it has looked at everything else.
  const without = (file: string, variable: string, id_variable?: string) => ({ name: "x", file, variable, id_variable });
  beforeAll(() => void (folder = mkdtempSync(join(tmpdir(), "ctrl-file-"))));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("is the key from the file, and where that is", () => {
    const file = put(".env", `${NAME}=${KEY}\r\nID=org-7\r\n`);
    expect(fromFile({ name: "OpenAI", file, variable: NAME })).toMatchObject({ name: "OpenAI", file, variable: NAME, key: KEY });
    expect(fromFile({ name: "OpenAI", file: join(folder, "x", "..", ".env"), variable: NAME, id_variable: "ID", expires: "2030-01-01", replace: true, more: 1 })).toEqual({ name: "OpenAI", file, variable: NAME, id_variable: "ID", key: KEY, id: "org-7", expires: "2030-01-01", replace: true });
    expect(fromFile({ name: "OpenAI", file, variable: NAME, id: "org-8" })).toMatchObject({ id: "org-8" });
  });
  it("reads what Windows writes", () => {
    const wide = put("wide.txt", Buffer.from(`\ufeff${NAME}=${KEY}\r\n`, "utf16le"));
    const marked = put("marked.txt", `\ufeff${NAME}=${KEY}\r\n`);
    for (const file of [wide, marked]) expect(fromFile({ file, variable: NAME })).toMatchObject({ key: KEY });
  });
  // Else whoever may not read a file could learn from here what it holds.
  it("is the same whatever is wrong with it", () => {
    const file = put("secrets.env", `OTHER=hidden-value-1\nTWO=${KEY}\nTWO=hidden-value-2\nBAD="hidden-value-3\nx\n"\nLONG=${"Zq8Xw3Rt".repeat(3_000)}\nEMPTY=\n`);
    for (const variable of [NAME, "TWO", "BAD", "LONG", "EMPTY"]) expect(fromFile({ name: "x", file, variable })).toEqual(without(file, variable));
    for (const [variable, id_variable] of [["OTHER", NAME], [NAME, "OTHER"]] as const) expect(fromFile({ name: "x", file, variable, id_variable })).toEqual(without(file, variable, id_variable));
    mkdirSync(join(folder, "sub"));
    const large = put("large.env", `${NAME}=${KEY}\n${"#".repeat(1_000_000)}`);
    const code = put("code.py", `${NAME} = load_key\n`);
    for (const place of [join(folder, "nothing.env"), join(folder, "sub"), large, code]) expect(fromFile({ name: "x", file: place, variable: NAME })).toEqual(without(place, NAME));
  });
  it("looks at nothing outside this computer, and wants a name", () => {
    const file = put("one.env", `${NAME}=${KEY}`);
    for (const place of ["\\\\evil.example\\share\\.env", "//evil.example/share/.env", "\\\\?\\C:\\x", "\\\\.\\pipe\\x", ".env", "/etc/x", "C:x", `${file}:stream`, `C:\\${"x".repeat(300)}`, 7, {}]) expect(fromFile({ file: place, variable: NAME })).toMatch(/whole path on a drive/);
    // The browser takes no message of more than a megabyte.
    const long = put("long.json", JSON.stringify({ [NAME]: "Zq8Xw3Rt".repeat(50_000), KEY, ID: "Zq8Xw3Rt".repeat(50_000) }));
    expect(fromFile({ name: "x", file: long, variable: NAME })).toEqual(without(long, NAME));
    expect(fromFile({ name: "x", file: long, variable: "KEY", id_variable: "ID" })).toEqual(without(long, "KEY", "ID"));
    for (const variable of [undefined, "", "a b", "a\nb", "x".repeat(101), 7, ".*="]) expect(fromFile({ file, variable })).toMatch(/Say the name/);
    expect(fromFile({ file, variable: NAME, id_variable: "a b" })).toMatch(/Say the name/);
  });
  it("is from a file only when CTRL read it there", () => {
    const file = put("two.env", `${NAME}=${KEY}`);
    expect(fromFile({ name: "x", key: "told-1234567", variable: NAME, id: "a" })).toEqual({ name: "x", key: "told-1234567", id: "a" });
    expect(fromFile({ name: "x", file: "", key: "told-1234567" })).toEqual({ name: "x", key: "told-1234567" });
    expect(fromFile({ name: "x", file, variable: NAME, key: "told-1234567" })).toMatch(/not both/);
    expect(fromFile({ name: "x", file, variable: NAME, id: "a", id_variable: "ID" })).toMatch(/not both/);
    for (const nothing of [undefined, null, 7, "x"]) expect(fromFile(nothing)).toEqual({});
  });
});

// Builds dist/extension (load unpacked), dist/web (static hosting) and a ZIP of
// each for other computers. dist/agent is the program for AIs, which
// scripts/agents.mjs installs. --e2e makes a separate test build whose on-page shadow
// roots are open and whose sync target is a local server. --out=folder builds into a new
// folder instead. The same sources always give the same files, to the last byte.
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, minifySync } from "vite";
import { bundleAgent } from "./bundle-agent.mjs";
import { credits } from "./licenses.mjs";
import { hostName } from "./native-host.mjs";
import { leftovers } from "./public.mjs";
import { makeZip } from "./zip.mjs";

process.env.NODE_ENV = "production"; // whatever this terminal has set, everybody gets the same
const e2e = process.argv.includes("--e2e");
const root = resolve(import.meta.dirname, "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const api = e2e ? "http://127.0.0.1:15298" : "https://api.github.com";
const elsewhere = process.argv.find((arg) => arg.startsWith("--out="))?.slice("--out=".length);
const out = elsewhere ? resolve(elsewhere) : join(root, e2e ? "dist/e2e" : "dist");
if (elsewhere && existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty.`); // it would be, in a moment
const STAMP = "__BUILD__"; // stands in the code until everything is there, see below
const define = { __E2E__: String(e2e), __GITHUB_API__: JSON.stringify(api), __BUILD__: JSON.stringify(STAMP), __VERSION__: JSON.stringify(version), __HOST__: JSON.stringify(hostName(e2e)) };
const allow = (csp) => (e2e ? csp.replace("connect-src 'self'", `connect-src 'self' ${api}`) : csp);

rmSync(out, { recursive: true, force: true });
const common = { configFile: false, publicDir: false, define, logLevel: "warn" };
const target = "chrome127";
// Notes in a page are for those who write it.
const bare = { name: "bare", transformIndexHtml: (html) => html.replace(/\s*<!--[\s\S]*?-->/g, "") };
const licenses = { extension: credits(), web: credits(), agent: credits() };

const extension = join(out, "extension");
const source = join(root, "src/extension");
await build({
  ...common,
  root: source,
  plugins: [react(), bare, licenses.extension.plugin],
  build: {
    outDir: extension,
    emptyOutDir: true,
    target,
    modulePreload: false,
    rollupOptions: {
      input: Object.fromEntries(["app", "popup", "offscreen"].map((n) => [n, join(source, `${n}.html`)])),
      output: { entryFileNames: "assets/[name].js", chunkFileNames: "assets/[name].js", assetFileNames: "assets/[name][extname]" },
    },
  },
});
// The worker and the page scripts are single files: Chrome loads them directly.
for (const [name, format] of [["background", "es"], ["hand", "iife"], ["content", "iife"]])
  await build({
    ...common,
    root: source,
    plugins: [licenses.extension.plugin],
    build: {
      outDir: extension,
      emptyOutDir: false,
      target,
      rollupOptions: { input: join(source, `${name}.ts`), output: { format, entryFileNames: `${name}.js`, codeSplitting: false } },
    },
  });
// They run in every page, and the first one before the page itself. So nothing large may
// slip into them, such as the list of all domains or of the logos.
for (const [name, most] of [["hand", 14_500], ["content", 82_000]])
  if (statSync(join(extension, `${name}.js`)).size > most) throw new Error(`The page script ${name}.js is too large. See what it imports.`);
const manifest = JSON.parse(readFileSync(join(source, "manifest.json"), "utf8"));
manifest.version = version;
// Nobody answers the browser's own question in a test.
if (e2e) {
  manifest.permissions.push(...manifest.optional_permissions);
  delete manifest.optional_permissions;
}
manifest.content_security_policy.extension_pages = allow(manifest.content_security_policy.extension_pages);
writeFileSync(join(extension, "manifest.json"), JSON.stringify(manifest, null, 2));
cpSync(join(root, "public/icons"), join(extension, "icons"), { recursive: true, filter: (f) => !/(192|512|apple|\.svg)/.test(basename(f)) });
writeFileSync(join(extension, "licenses.txt"), licenses.extension.text());

const files = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(join(dir, f)).isFile()).map((f) => f.replaceAll("\\", "/")).sort();
const sumOf = (dir, list) => list.reduce((sum, f) => sum.update(`${f}\n`).update(readFileSync(join(dir, f))), createHash("sha256")).digest("hex").slice(0, 12);
// Tells the screens and the worker of one build from those of another. It is made of the files
// themselves: when one of them changes, so does the stamp, and else it stays the same.
const stamp = `${version}-${sumOf(extension, files(extension))}`;
const stamped = files(extension).filter((f) => f.endsWith(".js") && readFileSync(join(extension, f), "utf8").includes(STAMP));
if (!stamped.includes("background.js") || stamped.length < 2) throw new Error("The worker or the screens do not know from which build they are.");
for (const f of stamped) writeFileSync(join(extension, f), readFileSync(join(extension, f), "utf8").replaceAll(STAMP, stamp));

const web = join(out, "web");
const site = join(root, "src/web");
await build({
  ...common,
  root: site,
  plugins: [react(), bare, { name: "csp", transformIndexHtml: (html) => allow(html) }, licenses.web.plugin],
  build: { outDir: web, emptyOutDir: true, target: ["chrome120", "safari17"], modulePreload: false },
});
cpSync(join(root, "public/icons"), join(web, "icons"), { recursive: true });
copyFileSync(join(site, "manifest.webmanifest"), join(web, "manifest.webmanifest"));
writeFileSync(join(web, "licenses.txt"), licenses.web.text());

await bundleAgent(join(out, "agent"), version, e2e, [licenses.agent.plugin]);
writeFileSync(join(out, "agent", "licenses.txt"), licenses.agent.text());

const shell = files(web).filter((f) => !f.endsWith(".svg") && f !== "index.html" && !/(cyrillic|vietnamese|symbols|-extra-)/.test(f));
const offline = readFileSync(join(site, "sw.js"), "utf8")
  .replace("__VERSION__", `ctrl-${sumOf(web, [...shell, "index.html"])}`)
  .replace("__FILES__", JSON.stringify(["/", ...shell.map((f) => `/${f}`)]));
writeFileSync(join(web, "sw.js"), minifySync("sw.js", offline).code);

// Anybody may get this build, so first a look for what should have stayed on this computer.
if (!e2e) {
  const all = Object.fromEntries(files(out).filter((f) => !f.startsWith("e2e/")).map((f) => [f, new Uint8Array(readFileSync(join(out, f)))]));
  const found = await leftovers(all);
  if (found.length) throw new Error(`Nobody else may get this build, so there is no ZIP of it. See scripts/public.mjs. It found:\n  ${found.join("\n  ")}`);
  for (const part of ["extension", "web"]) {
    const entries = Object.fromEntries(Object.entries(all).flatMap(([f, bytes]) => (f.startsWith(`${part}/`) ? [[f.slice(part.length + 1), bytes]] : [])));
    writeFileSync(join(out, `ctrl-${part}-${version}.zip`), makeZip(entries));
  }
}
const size = (f) => `${Math.round(statSync(f).size / 1024)} KB`;
console.log(`Built ${relative(root, extension)} (page script ${size(join(extension, "content.js"))}) and ${relative(root, web)}${e2e ? "" : ", without sources, keys, names or tests in them"}`);

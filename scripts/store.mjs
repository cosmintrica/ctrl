// Packs the finished build for the Chrome Web Store: pnpm run store, after pnpm build.
// The store gives CTRL an id of its own, so it takes no key in the manifest. The name and the
// sentence below it come from store/texts.md. Everything else is the build as it is.
import { readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { makeZip } from "./zip.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (file) => readFileSync(join(root, file), "utf8");

// The texts for the store, by their headings.
export function textsOf(markdown) {
  const parts = markdown.replaceAll("\r", "").split(/^#{2,3} (.+)\n/m).slice(1);
  return Object.fromEntries(parts.flatMap((heading, i) => (i % 2 ? [] : [[heading.trim(), parts[i + 1].trim()]])));
}

// What the store shows of the manifest, without what it does not take.
export function forStore({ key, ...manifest }, { Name: name = "", Summary: description = "" }) {
  if (!name || name.length > 75) throw new Error("The store takes a name of 1 to 75 characters. See store/texts.md.");
  if (!description || description.length > 132) throw new Error("The store takes a summary of 1 to 132 characters. See store/texts.md.");
  return { ...manifest, name, short_name: manifest.name, description };
}

// The files of the package, by their paths. `built` is what scripts/build.mjs made and looked through.
export function packageOf(built, texts, version) {
  const files = readdirSync(built, { recursive: true }).map(String).filter((file) => statSync(join(built, file)).isFile());
  const all = Object.fromEntries(files.map((file) => [file.replaceAll("\\", "/"), new Uint8Array(readFileSync(join(built, file)))]));
  const manifest = JSON.parse(Buffer.from(all["manifest.json"]).toString());
  if (manifest.version !== version) throw new Error(`In dist/extension is CTRL ${manifest.version}, and this is ${version}. Run pnpm build first.`);
  return { ...all, "manifest.json": new Uint8Array(Buffer.from(JSON.stringify(forStore(manifest, texts), null, 2))) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  try {
    const { version } = JSON.parse(read("package.json"));
    const file = `dist/ctrl-store-${version}.zip`;
    const zip = makeZip(packageOf(join(root, "dist/extension"), textsOf(read("store/texts.md")), version));
    writeFileSync(join(root, `${file}.new`), zip);
    renameSync(join(root, `${file}.new`), join(root, file));
    console.log(`Made ${file}, ${Math.round(zip.length / 1024)} KB, for the Chrome Web Store`);
  } catch (error) {
    console.error(error.code === "ENOENT" ? "There is no finished build in dist/extension. Run pnpm build first." : error.message);
    process.exit(1);
  }

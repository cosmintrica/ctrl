// Writes down whose work is in a finished build, with the license of each, and what CTRL itself
// is. The packages are those that the bundler took in. What some of them have inside from others,
// and do not say in their own license, is in scripts/licenses. When a license is missing, or is one
// that nobody has thought about yet, there is no list, and so nothing to give away.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// With these, CTRL may go to anybody in any form, as long as the list goes along.
const FREE = /^(?:MIT|ISC|0BSD|BSD-[23]-Clause|Apache-2\.0|OFL-1\.1)$/;
// By the name of a package, or of a file of CTRL.
const INSIDE = { "hash-wasm": ["go-argon2", "blake2"], tldts: ["public-suffix-list"], "logos.avif": ["logos"] };
// A package that was bundled itself has such a line where the work of another one begins.
const MARK = /^\s*\/\/(?:#region)? ?.*node_modules\/((?:@[\w.-]+\/)?[\w.-]+)\//gm;

const LINE = "-".repeat(78);
const read = (file) => readFileSync(file, "utf8").replaceAll("\r\n", "\n").trim();

// Whoever gets a copy of CTRL has to hear what they may do with it, and where its sources are.
const root = join(import.meta.dirname, "..");
const { license: OWN, repository, version } = JSON.parse(read(join(root, "package.json")));
const [, account, project] = repository.split(/[:/]/);
const ABOUT = `CTRL ${version}
Copyright (C) 2026 ${account}

This program is free software: you can redistribute it and/or modify it under the terms of
version 3 of the GNU General Public License as published by the Free Software Foundation. It is
distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied
warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. The words of that license are at
the end of this file. The sources are at https://github.com/${account}/${project}

CTRL uses the work of others. This is whose it is, with the license of each.`;

// There can be more package.json between a file and its package. Those have no name.
function packageOf(file) {
  for (let at = dirname(file); at !== dirname(at); at = dirname(at)) {
    const path = join(at, "package.json");
    const { name, version, license } = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
    if (name && version) return { name, version, license, at };
  }
}

// One for each part of the build. Its plugin goes along whenever something is made for that part.
export function credits() {
  const used = new Set();
  const add = (id) => id && used.add(id.replace(/^\0|\?.*/g, "")); // the bundler has signs of its own around some
  return {
    plugin: {
      name: "credits",
      enforce: "pre",
      // Style sheets take in others, and fonts, before the bundler hears of them.
      transform: {
        filter: { id: /\.css(?:\?|$)/ },
        async handler(code, id) {
          for (const [, from] of code.matchAll(/(?:@import|\burl\()\s*["']?([^"')\s]+)/g)) add((await this.resolve(from, id))?.id);
        },
      },
      generateBundle(_, bundle) {
        for (const { moduleIds = [] } of Object.values(bundle)) moduleIds.forEach(add);
      },
    },
    text() {
      const packages = new Map();
      const inside = new Set();
      for (const file of used) {
        const from = /[\\/]node_modules[\\/]/.test(file) ? packageOf(file) : { name: basename(file) };
        for (const name of INSIDE[from.name] ?? []) inside.add(name);
        if (!from.at) continue;
        packages.set(`${from.name} ${from.version}`, from);
        if (/\.m?js$/.test(file)) for (const [, name] of readFileSync(file, "utf8").matchAll(MARK)) inside.add(name);
      }

      const terms = new Map(); // the words of a license, and what it is for
      const under = (words, what) => terms.set(words, [...(terms.get(words) ?? []), what]);
      for (const [name, { license, at }] of packages) {
        const words = readdirSync(at).filter((file) => /^(?:licen[cs]e|copying|notice)/i.test(file)).map((file) => read(join(at, file))).join("\n\n");
        if (!FREE.test(license)) throw new Error(`${name} is under ${license ?? "no license"}. Find out whether CTRL may have it inside, then say so in scripts/licenses.mjs.`);
        if (!words) throw new Error(`${name} comes without the words of its license.`);
        under(words, `${name} (${license})`);
      }
      for (const name of inside) {
        const file = join(import.meta.dirname, "licenses", `${name.replace("/", "+")}.txt`);
        if (!existsSync(file)) throw new Error(`A package has ${name} inside and does not give its license. Put it into scripts/licenses.`);
        const [what, ...words] = read(file).split("\n");
        under(words.join("\n").trim(), what);
      }
      // The first sign tells every browser and editor how to read the names in it.
      return `\uFEFF${ABOUT}\n\n${LINE}\n${[...terms]
        .map(([words, what]) => `${what.sort().join("\n")}\n\n${words}\n\n${LINE}\n`)
        .sort()
        .join("")}CTRL (${OWN})\n\n${read(join(root, "LICENSE"))}\n`;
    },
  };
}

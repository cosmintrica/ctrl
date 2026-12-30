// Makes the program for AIs (src/agent) one file that needs nothing but Node.
import { join, resolve } from "node:path";
import { build } from "vite";
import { PROGRAM } from "./native-host.mjs";

const root = resolve(import.meta.dirname, "..");

export const bundleAgent = (outDir, version, e2e = false, plugins = []) =>
  build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    define: { __E2E__: String(e2e), __VERSION__: JSON.stringify(version) },
    plugins,
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: join(root, "src/agent/main.ts"),
      outDir,
      emptyOutDir: false, // other files of CTRL live there too
      target: "node20",
      minify: true,
      rollupOptions: { output: { format: "es", entryFileNames: PROGRAM, codeSplitting: false } },
    },
  });

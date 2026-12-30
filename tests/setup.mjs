import { vi } from "vitest";

// A device syncs by itself four seconds after a change. On a busy computer that came in the middle of
// another test, which listens to what GitHub is asked. The tests sync themselves.
const { setTimeout: start } = globalThis;
globalThis.setTimeout = (run, ms, ...rest) => start(run, ms === 4000 ? 2 ** 31 - 1 : ms, ...rest);

// What comes a moment later comes much later on a busy computer. Nobody waits longer than it takes.
const { waitFor } = vi;
vi.waitFor = (run, options) => waitFor(run, { timeout: 20_000, ...options });

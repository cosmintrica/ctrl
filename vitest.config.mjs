// Some tests make keys, which is slow on purpose. The five seconds of Vitest are too short for that
// on a busy computer.
export default { test: { testTimeout: 30_000, setupFiles: ["tests/setup.mjs"] } };

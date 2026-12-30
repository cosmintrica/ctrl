import { expect, it, vi } from "vitest";
import * as C from "../src/core/crypto";

// What a browser said on a computer without any free memory.
vi.mock("hash-wasm", () => ({ argon2id: () => Promise.reject(new RangeError("Invalid typed array length: 67109888")) }));

it("says that the memory is full, and not that the password is wrong", async () => {
  await expect(C.createKeys("tavilo-renuka-sobemi-47")).rejects.toThrow("too little free memory");
});

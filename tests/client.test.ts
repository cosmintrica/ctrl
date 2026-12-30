import { afterEach, describe, expect, it, vi } from "vitest";
import { LockedError } from "../src/core/engine";
import { withFreshWorker } from "../src/extension/fresh";
import { Live, type Client } from "../src/ui/client";

describe("what a screen shows", () => {
  // A worker that answers when the test says so.
  function start() {
    const answers: { yes: (state: object) => void; no: (error: Error) => void }[] = [];
    const snapshot = () => new Promise((yes, no) => answers.push({ yes, no }));
    let change = () => {};
    const live = new Live({ engine: { snapshot }, onChange: (run) => void (change = run) } as Partial<Client> as Client);
    return { live, answers, change: () => change(), state: () => live.get()?.state };
  }

  it("looks again when CTRL locked while it was looking", async () => {
    const { answers, change, state } = start();
    answers[0]!.yes({ state: "open" });
    await vi.waitFor(() => expect(state()).toBe("open"));
    change();
    change(); // it locks, and says so before the answer is there
    answers[1]!.no(new LockedError());
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2]!.yes({ state: "locked" });
    await vi.waitFor(() => expect(state()).toBe("locked"));
  });
  it("looks once more for all changes that came meanwhile", async () => {
    const { answers, change, state } = start();
    for (let i = 0; i < 5; i++) change();
    answers[0]!.yes({ state: "open" });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!.yes({ state: "locked" });
    await vi.waitFor(() => expect(state()).toBe("locked"));
    expect(answers).toHaveLength(2);
  });
});

describe("a page of CTRL that opens while CTRL starts anew", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("shows nothing and leaves no error, because it opens once more", async () => {
    const show = vi.fn();
    vi.stubGlobal("chrome", {}); // all that such a page has of it
    await withFreshWorker(show);
    expect(show).not.toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { openWindow } from "../src/ui/window";

describe("where a small window of CTRL opens", () => {
  type Place = Partial<chrome.windows.Window>;
  const open = async (last: Place | undefined, wide: number, most: number, fits = (_: Place) => true) => {
    const create = vi.fn(async (place: Place) => (fits(place) ? { id: 7 } : Promise.reject(new Error("Invalid value for bounds."))));
    const getLastFocused = async () => last ?? Promise.reject(new Error("No last-focused window"));
    vi.stubGlobal("chrome", { windows: { create, getLastFocused }, runtime: { getURL: (path: string) => `chrome-extension://ctrl/${path}` } });
    const made = await openWindow("popup.html?window", wide, most);
    return { made, asked: create.mock.calls.map(([{ left, top, width, height }]) => [left, top, width, height]), first: create.mock.calls[0]![0] };
  };
  afterEach(() => vi.unstubAllGlobals());

  it("is the middle of the browser window that somebody looks at", async () => {
    const { made, asked, first } = await open({ left: -8, top: -8, width: 1936, height: 1048 }, 400, 640);
    expect(asked).toEqual([[760, 128, 400, 640]]);
    expect(first).toMatchObject({ url: "chrome-extension://ctrl/popup.html?window", type: "popup" });
    expect(made).toEqual({ id: 7 });
    // On the second screen as well, also one that is to the left of the first.
    expect((await open({ left: -1920, top: 200, width: 1000, height: 940 }, 440, 800)).asked).toEqual([[-1640, 247, 440, 800]]);
  });
  it("is over a browser that is smaller than it, and no taller than a small screen", async () => {
    expect((await open({ left: 100, top: 40, width: 300, height: 500 }, 400, 640)).asked).toEqual([[50, 40, 400, 600]]);
    expect((await open({ left: 0, top: 0, width: 1366, height: 700 }, 440, 800)).asked).toEqual([[463, 0, 440, 700]]);
  });
  it("is up to the browser without a window, or with one that is off the screens", async () => {
    const free = [undefined, undefined, 400, 640];
    expect((await open(undefined, 400, 640)).asked).toEqual([free]);
    const { made, asked } = await open({ left: 5000, top: 0, width: 1000, height: 1000 }, 400, 640, ({ left }) => left === undefined);
    expect(asked).toEqual([[5300, 120, 400, 640], free]);
    expect(made).toEqual({ id: 7 });
  });
});

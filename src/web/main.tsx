// The phone version: the same vault and screens, running in the page itself.
// It cannot see other sites, so it has no capture and no filling.
import { createRoot } from "react-dom/client";
import { Engine, type Store } from "../core/engine";
import { App } from "../ui/App";
import { Live, type Client } from "../ui/client";
import "../ui/styles.css";

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open("ctrl", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("kv");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("Browser storage is not available."));
});
async function change(run: (store: IDBObjectStore) => void) {
  const tx = (await database).transaction("kv", "readwrite");
  run(tx.objectStore("kv"));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("Could not save on this device."));
  });
}
const disk: Store = {
  get: async <T,>(key: string) => {
    const request = (await database).transaction("kv").objectStore("kv").get(key);
    return new Promise<T | undefined>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => reject(request.error ?? new Error("Could not read from this device."));
    });
  },
  set: (values) => change((store) => { for (const [key, value] of Object.entries(values)) store.put(value, key); }),
  remove: (...keys) => change((store) => { for (const key of keys) store.delete(key); }),
};
const held = new Map<string, unknown>(); // gone when the page closes
const memory: Store = {
  get: async <T,>(key: string) => held.get(key) as T | undefined,
  set: async (values) => { for (const [key, value] of Object.entries(values)) held.set(key, value); },
  remove: async (...keys) => { for (const key of keys) held.delete(key); },
};

let notify = () => {};
const engine = new Engine(disk, memory, {
  changed: () => {
    notify();
    void engine.watchLeaks();
  },
});

// Takes a copied password back out of the clipboard. A phone allows that only
// during a tap, so there the next tap in CTRL does it.
let clip = 0;
const clear = () => {
  if (clip && Date.now() >= clip) void navigator.clipboard.writeText("").then(() => { clip = 0; }, () => undefined);
};
addEventListener("click", clear, true);

const client: Client = {
  extension: false,
  engine,
  onChange: (run) => { notify = run; },
  copied: () => {
    void engine.settings().then(({ clearClipboard }) => {
      clip = clearClipboard ? Date.now() + clearClipboard * 1000 : 0;
      if (clip) setTimeout(clear, clearClipboard * 1000 + 50);
    });
  },
  openAndFill: (id, url) => {
    window.open(url, "_blank", "noopener,noreferrer");
    void engine.used(id);
  },
};

// Every tab has the vault open for itself. Whoever presses Lock means all of them. The quiet time
// counts for each one alone, because somebody may be using another.
const tabs = new BroadcastChannel("ctrl");
const lock = engine.lock.bind(engine);
tabs.onmessage = () => void lock();
engine.lock = () => {
  tabs.postMessage("lock");
  return lock();
};

// Locks after quiet time, and soon after the app goes to the background.
let active = Date.now();
for (const event of ["pointerdown", "keydown"]) addEventListener(event, () => { active = Date.now(); }, { passive: true });
const checkLock = async (soon: boolean) => {
  // Now, not after what follows: a phone can stop the page there, and the first tap of whoever
  // comes back says nothing about the time before.
  const quiet = Date.now() - active;
  if (!(await engine.isOpen())) return;
  const { lockAfter } = await engine.settings();
  const limit = lockAfter === 0 ? Infinity : soon ? Math.min(5, lockAfter) : lockAfter;
  if (quiet > limit * 60_000) await lock();
};
setInterval(() => void checkLock(document.hidden), 15_000);
// A phone stops the whole page in the background. Then the time away counts when somebody comes back.
document.addEventListener("visibilitychange", () => {
  void checkLock(true).then(() => { if (!document.hidden) void engine.syncNow(); });
});

void navigator.storage?.persist?.(); // ask the browser not to evict the vault
if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register("/sw.js");
// Another page could show this one in a frame and lead somebody's clicks to the vault.
if (window === window.top) createRoot(document.getElementById("root")!).render(<App live={new Live(client)} />);
else document.body.textContent = "CTRL does not open inside another page.";

// After new files were put into its folder, the extension keeps its old worker. The
// screens come from the new files, so they notice it and start the whole extension
// anew, which also opens them again.
declare const __BUILD__: string;

export async function withFreshWorker(show: () => void) {
  if (!chrome.runtime?.id) return; // it starts anew right now, and then opens this page once more
  const ask = async () => (await chrome.runtime.sendMessage({ to: "worker", method: "build", args: [] }).catch(() => undefined)) as { value?: string } | undefined;
  // A worker that the browser has just ended does not answer. The second question starts it.
  const reply = (await ask()) ?? (await ask());
  const { restarted } = await chrome.storage.local.get("restarted");
  const current = reply?.value === __BUILD__;
  if (current && restarted) void chrome.storage.local.remove("restarted");
  // One try, so that nothing can make it start again and again.
  if (current || restarted === __BUILD__) return show();
  await chrome.storage.local.set({ restarted: __BUILD__, reopen: location.href });
  chrome.runtime.reload();
}

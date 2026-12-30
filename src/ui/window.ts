// A small window of CTRL, in the middle of the browser window that somebody looks at. Without a
// place the browser puts it into a corner of the screen.
export async function openWindow(path: string, wide: number, most: number) {
  const { left, top = 0, width = wide, height = most } = await chrome.windows.getLastFocused().catch(() => ({}) as chrome.windows.Window);
  const tall = Math.min(Math.max(height, 600), most); // a small screen has no room for more than the browser
  const small = { url: chrome.runtime.getURL(path), type: "popup", width: wide, height: tall } as const;
  if (left === undefined) return chrome.windows.create(small); // no browser window is open
  return chrome.windows
    .create({ ...small, left: Math.round(left + (width - wide) / 2), top: Math.round(top + Math.max(0, height - tall) / 3) })
    .catch(() => chrome.windows.create(small)); // that place is outside the screens
}

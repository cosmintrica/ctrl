// CTRL tells a hand from a program: by the way the mouse moves, by how long a key is
// held, and by a text that comes letter by letter. Where a test plays a person, it
// uses these for what CTRL draws in a page, and for passwords.

// Without this the browser says that it is automated, and CTRL asks before it fills.
export const NOT_AUTOMATED = "--disable-blink-features=AutomationControlled";

// Chrome hands every notice to Windows, which shows it and plays a sound, also when the
// browser itself is hidden. Edge then plays one itself, so the test build makes only silent
// notices. Only the last list of this kind counts, so what Playwright turns off for a quiet
// start is in it too.
export const QUIET = `--disable-features=${[
  "SystemNotifications", "NativeNotifications",
  "AimEnabled", "AutoDeElevate", "AvoidUnnecessaryBeforeUnloadCheckSync", "BlockOriginHeaderModificationOnRedirect",
  "DestroyProfileOnBrowserClose", "DialMediaRouteProvider", "GlobalMediaControls", "HttpsUpgrades", "LensOverlay",
  "MediaRouter", "NetworkTimeServiceQuerying", "OptimizationHints", "PaintHolding", "ThirdPartyStoragePartitioning",
  "Translate", "msForceBrowserSignIn",
]}`;

// No test reaches a real server. Playwright answers for the pages, but not for what
// CTRL's own worker asks, such as an issuer about a key that a test made up.
export const OFFLINE = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1";

// The browser keeps a list of what went wrong in an extension: what nobody caught and what it
// complained about, in its worker, its screens and the pages of others. People find it next to
// CTRL in the browser's own settings. Every browser is asked for it before it closes, and at the
// end of a test `errors` has to be empty. Comes before anything else that a test does with a
// new browser. `id`: of a CTRL that was in this browser before. Returns a way to ask earlier.
export const errors = [];
export async function watchErrors(context, id) {
  const isApp = (page) => page.url().endsWith("/app.html");
  if (!id) {
    if (!context.pages().some(isApp)) await context.waitForEvent("page", isApp); // it comes after the install
    id = new URL(context.pages().find(isApp).url()).host;
  }
  const settings = async (task) => {
    const page = await context.newPage();
    try {
      await page.goto("chrome://extensions");
      return await page.evaluate(task, id);
    } finally {
      await page.close();
    }
  };
  // The browser keeps it only for developers, and Edge only once it is asked to. It starts CTRL
  // anew for that, without its page.
  const kept = await settings(async (id) => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    return (await chrome.developerPrivate.getExtensionInfo(id)).errorCollection.isActive;
  });
  if (!kept) {
    const anew = context.waitForEvent("serviceworker");
    await settings((extensionId) => chrome.developerPrivate.updateExtensionConfiguration({ extensionId, errorCollection: true }));
    await anew;
    await (await context.newPage()).goto(`chrome-extension://${id}/app.html`);
  }
  const list = () =>
    settings(async (id) => {
      const { manifestErrors, runtimeErrors } = await chrome.developerPrivate.getExtensionInfo(id);
      const place = ({ source, stackTrace }) => `${source.split("/").pop()}:${stackTrace?.[0]?.lineNumber ?? 0}`;
      return [...manifestErrors, ...runtimeErrors].map((one) => `The browser lists: ${one.message} (${place(one)}, in ${one.contextUrl ?? "the manifest"}, ${one.occurrences ?? 1} times)`);
    });
  const close = context.close.bind(context);
  context.close = async () => {
    context.close = close;
    errors.push(...(await list().catch((error) => [`The browser does not show its list: ${error.message}`])));
    await close();
  };
  return list;
}

// A press on what CTRL draws in a page counts once it was in sight for half a second, or for a
// whole one if nobody saw the mouse go there, as with a program. The browser confirms that only
// when it has stopped moving.
export const SIGHT = 1500;
const isDrawn = (el) => el.getRootNode() instanceof ShadowRoot && el.getRootNode().host.getAttribute("popover") === "manual";
// A press on a page takes somebody out of the window of CTRL. A hidden browser says of all its
// windows that they are in front, so it has to hear that.
export const inFront = (app, focused) =>
  app.evaluate(async (focused) => {
    for (const { id, type } of await chrome.windows.getAll()) if (type === "popup") await chrome.windows.update(id, { focused });
  }, focused);
export async function click(target) {
  const { mouse } = target.page();
  const near = async () => {
    await target.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await target.boundingBox();
    const [left, top] = [x + width / 2, y + height / 2];
    await mouse.move(left - 60, top - 30);
    return [left, top];
  };
  await target.waitFor();
  await target.page().waitForTimeout(80); // CTRL draws its list twice after a click: for the focus, too
  if (await target.evaluate(isDrawn)) await near().then(() => target.page().waitForTimeout(SIGHT)); // and looks at it from there
  const [left, top] = await near();
  await mouse.move(left, top, { steps: 8 });
  await mouse.click(left, top);
}
export const press = (page, key) => page.keyboard.press(key, { delay: 90 }); // a busy computer makes a shorter one look like a program's
// Somebody who works on this computer from a phone: every key is let go at once, as with a
// program, but a thumb needs its time to the next one, and never the same.
export async function tap(field, text) {
  await field.fill("");
  for (const key of text) {
    await field.page().keyboard.press(key);
    await field.page().waitForTimeout(90 + Math.random() * 130);
  }
}
export async function write(field, text) {
  await field.fill("");
  await field.pressSequentially(text, { delay: 60 });
}

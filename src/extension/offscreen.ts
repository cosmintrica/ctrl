// The worker has no clipboard. This page exists for a moment, clears a password
// that is still there, and leaves anything else alone.
import { hex } from "../core/bytes";

chrome.runtime.onMessage.addListener((message, _, reply) => {
  if (message?.to !== "clipboard") return;
  const box = document.createElement("textarea");
  document.body.append(box);
  box.focus();
  document.execCommand("paste");
  void hex("SHA-256", box.value).then((now) => {
    if (now === message.expected) {
      document.addEventListener(
        "copy",
        (event) => {
          event.clipboardData?.setData("text/plain", "");
          event.preventDefault();
        },
        { once: true },
      );
      document.execCommand("copy");
    }
    reply(true);
  });
  return true;
});

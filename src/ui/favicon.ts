// The icon the browser itself keeps for a page it opened, as a small tile. No
// request leaves the device.
import { toBase64 } from "../core/bytes";
import { paintTile } from "./tile";

const ask = async (page: string) => (await fetch(chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(page)}&size=32`))).blob();
const bytesOf = async (icon: Blob) => new Uint8Array(await icon.arrayBuffer());
let blank: Promise<string> | undefined; // what it returns for a page it does not know

// Browsers add a colour profile that is as large as the icon itself.
function withoutProfile(webp: Uint8Array): Uint8Array {
  const view = new DataView(webp.buffer, webp.byteOffset, webp.byteLength);
  for (let at = 12; at + 8 <= webp.length; ) {
    const name = String.fromCharCode(...webp.subarray(at, at + 4));
    const end = at + 8 + view.getUint32(at + 4, true);
    if (name === "VP8 ") {
      const image = webp.slice(0, 12 + (end - at) + ((end - at) % 2));
      image.set(webp.subarray(at, end), 12);
      new DataView(image.buffer).setUint32(4, image.length - 8, true);
      return image;
    }
    at = end + (end % 2);
  }
  return webp;
}

export async function browserIcon(pages: Iterable<string>): Promise<string | null> {
  blank ??= ask("https://no-icon.invalid").then(bytesOf).then(String);
  for (const page of new Set(pages)) {
    const icon = await ask(page);
    if (String(await bytesOf(icon)) === (await blank)) continue;
    const tile = new OffscreenCanvas(64, 64);
    paintTile(tile.getContext("2d", { alpha: false })!, await createImageBitmap(icon), 0, 0, 64);
    const webp = await tile.convertToBlob({ type: "image/webp", quality: 0.7 });
    return `data:image/webp;base64,${toBase64(withoutProfile(await bytesOf(webp)))}`;
  }
  return null;
}

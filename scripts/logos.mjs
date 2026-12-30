// Draws src/ui/logos.avif, one picture with the logo of every line in
// src/core/brands.txt. Run it after adding lines there. It needs ffmpeg and
// Playwright (PLAYWRIGHT_MODULE is a file URL to it). Icons already fetched are
// kept in node_modules/.cache/logos; delete one there to fetch it again.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { transformWithOxc } from "vite";

const [SIZE, GAP] = [96, 2]; // also in src/ui/logo.tsx
const CACHE = "node_modules/.cache/logos";
const OUT = "src/ui/logos.avif";

// Where the site's own icon is small, old or not the one people know. "of" asks
// for the icon of another page.
const office = (name) => `https://res-1.cdn.office.net/files/fabric-cdn-prod_20230815.002/assets/brand-icons/product/svg/${name}_48x1.svg`;
const FROM = {
  "Google Play": "https://www.gstatic.com/images/branding/product/2x/play_prism_96dp.png",
  Apple: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>`,
  Azure: "https://learn.microsoft.com/en-us/media/logos/logo_azure.svg",
  "Azure DevOps": "https://cdn.vsassets.io/content/icons/favicon.ico",
  OneDrive: office("onedrive"),
  SharePoint: office("sharepoint"),
  Edge: "of https://www.microsoft.com/edge",
  Chrome: "https://www.google.com/chrome/static/images/chrome-logo-m100.svg",
  Safari: "https://developer.apple.com/assets/elements/icons/safari/safari-96x96_2x.png",
  "Apple Passwords": "https://developer.apple.com/assets/elements/icons/passwords/passwords-96x96_2x.png",
  WhatsApp: "of https://web.whatsapp.com",
  Bluesky: "https://bsky.app/static/apple-touch-icon.png",
  "Stack Exchange": "of https://meta.stackexchange.com",
  Squarespace: "of https://account.squarespace.com",
  Twitch: "https://m.twitch.tv/apple-touch-icon.png",
  Cisco: "of https://blogs.cisco.com",
  Meraki: "of https://blogs.cisco.com",
  AMD: "of https://ir.amd.com",
  SAP: "of https://me.sap.com",
  HPE: "of https://developer.hpe.com",
  "American Express": "of https://www.amextravel.com",
  EA: "of https://help.ea.com",
  Ubisoft: "of https://store.ubisoft.com",
  DHL: "of https://www.dhl.de",
  UPS: "of https://about.ups.com",
  Sephora: "of https://www.sephora.com",
  PENNY: "of https://cariere.penny.ro",
  BRD: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#e9041e" d="M0 0h64v32H0z"/><path fill="#0b0b0b" d="M0 32h64v32H0z"/><path fill="#fff" d="M10 28h44v8H10z"/></svg>`,
  ING: "of https://www.ing.de",
  ENGIE: "of https://www.engie.com",
  Electrica: "of https://www.electricafurnizare.ro",
  "Regina Maria": "of https://contulmeu.reginamaria.ro",
  iaBilet: "https://www.iabilet.ro/apple-touch-icon.png",
  Orange: "of https://www.orange.fr",
  Telekom: "of https://www.telekom.com",
  UniCredit: "of https://www.unicredit.it",
  Zalando: "of https://www.zalando.ro",
  Decathlon: "of https://www.decathlon.ro",
  Wolt: "of https://www.tazz.ro",
  Portainer: "of https://docs.portainer.io",
  Vaultwarden: "https://raw.githubusercontent.com/dani-garcia/vaultwarden/main/resources/vaultwarden-icon.svg",
  Magento: "of https://magento.stackexchange.com",
  Exchange: office("outlook"),
};

const brands = readFileSync("src/core/brands.txt", "utf8").trim().split("\n").map((line) => {
  const [names, hosts] = line.split("|");
  return { name: names.split("/")[0].replace(/^\*|\?$/g, ""), host: hosts.split(" ")[0] };
});
const fileOf = (name) => `${CACHE}/${name.normalize("NFD").replace(/[^\w.]+/g, "-")}`;
const widthOf = (data) => {
  if (data.readUInt32BE(0) === 0x89504e47) return data.readUInt32BE(16);
  if (data.readUInt32BE(0) === 0x00000100) return Math.max(...Array.from({ length: data.readUInt16LE(4) }, (_, i) => data[6 + i * 16] || 256)); // .ico
  return /<svg/.test(data.toString("latin1", 0, 900)) ? 999 : 64;
};

mkdirSync(CACHE, { recursive: true });
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext();

const get = async (url) => {
  const reply = await context.request.get(url, { timeout: 9000 }).catch(() => null);
  const data = reply?.ok() && !/html|json/.test(reply.headers()["content-type"] ?? "") ? await reply.body() : null;
  return data && data.length > 90 ? data : null;
};
const iconOf = (page) => get(`https://t0.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=256&url=${encodeURIComponent(page)}`);
// The larger icon that a site offers to phones.
const phoneIcon = async (home) => {
  const page = await context.request.get(home, { timeout: 9000 }).catch(() => null);
  if (!page) return null;
  const links = [...(await page.text()).matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag)
    .filter((tag) => /rel=["']?[^"'>]*icon/i.test(tag) && !/mask-icon/i.test(tag))
    .map((tag) => ({ href: tag.match(/href=["']?([^"'\s>]+)/i)?.[1]?.replaceAll("&amp;", "&"), size: +(tag.match(/sizes=["']?(\d+)/i)?.[1] ?? (/apple-touch|svg/i.test(tag) ? 180 : 16)) }))
    .filter((link) => link.href && !link.href.startsWith("data:"))
    .sort((a, b) => b.size - a.size);
  for (const { href } of [...links.slice(0, 3), { href: "/apple-touch-icon.png" }]) {
    const data = await get(new URL(href, page.url()).href);
    if (data) return data;
  }
  return null;
};

const queue = brands.filter((b) => !existsSync(fileOf(b.name)));
const missing = [];
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let b; (b = queue.shift()); ) {
    const from = FROM[b.name];
    const home = `https://${b.host.split(".").length > 2 ? "" : "www."}${b.host}`;
    let data = from?.startsWith("<svg") ? Buffer.from(from) : from ? await (from.startsWith("of ") ? iconOf(from.slice(3)) : get(from)) : (await iconOf(home)) ?? (await iconOf(`https://${b.host}`));
    if (!from && (!data || widthOf(data) < 60)) {
      const larger = await phoneIcon(home);
      if (larger && (!data || widthOf(larger) > widthOf(data))) data = larger;
    }
    if (data) writeFileSync(fileOf(b.name), data);
    else missing.push(b.name);
  }
}));
if (missing.length) {
  await browser.close();
  throw new Error(`No icon for ${missing.join(", ")}. Give an address in FROM or remove the line.`);
}

const { code } = await transformWithOxc(readFileSync("src/ui/tile.ts", "utf8"), "tile.ts");
const page = await context.newPage();
await page.addScriptTag({ type: "module", content: `${code}
  const open = (data) => new Promise((done) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const svg = /<svg|<\\?xml/.test(String.fromCharCode(...bytes.slice(0, 900)));
    const image = new Image();
    image.onload = () => {
      if (!svg) return done(image);
      const fit = 256 / Math.max(image.naturalWidth || 256, image.naturalHeight || 256);
      const [w, h] = [(image.naturalWidth || 256) * fit, (image.naturalHeight || 256) * fit];
      const large = new OffscreenCanvas(256, 256);
      large.getContext("2d").drawImage(image, (256 - w) / 2, (256 - h) / 2, w, h);
      done(large);
    };
    image.onerror = () => done(null);
    image.src = URL.createObjectURL(new Blob([bytes], svg ? { type: "image/svg+xml" } : {}));
  });
  window.draw = async (icons, cell) => {
    const across = Math.ceil(Math.sqrt(icons.length));
    const sheet = new OffscreenCanvas(across * cell, Math.ceil(icons.length / across) * cell);
    const to = sheet.getContext("2d");
    const broken = [];
    for (const [i, icon] of icons.entries()) {
      const image = await open(icon);
      if (!image) { broken.push(i); continue; }
      const [x, y] = [(i % across) * cell, Math.floor(i / across) * cell];
      to.save();
      to.beginPath();
      to.rect(x, y, cell, cell);
      to.clip();
      paintTile(to, image, x, y, cell);
      to.restore();
    }
    const bytes = new Uint8Array(await (await sheet.convertToBlob()).arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 30000) text += String.fromCharCode(...bytes.subarray(i, i + 30000));
    return { png: btoa(text), broken };
  };` });
await page.waitForFunction(() => window.draw);
const { png, broken } = await page.evaluate(([icons, cell]) => window.draw(icons, cell), [brands.map((b) => readFileSync(fileOf(b.name)).toString("base64")), SIZE + 2 * GAP]);
await browser.close();
if (broken.length) throw new Error(`Not a picture: ${broken.map((i) => brands[i].name).join(", ")}`);

const sheet = `${CACHE}/sheet.png`;
writeFileSync(sheet, Buffer.from(png, "base64"));
execFileSync("ffmpeg", ["-y", "-v", "error", "-i", sheet, "-c:v", "libaom-av1", "-still-picture", "1", "-crf", "40", "-b:v", "0", "-cpu-used", "5", "-row-mt", "1", "-threads", "4", "-pix_fmt", "yuv420p", OUT]);
rmSync(sheet);
console.log(`${brands.length} logos, ${Math.round(statSync(OUT).size / 1024)} KB`);

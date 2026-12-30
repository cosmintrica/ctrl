// Renders every icon size from the one mark in src/core/mark.ts. Needs Playwright only
// when that changes: PLAYWRIGHT_MODULE is a file URL to it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { transformWithOxc } from "vite";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const { code } = await transformWithOxc(readFileSync("src/core/mark.ts", "utf8"), "mark.ts");
const M = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const svg = (body, width = 100) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 100">${body}</svg>`;
const flat = (ring, key, a = M.SILVER, b = M.LIT) => `<path d="${ring}" fill="${a}"/><path d="${key}" fill="${b}" fill-rule="evenodd"/>`;
// The large icons are a chrome ring on black glass, and the key is the light in it.
const side = (path, fill, depth = 4) =>
  Array.from({ length: depth * 2 }, (_, i) => `<path transform="translate(0 ${(depth * 2 - i) / 2})" d="${path}" fill="${fill}" fill-rule="evenodd"/>`).join("");
const fade = (id, ...stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`).join("")}</linearGradient>`;
const ground = fade("g", [0, "#14171b"], [0.5, "#060708"], [1, "#0b0d0f"]) + fade("e", [0, "#b4bdc6"], [0.25, "#3a4148"], [1, "#1a1d21"])
  + fade("s", [0, "#ffffff"], [0.36, "#c4cbd2"], [0.6, "#6f7881"], [1, "#cfd5db"])
  + `<linearGradient id="w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cee4ff" stop-opacity=".17"/><stop offset="1" stop-color="#cee4ff" stop-opacity=".02"/></linearGradient>`
  + `<radialGradient id="l" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${M.LIT}" stop-opacity=".42"/><stop offset="1" stop-color="${M.LIT}" stop-opacity="0"/></radialGradient>`;
const solid = side(M.RING, "#020303") + `<ellipse cx="60" cy="50" rx="44" ry="34" fill="url(#l)"/>` + side(M.KEY, "#1a6c86", 2.5) + flat(M.RING, M.KEY, "url(#s)");
// The window beside it shows on the glass, and that light has an edge.
const shine = `<path d="M0 0H72L28 100H0Z" fill="url(#w)"/>`;
const place = (scale, body, up = 0) => `<g transform="translate(${50 - 50 * scale} ${50 - 50 * scale - up}) scale(${scale})">${body}</g>`;

const tile = svg(`${ground}<clipPath id="c"><rect width="100" height="100" rx="23"/></clipPath><g clip-path="url(#c)"><rect width="100" height="100" fill="url(#g)"/>${shine}</g><rect x=".75" y=".75" width="98.5" height="98.5" rx="22.25" fill="none" stroke="url(#e)" stroke-width="1.5"/>${place(0.72, solid, 1.4)}`);
const small = svg(`<rect width="100" height="100" rx="24" fill="${M.BLACK}"/>${place(0.84, flat(M.SMALL_RING, M.SMALL_KEY))}`);
// Phones cut this one to their own shape, so it fills the square.
const square = svg(`${ground}<rect width="100" height="100" fill="url(#g)"/>${shine}${place(0.6, solid, 1.2)}`);
const apple = svg(`${ground}<rect width="100" height="100" fill="url(#g)"/>${shine}${place(0.68, solid, 1.3)}`);

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/mark.svg", `${svg(flat(M.RING, M.KEY, "#14181c", "#0089b3"))}\n`);
writeFileSync("public/icons/icon.svg", `${tile}\n`);
writeFileSync("public/icons/wordmark.svg", `${svg(`<rect width="${M.WORD_WIDTH}" height="100" fill="none"/>${flat(M.RING + M.LETTERS, M.KEY, "#14181c", "#0089b3").replace("/><path", ` fill-rule="evenodd"/><path`)}`, M.WORD_WIDTH)}\n`);

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage();
const shot = async (name, image, size) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${image}`);
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true });
};
for (const size of [16, 32]) await shot(`icon-${size}`, small, size);
for (const size of [48, 128, 192, 512]) await shot(`icon-${size}`, tile, size);
await shot("icon-maskable-512", square, 512);
await shot("apple-touch-icon", apple, 180);

await browser.close();

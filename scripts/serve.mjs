// Serves the web version from dist/web on this computer only.
//   pnpm build && pnpm web
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const root = resolve(import.meta.dirname, "../dist/web");
const port = Number(process.env.PORT ?? 5199);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8" };
if (!existsSync(root)) {
  console.error("Run pnpm build first.");
  process.exit(1);
}
createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname).replace(/\/$/, "/index.html");
  const file = resolve(root, `.${path}`);
  if (!file.startsWith(root + sep) || !existsSync(file)) return response.writeHead(404).end("Not found");
  return response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache", "x-content-type-options": "nosniff" }).end(readFileSync(file));
}).listen(port, "127.0.0.1", () => console.log(`CTRL is at http://localhost:${port}`));

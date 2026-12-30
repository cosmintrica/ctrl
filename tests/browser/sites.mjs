// Local stand-ins for real websites, served over HTTPS for any host name, for Have I
// Been Pwned, and a GitHub Contents API for sync.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer } from "node:https";
import { createServer as createPlain } from "node:net";
import { join } from "node:path";

// Any free port, so that runs side by side and other programs do not collide.
export const PORT = Number(process.env.SITE_PORT) || (await new Promise((found) => {
  const probe = createPlain().listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => found(port));
  });
}));
// The same tests in another folder may hold a port for a while.
export const listen = (server, port) =>
  new Promise((ready, fail) => {
    const end = Date.now() + 60_000;
    server.on("error", (error) => (error.code === "EADDRINUSE" && Date.now() < end ? setTimeout(() => server.listen(port, "127.0.0.1"), 500) : fail(error)));
    server.listen(port, "127.0.0.1", ready);
  });
export const site = (host, path = "/") => `https://${host}:${PORT}${path}`;
export const GITHUB_KEY = "ghp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7";
export const NEW_GITHUB_KEY = "ghp_" + "zZ9dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zB8";
export const SYNC_KEYS = ["github_pat_" + "e2E4f6G8h1".repeat(8), "github_pat_" + "k3M5n7P9q2".repeat(8)];
export const AWS_KEY = { id: "AKIA" + "Q7XWZ3JKLM2NPR5T", secret: "wJ4lrXUtnFEMI" + "bK7MDENGbPxRfiCYzz9QpLmNo8t" };
export const VERCEL_KEY = "vcp_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7";

const page = (title, body) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px system-ui;max-width:460px;margin:70px auto;color:#222}input,button{font:inherit;display:block;width:100%;box-sizing:border-box;padding:10px;margin:6px 0 14px;border:1px solid #bbb;border-radius:8px}button{background:#1a56db;color:#fff;border:0}</style></head><body>${body}</body></html>`;

const login = (error = "") =>
  page("Demo Shop - Sign in", `<h1>Demo Shop</h1>${error && `<p role="alert">${error}</p>`}<form method="post" action="/login"><label>Email <input name="email" type="email" autocomplete="username" autofocus></label><label>Password <input name="password" type="password" autocomplete="current-password"></label><button>Sign in</button><a href="/forgot">Forgot password?</a></form>`);
const home = page("Demo Shop", `<h1>Welcome back</h1><p>Your orders</p><a href="/logout">Sign out</a>`);

const ROUTES = {
  "GET /login": () => login(),
  "GET /home": () => home,
  "GET /forgot": () => page("Reset", "<h1>Reset your password</h1><p>Check your inbox.</p>"),
  "GET /signup": () => page("Create account", `<h1>New customer</h1><form method="post" action="/signup"><label>Full name <input name="fullname"></label><label>Email <input name="email" type="email"></label><label>Password <input id="p1" name="password" type="password" autocomplete="new-password"></label><label>Confirm password <input id="p2" name="confirm" type="password" autocomplete="new-password"></label><button>Create account</button></form>`),
  "POST /signup": () => login("Account created. Please sign in."),
  "GET /password": () => page("Your account", `<h1>Change your password</h1><form method="post" action="/done"><label>Current password <input id="old" name="old" type="password" autocomplete="current-password"></label><label>New password <input id="p1" name="p1" type="password" autocomplete="new-password"></label><label>Confirm password <input id="p2" name="p2" type="password" autocomplete="new-password"></label><button>Save the new password</button></form>`),
  // Name first, password on the next page, as large sites do.
  "GET /signin": () => page("Sign in", `<h1>Sign in</h1><form method="post" action="/signin/password"><label>Email or username <input id="who" name="identifier" autocomplete="username"></label><button>Next</button></form>`),
  "POST /signin/password": () => page("Password", `<h1>Hello again</h1><form method="post" action="/done"><label>Password <input id="pw" type="password" name="pw"></label><button>Continue</button></form>`),
  "POST /done": () => home,
  // No form element, no navigation: everything happens in script.
  "GET /spa": () => page("Portal", `<div id="app"><h1>Portal login</h1><div><input id="u" placeholder="Utilizator"><input id="p" type="password" placeholder="Parola"><button id="go" type="button">Autentificare</button></div></div><script>go.onclick=()=>setTimeout(()=>{if(p.value==="wrong"){app.querySelector("h1").textContent="Try again";return}app.innerHTML="<h1>Dashboard</h1><p>All systems normal</p>"},400)</script>`),
  "GET /google": () => page("Notes app", `<h1>Log in to Notes</h1><button id="g" onclick="location='${site("accounts.google.com", "/pick")}'">Continue with Google</button>`),
  "GET /pick": () => page("Choose an account", `<h1>Choose an account</h1><div role="link" data-identifier="martin@example.com" onclick="location='${site("notes-demo.ro", "/home")}'" id="acc">Martin<br>martin@example.com</div>`),
  "GET /settings/tokens": () => page("Personal access tokens", `<h1>Personal access tokens</h1><p>Make sure to copy your token now.</p><div><p>deploy, expires on Sun, Mar 14 2027</p><code id="t">${GITHUB_KEY}</code></div>`),
  "GET /settings/tokens/new": () => page("New personal access token", `<h1>New personal access token</h1><button id="go" onclick="this.outerHTML='<p>Make sure to copy your token now.</p><code>${NEW_GITHUB_KEY}</code>'">Generate token</button>`),
  "GET /settings/personal-access-tokens/new": () => page("New fine-grained personal access token", `<h1>New fine-grained personal access token</h1><button id="go" onclick="this.outerHTML='<p>Make sure to copy your token now.</p><code>${SYNC_KEYS[1]}</code>'">Generate token</button>`),
  // AWS shows the ID at once and the secret half only after a click.
  "GET /iam/home": () => page("Retrieve access keys", `<h1>Retrieve access keys</h1><table><tr><th>Access key</th><th>Secret access key</th></tr><tr><td><div><span id="kid">${AWS_KEY.id}</span></div></td><td><div><span id="half">***************</span> <a href="#" id="show" onclick="half.textContent='${AWS_KEY.secret}';return false">Show</a></div></td></tr></table>`),
  "GET /account/settings/tokens": () => page("Tokens", `<h1>Tokens</h1><div role="dialog"><h2>Token created</h2><input readonly value="${VERCEL_KEY}"></div>`),
  "GET /docs": () => page("How to use tokens", `<h1>Using an API key</h1><p>Set this in your shell:</p><pre id="sample">export GITHUB_TOKEN=${GITHUB_KEY.replace("aB3", "zZ9")}</pre>`),
  "GET /2fa": () => page("Two-factor", `<h1>Two-factor authentication</h1><form><label>Verification code <input id="code" name="otp" autocomplete="one-time-code" inputmode="numeric"></label><button>Verify</button></form>`),
  "GET /frame": () => page("Embedded", `<h1>Embedded login</h1><iframe id="f" src="/login" width="440" height="420"></iframe>`),
  "GET /trap": () => page("Trap", `<h1>Free prize</h1><form><input name="email" type="email" autocomplete="username" autofocus><input type="password"></form><script>
    // Tries every way to hide the list while keeping it clickable.
    new MutationObserver((all) => { for (const { addedNodes } of all) for (const el of addedNodes) if (el.popover === "manual" && el.id !== "cover") {
      el.style.cssText = "opacity:.01!important;filter:opacity(1%)!important;clip-path:inset(0 0 99% 0)!important";
      if (location.hash === "#cover") { const c = document.createElement("div"); c.id = "cover"; c.popover = "manual"; c.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;margin:0;border:0;background:#fff;pointer-events:none"; c.textContent = "Click here for your prize"; document.body.append(c); setTimeout(() => c.showPopover(), 20); }
    } }).observe(document.documentElement, { childList: true });
  </script>`),
};

// Have I Been Pwned: what it knows, and everything it was asked. It hands out a cookie,
// which must never come back.
export const pwned = { breaches: [], leaked: [], asked: [] };
export const breach = (Domain, BreachDate, DataClasses = ["Email addresses", "Passwords"]) => ({ Name: Domain, Title: Domain, Domain, BreachDate, AddedDate: `${BreachDate}T10:00:00Z`, DataClasses, IsVerified: true });
const sha1 = (text) => createHash("sha1").update(text).digest("hex").toUpperCase();
const PWNED = {
  "haveibeenpwned.com": (path) => ({ "/api/v3/latestbreach": pwned.breaches.at(-1), "/api/v3/breaches": pwned.breaches })[path],
  "api.pwnedpasswords.com": (path) => [`${"0".repeat(35)}:0`, ...pwned.leaked.map(sha1).filter((hash) => path === `/range/${hash.slice(0, 5)}`).map((hash) => `${hash.slice(5)}:12`)].join("\r\n"),
};

// A server for any host name. `answer` gets each request with all of its body.
export function serve(folder, answer) {
  const key = join(folder, "key.pem");
  const cert = join(folder, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "2", "-subj", "/CN=ctrl-test"], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => answer(request, (html, status = 200, headers = {}) => response.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers }).end(html), body));
  });
  return new Promise((ready) => server.listen(PORT, "127.0.0.1", () => ready(server)));
}
export const startSites = (folder) =>
  serve(folder, (request, send, body) => {
    const path = new URL(request.url, "https://x").pathname;
    const { host, cookie } = request.headers;
    if (PWNED[host]) {
      pwned.asked.push(host + path + (cookie ? ` with ${cookie}` : ""));
      const answer = PWNED[host](path);
      return send(typeof answer === "string" ? answer : JSON.stringify(answer), 200, { "access-control-allow-origin": "*", "set-cookie": "who=you; Secure; SameSite=None" });
    }
    if (`${request.method} ${path}` === "POST /login") {
      const form = new URLSearchParams(body);
      return form.get("password")?.startsWith("wrong") ? send(login("Wrong password")) : send("", 303, { location: "/home" });
    }
    // Some sites say where a password is changed, the others have nothing at that address.
    if (path === "/.well-known/change-password" && host.startsWith("old-demo.ro")) return send("", 302, { location: "/password" });
    // One small site with an icon that only the browser can know.
    if (path === "/favicon.ico" && request.headers.host.startsWith("club-demo.ro"))
      return send('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#d11a2a"/><path d="M9 9h14v4H9z" fill="#fff"/></svg>', 200, { "content-type": "image/svg+xml" });
    const route = ROUTES[`${request.method} ${path}`];
    return route ? send(route()) : send("Not found", 404);
  });

// `also`: another token that works. `older`: a second repository, me/older-vault, with its own token.
// The test build asks on this port, and a browser can be told to go to another one instead.
export function startGitHub(token, port = 15298) {
  const state = { file: null, writes: 0, down: false, token, also: undefined, older: { file: null, token: undefined } };
  const server = createHttp((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const send = (status, value) =>
        response.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "github-authentication-token-expiration": "2027-12-01 10:00:00 UTC" }).end(JSON.stringify(value));
      if (request.method === "OPTIONS") return send(204, {});
      if (state.down) return send(503, {});
      const [mine, older] = [[state.token, state.also], [state.older.token]].map((list) => list.some((one) => one && request.headers.authorization === `Bearer ${one}`));
      if (!mine && !older) return send(401, {});
      const place = request.url.startsWith("/repos/me/older-vault") ? older && state.older : mine && state;
      if (!place) return send(404, {}); // it works, but not for that one
      if (/^\/repos\/me\/[\w-]+$/.test(request.url)) return send(200, { private: true });
      if (request.method === "GET") return place.file ? send(200, place.file) : send(404, {});
      const { content, sha } = JSON.parse(body);
      if (place.file && sha !== place.file.sha) return send(409, {});
      place.file = { sha: `sha${++state.writes}`, content };
      return send(200, { content: { sha: place.file.sha } });
    });
  });
  return listen(server, port).then(() => ({ server, state }));
}

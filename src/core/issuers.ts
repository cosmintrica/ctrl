// Recognizes API keys by their published prefixes, knows where each one is
// managed, and can ask some issuers when a key expires.
import { fromBase64Url, text } from "./bytes";
import { dateKey, isDate } from "./dates";

export interface Issuer {
  id: string;
  name: string;
  pattern: RegExp;
  manage?: string;
  home?: string[]; // pages where a shown key is certainly the user's own
  shared?: boolean; // other servers hand out keys of the same shape
  check?: (key: string) => Promise<KeyStatus>;
  asks?: RegExp; // the kinds of key the issuer can answer for, when not all
}

export interface KeyStatus {
  state: "ok" | "invalid";
  expires?: string | null; // null: the issuer says never. Missing: it did not say
}

export const inExtension = () => typeof location !== "undefined" && location.protocol === "chrome-extension:";

// How to ask about this key, if anyone may be asked. A company's own GitLab or
// GitHub hands out keys that look like the public ones, and a key must never be
// sent to a company that did not make it, so the entry's address decides.
// The web app may talk to GitHub alone.
export function checkFor(item: { issuer?: string; url?: string; secret?: string }, everywhere = inExtension()): Issuer["check"] {
  const issuer = issuerById(item.issuer);
  if (!issuer?.check || !item.secret) return undefined;
  if (issuer.id === "jwt") return issuer.check; // read here, sent nowhere
  if (issuer.asks && !issuer.asks.test(item.secret)) return undefined;
  if (item.url && !isHome(issuer, item.url)) return undefined;
  return everywhere || issuer.id === "github" ? issuer.check : undefined;
}

// Whether CTRL asks without being told to. With no address, a key of such a shape may be
// from anywhere. Then only a person asks, until the issuer said once that it knows the key.
export const asksItself = (item: { issuer?: string; url?: string; secret?: string; checkedAt?: number; invalid?: boolean }, everywhere?: boolean): boolean =>
  Boolean(checkFor(item, everywhere) && (item.url || !issuerById(item.issuer)!.shared || (item.checkedAt && !item.invalid)));

// Only the end of the host is compared, so that this file needs no list of all
// domains: the page script carries it into every page.
export const isHome = (issuer: Issuer, url: string) => {
  const host = URL.canParse(url) ? new URL(url).hostname : "";
  return Boolean(issuer.home?.some((home) => host === home || host.endsWith(`.${home}`)));
};

type Body = Record<string, unknown> | null;

// Only a clear "this key is wrong" may mark a key as rejected. Anything else
// that is not an answer is an error, and the entry stays as it was.
async function ask(url: string, headers: Record<string, string>, refused = (status: number, _body: Body): boolean => status === 401) {
  const response = await fetch(url, {
    headers,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await response.json().catch(() => null)) as Body;
  const invalid = refused(response.status, body);
  if (!response.ok && !invalid) throw new Unanswered(response.status);
  return { response, invalid, body };
}
class Unanswered extends Error {
  constructor(readonly status: number) {
    super(status === 403 ? "The issuer knows this key but does not let it ask about itself." : `The issuer answered ${status}. Try again later.`);
  }
}

const toDate = (value: unknown): string | null | undefined => {
  if (value === null) return null;
  if (isDate(value)) return value;
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? undefined : dateKey(time);
};

// For issuers that only tell whether a key works. A key without the right to
// read this one page still works.
const works =
  (url: string, headers: (key: string) => Record<string, string>, refused?: (status: number, body: Body) => boolean) =>
  async (key: string): Promise<KeyStatus> => {
    try {
      return { state: (await ask(url, headers(key), refused)).invalid ? "invalid" : "ok" };
    } catch (error) {
      if (error instanceof Unanswered && error.status === 403) return { state: "ok" };
      throw error;
    }
  };
const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

async function checkGitHub(key: string): Promise<KeyStatus> {
  const { response, invalid } = await ask("https://api.github.com/user", {
    ...bearer(key),
    Accept: "application/vnd.github+json",
  });
  if (invalid) return { state: "invalid" };
  // "2027-03-03 21:16:09 UTC" or with a numeric offset. Missing means never, but
  // a web page is not allowed to see this header at all.
  const header = response.headers.get("github-authentication-token-expiration");
  return { state: "ok", expires: header ? toDate(header.slice(0, 10)) : inExtension() ? null : undefined };
}

async function checkGitLab(key: string): Promise<KeyStatus> {
  const { invalid, body } = await ask("https://gitlab.com/api/v4/personal_access_tokens/self", { "PRIVATE-TOKEN": key });
  if (invalid || body?.active === false) return { state: "invalid" };
  return { state: "ok", expires: toDate(body?.expires_at) };
}

async function checkCloudflare(key: string): Promise<KeyStatus> {
  const { invalid, body } = await ask("https://api.cloudflare.com/client/v4/user/tokens/verify", bearer(key));
  if (invalid) return { state: "invalid" };
  const result = body?.result as { status?: string; expires_on?: string } | undefined;
  if (!result?.status) throw new Unanswered(200);
  // The date is left out for a token that never expires.
  return { state: result.status === "active" ? "ok" : "invalid", expires: toDate(result.expires_on ?? null) };
}

export function readJwt(token: string): { exp?: number; iss?: string } | null {
  try {
    const part = token.split(".")[1];
    return part ? (JSON.parse(text(fromBase64Url(part))) as object) : null;
  } catch {
    return null;
  }
}

async function checkJwt(token: string): Promise<KeyStatus> {
  const exp = readJwt(token)?.exp;
  if (typeof exp !== "number") return { state: "ok", expires: null };
  return {
    state: exp * 1000 < Date.now() ? "invalid" : "ok",
    expires: dateKey(exp * 1000),
  };
}

// Order matters: specific prefixes come before general ones.
export const ISSUERS: Issuer[] = [
  {
    id: "anthropic",
    name: "Anthropic",
    pattern: /\bsk-ant-[a-z0-9]+-[\w-]{20,}/,
    manage: "https://platform.claude.com/settings/keys",
    home: ["claude.com", "anthropic.com"],
    asks: /^sk-ant-(?!admin)/, // an admin key cannot read this page, and gets the answer of a wrong one
    check: works("https://api.anthropic.com/v1/models", (key) => ({
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    })),
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    pattern: /\bsk-or-v1-[a-f0-9]{40,}/,
    manage: "https://openrouter.ai/settings/keys",
    home: ["openrouter.ai"],
  },
  {
    id: "openai",
    name: "OpenAI",
    pattern: /\bsk-(?:proj|svcacct|admin)-[\w-]{20,}|\bsk-[A-Za-z0-9]{40,}\b/,
    manage: "https://platform.openai.com/api-keys",
    home: ["openai.com"],
    shared: true,
    asks: /^sk-(?!admin-)/,
    // Blocked places and closed accounts also get 401.
    check: works("https://api.openai.com/v1/models", bearer, (status, body) => status === 401 && (body?.error as { code?: string } | undefined)?.code === "invalid_api_key"),
  },
  {
    id: "github",
    name: "GitHub",
    pattern: /\bgh[opusr]_[A-Za-z0-9]{36,}|\bgithub_pat_\w{40,}/,
    manage: "https://github.com/settings/tokens",
    home: ["github.com"],
    shared: true,
    asks: /^(?:gh[pou]_|github_pat_)/, // tokens of a person
    check: checkGitHub,
  },
  {
    id: "gitlab",
    name: "GitLab",
    pattern: /\bglpat-[\w.-]{20,}/,
    manage: "https://gitlab.com/-/user_settings/personal_access_tokens",
    home: ["gitlab.com"],
    shared: true,
    check: checkGitLab,
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    pattern: /\bcf(?:ut|at|k)_[\w-]{30,}/,
    manage: "https://dash.cloudflare.com/profile/api-tokens",
    home: ["cloudflare.com"],
    asks: /^cfut_/, // account tokens and global keys are asked about elsewhere
    check: checkCloudflare,
  },
  {
    id: "vercel",
    name: "Vercel",
    pattern: /\bvc[pkairs]_\w{24,}/,
    manage: "https://vercel.com/account/settings/tokens",
    home: ["vercel.com"],
  },
  {
    id: "supabase",
    name: "Supabase",
    pattern: /\bsbp_(?:v\d_)?[a-f0-9]{40}|\bsb_secret_[\w-]{20,}/,
    manage: "https://supabase.com/dashboard/account/tokens",
    home: ["supabase.com"],
  },
  {
    id: "aws",
    name: "AWS",
    pattern: /\b(?:AKIA|ASIA)[A-Z2-7]{16}\b/,
    manage: "https://console.aws.amazon.com/iam/home#/security_credentials",
    home: ["amazon.com"],
  },
  {
    id: "google",
    name: "Google API",
    pattern: /\bAIza[\w-]{35}|\bAQ\.[\w-]{30,}/,
    manage: "https://console.cloud.google.com/apis/credentials",
    home: ["google.com"],
  },
  {
    id: "stripe",
    name: "Stripe",
    pattern: /\b[sr]k_(?:org_)?(?:live|test)_[A-Za-z0-9]{16,}/,
    manage: "https://dashboard.stripe.com/apikeys",
    home: ["stripe.com"],
  },
  {
    id: "slack",
    name: "Slack",
    pattern: /\bxox[abeprs]-[\w-]{20,}|\bxapp-[\w-]{20,}/,
    manage: "https://api.slack.com/apps",
    home: ["slack.com"],
  },
  {
    id: "huggingface",
    name: "Hugging Face",
    pattern: /\bhf_[A-Za-z0-9]{30,}/,
    manage: "https://huggingface.co/settings/tokens",
    home: ["huggingface.co"],
    check: works("https://huggingface.co/api/whoami-v2", bearer),
  },
  {
    id: "npm",
    name: "npm",
    pattern: /\bnpm_[A-Za-z0-9]{36}/,
    manage: "https://www.npmjs.com/settings/~/tokens",
    home: ["npmjs.com"],
  },
  {
    id: "sendgrid",
    name: "SendGrid",
    pattern: /\bSG\.[\w-]{16,}\.[\w-]{30,}/,
    manage: "https://app.sendgrid.com/settings/api_keys",
    home: ["sendgrid.com"],
  },
  {
    id: "resend",
    name: "Resend",
    pattern: /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{16,}/,
    manage: "https://resend.com/api-keys",
    home: ["resend.com"],
  },
  {
    id: "telegram",
    name: "Telegram bot",
    pattern: /\b\d{8,10}:AA[\w-]{33}/,
    manage: "https://t.me/BotFather",
    home: ["telegram.org"],
  },
  {
    id: "digitalocean",
    name: "DigitalOcean",
    pattern: /\bdo[opr]_v1_[a-f0-9]{64}/,
    manage: "https://cloud.digitalocean.com/account/api/tokens",
    home: ["digitalocean.com"],
  },
  {
    id: "groq",
    name: "Groq",
    pattern: /\bgsk_[A-Za-z0-9]{40,}/,
    manage: "https://console.groq.com/keys",
    home: ["groq.com"],
  },
  {
    id: "xai",
    name: "xAI",
    pattern: /\bxai-[A-Za-z0-9]{40,}/,
    manage: "https://console.x.ai",
    home: ["x.ai"],
  },
  {
    id: "perplexity",
    name: "Perplexity",
    pattern: /\bpplx-[A-Za-z0-9]{40,}/,
    manage: "https://www.perplexity.ai/account/api",
    home: ["perplexity.ai"],
  },
  {
    id: "replicate",
    name: "Replicate",
    pattern: /\br8_[A-Za-z0-9]{30,}/,
    manage: "https://replicate.com/account/api-tokens",
    home: ["replicate.com"],
  },
  {
    id: "notion",
    name: "Notion",
    pattern: /\bntn_[A-Za-z0-9]{40,}/,
    manage: "https://www.notion.so/profile/integrations",
    home: ["notion.so", "notion.com"],
  },
  {
    id: "linear",
    name: "Linear",
    pattern: /\blin_(?:api|oauth)_[A-Za-z0-9]{32,}/,
    manage: "https://linear.app/settings/account/security",
    home: ["linear.app"],
  },
  {
    id: "figma",
    name: "Figma",
    pattern: /\bfigd_[\w-]{30,}/,
    manage: "https://www.figma.com/settings",
    home: ["figma.com"],
  },
  {
    id: "shopify",
    name: "Shopify",
    pattern: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}/,
    manage: "https://admin.shopify.com",
    home: ["shopify.com"],
  },
  {
    id: "docker",
    name: "Docker Hub",
    pattern: /\bdckr_[po]at_[\w-]{20,}/,
    manage: "https://app.docker.com/settings/personal-access-tokens",
    home: ["docker.com"],
  },
  {
    id: "pypi",
    name: "PyPI",
    pattern: /\bpypi-[\w-]{50,}/,
    manage: "https://pypi.org/manage/account/token/",
    home: ["pypi.org"],
  },
  {
    id: "tailscale",
    name: "Tailscale",
    pattern: /\btskey-[a-z]+-[\w-]{20,}/,
    manage: "https://login.tailscale.com/admin/settings/keys",
    home: ["tailscale.com"],
  },
  {
    id: "databricks",
    name: "Databricks",
    pattern: /\bdapi[a-f0-9]{32}/,
    home: ["databricks.com"],
  },
  {
    id: "postman",
    name: "Postman",
    pattern: /\bPMAK-[a-f0-9]{24}-[a-f0-9]{34}/,
    manage: "https://go.postman.co/settings/me/api-keys",
    home: ["postman.co", "postman.com"],
  },
  {
    id: "jwt",
    name: "Access token",
    pattern: /(?<![\w-])eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/,
    check: checkJwt,
  },
];

export const issuerById = (id: string | undefined) =>
  ISSUERS.find((issuer) => issuer.id === id);

// Who made a key: its shape tells, whatever was said before. Only an AWS secret
// has none. Other servers hand out keys of a shared shape, so there the address
// decides.
export function issuerOf(secret: string | undefined, url: string | undefined, said?: string): string | undefined {
  const issuer = (secret && ISSUERS.find((i) => i.pattern.test(secret))) || (!secret || said === "aws" ? issuerById(said) : undefined);
  return issuer?.shared && url && !isHome(issuer, url) ? undefined : issuer?.id;
}

// AWS splits a key in two. The half that starts with AKIA is only its name, and
// the secret half has no mark of its own, so it counts only next to the other.
export function awsKey(text: string): { id: string; secret?: string } | null {
  const id = text.match(issuerById("aws")!.pattern)?.[0];
  if (!id) return null;
  const halves = text.match(/(?<![\w+/=])[A-Za-z0-9+/]{40}(?![\w+/=])/g) ?? [];
  return { id, secret: halves.find((s) => /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s)) };
}

// Documentation often shows sample keys. They look repetitive or say so. A real one can have
// a row of one sign too, but that is only a small part of it: a private key begins with many
// zeros, which are AAAAAAAA there.
export const looksFake = (key: string) =>
  /example|sample|your[-_]?(?:api|key|token)|x{5,}|\.{3}|\*{3}|1234567890|abcdefghij/i.test(key) ||
  (key.match(/(.)\1{6,}/gi) ?? []).some((row) => row.length * 4 > key.length);

export function findKey(
  value: string,
): { key: string; issuer: Issuer } | null {
  for (const issuer of ISSUERS) {
    const key = value.match(issuer.pattern)?.[0];
    if (key && !looksFake(key)) return { key, issuer };
  }
  return null;
}

// A text without the keys in it, as far as their shape gives them away.
export const withoutKeys = (text: string): string =>
  ISSUERS.reduce((left, { pattern }) => left.replace(new RegExp(pattern, `g${pattern.flags}`), "[a key]"), text);

// Whether a string without a known prefix still looks machine generated.
export function looksRandom(value: string): boolean {
  if (!/^[\w.+/=:-]{20,400}$/.test(value) || looksFake(value)) return false;
  if (/^https?:|^\d+$|^[a-z]+(?:[-_.][a-z]+)*$/i.test(value)) return false;
  const counts = new Map<string, number>();
  for (const c of value) counts.set(c, (counts.get(c) ?? 0) + 1);
  let entropy = 0;
  for (const n of counts.values())
    entropy -= (n / value.length) * Math.log2(n / value.length);
  return entropy > 3.2 && /\d/.test(value) && /[a-z]/i.test(value);
}

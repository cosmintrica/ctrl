// Sync target: one encrypted file in the user's own private GitHub repository.
// GitHub only ever sees ciphertext and the time of each change.
import { fromBase64, text, toBase64, utf8 } from "./bytes";
import type { Container } from "./crypto";

export interface Remote {
  container: string;
  sha: string;
}

export class ConflictError extends Error {}
// GitHub does not know the token. Somebody deleted it, or its time is over, and it never comes back.
export class TokenError extends Error {}

// Its form is filled in already, with the one right that the sync needs.
export const NEW_TOKEN = "https://github.com/settings/personal-access-tokens/new?name=CTRL%20sync&description=Lets%20CTRL%20save%20its%20encrypted%20vault&expires_in=366&contents=write";
const FILE = "vault.ctrl";
declare const __GITHUB_API__: string;
const API =
  typeof __GITHUB_API__ === "string" ? __GITHUB_API__ : "https://api.github.com";

export function parseRepo(value: string): string {
  const clean = value
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$|\/+$/g, "");
  if (!/^[\w.-]+\/[\w.-]+$/.test(clean))
    throw new Error("Write the repository as owner/name.");
  return clean;
}

export class GitHubFile {
  constructor(
    private readonly repo: string,
    private readonly token: string,
  ) {}

  private async request(path: string, init: RequestInit = {}) {
    let response: Response;
    try {
      response = await fetch(`${API}/repos/${this.repo}${path}`, {
        ...init,
        cache: "no-store",
        credentials: "omit",
        signal: AbortSignal.timeout(20_000),
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          Authorization: `Bearer ${this.token}`,
          ...init.headers,
        },
      });
    } catch {
      throw new Error("GitHub could not be reached. Changes stay on this device.");
    }
    if (response.status === 401)
      throw new TokenError("GitHub rejected the sync token. It may have expired.");
    if (response.status === 403 || response.status === 429)
      throw new Error(
        "GitHub refused the request. Check that the token can write contents, or wait a few minutes.",
      );
    return response;
  }

  // Whether the token gets to the repository at all. Only a clear answer counts.
  async reaches(): Promise<boolean> {
    const response = await this.request("");
    if (response.ok || response.status === 404) return response.ok;
    throw new Error(`GitHub answered ${response.status}.`);
  }

  // Confirms the repository is reachable and private. Returns the token's own
  // expiry date when the browser lets the extension read it.
  async inspect(): Promise<{ expires?: string }> {
    const response = await this.request("");
    if (response.status === 404)
      throw new Error("Repository not found, or the token has no access to it.");
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
    const repo = (await response.json()) as { private?: boolean };
    if (!repo.private)
      throw new Error("This repository is public. Use a private one.");
    const expires = response.headers
      .get("github-authentication-token-expiration")
      ?.slice(0, 10);
    return { expires };
  }

  async read(): Promise<Remote | null> {
    const response = await this.request(`/contents/${FILE}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
    const file = (await response.json()) as { sha: string; content?: string };
    if (file.content)
      return { sha: file.sha, container: text(fromBase64(file.content)) };
    // Files over 1 MB come without content and need the raw format.
    const raw = await this.request(`/contents/${FILE}`, {
      headers: { Accept: "application/vnd.github.raw+json" },
    });
    if (!raw.ok) throw new Error(`GitHub answered ${raw.status}.`);
    return { sha: file.sha, container: await raw.text() };
  }

  // The sha makes this compare-and-swap: if another device wrote first, GitHub
  // refuses and the caller merges again.
  async write(container: Container, sha?: string): Promise<string> {
    const response = await this.request(`/contents/${FILE}`, {
      method: "PUT",
      body: JSON.stringify({
        message: "sync",
        content: toBase64(utf8(JSON.stringify(container))),
        ...(sha ? { sha } : {}),
      }),
    });
    if (response.status === 409 || response.status === 422)
      throw new ConflictError("Another device saved first.");
    if (response.status === 404)
      throw new Error("The token cannot write to this repository.");
    if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
    return ((await response.json()) as { content: { sha: string } }).content.sha;
  }
}

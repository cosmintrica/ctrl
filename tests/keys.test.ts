// API keys: who made them, both halves of an AWS key, and where they are used.
import { describe, expect, it } from "vitest";
import { applyImport, planImport, readPaste, toCsv } from "../src/core/importers";
import { readImport } from "../src/core/formats";
import { awsKey, checkFor, issuerOf } from "../src/core/issuers";
import { searchItems } from "../src/core/search";
import { emptyVault, live, saveItem, viewItems } from "../src/core/vault";

const OPENAI = "sk-proj-" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5zA7bC9d";
const GITLAB = "glpat-" + "aB3dE5fG7hJ9kL2mN4pQ";
const AWS = { id: "AKIA" + "Q7XWZ3JKLM2NPR5T", secret: "wJ4lrXUtnFEMI" + "bK7MDENGbPxRfiCYzz9QpLmNo8t" };
const empty = () => emptyVault({} as JsonWebKey);

describe("who made a key", () => {
  it("its shape tells, and a new key can change the maker", () => {
    expect(issuerOf(OPENAI, undefined)).toBe("openai");
    expect(issuerOf(OPENAI, undefined, "github")).toBe("openai");
    expect(issuerOf("something-else-entirely-81", undefined, "openai")).toBeUndefined();
    expect(issuerOf(undefined, undefined, "openai")).toBe("openai");
    expect(issuerOf(AWS.secret, undefined, "aws")).toBe("aws");
  });
  it("a shape that other servers share needs the right address", () => {
    expect(issuerOf(GITLAB, "https://gitlab.com/-/user_settings/personal_access_tokens")).toBe("gitlab");
    expect(issuerOf(GITLAB, "https://git.firma-demo.ro/-/user_settings/personal_access_tokens")).toBeUndefined();
    expect(issuerOf(GITLAB, undefined)).toBe("gitlab");
  });
  it("a key that was replaced by another maker's is not sent to the first one", () => {
    const vault = empty();
    const { id } = saveItem(vault, { kind: "key", title: "Bot", secret: "hf_" + "aB3dE5fG7hJ9kL2mN4pQ6rS8tU1vW3xY5z", tags: [] });
    expect(checkFor(vault.items[id]!, true)).toBeDefined();
    saveItem(vault, { ...vault.items[id]!, secret: "another-makers-key-0123-abcd" }, id);
    expect(checkFor(vault.items[id]!, true)).toBeUndefined();
  });
});

describe("AWS keys come in two halves", () => {
  it("both are read from one piece of text", () => {
    expect(awsKey(`Access key ID\n${AWS.id}\nSecret access key\n${AWS.secret}`)).toEqual(AWS);
    expect(awsKey(`aws_access_key_id = ${AWS.id}\naws_secret_access_key = ${AWS.secret}`)).toEqual(AWS);
  });
  it("a commit number is not the other half", () => {
    expect(awsKey(`${AWS.id} 2fd4e1c67a2d28fced849ee1bb76e7391b93eb12`)).toEqual({ id: AWS.id, secret: undefined });
    expect(awsKey("no key here")).toBeNull();
  });
  it("pasting them fills the key and its ID", () => {
    expect(readPaste(`${AWS.id}\n${AWS.secret}`)).toMatchObject({ kind: "key", issuer: "aws", username: AWS.id, secret: AWS.secret });
    const vault = empty();
    const item = saveItem(vault, { ...readPaste(`${AWS.id},${AWS.secret}`)!, tags: [] });
    expect(item).toMatchObject({ issuer: "aws", username: AWS.id, secret: AWS.secret });
  });
});

describe("where a key is used", () => {
  const vault = empty();
  saveItem(vault, { kind: "key", title: "OpenAI production", secret: OPENAI, usedBy: "n8n on the home server\nThe shop, settings page", tags: [] });
  it("is found by search", () => {
    expect(searchItems(viewItems(vault), "n8n").map((i) => i.title)).toEqual(["OpenAI production"]);
  });
  it("leaves and comes back with a CSV", () => {
    const { drafts, source } = readImport({ name: "ctrl.csv", data: new TextEncoder().encode(toCsv(vault)) });
    expect(source).toBe("CTRL");
    const next = empty();
    applyImport(next, planImport(next, drafts));
    expect(live(next)[0]).toMatchObject({ kind: "key", usedBy: "n8n on the home server\nThe shop, settings page", secret: OPENAI });
  });
  it("two imports keep both places", () => {
    const next = empty();
    applyImport(next, planImport(next, [
      { kind: "key", title: "A", secret: OPENAI, usedBy: "The backup script", tags: [] },
      { kind: "key", title: "A", secret: OPENAI, usedBy: "The shop", tags: [] },
    ]));
    expect(live(next)).toHaveLength(1);
    expect(`${live(next)[0]!.usedBy} ${live(next)[0]!.notes}`).toMatch(/backup script.*shop/s);
  });
});

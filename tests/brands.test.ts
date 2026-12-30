import { describe, expect, it } from "vitest";
import LIST from "../src/core/brands.txt?raw";
import { BRANDS, brandFor, brandOf } from "../src/core/brands";
import { ISSUERS } from "../src/core/issuers";
import { SIGN_INS } from "../src/core/vault";
import LOGOS from "../src/ui/logos.avif?inline";

const named = (title: string, url?: string) => brandFor({ title, url })?.name;

describe("known sites", () => {
  it("knows them by their own addresses, with the proper name", () => {
    expect(brandOf("https://www.emag.ro/user/login")?.name).toBe("eMAG");
    expect(brandOf("https://www.paypal.com/signin")?.name).toBe("PayPal");
    expect(brandOf("https://accounts.google.com/v3/signin")?.name).toBe("Google");
    expect(brandOf("https://mail.google.com/")?.name).toBe("Gmail");
    expect(brandOf("https://eu-north-1.console.aws.amazon.com/iam")?.name).toBe("AWS");
    expect(brandOf("https://www.amazon.de/")?.name).toBe("Amazon");
    expect(brandOf("https://homebank.ro/")?.name).toBe("ING");
  });

  it("never gives a look-alike the logo", () => {
    for (const url of ["https://paypal.com.evil.ro/", "https://paypal-login.com/", "https://emag.ro.shop-demo.ro/", "https://xn--pypal-4ve.com/", "https://notgithub.com/", "https://evil.github.io/"])
      expect(named("PayPal", url), url).toBeUndefined();
  });

  it("knows entries without an address by name, wherever it stands", () => {
    expect(named("Netflix")).toBe("Netflix");
    expect(named("Abonament Netflix familie")).toBe("Netflix");
    expect(named("Router MikroTik birou", "http://192.168.88.1/")).toBe("MikroTik");
    expect(named("FortiGate license")).toBe("Fortinet");
    expect(named("Poșta Română")).toBe("Poșta Română");
    expect(named("posta romana")).toBe("Poșta Română");
  });

  it("does not take an ordinary word for a company", () => {
    expect(named("Box")).toBe("Box");
    for (const title of ["TV box in the kitchen", "Make coffee", "Brother in law", "Wise man", "Banca Demo", ""]) expect(named(title), title).toBeUndefined();
  });

  it("knows programs that companies run at their own addresses", () => {
    expect(named("Monitoring", "https://grafana.firma-demo.ro/login")).toBe("Grafana");
    expect(named("Zabbix NOC", "https://noc.firma-demo.ro/")).toBe("Zabbix");
    expect(named("Netflix", "https://netflix.firma-demo.ro/")).toBeUndefined();
  });

  it("has one logo for each line of the list", () => {
    const lines = LIST.trim().split("\n");
    expect(BRANDS).toBe(lines.length);
    const hosts = lines.flatMap((line) => line.split("|")[1]!.split(" ").filter(Boolean));
    expect(hosts.length).toBe(new Set(hosts).size);
    // The size of the picture says how many tiles it holds.
    const file = atob(LOGOS.split(",")[1]!);
    const number = (at: number) => [0, 1, 2, 3].reduce((n, i) => n * 256 + file.charCodeAt(at + i), 0);
    const size = file.indexOf("ispe") + 8;
    const across = Math.ceil(Math.sqrt(BRANDS));
    expect([number(size), number(size + 4)]).toEqual([across * 100, Math.ceil(BRANDS / across) * 100]);
    expect(file.length).toBeLessThan(300_000);
  });

  it("covers the makers of keys and the ways to sign in", () => {
    const missing = ISSUERS.filter((i) => i.home && !brandOf(i.manage ?? `https://${i.home[0]}`)).map((i) => i.name);
    expect(missing).toEqual([]);
    expect(Object.values(SIGN_INS).filter((name) => !named(name))).toEqual(["Passkey", "Email link", "Company SSO"]);
  });
});

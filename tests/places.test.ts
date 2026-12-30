import { describe, expect, it } from "vitest";
import { nameInTitle, placeOf, shortPlace } from "../src/core/places";
import { isPlatform } from "../src/core/platforms";

const REF = "abcdefghijklmnopqrst";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const at = (url: string, title?: string) => placeOf(url, title)?.url;

describe("places on platforms", () => {
  it("leads every page of a Supabase project, and its own address, to one place", () => {
    const place = `https://supabase.com/dashboard/project/${REF}`;
    for (const url of [place, `${place}/`, `${place}/editor/123?schema=public`, `https://app.supabase.com/project/${REF}/sql`, `https://${REF}.supabase.co`, `https://${REF}.supabase.co/rest/v1/`, `https://db.${REF}.supabase.co`])
      expect(at(url), url).toBe(place);
    for (const url of ["https://supabase.com/dashboard/projects", "https://supabase.com/dashboard/project/new", "https://supabase.com/docs/project/abcdefghijklmnopqrst"]) expect(at(url), url).toBeUndefined();
  });
  it("tells whose repository it is, and leaves GitHub's own pages out", () => {
    expect(placeOf("https://github.com/martin/shop-demo/tree/main/src")).toEqual({ url: "https://github.com/martin/shop-demo", what: "Repository", name: "shop-demo", owner: "martin", open: true });
    expect(at("https://github.com/martin/shop-demo.git")).toBe("https://github.com/martin/shop-demo");
    for (const url of ["https://github.com/", "https://github.com/martin", "https://github.com/settings/tokens", "https://github.com/orgs/acme/repositories", "https://github.com/marketplace/actions"]) expect(at(url), url).toBeUndefined();
  });
  it("knows sites, domains, workers and buckets", () => {
    expect(at("https://app.netlify.com/sites/shop-demo/deploys")).toBe("https://app.netlify.com/projects/shop-demo");
    expect(at("https://app.netlify.com/projects/shop-demo")).toBe("https://app.netlify.com/projects/shop-demo");
    expect(at("https://deploy-preview-7--shop-demo.netlify.app/")).toBe("https://app.netlify.com/projects/shop-demo");
    expect(at("https://app.netlify.com/teams/martin/projects")).toBeUndefined();
    expect(placeOf(`https://dash.cloudflare.com/${ACCOUNT}/shop-demo.ro/dns/records`)).toMatchObject({ what: "Domain", name: "shop-demo.ro" });
    expect(placeOf(`https://dash.cloudflare.com/${ACCOUNT}/workers/services/view/shop-api/production`)).toMatchObject({ what: "Worker", name: "shop-api" });
    expect(placeOf(`https://dash.cloudflare.com/${ACCOUNT}/r2/default/buckets/shop-photos`)).toMatchObject({ what: "R2 bucket", name: "shop-photos" });
    expect(at(`https://dash.cloudflare.com/${ACCOUNT}/home/overview`)).toBeUndefined();
  });
  it("needs the name in the title where any page can have such an address", () => {
    expect(at("https://vercel.com/martins-team/shop-demo/deployments", "shop-demo - Deployments - Vercel")).toBe("https://vercel.com/martins-team/shop-demo");
    expect(at("https://vercel.com/martins-team/shop-demo", "Something else - Vercel")).toBeUndefined();
    expect(at("https://vercel.com/martins-team/shop-demo", "")).toBeUndefined();
    expect(at("https://vercel.com/docs/cli", "cli - Vercel")).toBeUndefined();
    // One that was kept, or that somebody pasted, has no title.
    expect(placeOf("https://vercel.com/martins-team/shop-demo")).toMatchObject({ url: "https://vercel.com/martins-team/shop-demo", name: "shop-demo" });
  });
  it("reads the project out of a question in the address", () => {
    expect(at("https://console.cloud.google.com/apis/credentials?authuser=1&project=shop-demo-4f2a")).toBe("https://console.cloud.google.com/home/dashboard?project=shop-demo-4f2a");
    expect(at("https://console.cloud.google.com/apis/credentials?project=<script>")).toBeUndefined();
    expect(at("https://console.firebase.google.com/u/1/project/shop-demo/firestore")).toBe("https://console.firebase.google.com/project/shop-demo");
  });
  it("covers the other platforms", () => {
    const id = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
    const places: Record<string, string> = {
      "https://expo.dev/accounts/martin/projects/shop/builds/1": "https://expo.dev/accounts/martin/projects/shop",
      "https://app.revenuecat.com/projects/1a2b3c4d/overview": "https://app.revenuecat.com/projects/1a2b3c4d",
      [`https://railway.app/project/${id}/service/2`]: `https://railway.com/project/${id}`,
      "https://console.neon.tech/app/projects/cool-forest-123/branches": "https://console.neon.tech/app/projects/cool-forest-123",
      "https://acme.sentry.io/insights/projects/shop/": "https://acme.sentry.io/projects/shop/",
      "https://fly.io/apps/shop-demo/monitoring": "https://fly.io/apps/shop-demo",
      "https://dashboard.heroku.com/apps/shop-demo/settings": "https://dashboard.heroku.com/apps/shop-demo",
      "https://dashboard.convex.dev/t/martin/shop/happy-otter-1": "https://dashboard.convex.dev/t/martin/shop",
      "https://cloud.mongodb.com/v2/0123456789abcdef01234567#/overview": "https://cloud.mongodb.com/v2/0123456789abcdef01234567",
      "https://play.google.com/console/u/0/developers/123/app/456/app-dashboard": "https://play.google.com/console/developers/123/app/456",
      "https://appstoreconnect.apple.com/apps/6443/distribution": "https://appstoreconnect.apple.com/apps/6443",
      "https://dev.azure.com/acme/Shop%20demo/_git/web": "https://dev.azure.com/acme/Shop%20demo",
    };
    for (const [url, place] of Object.entries(places)) {
      expect(at(url), url).toBe(place);
      expect(at(place), place).toBe(place); // the same again, however often
      expect(isPlatform(new URL(url).hostname), url).toBe(true);
    }
    expect(placeOf("https://dev.azure.com/acme/Shop%20demo/_boards")!.name).toBe("Shop demo");
    expect(at("https://dev.azure.com/acme/_settings/users")).toBeUndefined();
  });
  it("needs the real host, over HTTPS", () => {
    for (const url of [`http://supabase.com/dashboard/project/${REF}`, `https://supabase.com.evil.ro/dashboard/project/${REF}`, `https://supabase.com:8443/dashboard/project/${REF}`, "javascript:alert(1)", "not an address", ""])
      expect(at(url), url).toBeUndefined();
    expect([isPlatform("github.com"), isPlatform("gist.github.com"), isPlatform("evil.ro")]).toEqual([true, false, false]);
  });
  it("gives the same answer for its own answer", () => {
    for (const url of [`https://${REF}.supabase.co`, "https://app.netlify.com/sites/a-b/x", `https://dash.cloudflare.com/${ACCOUNT}/r2/eu/buckets/b`, "https://acme.sentry.io/settings/acme/projects/shop/"]) expect(at(at(url)!)).toBe(at(url));
  });
});

describe("names", () => {
  it("come from the title when the address has none", () => {
    expect(placeOf(`https://supabase.com/dashboard/project/${REF}/editor`, "users | Table Editor | Shop demo | Martin's Org | Supabase", "Supabase")!.name).toBe("Shop demo");
    expect(placeOf(`https://supabase.com/dashboard/project/${REF}`, "Shop demo | Martin's Org | Supabase", "Supabase")!.name).toBe("Shop demo");
    expect(placeOf(`https://supabase.com/dashboard/project/${REF}`, "Supabase", "Supabase")!.name).toBeUndefined();
    expect(nameInTitle("Overview - Shop demo - RevenueCat", "RevenueCat")).toBe("Shop demo");
    expect(nameInTitle("Shop demo | Railway", "Railway")).toBe("Shop demo");
    expect(nameInTitle("Dashboard | Railway", "Railway")).toBeUndefined();
    expect(nameInTitle("One | Two | Railway", "Railway")).toBeUndefined();
  });
  it("are the end of the address where nobody gave one", () => {
    expect(shortPlace(`https://supabase.com/dashboard/project/${REF}`)).toBe("abcdefghijkl\u2026");
    expect(shortPlace("https://appstoreconnect.apple.com/apps/6443")).toBe("6443");
  });
});

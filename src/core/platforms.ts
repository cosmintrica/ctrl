// The platforms whose places CTRL knows, for the page script. Which place it is, places.ts says.
const HOSTS =
  /^(?:supabase\.com|github\.com|app\.netlify\.com|vercel\.com|dash\.cloudflare\.com|console\.(?:firebase|cloud)\.google\.com|expo\.dev|app\.revenuecat\.com|railway\.(?:com|app)|console\.neon\.tech|[\w-]+\.sentry\.io|dashboard\.(?:render\.com|heroku\.com|convex\.dev|clerk\.com|onesignal\.com|stripe\.com)|fly\.io|app\.(?:planetscale\.com|turso\.tech)|cloud\.(?:mongodb|digitalocean)\.com|dev\.azure\.com|(?:eu|us|app)\.posthog\.com|appstoreconnect\.apple\.com|play\.google\.com|lovable\.dev)$/;
export const isPlatform = (host: string): boolean => HOSTS.test(host);

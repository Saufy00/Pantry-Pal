/**
 * CORS allowlist. The Pantry frontend calls `/api` on its own origin (Vercel
 * rewrite in production, Vite proxy in dev), so cross-origin access is only
 * needed for explicitly trusted origins. Requests from any other origin get no
 * CORS headers, so browsers won't let other sites read credentialed responses.
 *
 * Allowed origins:
 * - CORS_ALLOWED_ORIGINS: comma-separated list of exact origins
 *   (e.g. "https://pantry.example.com,https://admin.example.com")
 * - This deployment's own Vercel URLs (VERCEL_URL, VERCEL_BRANCH_URL,
 *   VERCEL_PROJECT_PRODUCTION_URL), which Vercel sets automatically
 * - http://localhost:* and http://127.0.0.1:* only when NODE_ENV is "development"
 */
type Env = Record<string, string | undefined>;

const LOCALHOST_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function normalize(origin: string): string {
  return origin.trim().replace(/\/+$/, "").toLowerCase();
}

export function allowedOrigins(env: Env = process.env): Set<string> {
  const origins = new Set<string>();
  for (const o of (env.CORS_ALLOWED_ORIGINS ?? "").split(",")) {
    if (o.trim()) origins.add(normalize(o));
  }
  for (const key of ["VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"]) {
    const host = env[key]?.trim();
    if (host) origins.add(normalize(`https://${host}`));
  }
  return origins;
}

export function isAllowedOrigin(origin: string | undefined, env: Env = process.env): boolean {
  if (!origin) return false;
  const o = normalize(origin);
  if (env.NODE_ENV === "development" && LOCALHOST_ORIGIN.test(o)) return true;
  return allowedOrigins(env).has(o);
}

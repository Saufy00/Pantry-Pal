/**
 * Describes which database a connection string points at, without the
 * password, so a deployment's database config can be checked from /api/healthz.
 */
export type DbTarget =
  | { configured: false }
  | { configured: true; user: string; host: string; port: string; database: string }
  | { configured: true; invalid: true };

export function describeDbTarget(url: string | undefined): DbTarget {
  if (!url) return { configured: false };
  try {
    const u = new URL(url);
    return {
      configured: true,
      user: decodeURIComponent(u.username),
      host: u.hostname,
      port: u.port || "5432",
      database: u.pathname.replace(/^\//, ""),
    };
  } catch {
    return { configured: true, invalid: true };
  }
}

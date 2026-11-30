/**
 * Error details (messages, SQL text, DB connection targets, stacks) are only
 * returned to clients when NODE_ENV is explicitly "development". Any other
 * value — "production", unset, "preview", etc. — gets a generic body, so a
 * misconfigured deployment fails closed instead of leaking internals.
 * The full error is always logged server-side by the caller.
 */
export function exposeErrorDetails(): boolean {
  return process.env.NODE_ENV === "development";
}

export function errorResponseBody(publicMessage: string, err: unknown): Record<string, string> {
  if (!exposeErrorDetails()) return { error: publicMessage };
  const e = err as any;
  return {
    error: publicMessage,
    detail: e?.message || "Unknown error",
    cause: e?.cause?.message || e?.originalError?.message || "No inner cause",
    fullError: String(err),
  };
}

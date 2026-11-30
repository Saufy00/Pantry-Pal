/**
 * Guards against treating a non-record 2xx response as a successful save.
 * The fetch wrapper accepts any 2xx, so an HTML page (e.g. an SPA fallback,
 * a CDN or security-checkpoint page) would otherwise look like success.
 */
export function assertSavedRecord<T extends { id?: unknown }>(value: unknown, what: string): T {
  if (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "number") {
    return value as T;
  }
  let got: string;
  if (typeof value === "string") {
    const snippet = value.replace(/\s+/g, " ").trim().slice(0, 120);
    got = snippet.startsWith("<") ? `an HTML page instead of JSON: "${snippet}"` : `text: "${snippet}"`;
  } else if (value === null || value === undefined) {
    got = "an empty response";
  } else {
    got = `unexpected data: ${JSON.stringify(value).slice(0, 120)}`;
  }
  throw new Error(`${what} was not saved — the server returned ${got}`);
}

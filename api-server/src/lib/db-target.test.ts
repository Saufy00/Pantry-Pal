import { describe, expect, it } from "vitest";
import { describeDbTarget } from "./db-target";

describe("describeDbTarget", () => {
  it("reports user, host, port and database without the password", () => {
    const t = describeDbTarget(
      "postgresql://postgres.abc123:s3cret@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
    );
    expect(t).toEqual({
      configured: true,
      user: "postgres.abc123",
      host: "aws-0-ap-southeast-1.pooler.supabase.com",
      port: "6543",
      database: "postgres",
    });
    expect(JSON.stringify(t)).not.toContain("s3cret");
  });

  it("reports a missing URL", () => {
    expect(describeDbTarget(undefined)).toEqual({ configured: false });
    expect(describeDbTarget("")).toEqual({ configured: false });
  });

  it("flags an unparseable URL without echoing it", () => {
    const t = describeDbTarget("not a url with p@ss");
    expect(t).toEqual({ configured: true, invalid: true });
    expect(JSON.stringify(t)).not.toContain("p@ss");
  });
});

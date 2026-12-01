import { describe, expect, it } from "vitest";
import { summarizeSupabaseError } from "../../lib/rateLimitStore.js";

const CLOUDFLARE_522 = `<!DOCTYPE html>
<html lang="en-US">
<head>
<title>supabase.co | 522: Connection timed out</title>
</head>
<body>
<span>Error code 522</span>
<span>Your IP: 49.36.243.157</span>
</body>
</html>`;

describe("summarizeSupabaseError", () => {
  it("collapses a Cloudflare HTML error page to its title", () => {
    expect(summarizeSupabaseError(CLOUDFLARE_522)).toBe(
      "supabase.co | 522: Connection timed out",
    );
  });

  it("does not include the visitor IP from the error page", () => {
    expect(summarizeSupabaseError(CLOUDFLARE_522)).not.toContain("49.36.243.157");
  });

  it("falls back to the status code when the page has no title", () => {
    expect(
      summarizeSupabaseError("<html><body>Error code 522</body></html>"),
    ).toBe("Supabase gateway error 522");
  });

  it("leaves ordinary RPC messages unchanged", () => {
    expect(summarizeSupabaseError("function consume_rate_limit_bucket does not exist")).toBe(
      "function consume_rate_limit_bucket does not exist",
    );
  });
});

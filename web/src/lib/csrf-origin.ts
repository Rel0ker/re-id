import type { NextRequest } from "next/server";

function normalize(raw: string): string {
  return new URL(raw).origin;
}

export function assertSameOriginRequest(req: NextRequest): string | null {
  const origin = req.headers.get("origin")?.trim();
  if (!origin) return "origin_missing";
  const host = req.headers.get("host")?.trim();
  if (!host) return "host_missing";
  const proto =
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (process.env.NODE_ENV === "production" ? "https" : "http");
  const expected = `${proto}://${host}`;
  try {
    if (normalize(origin) !== normalize(expected)) {
      return "origin_mismatch";
    }
  } catch {
    return "origin_invalid";
  }
  return null;
}

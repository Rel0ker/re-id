import type { NextRequest } from "next/server";

export function pickClientIP(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for")?.trim();
  if (xff) {
    return xff.split(",")[0]?.trim() || "127.0.0.1";
  }
  const xr = req.headers.get("x-real-ip")?.trim();
  if (xr) return xr;
  return "127.0.0.1";
}

export function buildProxyForwardHeaders(req: NextRequest): Record<string, string> {
  const ip = pickClientIP(req);
  return {
    "X-Forwarded-For": ip,
    "X-Real-IP": ip,
    "X-ReID-Web-Host": req.headers.get("host") === "id-re.online" ? "id-re.online" : "id-re.ru",
  };
}

import { NextRequest, NextResponse } from "next/server";

// Only the OAuth provider can resolve an application callback. Resume may be
// retried during MFA or after a browser refresh, so it must not consume the flow.
export function GET(req: NextRequest) {
  const reply = (location: string) => new NextResponse(null, {
    status: 303, headers: { Location: location, "Cache-Control": "no-store" },
  });
  const expected = req.nextUrl.searchParams.get("client");
  const raw = req.cookies.get("reid_continue")?.value;
  const params = new URLSearchParams(raw ? Buffer.from(raw, "base64url").toString("utf8") : "");
  const client = params.get("client_id");
  if ((expected && expected !== client) || (raw && (!client || !params.get("state") || !params.get("redirect_uri")))) {
    return reply("/connect?client=" + encodeURIComponent(expected || "expired") + "&expired=1");
  }
  if (req.cookies.has("reid_otp")) {
    return reply(client ? "/second-factor?client=" + encodeURIComponent(client) : "/second-factor");
  }
  return reply(client ? "/oauth/authorize?" + params.toString() : "/admin/overview");
}

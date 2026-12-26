import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { assertSameOriginRequest } from "@/lib/csrf-origin";
import { consumeEmbedLoginCode } from "@/lib/embed-login-code";
import { verifyEmbedServiceToken } from "@/lib/embed-service-token";

export async function POST(req: NextRequest) {
  const csrfError = assertSameOriginRequest(req);
  if (csrfError) {
    return NextResponse.json({ error: csrfError }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const serviceToken =
    typeof body.service_token === "string" ? body.service_token.trim() : "";
  const parentOrigin =
    typeof body.parent_origin === "string" ? body.parent_origin.trim() : "";
  const appId = typeof body.app_id === "string" ? body.app_id.trim() : "";
  if (!code || !serviceToken || !parentOrigin || !appId) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  const secret = process.env.REID_EMBED_TOKEN_SECRET?.trim() ?? "";
  let payloadAppId = "";
  try {
    const payload = verifyEmbedServiceToken(serviceToken, parentOrigin, secret);
    payloadAppId = payload.app_id;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "invalid_service_token";
    return NextResponse.json({ error: msg }, { status: 403 });
  }
  if (payloadAppId !== appId) {
    return NextResponse.json({ error: "service_token_app_mismatch" }, { status: 403 });
  }

  const sessionToken = consumeEmbedLoginCode(code, appId, parentOrigin);
  if (!sessionToken) {
    return NextResponse.json({ error: "invalid_or_expired_code" }, { status: 400 });
  }
  return NextResponse.json({ ok: true, session_token: sessionToken });
}

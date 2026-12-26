import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { assertSameOriginRequest } from "@/lib/csrf-origin";
import { getReidApiBase } from "@/lib/reid-api";
import { issueEmbedLoginCode } from "@/lib/embed-login-code";
import { verifyEmbedServiceToken } from "@/lib/embed-service-token";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";

export async function POST(req: NextRequest) {
  const csrfError = assertSameOriginRequest(req);
  if (csrfError) {
    return NextResponse.json({ error: csrfError }, { status: 403 });
  }
  const base = getReidApiBase();
  const bodyObj = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const serviceToken =
    typeof bodyObj.service_token === "string" ? bodyObj.service_token.trim() : "";
  const parentOrigin =
    typeof bodyObj.parent_origin === "string" ? bodyObj.parent_origin.trim() : "";
  const appId = typeof bodyObj.app_id === "string" ? bodyObj.app_id.trim() : "";
  if (!serviceToken || !parentOrigin || !appId) {
    return NextResponse.json({ error: "embed_token_required" }, { status: 403 });
  }
  const secret = process.env.REID_EMBED_TOKEN_SECRET?.trim() ?? "";
  try {
    const payload = verifyEmbedServiceToken(serviceToken, parentOrigin, secret);
    if (payload.app_id !== appId) {
      return NextResponse.json({ error: "service_token_app_mismatch" }, { status: 403 });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "invalid_service_token";
    return NextResponse.json({ error: msg }, { status: 403 });
  }
  const body = JSON.stringify({
    email: bodyObj.email,
    password: bodyObj.password,
  });
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1/auth/password/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...buildProxyForwardHeaders(req),
      },
      body,
      cache: "no-store",
    });
  } catch (e) {
    const hint = e instanceof Error ? e.message : String(e);
    return Response.json(
      {
        error: "reid_api_unreachable",
        detail: `Нет ответа от Go API по адресу ${base}. Запустите API из корня проекта. Ошибка: ${hint}`,
      },
      { status: 503 },
    );
  }

  const text = await res.text();
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    if (res.ok) {
      const sessionToken =
        typeof data.session_token === "string" ? data.session_token.trim() : "";
      if (!sessionToken) {
        return NextResponse.json({ error: "session_token_missing" }, { status: 502 });
      }
      const { code, expiresInSeconds } = issueEmbedLoginCode(
        sessionToken,
        appId,
        parentOrigin,
      );
      return NextResponse.json(
        {
          ok: true,
          code,
          expires_in_seconds: expiresInSeconds,
          app_id: appId,
        },
        { status: res.status },
      );
    }
    return NextResponse.json(data, { status: res.status });
  } catch {
    return new Response(text, {
      status: res.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
}

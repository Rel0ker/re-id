import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { getReidApiBase } from "@/lib/reid-api";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";
import { verifyEmbedServiceToken } from "@/lib/embed-service-token";

export async function POST(req: NextRequest) {
  const base = getReidApiBase();
  const bodyObj = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const serviceToken =
    typeof bodyObj.service_token === "string" ? bodyObj.service_token.trim() : "";
  const parentOrigin =
    typeof bodyObj.parent_origin === "string" ? bodyObj.parent_origin.trim() : "";
  const appId = typeof bodyObj.app_id === "string" ? bodyObj.app_id.trim() : "";
  if (serviceToken || parentOrigin || appId) {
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
  }

  const body = JSON.stringify({
    email: bodyObj.email,
    client_id: bodyObj.client_id,
    continuation: req.cookies.get("reid_continue")?.value||"",
    smart_token: bodyObj.smart_token,
    captcha_token: bodyObj.captcha_token,
  });
  try {
    const res = await fetch(`${base}/api/v1/auth/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...buildProxyForwardHeaders(req),
      },
      body,
      cache: "no-store",
    });
    const text = await res.text();
    const response=new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
    if(res.ok && bodyObj.client_id && req.cookies.get("reid_continue")?.value){
      response.cookies.set("reid_continue",req.cookies.get("reid_continue")!.value,{path:"/",httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",maxAge:1800});
    }
    return response;
  } catch (e) {
    const hint = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      {
        error: "reid_api_unreachable",
        detail: `Нет ответа от Go API по адресу ${base}. Ошибка: ${hint}`,
      },
      { status: 503 },
    );
  }
}

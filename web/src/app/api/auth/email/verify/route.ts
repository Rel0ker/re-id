import type { NextRequest } from "next/server";

import { getReidApiBase } from "@/lib/reid-api";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";
import { jsonOrSessionCookie } from "@/lib/reid-session-response";

export async function POST(req: NextRequest) {
  const base = getReidApiBase();
  const dataIn = await req.json().catch(()=>({}));
  const body=JSON.stringify({token:dataIn.token,continuation:req.cookies.get("reid_continue")?.value||""});
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1/auth/email/verify`, {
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
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return new Response(text, {
      status: res.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  const response = jsonOrSessionCookie(res.status, data, req);
  // Only the verified application flow may set this hint.
  if (res.ok && res.headers.get("X-ReID-Client")) {
    response.headers.set("X-ReID-Client", res.headers.get("X-ReID-Client")!);
  }
  return response;
}

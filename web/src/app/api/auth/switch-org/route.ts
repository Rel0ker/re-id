import type { NextRequest } from "next/server";

import { getReidApiBase } from "@/lib/reid-api";
import { assertSameOriginRequest } from "@/lib/csrf-origin";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";
import { jsonOrSessionCookie } from "@/lib/reid-session-response";

export async function POST(req: NextRequest) {
  const csrfError = assertSameOriginRequest(req);
  if (csrfError) {
    return Response.json({ error: csrfError }, { status: 403 });
  }
  const base = getReidApiBase();
  const token = req.cookies.get("reid_session")?.value?.trim();
  if (!token) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await req.text();
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1/auth/switch-org`, {
      method: "POST",
      headers: {
        "Content-Type": req.headers.get("content-type") ?? "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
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
        detail: `Нет ответа от Go API по адресу ${base}. Ошибка: ${hint}`,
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
  return jsonOrSessionCookie(res.status, data, req);
}

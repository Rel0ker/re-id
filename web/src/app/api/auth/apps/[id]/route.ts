import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { assertSameOriginRequest } from "@/lib/csrf-origin";
import { getReidApiBase } from "@/lib/reid-api";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";

type Params = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Params) {
  const csrfError = assertSameOriginRequest(req);
  if (csrfError) {
    return NextResponse.json({ error: csrfError }, { status: 403 });
  }
  const base = getReidApiBase();
  const token = req.cookies.get("reid_session")?.value?.trim();
  if (!token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  const body = await req.text();

  try {
    const res = await fetch(`${base}/api/v1/applications/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: {
        "Content-Type": req.headers.get("content-type") ?? "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...buildProxyForwardHeaders(req),
      },
      body,
      cache: "no-store",
    });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  } catch (e) {
    const hint = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      {
        error: "reid_api_unreachable",
        detail: `Нет ответа от Go API. Ошибка: ${hint}`,
      },
      { status: 503 },
    );
  }
}

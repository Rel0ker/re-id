import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { assertSameOriginRequest } from "@/lib/csrf-origin";
import { getReidApiBase } from "@/lib/reid-api";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";

export async function GET(req: NextRequest) {
  const base = getReidApiBase();
  const token = req.cookies.get("reid_session")?.value?.trim();
  if (!token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const res = await fetch(`${base}/api/v1/applications`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...buildProxyForwardHeaders(req),
      },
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

export async function POST(req: NextRequest) {
  const csrfError = assertSameOriginRequest(req);
  if (csrfError) {
    return NextResponse.json({ error: csrfError }, { status: 403 });
  }
  const base = getReidApiBase();
  const token = req.cookies.get("reid_session")?.value?.trim();
  if (!token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await req.text();

  try {
    const res = await fetch(`${base}/api/v1/applications`, {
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

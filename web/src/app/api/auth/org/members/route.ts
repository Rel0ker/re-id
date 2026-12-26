import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { getReidApiBase } from "@/lib/reid-api";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";

export async function GET(req: NextRequest) {
  const base = getReidApiBase();
  const token = req.cookies.get("reid_session")?.value?.trim();
  if (!token) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let res: Response;
  try {
    res = await fetch(`${base}/api/v1/org/members`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...buildProxyForwardHeaders(req),
      },
      cache: "no-store",
    });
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

  const text = await res.text();
  return new NextResponse(text, {
    status: res.status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

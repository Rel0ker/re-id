import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { assertSameOriginRequest } from "@/lib/csrf-origin";
import { getReidApiBase } from "@/lib/reid-api";
import { buildProxyForwardHeaders } from "@/lib/proxy-headers";

export async function POST(req: NextRequest) {
  const csrfError = assertSameOriginRequest(req);
  if (csrfError) {
    return NextResponse.json({ error: csrfError }, { status: 403 });
  }
  const base = getReidApiBase();
  const token = req.cookies.get("reid_session")?.value?.trim();
  if (token) {
    try {
      await fetch(`${base}/api/v1/auth/logout`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          ...buildProxyForwardHeaders(req),
        },
        cache: "no-store",
      });
    } catch {
      /* игнорируем — cookie всё равно сбросим */
    }
  }

  const nr = NextResponse.json({ ok: true });
  nr.cookies.set("reid_session", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return nr;
}

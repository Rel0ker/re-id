import { NextResponse } from "next/server";

const SESSION_COOKIE = "reid_session";

/** Если в теле есть session_token — ставим HttpOnly-cookie и убираем токен из JSON клиенту. */
export function jsonOrSessionCookie(
  upstreamStatus: number,
  body: Record<string, unknown>,
): NextResponse {
  if(typeof body.otp_ticket==="string"){
    const nr=NextResponse.json({ok:true});
    nr.cookies.set("reid_otp",body.otp_ticket,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:300});
    return nr;
  }
  const token =
    typeof body.session_token === "string" ? body.session_token.trim() : "";
  const ok = upstreamStatus >= 200 && upstreamStatus < 300;
  if (ok && token.length > 0) {
    const maxAgeRaw = body.expires_in_seconds;
    const maxAge =
      typeof maxAgeRaw === "number" && maxAgeRaw > 0
        ? Math.floor(maxAgeRaw)
        : 60 * 60 * 24 * 30;
    const rest = { ...body };
    delete rest.session_token;
    const nr = NextResponse.json(rest, { status: upstreamStatus });
    nr.cookies.delete("reid_otp");
    nr.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge,
    });
    return nr;
  }
  return NextResponse.json(body, { status: upstreamStatus });
}

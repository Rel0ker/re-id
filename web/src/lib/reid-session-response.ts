import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "reid_session";
const ACCOUNTS_COOKIE = "reid_accounts";
const ACCOUNT_MAX_AGE = 90 * 24 * 60 * 60;
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

function savedTokens(req: NextRequest, first = "", exclude = "") {
  const tokens = [first, req.cookies.get(SESSION_COOKIE)?.value ?? "",
    ...(req.cookies.get(ACCOUNTS_COOKIE)?.value ?? "").split(".")];
  return [...new Set(tokens.filter(token => token !== exclude && /^[a-f0-9]{64}$/.test(token)))].slice(0, 8);
}

function saveAccounts(res: NextResponse, tokens: string[]) {
  res.cookies.set(ACCOUNTS_COOKIE, tokens.join("."), {
    ...cookieOptions, maxAge: tokens.length ? ACCOUNT_MAX_AGE : 0,
  });
}

export function forgetCurrentAccount(req: NextRequest, res: NextResponse) {
  saveAccounts(res, savedTokens(req, "", req.cookies.get(SESSION_COOKIE)?.value ?? ""));
  res.cookies.set(SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  res.cookies.set("reid_continue", "", { ...cookieOptions, maxAge: 0 });
}

/** Если в теле есть session_token — ставим HttpOnly-cookie и убираем токен из JSON клиенту. */
export function jsonOrSessionCookie(
  upstreamStatus: number,
  body: Record<string, unknown>,
  req: NextRequest,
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
        : ACCOUNT_MAX_AGE;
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
    saveAccounts(nr, savedTokens(req, token));
    return nr;
  }
  return NextResponse.json(body, { status: upstreamStatus });
}

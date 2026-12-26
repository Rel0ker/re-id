import { NextRequest, NextResponse } from "next/server";

export function GET(req: NextRequest) {
  if(req.cookies.has("reid_otp")) return new NextResponse(null,{status:303,headers:{Location:"/second-factor","Cache-Control":"no-store"}});
  const value = req.cookies.get("reid_continue")?.value;
  const path = value ? "/oauth/authorize?" + new URLSearchParams(Buffer.from(value,"base64url").toString()).toString() : "/admin/overview";
  const res = new NextResponse(null,{status:303,headers:{Location:path,"Cache-Control":"no-store"}});
  res.cookies.delete("reid_continue");
  return res;
}

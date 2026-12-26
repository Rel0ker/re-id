import type { NextRequest } from "next/server";

import { proxyReid } from "@/lib/reid-api";

export async function POST(req: NextRequest) {
  return proxyReid("/api/v1/register", req);
}

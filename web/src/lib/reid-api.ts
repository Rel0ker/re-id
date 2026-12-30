import type { NextRequest } from "next/server";

/** Базовый URL Go API (без завершающего слэша). */
export function getReidApiBase(): string {
  const raw = process.env.REID_API_URL?.trim();
  if (raw) {
    return raw.replace(/\/$/, "");
  }
  // Без REID_API_URL считаем локальный API на :8080 (и для next dev, и для next start на машине разработчика).
  // На продакшене всё равно задайте REID_API_URL на реальный хост IdP.
  return "http://127.0.0.1:8080";
}

/** Прокси на Go API с тем же method и телем, что у входящего запроса. */
export async function proxyReid(path: string, req: NextRequest) {
  const base = getReidApiBase();
  const url = `${base}${path}`;
  const body = req.method === "GET" ? undefined : await req.text();
  let res: Response;
  const xff = req.headers.get("x-forwarded-for")?.trim();
  const xr = req.headers.get("x-real-ip")?.trim();
  try {
    res = await fetch(url, {
      method: req.method,
      headers: {
        "Content-Type": req.headers.get("content-type") ?? "application/json",
        Accept: "application/json",
        "X-ReID-Web-Host": req.headers.get("host") === "id-re.online" ? "id-re.online" : "id-re.ru",
        ...(xff ? { "X-Forwarded-For": xff } : {}),
        ...(xr ? { "X-Real-IP": xr } : {}),
      },
      body,
      cache: "no-store",
    });
  } catch (e) {
    const hint =
      e instanceof Error ? e.message : String(e);
    return Response.json(
      {
        error: "reid_api_unreachable",
        detail: `Нет ответа от Go API по адресу ${base}. Запустите API из корня проекта (go run ./cmd/reid-api или ./bin/reid-api). Ошибка: ${hint}`,
      },
      { status: 503 },
    );
  }
  const text = await res.text();
  const trimmed = text.trim();

  // Chi и многие Go-роутеры без совпадения отдают 404 и текст «404 page not found».
  // На практике это почти всегда старый процесс API без актуальных маршрутов (например /api/v1/register).
  if (
    res.status === 404 &&
    /^404\s+page\s+not\s+found\.?$/i.test(trimmed)
  ) {
    return Response.json(
      {
        error: "reid_api_route_missing",
        detail: `На Go API (${base}) нет обработчика для «${path}». Остановите старый процесс и запустите API заново из корня монорепозитория: go run ./cmd/reid-api (или пересоберите бинарник).`,
      },
      { status: 503 },
    );
  }

  return new Response(text, {
    status: res.status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

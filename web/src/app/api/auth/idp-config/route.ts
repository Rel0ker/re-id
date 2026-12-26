import { NextResponse } from "next/server";

import { getReidApiBase } from "@/lib/reid-api";

function clientCaptchaFallback(): string {
  return process.env.NEXT_PUBLIC_YANDEX_SMARTCAPTCHA_CLIENT_KEY?.trim() ?? "";
}

/** Go недоступен или bootstrap вернул ошибку — не обнуляем капчу, если в сборке фронта задан клиентский ключ. */
function offlineBootstrap(publicKey: string) {
  return NextResponse.json({
    captcha_required: Boolean(publicKey),
    smartcaptcha_site_key: publicKey,
    bootstrap_offline: true,
  });
}

export async function GET() {
  const base = getReidApiBase();
  const publicKey = clientCaptchaFallback();

  try {
    const url = `${base}/api/v1/public/bootstrap`;
    const res = await fetch(url, { cache: "no-store", next: { revalidate: 0 } });
    if (!res.ok) {
      return offlineBootstrap(publicKey);
    }
    const data = (await res.json()) as {
      captcha_required?: boolean;
      smartcaptcha_site_key?: string;
      mail_provider?: string;
    };
    const captchaRequired = Boolean(data.captcha_required);
    let siteKey =
      typeof data.smartcaptcha_site_key === "string"
        ? data.smartcaptcha_site_key.trim()
        : "";
    if (captchaRequired && !siteKey && publicKey) {
      siteKey = publicKey;
    }
    return NextResponse.json({
      captcha_required: captchaRequired,
      smartcaptcha_site_key: siteKey,
      bootstrap_offline: false,
      mail_provider:
        typeof data.mail_provider === "string"
          ? data.mail_provider.trim().toLowerCase()
          : "",
    });
  } catch {
    return offlineBootstrap(publicKey);
  }
}

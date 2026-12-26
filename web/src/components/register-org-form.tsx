"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

const envSiteKey =
  process.env.NEXT_PUBLIC_YANDEX_SMARTCAPTCHA_CLIENT_KEY?.trim() ?? "";

declare global {
  interface Window {
    smartCaptcha?: {
      render: (
        container: HTMLElement,
        opts: { sitekey: string; hl?: string },
      ) => number;
      subscribe: (
        widgetId: number,
        event: string,
        cb: (token: string) => void,
      ) => void;
    };
    onSmartCaptchaLoad?: () => void;
  }
}

const errorLabels: Record<string, string> = {
  captcha_required: "Подтвердите проверку SmartCaptcha.",
  captcha_failed: "SmartCaptcha не подтверждена. Попробуйте ещё раз.",
  auth_email_secret_missing:
    "На сервере API не задан или короткий AUTH_EMAIL_SECRET (нужно не меньше 16 символов).",
  mail_public_web_url_missing:
    "В .env API задайте MAIL_PUBLIC_WEB_URL — базовый URL этого фронта (например http://localhost:3000).",
  smtp_not_configured:
    "Включён MAIL_PROVIDER=smtp, но не заполнены SMTP_HOST или MAIL_FROM_ADDRESS.",
  unknown_mail_provider: "Неверное значение MAIL_PROVIDER в .env API.",
  slug_generation_failed:
    "Не удалось автоматически подобрать адрес организации. Попробуйте ещё раз или измените название.",
  reid_api_route_missing:
    "Go API запущен без нужных маршрутов (часто старая сборка). Остановите процесс на порту 8080 и выполните из корня проекта: go run ./cmd/reid-api",
  invalid_org_name: "Название организации: от 2 до 200 символов.",
  invalid_email: "Укажите корректный email.",
  invalid_password: "Пароль должен быть от 8 до 128 символов.",
  reid_api_unreachable:
    "Не удаётся достучаться до Go API. Запустите его на порту 8080 или задайте REID_API_URL.",
};

type Props = {
  heading: string;
  description: string;
  footer: string;
  extraFooter?: ReactNode;
};

export function RegisterOrgForm({
  heading,
  description,
  footer,
  extraFooter,
}: Props) {
  const captchaContainerRef = useRef<HTMLDivElement>(null);
  const [orgName, setOrgName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [bootLoaded, setBootLoaded] = useState(false);
  const [bootstrapOffline, setBootstrapOffline] = useState(false);
  const [mailProvider, setMailProvider] = useState("");
  const [serverWantsCaptcha, setServerWantsCaptcha] = useState(false);
  const [remoteSiteKey, setRemoteSiteKey] = useState("");
  const [status, setStatus] = useState<
    "idle" | "loading" | "sent" | "error"
  >("idle");
  const [message, setMessage] = useState<string | null>(null);

  const siteKey = useMemo(() => {
    const r = remoteSiteKey.trim();
    return r || envSiteKey;
  }, [remoteSiteKey]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/auth/idp-config", { cache: "no-store" });
        const data = (await res.json()) as {
          captcha_required?: boolean;
          smartcaptcha_site_key?: string;
          bootstrap_offline?: boolean;
          mail_provider?: string;
        };
        if (cancelled) return;
        setBootstrapOffline(Boolean(data.bootstrap_offline));
        setMailProvider(
          typeof data.mail_provider === "string"
            ? data.mail_provider.trim().toLowerCase()
            : "",
        );
        setServerWantsCaptcha(Boolean(data.captcha_required));
        setRemoteSiteKey(
          typeof data.smartcaptcha_site_key === "string"
            ? data.smartcaptcha_site_key.trim()
            : "",
        );
      } catch {
        if (!cancelled) {
          setBootstrapOffline(true);
          setServerWantsCaptcha(Boolean(envSiteKey));
          setRemoteSiteKey("");
          setMailProvider("");
        }
      } finally {
        if (!cancelled) setBootLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!siteKey) return;

    const prev = window.onSmartCaptchaLoad;
    window.onSmartCaptchaLoad = () => {
      const el = captchaContainerRef.current;
      if (!el || !window.smartCaptcha) return;
      const id = window.smartCaptcha.render(el, {
        sitekey: siteKey,
        hl: "ru",
      });
      window.smartCaptcha.subscribe(id, "success", (token: string) => {
        setCaptchaToken(token);
      });
    };

    const script = document.createElement("script");
    script.src =
      "https://smartcaptcha.yandexcloud.net/captcha.js?render=onload&onload=onSmartCaptchaLoad";
    script.async = true;
    document.body.appendChild(script);

    return () => {
      window.onSmartCaptchaLoad = prev;
      script.remove();
      setCaptchaToken(null);
    };
  }, [siteKey]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setMessage(null);

    if (serverWantsCaptcha && !siteKey) {
      setStatus("error");
      setMessage(
        "Задайте YANDEX_SMARTCAPTCHA_CLIENT_KEY в корневом .env API или NEXT_PUBLIC_YANDEX_SMARTCAPTCHA_CLIENT_KEY во фронте.",
      );
      return;
    }

    if (siteKey && !captchaToken) {
      setStatus("error");
      setMessage(errorLabels.captcha_required);
      return;
    }

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          org_name: orgName.trim(),
          email: email.trim().toLowerCase(),
          password,
          ...(siteKey ? { smart_token: captchaToken } : {}),
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
          detail?: string;
        } | null;
        const code = data?.error ?? `HTTP ${res.status}`;
        const mapped = errorLabels[code];
        const detail = data?.detail?.trim();
        const msg =
          detail && (code === "reid_api_unreachable" || !mapped)
            ? detail
            : (mapped ?? code);
        throw new Error(msg);
      }
      setStatus("sent");
      const mp = mailProvider.trim().toLowerCase();
      if (mp === "console") {
        setMessage(
          "Организация создана. MAIL_PROVIDER=console — письмо на почту не отправляется; ссылка в логе API (mail_magic_link). Для SMTP задайте MAIL_PROVIDER=smtp.",
        );
      } else if (mp === "noop") {
        setMessage(
          "Организация создана, но MAIL_PROVIDER=noop — ссылка не отправляется и не логируется.",
        );
      } else {
        setMessage(
          "Организация создана. Если почта верная, мы отправили ссылку для входа.",
        );
      }
    } catch (err) {
      setStatus("error");
      setMessage(
        err instanceof Error ? err.message : "Не удалось отправить запрос",
      );
    }
  }

  const showCaptchaWidget = Boolean(siteKey);
  const showCaptchaSetupHint =
    bootLoaded && serverWantsCaptcha && !siteKey;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-zinc-50 to-zinc-100 px-4 py-16 text-zinc-900">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200/80 bg-white p-8 shadow-sm shadow-zinc-200/60">
        <div className="mb-8 space-y-2 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
            re-id
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
          <p className="text-sm text-zinc-600">{description}</p>
        </div>

        {bootstrapOffline ? (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-left text-xs text-amber-950">
            <p className="font-medium">Go API сейчас недоступен</p>
            <p className="mt-1 leading-relaxed">
              Запустите из корня проекта:{" "}
              <code className="rounded bg-amber-100/90 px-1 py-px font-mono">
                go run ./cmd/reid-api
              </code>
              , проверьте PostgreSQL по{" "}
              <code className="rounded bg-amber-100/90 px-1 py-px font-mono">
                DATABASE_URL
              </code>
              . Пока API не ответит, отправка формы не выполнится.
            </p>
          </div>
        ) : null}

        {!bootstrapOffline &&
        (mailProvider === "console" || mailProvider === "noop") ? (
          <div className="mb-6 rounded-xl border border-sky-200 bg-sky-50/90 px-4 py-3 text-left text-xs text-sky-950">
            <p className="font-medium">Режим почты: {mailProvider}</p>
            <p className="mt-1 leading-relaxed">
              Письма на почту <strong>не отправляются</strong>.
              {mailProvider === "console" ? (
                <>
                  {" "}
                  Ссылка в логе API (
                  <code className="rounded bg-white/80 px-1">mail_magic_link</code>
                  ).
                </>
              ) : (
                <> noop — без лога.</>
              )}{" "}
              Для SMTP:{" "}
              <code className="rounded bg-white/80 px-1">MAIL_PROVIDER=smtp</code>{" "}
              в корневом .env.
            </p>
          </div>
        ) : null}

        <form className="space-y-4" onSubmit={onSubmit}>
          <label className="block space-y-2 text-sm font-medium text-zinc-700">
            Название организации
            <input
              type="text"
              name="org_name"
              autoComplete="organization"
              required
              minLength={2}
              maxLength={200}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-base outline-none ring-zinc-900/10 transition placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:ring-4"
              placeholder="Моя компания"
              disabled={status === "loading"}
            />
          </label>

          <label className="block space-y-2 text-sm font-medium text-zinc-700">
            Email администратора
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-base outline-none ring-zinc-900/10 transition placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:ring-4"
              placeholder="you@example.com"
              disabled={status === "loading"}
            />
          </label>

          <label className="block space-y-2 text-sm font-medium text-zinc-700">
            Пароль администратора
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-base outline-none ring-zinc-900/10 transition placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:ring-4"
              placeholder="Минимум 8 символов"
              disabled={status === "loading"}
            />
          </label>

          {showCaptchaWidget ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-zinc-700">
                Проверка SmartCaptcha
              </p>
              <div
                ref={captchaContainerRef}
                className="flex min-h-[100px] items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50/80"
              />
              {!captchaToken ? (
                <p className="text-xs text-zinc-500">
                  После решения капчи нажмите «Создать».
                </p>
              ) : null}
            </div>
          ) : null}

          {showCaptchaSetupHint ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
              <p className="font-medium">Нужен клиентский ключ капчи</p>
              <p className="mt-2 leading-relaxed">
                Задайте{" "}
                <code className="rounded bg-amber-100/80 px-1 py-px">
                  YANDEX_SMARTCAPTCHA_CLIENT_KEY
                </code>{" "}
                в корневом .env API и перезапустите Go.
              </p>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={status === "loading"}
            className="flex w-full items-center justify-center rounded-xl bg-zinc-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {status === "loading" ? "Создаём…" : "Создать организацию"}
          </button>
        </form>

        {message ? (
          <p
            className={`mt-6 text-center text-sm ${
              status === "error" ? "text-red-600" : "text-zinc-600"
            }`}
          >
            {message}
          </p>
        ) : null}

        <p className="mt-8 text-center text-xs text-zinc-500">{footer}</p>
        {extraFooter ? (
          <div className="mt-4 text-center text-sm">{extraFooter}</div>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";

const sections = [
  { id: "quick-start", title: "Быстрый старт" },
  { id: "create-app", title: "Создание приложения" },
  { id: "integration", title: "Как подключить авторизацию" },
  { id: "embed", title: "Встроить форму на свой сайт" },
  { id: "api", title: "Как запрашивать данные (API)" },
  { id: "code", title: "Примеры кода" },
  { id: "methods", title: "Методы входа и кастомизация" },
  { id: "faq", title: "FAQ / типовые проблемы" },
];

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-linear-to-b from-zinc-50 to-zinc-100 px-4 py-8 text-zinc-900">
      <div className="mx-auto w-full max-w-6xl rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-sm shadow-zinc-200/60 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
              re-id docs
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">
              База знаний по подключению
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-zinc-600">
              Это живая документация проекта. По мере появления нового функционала
              разделы будут дополняться и актуализироваться.
            </p>
          </div>
          <Link
            href="/admin/apps"
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
          >
            Открыть конструктор приложений
          </Link>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 lg:sticky lg:top-4 lg:h-fit">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Разделы
            </p>
            <nav className="mt-2 grid gap-1">
              {sections.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="rounded-md px-2 py-1.5 text-sm text-zinc-700 hover:bg-white"
                >
                  {s.title}
                </a>
              ))}
            </nav>
          </aside>

          <article className="space-y-6">
            <section id="quick-start" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">Быстрый старт</h2>
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-zinc-700">
                <li>
                  Откройте <span className="font-mono">Админка → Приложения</span>.
                </li>
                <li>Нажмите “Создать новое”.</li>
                <li>
                  Укажите имя приложения, минимум один <span className="font-mono">Redirect URI</span> и
                  выберите методы входа.
                </li>
                <li>Нажмите “Создать приложение”.</li>
              </ol>
            </section>

            <section id="create-app" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">Создание приложения</h2>
              <div className="mt-3 grid gap-2 text-sm text-zinc-700">
                <p>
                  <span className="font-semibold">Название приложения</span> — отображается в списке и в
                  предпросмотре страницы входа.
                </p>
                <p>
                  <span className="font-semibold">Redirect URI</span> — адрес, куда провайдер возвращает
                  пользователя после успешной авторизации.
                </p>
                <p>
                  <span className="font-semibold">Post-logout URI</span> — куда вернуть пользователя после
                  выхода.
                </p>
                <p>
                  <span className="font-semibold">Maintenance</span> — временно выключает доступ к входу для
                  выбранного сервиса.
                </p>
              </div>
            </section>

            <section id="integration" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">Как подключить авторизацию</h2>
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-zinc-700">
                <li>
                  После создания сервиса сохраните <span className="font-mono">client_id</span> и{" "}
                  <span className="font-mono">client_secret</span>.
                </li>
                <li>
                  Добавьте их в переменные окружения вашего приложения.
                </li>
                <li>
                  Убедитесь, что callback URL в вашем коде совпадает с Redirect URI из re-id.
                </li>
                <li>
                  Запустите тестовую авторизацию и проверьте возврат на callback.
                </li>
              </ol>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[12px] text-zinc-800">{`# Пример .env клиентского приложения
REID_CLIENT_ID=...
REID_CLIENT_SECRET=...
REID_REDIRECT_URI=https://app.example.com/callback`}</pre>
            </section>

            <section id="embed" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">Встроить форму на свой сайт</h2>
              <p className="mt-3 text-sm text-zinc-700">
                В проекте доступен embed-режим:{" "}
                <span className="font-mono">/embed/login</span>. Его можно вставить через iframe
                и получать события входа в родительской странице.
              </p>

              <pre className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[12px] text-zinc-800">{`<!-- 1) iframe с формой -->
<iframe
  id="reid-auth"
  src="http://localhost:3000/embed/login?mode=password&title=Вход%20в%20CRM&app_id=crm_portal&parent_origin=https%3A%2F%2Fyour-site.example&service_token=st1...."
  style="width:100%;max-width:420px;height:640px;border:1px solid #e4e4e7;border-radius:16px"
></iframe>

<script>
  // 2) подписка на события от embed
  const allowedOrigin = "http://localhost:3000";
  window.addEventListener("message", async (event) => {
    if (event.origin !== allowedOrigin) return;
    const data = event.data || {};
    if (data.source !== "reid-embed") return;

    if (data.type === "ready") {
      console.log("Embed готов");
    }
    if (data.type === "magic_link_sent") {
      console.log("Magic-link отправлен");
    }
    if (data.type === "login_error") {
      console.error("Ошибка входа:", data.error);
    }
    if (data.type === "login_success") {
      // Важно: iframe передает только одноразовый code, не session_token.
      const exchange = await fetch("/api/auth/password/embed-exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: data.code,
          app_id: "crm_portal",
          parent_origin: "https://your-site.example",
          service_token: "<тот же service_token, что и в iframe src>",
        }),
      }).then((r) => r.json());
      console.log("session_token получен через exchange", exchange.session_token);
    }
  });
</script>`}</pre>

              <div className="mt-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-800">
                <p className="font-semibold">Параметры embed URL</p>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  <li>
                    <span className="font-mono">mode=password</span> — только логин+пароль
                  </li>
                  <li>
                    <span className="font-mono">mode=magic</span> — только magic-link
                  </li>
                  <li>
                    <span className="font-mono">mode=both</span> — оба метода
                  </li>
                  <li>
                    <span className="font-mono">service_token</span> — обязательный подписанный токен
                    (HMAC), привязанный к <span className="font-mono">app_id</span> и{" "}
                    <span className="font-mono">parent_origin</span>
                  </li>
                  <li>
                    <span className="font-mono">app_id</span> — идентификатор вашего приложения
                  </li>
                  <li>
                    <span className="font-mono">parent_origin</span> — origin родительского сайта
                    (например <span className="font-mono">https://your-site.example</span>)
                  </li>
                  <li>
                    <span className="font-mono">title</span>, <span className="font-mono">subtitle</span> —
                    тексты заголовка формы
                  </li>
                </ul>
              </div>
            </section>

            <section id="api" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">Как запрашивать данные (API)</h2>
              <p className="mt-3 text-sm text-zinc-700">
                Базовый API находится под префиксом{" "}
                <span className="font-mono">/api/v1</span>. Для приватных эндпоинтов
                передавайте сессионный токен в заголовке{" "}
                <span className="font-mono">Authorization: Bearer ...</span>.
              </p>

              <div className="mt-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-800">
                <p className="font-semibold">Часто используемые endpoints</p>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  <li>
                    <span className="font-mono">GET /healthz</span> — проверка статуса API
                  </li>
                  <li>
                    <span className="font-mono">GET /api/v1/auth/me</span> — текущая сессия
                  </li>
                  <li>
                    <span className="font-mono">GET /api/v1/applications</span> — список приложений
                  </li>
                  <li>
                    <span className="font-mono">POST /api/v1/applications</span> — создать приложение
                  </li>
                  <li>
                    <span className="font-mono">GET /api/v1/org/members</span> — участники организации
                  </li>
                </ul>
              </div>

              <pre className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[12px] text-zinc-800">{`# Проверка API
curl -s http://localhost:8080/healthz

# Пример запроса приватного endpoint
curl -s http://localhost:8080/api/v1/auth/me \\
  -H "Authorization: Bearer <SESSION_TOKEN>"`}</pre>
            </section>

            <section id="code" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">Примеры кода</h2>

              <h3 className="mt-3 text-sm font-semibold text-zinc-800">1) Клиентский fetch (браузер)</h3>
              <pre className="mt-2 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[12px] text-zinc-800">{`const token = "<SESSION_TOKEN>";

const me = await fetch("http://localhost:8080/api/v1/auth/me", {
  headers: {
    Authorization: \`Bearer \${token}\`,
  },
}).then((r) => r.json());

console.log(me);`}</pre>

              <h3 className="mt-3 text-sm font-semibold text-zinc-800">2) Создание приложения (Node.js / backend)</h3>
              <pre className="mt-2 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[12px] text-zinc-800">{`const token = process.env.REID_SESSION_TOKEN;

const payload = {
  name: "CRM Portal",
  redirect_uris: ["https://app.example.com/callback"],
  post_logout_redirect_uris: ["https://app.example.com/logout"],
  admins_only_login: false,
  maintenance_mode: false,
  maintenance_html: "",
  login_methods: {
    email_magic_link: true,
    password: true,
  },
  theme: {},
  risk_policy: {
    require_mfa: false,
    force_captcha_on_login: false,
  },
};

const created = await fetch("http://localhost:8080/api/v1/applications", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: \`Bearer \${token}\`,
  },
  body: JSON.stringify(payload),
}).then((r) => r.json());

console.log(created.client_id, created.client_secret);`}</pre>

              <h3 className="mt-3 text-sm font-semibold text-zinc-800">3) Безопасный прокси через Next API route</h3>
              <pre className="mt-2 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[12px] text-zinc-800">{`// app/api/integration/me/route.ts
import { NextResponse } from "next/server";

export async function GET(req: Request) {
  const token = req.headers.get("x-reid-token");
  if (!token) return NextResponse.json({ error: "missing_token" }, { status: 401 });

  const api = await fetch("http://127.0.0.1:8080/api/v1/auth/me", {
    headers: { Authorization: \`Bearer \${token}\` },
    cache: "no-store",
  });

  const data = await api.json();
  return NextResponse.json(data, { status: api.status });
}`}</pre>

              <p className="mt-3 text-sm text-zinc-700">
                Рекомендация: в production не ходить напрямую из браузера в backend с секретами.
                Используйте серверный proxy слой (BFF) как в примере выше.
              </p>
            </section>

            <section id="methods" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">Методы входа и кастомизация</h2>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-zinc-700">
                <li>Email magic-link</li>
                <li>Логин + пароль</li>
                <li>OAuth: Google, VK, Yandex, Telegram</li>
                <li>Passkeys и TOTP</li>
              </ul>
              <p className="mt-3 text-sm text-zinc-700">
                В конструкторе можно настроить тексты, цвета, форму кнопок, иконки сервисов и бренд-блок
                входа.
              </p>
            </section>

            <section id="faq" className="rounded-xl border border-zinc-200 p-4">
              <h2 className="text-lg font-semibold">FAQ / типовые проблемы</h2>
              <div className="mt-3 space-y-3 text-sm text-zinc-700">
                <div>
                  <p className="font-semibold">Не проходит вход, ошибка redirect_uri</p>
                  <p>Проверьте точное совпадение URI в настройках приложения и на стороне клиента.</p>
                </div>
                <div>
                  <p className="font-semibold">Нет письма при magic-link</p>
                  <p>Проверьте MAIL_PROVIDER и SMTP-настройки в backend `.env`.</p>
                </div>
                <div>
                  <p className="font-semibold">Что пополнять дальше</p>
                  <p>
                    Добавляйте сюда реальные кейсы интеграций, примеры кода и ответы на повторяющиеся вопросы.
                  </p>
                </div>
              </div>
            </section>
          </article>
        </div>
      </div>
    </div>
  );
}

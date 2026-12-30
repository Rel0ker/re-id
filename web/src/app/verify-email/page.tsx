"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

const verifyErrRu: Record<string, string> = {
  login_flow_missing: "Откройте эту ссылку в том же браузере, где запросили письмо. Если запрос уже истёк, вернитесь на сайт приложения и запросите новую ссылку.",
  invalid_client: "Приложение отключено или его настройки входа изменились.",
  token_expired: "Срок ссылки истёк. Запросите новую.",
  invalid_token: "Ссылка недействительна или уже использована.",
  unknown_user: "Этот email не привязан ни к одной организации.",
  token_missing: "Нет токена.",
};

const chooseErrRu: Record<string, string> = {
  choice_token_expired: "Время выбора организации истекло. Запросите новую ссылку.",
  invalid_choice_token: "Недействительный токен выбора.",
  org_not_allowed: "Нет доступа к этой организации.",
  invalid_org_id: "Некорректная организация.",
};

type OrgRow = { org_id: string; org_slug: string; org_name: string };

function VerifyInner() {
  const params = useSearchParams();
  const token = params.get("token");

  const [phase, setPhase] = useState<"confirm" | "pending" | "pick" | "bad">("confirm");
  const [detail, setDetail] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [choiceToken, setChoiceToken] = useState("");
  const [pickBusy, setPickBusy] = useState<string | null>(null);

  async function run() {
      setPhase("pending");
      if (!token) {
        setPhase("bad");
        setDetail("Нет токена в ссылке.");
        return;
      }
      try {
        const res = await fetch("/api/auth/email/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ token }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          choose_organization?: boolean;
          organizations?: OrgRow[];
          choice_token?: string;
          error?: string;
        } | null;


        if (!res.ok || !data?.ok) {
          setPhase("bad");
          const code = data?.error?.trim();
          setDetail(
            (code && verifyErrRu[code]) ||
              code ||
              `HTTP ${res.status}`,
          );
          return;
        }

        if (data.choose_organization && data.organizations?.length) {
          setOrgs(data.organizations);
          setChoiceToken(
            typeof data.choice_token === "string" ? data.choice_token : "",
          );
          setPhase("pick");
          return;
        }

        const app = res.headers.get("X-ReID-Client");
        window.location.replace(app ? "/resume?client=" + encodeURIComponent(app) : "/resume");
      } catch {
        setPhase("bad");
        setDetail("Сеть недоступна");
      }
  }

  async function chooseOrg(orgId: string) {
    if (!choiceToken) return;
    setPickBusy(orgId);
    setDetail(null);
    try {
      const res = await fetch("/api/auth/email/choose-org", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          choice_token: choiceToken,
          org_id: orgId,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        const code = data?.error?.trim();
        setDetail(
          (code && chooseErrRu[code]) ||
            code ||
            `HTTP ${res.status}`,
        );
        setPickBusy(null);
        return;
      }
      window.location.replace("/resume");
    } catch {
      setDetail("Не удалось войти в выбранную организацию.");
      setPickBusy(null);
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-zinc-200/80 bg-white p-8 text-center shadow-sm shadow-zinc-200/60">
      {phase === "confirm" ? <>
        <h1 className="text-xl font-semibold">Подтвердите вход в ReID</h1>
        <p className="mt-3 text-sm text-zinc-600">Продолжайте, если вы сами запрашивали это письмо. После подтверждения вернём вас к приложению.</p>
        <button type="button" className="mt-6 w-full rounded-xl bg-blue-700 p-3 font-semibold text-white" onClick={()=>void run()}>Подтвердить вход</button>
      </> : null}
      {phase === "pending" ? (
        <>
          <p className="text-sm text-zinc-600">Проверяем ссылку и входим…</p>
          <div className="mx-auto mt-6 h-8 w-8 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-800" />
        </>
      ) : null}

      {phase === "pick" ? (
        <>
          <h1 className="text-xl font-semibold tracking-tight">
            Выберите организацию
          </h1>
          <p className="mt-3 text-sm text-zinc-600">
            На этот email привязано несколько организаций.
          </p>
          <ul className="mt-6 space-y-2 text-left">
            {orgs.map((o) => (
              <li key={o.org_id}>
                <button
                  type="button"
                  disabled={pickBusy !== null}
                  onClick={() => void chooseOrg(o.org_id)}
                  className="flex w-full flex-col rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-left transition hover:bg-white hover:ring-2 hover:ring-zinc-900/10 disabled:opacity-50"
                >
                  <span className="font-medium text-zinc-900">{o.org_name}</span>
                  <span className="font-mono text-xs text-zinc-500">
                    {o.org_slug}
                  </span>
                  {pickBusy === o.org_id ? (
                    <span className="mt-1 text-xs text-zinc-500">Входим…</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          {detail ? (
            <p className="mt-4 text-sm text-red-600">{detail}</p>
          ) : null}
        </>
      ) : null}

      {phase === "bad" ? (
        <>
          <h1 className="text-xl font-semibold tracking-tight text-red-700">
            Не удалось войти
          </h1>
          <p className="mt-3 text-sm text-zinc-600">{detail}</p>
          <Link
            href="/resume"
            className="mt-6 inline-flex rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800"
          >
            Вернуться к входу
          </Link>
        </>
      ) : null}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-zinc-50 to-zinc-100 px-4 py-16">
      <Suspense
        fallback={
          <div className="text-sm text-zinc-600">Загрузка…</div>
        }
      >
        <VerifyInner />
      </Suspense>
    </div>
  );
}

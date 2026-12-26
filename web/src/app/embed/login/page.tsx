"use client";

import { Suspense, useEffect, useMemo } from "react";
import { useSearchParams } from "next/navigation";

import { EmailLoginForm } from "@/components/email-login-form";
import { PasswordLoginForm } from "@/components/password-login-form";

type EmbedMessage =
  | { source: "reid-embed"; type: "ready"; appId?: string }
  | {
      source: "reid-embed";
      type: "login_success";
      code: string;
      appId?: string;
    }
  | { source: "reid-embed"; type: "login_error"; error: string; appId?: string }
  | { source: "reid-embed"; type: "magic_link_sent"; appId?: string };

function postEmbedMessage(msg: EmbedMessage, targetOrigin: string) {
  if (typeof window === "undefined") return;
  window.parent?.postMessage(msg, targetOrigin);
}

function EmbedLoginContent() {
  const params = useSearchParams();
  const mode = (params.get("mode") || "password").toLowerCase();
  const serviceToken = (params.get("service_token") || "").trim();
  const parentOrigin = (params.get("parent_origin") || "").trim();
  const appId = (params.get("app_id") || "").trim();
  const targetOrigin = useMemo(() => {
    try {
      return new URL(parentOrigin).origin;
    } catch {
      return "";
    }
  }, [parentOrigin]);
  const showPassword = mode !== "magic";
  const showMagic = mode !== "password";

  const title = useMemo(
    () => params.get("title") || "Вход",
    [params],
  );
  const subtitle = useMemo(
    () => params.get("subtitle") || "Войдите в аккаунт",
    [params],
  );

  useEffect(() => {
    if (!targetOrigin) return;
    postEmbedMessage(
      {
        source: "reid-embed",
        type: "ready",
        ...(appId ? { appId } : {}),
      },
      targetOrigin,
    );
  }, [targetOrigin, appId]);

  if (!serviceToken || !targetOrigin || !appId) {
    return (
      <div className="min-h-screen bg-white px-4 py-6 text-zinc-900">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
          <p className="font-semibold">Embed не настроен</p>
          <p className="mt-2">
            Нужны параметры `service_token`, `parent_origin` и `app_id`.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white px-4 py-6 text-zinc-900">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="mb-5 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">re-id</p>
          <h1 className="mt-2 text-xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-zinc-600">{subtitle}</p>
        </div>

        {showPassword ? (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Логин + пароль
            </p>
            <PasswordLoginForm
              apiPath="/api/auth/password/login-embed"
              redirectTo={null}
              submitLabel="Войти"
              extraBody={{
                service_token: serviceToken,
                parent_origin: targetOrigin,
                app_id: appId,
              }}
              onSuccessPayload={(payload) =>
                postEmbedMessage(
                  {
                    source: "reid-embed",
                    type: "login_success",
                    code:
                      typeof payload.code === "string" ? payload.code : "",
                    ...(appId ? { appId } : {}),
                  },
                  targetOrigin,
                )
              }
              onError={(error) =>
                postEmbedMessage(
                  {
                    source: "reid-embed",
                    type: "login_error",
                    error,
                    ...(appId ? { appId } : {}),
                  },
                  targetOrigin,
                )
              }
            />
          </div>
        ) : null}

        {showMagic ? (
          <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
            <EmailLoginForm
              embedded
              heading="Magic-link"
              description="Мы отправим ссылку на почту."
              footer=""
              extraBody={{
                service_token: serviceToken,
                parent_origin: targetOrigin,
                app_id: appId,
              }}
              onSent={() =>
                postEmbedMessage(
                  {
                    source: "reid-embed",
                    type: "magic_link_sent",
                    ...(appId ? { appId } : {}),
                  },
                  targetOrigin,
                )
              }
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function EmbedLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white text-sm text-zinc-600">
          Загрузка формы…
        </div>
      }
    >
      <EmbedLoginContent />
    </Suspense>
  );
}

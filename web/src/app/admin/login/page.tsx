"use client";
import {External,Passkey} from "@/components/factors";

import Link from "next/link";
import { useMemo, useState } from "react";

import { EmailLoginForm } from "@/components/email-login-form";
import { PasswordLoginForm } from "@/components/password-login-form";

const LAST_LOGIN_METHOD_KEY = "reid:last-login-method";
type LoginMethod = "password" | "magic_link";

export default function AdminLoginPage() {
  const [showMagic, setShowMagic] = useState(false);
  const [lastMethod, setLastMethod] = useState<LoginMethod | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(LAST_LOGIN_METHOD_KEY);
    if (raw === "password" || raw === "magic_link") return raw;
    return null;
  });

  const methodOrder = useMemo(() => {
    const base: LoginMethod[] = ["password", "magic_link"];
    if (!lastMethod || lastMethod === "password") return base;
    return ["password", "magic_link"];
  }, [lastMethod]);

  function rememberMethod(method: LoginMethod) {
    setLastMethod(method);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LAST_LOGIN_METHOD_KEY, method);
    }
  }

  const showMagicCard = showMagic || lastMethod === "magic_link";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-zinc-50 to-zinc-100 px-4 py-16 text-zinc-900">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200/80 bg-white p-8 shadow-sm shadow-zinc-200/60">
        <div className="mb-6 space-y-2 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
            re-id
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Вход в ReID</h1>
          <p className="text-sm text-zinc-600">
            Управляйте аккаунтом и приложениями.
          </p>
        </div>

        <a href="/oauth/accounts" className="mb-4 block text-center text-sm font-semibold underline underline-offset-4">Выбрать сохранённый аккаунт</a>
        <Passkey/>
        <External/>
        {methodOrder.map((method) =>
          method === "password" ? (
            <section
              key="password"
              className={`mt-4 rounded-xl border p-3 ${
                lastMethod === "password"
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-zinc-200 bg-white"
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  Логин + пароль
                </p>
                {lastMethod === "password" ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Последний вход
                  </span>
                ) : null}
              </div>
              <PasswordLoginForm onSuccess={() => rememberMethod("password")} />
            </section>
          ) : (
            <section
              key="magic_link"
              className={`mt-4 rounded-xl border p-3 ${
                lastMethod === "magic_link"
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-zinc-200 bg-zinc-50"
              }`}
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  Magic-link
                </p>
                {lastMethod === "magic_link" ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Последний вход
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-zinc-600">
                Можно войти по ссылке из письма.
              </p>
              <button
                type="button"
                onClick={() => setShowMagic((v) => !v)}
                className="mt-3 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-100"
              >
                {showMagicCard ? "Скрыть magic-link" : "Показать вход через magic-link"}
              </button>
              {showMagicCard ? (
                <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-4">
                  <EmailLoginForm
                    embedded
                    heading="Вход по magic-link"
                    description="Только email — мы отправим ссылку."
                    footer="Magic-link и cookie-сессия через этот фронт и Go API."
                    onSent={() => rememberMethod("magic_link")}
                  />
                </div>
              ) : null}
            </section>
          ),
        )}

        <div className="mt-6 text-center text-sm">
          <Link
            href="/admin/register"
            className="font-medium text-zinc-700 underline decoration-zinc-300 underline-offset-4 hover:text-zinc-900"
          >
            Создать организацию
          </Link>
        </div>
      </div>
    </div>
  );
}

"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

const errorLabels: Record<string, string> = {
  verify_email: "Сначала подтвердите почту через ссылку из письма.",
  invalid_credentials: "Неверные email или пароль.",
  choose_org_required:
    "Найдено несколько организаций с этим email и паролем. Используйте magic-link для выбора организации.",
  reid_api_unreachable:
    "Не удаётся достучаться до Go API. Запустите его на порту 8080 или задайте REID_API_URL.",
};

type PasswordLoginFormProps = {
  onSuccess?: () => void;
  onError?: (message: string) => void;
  onSuccessPayload?: (payload: Record<string, unknown>) => void;
  apiPath?: string;
  redirectTo?: string | null;
  submitLabel?: string;
  extraBody?: Record<string, unknown>;
};

export function PasswordLoginForm({
  onSuccess,
  onError,
  onSuccessPayload,
  apiPath = "/api/auth/password/login",
  redirectTo = "/admin/overview",
  submitLabel = "Войти по паролю",
  extraBody,
}: PasswordLoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setStatus("loading");
    setMessage(null);
    try {
      const res = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          ...(extraBody ?? {}),
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string; detail?: string }
          | null;
        const code = data?.error ?? `HTTP ${res.status}`;
        const mapped = errorLabels[code];
        const detail = data?.detail?.trim();
        const msg =
          detail && (code === "reid_api_unreachable" || !mapped)
            ? detail
            : (mapped ?? code);
        throw new Error(msg);
      }
      const okData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      onSuccessPayload?.(okData);
      onSuccess?.();
      if (redirectTo) {
        if (redirectTo === "/admin/overview") {
          const app = extraBody?.client_id;
          window.location.replace(typeof app === "string" ? "/resume?client=" + encodeURIComponent(app) : "/resume");
        } else router.replace(redirectTo);
      }
    } catch (err) {
      setStatus("error");
      const msg = err instanceof Error ? err.message : "Ошибка входа";
      setMessage(msg);
      onError?.(msg);
    } finally {
      setStatus((s) => (s === "error" ? "error" : "idle"));
    }
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      <label className="block space-y-2 text-sm font-medium text-zinc-700">
        Email
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-base outline-none ring-zinc-900/10 transition placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:ring-4"
          placeholder="you@example.com"
          disabled={status === "loading"}
        />
      </label>
      <label className="block space-y-2 text-sm font-medium text-zinc-700">
        Пароль
        <input
          type="password"
          minLength={8}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-base outline-none ring-zinc-900/10 transition placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:ring-4"
          placeholder="••••••••"
          disabled={status === "loading"}
        />
      </label>

      <button
        type="submit"
        disabled={status === "loading"}
        className="flex w-full items-center justify-center rounded-xl bg-zinc-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {status === "loading" ? "Входим…" : submitLabel}
      </button>

      {message ? <p className="text-center text-sm text-red-600">{message}</p> : null}
    </form>
  );
}

"use client";
import {Factors} from "@/components/factors";

import { AdminShell } from "@/components/admin/admin-shell";
import { useAdminSession } from "@/components/admin/use-admin-session";

export default function AdminOverviewPage() {
  const { me, phase, switchBusy, switchOrg, logout } = useAdminSession();

  if (phase !== "ready" || !me) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-zinc-50 to-zinc-100 px-4 py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-800" />
        <p className="mt-4 text-sm text-zinc-600">Загрузка…</p>
      </div>
    );
  }

  return (
    <AdminShell
      me={me}
      switchBusy={switchBusy}
      onSwitchOrg={(orgId) => void switchOrg(orgId)}
      onLogout={() => void logout()}
    >
      <h1 className="text-2xl font-semibold tracking-tight">Мой аккаунт</h1>
      <p className="mt-2 text-sm text-zinc-600">
        Базовая информация о текущей сессии и организации.
      </p>

      <dl className="mt-8 grid gap-4 text-sm sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
          <dt className="text-xs uppercase text-zinc-500">Email</dt>
          <dd className="mt-1 font-medium">{me.email}</dd>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
          <dt className="text-xs uppercase text-zinc-500">Роль</dt>
          <dd className="mt-1 capitalize">{me.account_role}</dd>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
          <dt className="text-xs uppercase text-zinc-500">Организация</dt>
          <dd className="mt-1">{me.org_name}</dd>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
          <dt className="text-xs uppercase text-zinc-500">Slug</dt>
          <dd className="mt-1 font-mono">{me.org_slug}</dd>
        </div>
      </dl>
      <Factors/>
    </AdminShell>
  );
}

"use client";
import {AppMember} from "@/components/app-member";

import { useEffect, useState } from "react";

import { AdminShell } from "@/components/admin/admin-shell";
import type { MembersResponse, OrgMemberRow } from "@/components/admin/types";
import { useAdminSession } from "@/components/admin/use-admin-session";

export default function AdminMembersPage() {
  const { me, phase, switchBusy, switchOrg, logout } = useAdminSession();
  const [members, setMembers] = useState<OrgMemberRow[]>([]);
  const [membersPhase, setMembersPhase] = useState<
    "loading" | "ready" | "forbidden" | "error"
  >("loading");

  useEffect(() => {
    if (phase !== "ready" || !me?.org_id) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMembersPhase("loading");
    void (async () => {
      try {
        const res = await fetch("/api/auth/org/members", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 403) {
          setMembers([]);
          setMembersPhase("forbidden");
          return;
        }
        if (!res.ok) {
          setMembers([]);
          setMembersPhase("error");
          return;
        }
        const data = (await res.json()) as MembersResponse;
        setMembers(Array.isArray(data.members) ? data.members : []);
        setMembersPhase("ready");
      } catch {
        if (!cancelled) {
          setMembers([]);
          setMembersPhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, me?.org_id]);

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
      <h1 className="text-2xl font-semibold tracking-tight">
        Участники организации
      </h1>
      <AppMember/>
      <p className="mt-2 text-sm text-zinc-600">
        Список пользователей текущей организации.
      </p>

      {membersPhase === "loading" ? (
        <p className="mt-6 text-sm text-zinc-600">Загрузка списка…</p>
      ) : null}
      {membersPhase === "forbidden" ? (
        <p className="mt-6 text-sm text-zinc-700">
          У вашей роли нет прав на просмотр участников.
        </p>
      ) : null}
      {membersPhase === "error" ? (
        <p className="mt-6 text-sm text-amber-800">
          Не удалось загрузить участников.
        </p>
      ) : null}
      {membersPhase === "ready" && members.length === 0 ? (
        <p className="mt-6 text-sm text-zinc-600">Пока никого нет.</p>
      ) : null}
      {membersPhase === "ready" && members.length > 0 ? (
        <div className="mt-6 overflow-x-auto rounded-xl border border-zinc-200">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 py-2.5">Email</th>
                <th className="px-3 py-2.5">Подтверждён</th>
                <th className="px-3 py-2.5">Роль</th>
                <th className="px-3 py-2.5">Создан</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {members.map((m) => (
                <tr key={m.user_id} className="bg-white">
                  <td className="px-3 py-2.5 font-medium">{m.email}</td>
                  <td className="px-3 py-2.5 text-zinc-700">
                    {m.email_verified ? "Да" : "Нет"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-zinc-700">
                    {m.account_role}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-zinc-600">
                    {new Date(m.created_at).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </AdminShell>
  );
}

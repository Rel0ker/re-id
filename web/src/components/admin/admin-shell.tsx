"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import type { MeResponse } from "@/components/admin/types";

type Props = {
  me: MeResponse;
  switchBusy: boolean;
  onSwitchOrg: (orgId: string) => void;
  onLogout: () => void;
  children: ReactNode;
};

const nav = [
  { href: "/admin/overview", label: "Обзор", shortLabel: "О" },
  { href: "/admin/members", label: "Участники", shortLabel: "У" },
  { href: "/admin/apps", label: "Приложения", shortLabel: "П" },
  { href: "/docs", label: "Доки", shortLabel: "D" },
];

const SIDEBAR_COLLAPSED_KEY = "reid:admin-sidebar-collapsed";

export function AdminShell({
  me,
  switchBusy,
  onSwitchOrg,
  onLogout,
  children,
}: Props) {
  const pathname = usePathname();
  const orgs = me.organizations ?? [];
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSidebarCollapsed(raw === "1");
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      SIDEBAR_COLLAPSED_KEY,
      sidebarCollapsed ? "1" : "0",
    );
  }, [sidebarCollapsed]);

  const gridColsClass = sidebarCollapsed
    ? "md:grid-cols-[76px_minmax(0,1fr)]"
    : "md:grid-cols-[240px_minmax(0,1fr)]";

  return (
    <div className="min-h-screen bg-gradient-to-b from-zinc-50 to-zinc-100 px-4 py-8 text-zinc-900">
      <div className={`mx-auto grid w-full gap-6 ${gridColsClass}`}>
        <aside
          className={`rounded-2xl border border-zinc-200/80 bg-white shadow-sm shadow-zinc-200/60 md:sticky md:top-4 md:h-fit ${
            sidebarCollapsed ? "p-2" : "p-4"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            {!sidebarCollapsed ? (
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-500">
                re-id
              </p>
            ) : (
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                re-id
              </p>
            )}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className="rounded-lg border border-zinc-200 px-2 py-1 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
              aria-label={sidebarCollapsed ? "Развернуть меню" : "Свернуть меню"}
            >
              {sidebarCollapsed ? ">" : "<"}
            </button>
          </div>

          {!sidebarCollapsed ? (
            <div className="mt-3">
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Организация
              </label>
              <select
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-400 disabled:opacity-70"
                value={me.org_id}
                disabled={switchBusy}
                onChange={(e) => onSwitchOrg(e.target.value)}
              >
                {orgs.map((o) => (
                  <option key={o.org_id} value={o.org_id}>
                    {o.org_name} ({o.org_slug})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <nav
            className={`mt-5 flex flex-col gap-1 ${
              sidebarCollapsed ? "items-center" : ""
            }`}
          >
            {nav.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg py-2 text-sm font-medium ${
                    active
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-700 hover:bg-zinc-100"
                  } ${sidebarCollapsed ? "w-10 px-0 text-center" : "px-3"}`}
                  title={item.label}
                >
                  {sidebarCollapsed ? item.shortLabel : item.label}
                </Link>
              );
            })}
          </nav>

          <a href="/oauth/accounts" title="Сменить аккаунт"
            className={`mt-6 block rounded-lg border border-zinc-200 bg-white py-2 text-center text-sm font-semibold text-zinc-800 hover:bg-zinc-50 ${sidebarCollapsed ? "w-10" : "w-full px-3"}`}>
            {sidebarCollapsed ? "⇄" : "Сменить аккаунт"}
          </a>
          <button
            type="button"
            onClick={onLogout}
            className={`mt-6 rounded-lg border border-zinc-200 bg-white py-2 text-sm font-semibold text-zinc-800 hover:bg-zinc-50 ${
              sidebarCollapsed ? "w-10 px-0" : "w-full px-3"
            }`}
            title="Выйти из текущего аккаунта"
          >
            {sidebarCollapsed ? "↩" : "Выйти"}
          </button>
        </aside>
        <main className="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-sm shadow-zinc-200/60 md:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import type { MeResponse } from "@/components/admin/types";

export function useAdminSession() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "unauth">("loading");
  const [switchBusy, setSwitchBusy] = useState(false);

  const loadMe = useCallback(async () => {
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    const data = (await res.json().catch(() => null)) as MeResponse | null;
    if (!res.ok || !data?.ok) {
      setPhase("unauth");
      return;
    }
    setMe(data);
    setPhase("ready");
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await loadMe();
      } catch {
        if (!cancelled) setPhase("unauth");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadMe]);

  useEffect(() => {
    if (phase === "unauth") {
      router.replace("/admin/login");
    }
  }, [phase, router]);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/admin/login");
  }, [router]);

  const switchOrg = useCallback(
    async (orgId: string) => {
      if (!me?.org_id || orgId === me.org_id || switchBusy) return false;
      setSwitchBusy(true);
      try {
        const res = await fetch("/api/auth/switch-org", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ org_id: orgId }),
        });
        if (!res.ok) return false;
        await loadMe();
        return true;
      } finally {
        setSwitchBusy(false);
      }
    },
    [loadMe, me?.org_id, switchBusy],
  );

  return {
    me,
    phase,
    switchBusy,
    loadMe,
    logout,
    switchOrg,
  };
}

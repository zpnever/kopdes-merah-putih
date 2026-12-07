"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "../lib/auth-context.tsx";
import { getHomePathForRole } from "../lib/types.ts";

export default function AdminRootRedirect() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
    } else {
      router.replace(getHomePathForRole(user.peran));
    }
  }, [loading, user, router]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted">
      Mengarahkan ke portal…
    </div>
  );
}

"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiRequest } from "./api.ts";
import type { UserDto } from "./types.ts";

interface AuthContextValue {
  user: UserDto | null;
  loading: boolean;
  refreshUser: () => Promise<UserDto | null>;
  setUser: (user: UserDto | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname();
  const router = useRouter();

  const refreshUser = useCallback(async (): Promise<UserDto | null> => {
    try {
      const res = await apiRequest<UserDto>("/auth/me");
      setUser(res.data);
      return res.data;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (pathname === "/login") {
      setLoading(false);
      return;
    }
    void refreshUser();
  }, [pathname, refreshUser]);

  // Paksa ganti kata sandi bila wajib_ganti_sandi = true (FR-AUT-08 / reset atasan)
  useEffect(() => {
    if (
      !loading &&
      user?.wajib_ganti_sandi &&
      pathname !== "/akun/sandi" &&
      pathname !== "/login"
    ) {
      router.replace("/akun/sandi?required=1");
    }
  }, [loading, user, pathname, router]);

  // Jika bukan halaman login dan sesi ternyata habis/dicabut -> kembali ke /login
  useEffect(() => {
    if (!loading && !user && pathname !== "/login" && pathname !== "/") {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [loading, user, pathname, router]);

  const logout = useCallback(async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST", body: {}, skipAuthRefresh: true });
    } catch {
      // Tetap lanjut bersihkan state lokal
    } finally {
      setUser(null);
      router.replace("/login");
    }
  }, [router]);

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth harus dipanggil di dalam AuthProvider");
  }
  return ctx;
}

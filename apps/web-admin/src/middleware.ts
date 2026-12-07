import type { UserRole } from "@kopdes/shared/enums";
import { type NextRequest, NextResponse } from "next/server";

const PROTECTED_PREFIXES = ["/admin", "/pengurus", "/pemerintah", "/akun", "/notifikasi"];

function decodeJwtRoleUnsafe(token: string): UserRole | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { role?: string; exp?: number };
    if (
      json.role === "KASIR" ||
      json.role === "PENGURUS" ||
      json.role === "PEMERINTAH" ||
      json.role === "ADMINISTRATOR"
    ) {
      return json.role;
    }
    return null;
  } catch {
    return null;
  }
}

function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case "ADMINISTRATOR":
      return "/admin/kopdes";
    case "PENGURUS":
      return "/pengurus/pengguna";
    case "PEMERINTAH":
      return "/pemerintah";
    case "KASIR":
      return "/login?error=kasir_pos_only";
  }
}

/**
 * UX routing guard di edge. Verifikasi kriptografis JWT, RBAC & wilayah
 * SELALU ditegakkan di backend ElysiaJS pada setiap request API (FR-AUT-04).
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const accessCookie = request.cookies.get("kopdes_access")?.value;
  const refreshCookie = request.cookies.get("kopdes_refresh")?.value;
  const hasAnySession = Boolean(accessCookie || refreshCookie);
  const role = accessCookie ? decodeJwtRoleUnsafe(accessCookie) : null;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (isProtected && !hasAnySession) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (role) {
    if (pathname === "/" || pathname === "/login") {
      return NextResponse.redirect(new URL(getHomePathForRole(role), request.url));
    }
    if (pathname.startsWith("/admin") && role !== "ADMINISTRATOR") {
      return NextResponse.redirect(new URL(getHomePathForRole(role), request.url));
    }
    if (pathname.startsWith("/pengurus") && role !== "PENGURUS") {
      return NextResponse.redirect(new URL(getHomePathForRole(role), request.url));
    }
    if (pathname.startsWith("/pemerintah") && role !== "PEMERINTAH") {
      return NextResponse.redirect(new URL(getHomePathForRole(role), request.url));
    }
  } else if (pathname === "/" && !hasAnySession) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/admin/:path*",
    "/pengurus/:path*",
    "/pemerintah/:path*",
    "/akun/:path*",
    "/notifikasi",
  ],
};

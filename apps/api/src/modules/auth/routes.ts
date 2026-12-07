import { Elysia } from "elysia";
import { z } from "zod";
import { COOKIE_NAMES } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { extractRequestMeta, ok, parseCookies, parseZod } from "../../lib/http.ts";
import { assertCsrfOriginIfCookie, requireAuth } from "../../middleware/auth.ts";
import {
  changeOwnPassword,
  getCurrentUserProfile,
  loginUser,
  logoutUser,
  rotateRefreshToken,
  updateOwnProfile,
} from "./service.ts";
import { buildAuthCookies, buildClearAuthCookies } from "./tokens.ts";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Username wajib diisi").max(64),
  password: z.string().min(1, "Kata sandi wajib diisi").max(128),
  client_type: z.enum(["WEB", "POS_MOBILE"]).default("WEB"),
  kode_perangkat: z.string().trim().min(2).max(12).optional(),
});

const refreshSchema = z
  .object({
    refresh_token: z.string().min(16).optional(),
  })
  .optional();

const logoutSchema = z
  .object({
    refresh_token: z.string().min(16).optional(),
  })
  .optional();

export const strongPasswordSchema = z
  .string()
  .min(8, "Kata sandi minimal 8 karakter")
  .max(128, "Kata sandi maksimal 128 karakter")
  .regex(/[A-Za-z]/, "Kata sandi wajib mengandung minimal 1 huruf")
  .regex(/[0-9]/, "Kata sandi wajib mengandung minimal 1 angka");

const changePasswordSchema = z.object({
  password_lama: z.string().min(1, "Kata sandi lama wajib diisi").max(128),
  password_baru: strongPasswordSchema,
  current_refresh_token: z.string().min(16).optional(),
});

const updateOwnProfileSchema = z
  .object({
    nama: z
      .string()
      .trim()
      .min(2, "Nama minimal 2 karakter")
      .max(120, "Nama maksimal 120 karakter")
      .optional(),
    no_hp: z
      .string()
      .trim()
      .max(32, "Nomor HP maksimal 32 karakter")
      .regex(/^[0-9+\-\s()]*$/, "Nomor HP hanya boleh berisi angka, spasi, +, -, atau tanda kurung")
      .nullable()
      .optional(),
  })
  .refine((data) => data.nama !== undefined || data.no_hp !== undefined, {
    message: "Minimal satu kolom profil (nama atau no_hp) harus dikirim.",
  });

function appendSetCookies(headers: Headers, cookies: string[]): void {
  for (const c of cookies) {
    headers.append("Set-Cookie", c);
  }
}

export const authRoutes = new Elysia({ prefix: "/auth", detail: { tags: ["Auth"] } })
  .post("/login", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const input = parseZod(loginSchema, body);

    const res = await loginUser(input, meta);

    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-Id": requestId,
    });

    if (res.clientType === "WEB") {
      appendSetCookies(headers, buildAuthCookies(res.accessToken, res.refreshToken));
    }

    const payload = ok(
      {
        access_token: res.accessToken,
        ...(res.clientType === "POS_MOBILE" ? { refresh_token: res.refreshToken } : {}),
        expires_in: res.expiresIn,
        user: res.user,
        ...(res.perangkat ? { perangkat: res.perangkat } : {}),
      },
      requestId,
    );

    return new Response(JSON.stringify(payload), { status: 200, headers });
  })
  .post("/refresh", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const parsed = parseZod(refreshSchema, body ?? {});
    const cookies = parseCookies(request.headers.get("cookie"));
    const cookieToken = cookies[COOKIE_NAMES.refresh];

    const isCookieSource = !parsed?.refresh_token && Boolean(cookieToken);
    assertCsrfOriginIfCookie(request, isCookieSource);

    const rawToken = parsed?.refresh_token ?? cookieToken;
    if (!rawToken) {
      throw new AppError(
        401,
        "UNAUTHORIZED",
        "Refresh token tidak ditemukan. Silakan login ulang.",
      );
    }

    try {
      const res = await rotateRefreshToken(rawToken, meta);
      const headers = new Headers({
        "Content-Type": "application/json; charset=utf-8",
        "X-Request-Id": requestId,
      });

      if (res.clientType === "WEB") {
        appendSetCookies(headers, buildAuthCookies(res.accessToken, res.refreshToken));
      }

      const payload = ok(
        {
          access_token: res.accessToken,
          ...(res.clientType === "POS_MOBILE" ? { refresh_token: res.refreshToken } : {}),
          expires_in: res.expiresIn,
        },
        requestId,
      );
      return new Response(JSON.stringify(payload), { status: 200, headers });
    } catch (err) {
      if (isCookieSource && err instanceof AppError && err.status === 401) {
        const headers = new Headers({
          "Content-Type": "application/json; charset=utf-8",
          "X-Request-Id": requestId,
        });
        appendSetCookies(headers, buildClearAuthCookies());
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: err.code, message: err.message },
            meta: { request_id: requestId, timestamp: new Date().toISOString() },
          }),
          { status: 401, headers },
        );
      }
      throw err;
    }
  })
  .post("/logout", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    const parsed = parseZod(logoutSchema, body ?? {});
    const cookies = parseCookies(request.headers.get("cookie"));
    const rawRefresh = parsed?.refresh_token ?? cookies[COOKIE_NAMES.refresh] ?? null;

    await logoutUser(user, rawRefresh, meta);

    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-Id": requestId,
    });
    appendSetCookies(headers, buildClearAuthCookies());
    return new Response(JSON.stringify(ok({ ok: true }, requestId)), { status: 200, headers });
  })
  .get("/me", async ({ request }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const user = await requireAuth(request);
    const profile = await getCurrentUserProfile(user.id);
    return ok(profile, requestId);
  })
  .patch("/me", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    const input = parseZod(updateOwnProfileSchema, body);
    const profile = await updateOwnProfile(user.id, input, meta);
    return ok(profile, requestId);
  })
  .patch("/password", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    const input = parseZod(changePasswordSchema, body);
    const cookies = parseCookies(request.headers.get("cookie"));
    const currentRefresh = input.current_refresh_token ?? cookies[COOKIE_NAMES.refresh] ?? null;

    const result = await changeOwnPassword(
      user.id,
      { password_lama: input.password_lama, password_baru: input.password_baru },
      currentRefresh,
      meta,
    );

    return ok({ ok: true, revoked_other_sessions: result.revokedOtherSessions }, requestId);
  });

import type { ZonaWaktu } from "@kopdes/shared/enums";
import type { ApiEnvelope } from "@kopdes/shared/schemas";
import { POS_CONFIG } from "../config";
import type { PosUserSession } from "../types";
import type { PosAuthStorage } from "./offlineAuth";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

interface LoginResponseData {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  user: {
    id: string;
    nama: string;
    username: string;
    no_hp?: string | null;
    peran: string;
    kopdes_id: string | null;
    kopdes?: {
      id: string;
      kode: string;
      slug: string;
      nama: string;
      zona_waktu: ZonaWaktu;
    } | null;
    wajib_ganti_sandi: boolean;
  };
  perangkat?: {
    id: string;
    kode_perangkat: string;
    nama: string;
    last_sync_at: string | null;
  };
}

export class PosApiAuthError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    opts: { status: number; code: string; retryAfterSeconds?: number; isNetworkError?: boolean },
  ) {
    super(message);
    this.name = "PosApiAuthError";
    this.status = opts.status;
    this.code = opts.code;
    this.retryAfterSeconds = opts.retryAfterSeconds;
    this.isNetworkError = Boolean(opts.isNetworkError);
  }
}

export async function loginOnline(params: {
  baseUrl: string;
  username: string;
  password: string;
  kodePerangkat: string;
  storage: PosAuthStorage;
  fetchImpl?: FetchLike;
}): Promise<{ session: PosUserSession; accessToken: string; refreshToken: string | null }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const base = params.baseUrl.replace(/\/+$/, "");
  const kode = params.kodePerangkat.trim().toUpperCase();

  let resp: Response;
  try {
    resp = await fetchFn(`${base}/api/v1/internal/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        username: params.username.trim(),
        password: params.password,
        client_type: "POS_MOBILE",
        kode_perangkat: kode,
      }),
    });
  } catch {
    throw new PosApiAuthError("Tidak dapat terhubung ke server Kopdes.", {
      status: 0,
      code: "NETWORK_ERROR",
      isNetworkError: true,
    });
  }

  let body: ApiEnvelope<LoginResponseData> | null = null;
  try {
    body = (await resp.json()) as ApiEnvelope<LoginResponseData>;
  } catch {
    body = null;
  }

  if (!resp.ok || !body || !body.success) {
    const errObj = body && !body.success ? body.error : null;
    const retryHeader = resp.headers.get("retry-after");
    const retryDetails =
      errObj?.details && typeof errObj.details === "object"
        ? (errObj.details as { retry_after_seconds?: number }).retry_after_seconds
        : undefined;
    throw new PosApiAuthError(errObj?.message ?? `Gagal login (HTTP ${resp.status}).`, {
      status: resp.status,
      code: errObj?.code ?? "UNAUTHORIZED",
      retryAfterSeconds: retryDetails ?? (retryHeader ? Number(retryHeader) : undefined),
    });
  }

  const data = body.data;
  if (data.user.peran !== "KASIR") {
    throw new PosApiAuthError(
      "Aplikasi POS Tablet hanya diperuntukkan bagi akun Kasir. Gunakan Portal Web Admin untuk peran lainnya.",
      { status: 403, code: "FORBIDDEN_ROLE" },
    );
  }

  if (!data.user.kopdes_id || !data.user.kopdes) {
    throw new PosApiAuthError("Akun kasir belum terikat ke entitas Kopdes aktif.", {
      status: 403,
      code: "FORBIDDEN_SCOPE",
    });
  }

  if (!data.perangkat) {
    throw new PosApiAuthError(
      `Perangkat POS '${kode}' tidak ditemukan. Minta Pengurus mendaftarkannya terlebih dahulu.`,
      { status: 422, code: "VALIDATION_ERROR" },
    );
  }

  const nowMs = Date.now();
  const session: PosUserSession = {
    userId: data.user.id,
    nama: data.user.nama,
    username: data.user.username,
    noHp: data.user.no_hp ?? null,
    peran: "KASIR",
    kopdesId: data.user.kopdes_id,
    kopdesKode: data.user.kopdes.kode,
    kopdesSlug: data.user.kopdes.slug,
    kopdesNama: data.user.kopdes.nama,
    zonaWaktu: data.user.kopdes.zona_waktu,
    perangkatId: data.perangkat.id,
    kodePerangkat: data.perangkat.kode_perangkat,
    perangkatNama: data.perangkat.nama,
    wajibGantiSandi: data.user.wajib_ganti_sandi,
    offlineGraceUntil: nowMs + POS_CONFIG.offlineGraceMs,
    lastAuthenticatedAt: nowMs,
    isOfflineLogin: false,
  };

  await params.storage.saveTokens(data.access_token, data.refresh_token ?? null);
  await params.storage.saveActiveSession(session);
  await params.storage.saveOfflineVerifier(params.username, params.password, session, nowMs);

  return {
    session,
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
  };
}

export async function refreshPosTokens(params: {
  baseUrl: string;
  storage: PosAuthStorage;
  fetchImpl?: FetchLike;
}): Promise<{ accessToken: string; refreshToken: string | null } | null> {
  const fetchFn = params.fetchImpl ?? fetch;
  const refreshToken = await params.storage.getRefreshToken();
  if (!refreshToken) return null;

  const base = params.baseUrl.replace(/\/+$/, "");
  const resp = await fetchFn(`${base}/api/v1/internal/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });

  if (!resp.ok) {
    return null;
  }

  const body = (await resp.json()) as ApiEnvelope<{
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  }>;

  if (!body.success) return null;

  await params.storage.saveTokens(body.data.access_token, body.data.refresh_token ?? null);
  await params.storage.extendOfflineGrace();
  return {
    accessToken: body.data.access_token,
    refreshToken: body.data.refresh_token ?? null,
  };
}

export async function logoutPos(params: {
  baseUrl: string;
  storage: PosAuthStorage;
  fetchImpl?: FetchLike;
}): Promise<void> {
  const fetchFn = params.fetchImpl ?? fetch;
  const accessToken = await params.storage.getAccessToken();
  const refreshToken = await params.storage.getRefreshToken();
  const base = params.baseUrl.replace(/\/+$/, "");

  if (accessToken) {
    try {
      await fetchFn(`${base}/api/v1/internal/auth/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(refreshToken ? { refresh_token: refreshToken } : {}),
      });
    } catch {
      // Logout offline tetap diizinkan — data transaksi/outbox tetap dipertahankan!
    }
  }
  await params.storage.clearActiveSessionOnly();
}

async function authorizedFetch(params: {
  baseUrl: string;
  path: string;
  method: "GET" | "PATCH";
  body?: unknown;
  storage: PosAuthStorage;
  fetchImpl?: FetchLike;
}): Promise<Response> {
  const fetchFn = params.fetchImpl ?? fetch;
  const base = params.baseUrl.replace(/\/+$/, "");
  let accessToken = await params.storage.getAccessToken();
  if (!accessToken) {
    throw new PosApiAuthError("Sesi token tidak tersedia. Login online terlebih dahulu.", {
      status: 401,
      code: "UNAUTHORIZED",
    });
  }

  const doCall = async (token: string) => {
    try {
      return await fetchFn(`${base}${params.path}`, {
        method: params.method,
        headers: {
          Accept: "application/json",
          ...(params.body !== undefined ? { "Content-Type": "application/json" } : {}),
          Authorization: `Bearer ${token}`,
        },
        ...(params.body !== undefined ? { body: JSON.stringify(params.body) } : {}),
      });
    } catch {
      throw new PosApiAuthError(
        "Tidak dapat terhubung ke server. Pastikan perangkat sedang online.",
        {
          status: 0,
          code: "NETWORK_ERROR",
          isNetworkError: true,
        },
      );
    }
  };

  let resp = await doCall(accessToken);
  if (resp.status === 401) {
    const refreshed = await refreshPosTokens({
      baseUrl: base,
      storage: params.storage,
      fetchImpl: fetchFn,
    });
    if (refreshed) {
      accessToken = refreshed.accessToken;
      resp = await doCall(accessToken);
    }
  }
  return resp;
}

export async function fetchPosProfile(params: {
  baseUrl: string;
  session: PosUserSession;
  storage: PosAuthStorage;
  fetchImpl?: FetchLike;
}): Promise<PosUserSession> {
  const resp = await authorizedFetch({
    baseUrl: params.baseUrl,
    path: "/api/v1/internal/auth/me",
    method: "GET",
    storage: params.storage,
    fetchImpl: params.fetchImpl,
  });

  const body = (await resp.json().catch(() => null)) as ApiEnvelope<{
    nama: string;
    no_hp: string | null;
    wajib_ganti_sandi: boolean;
  }> | null;

  if (!resp.ok || !body || !body.success) {
    const err = body && !body.success ? body.error : null;
    throw new PosApiAuthError(err?.message ?? "Gagal memuat profil akun.", {
      status: resp.status,
      code: err?.code ?? "UNAUTHORIZED",
    });
  }

  const updated = await params.storage.updateProfileSnapshot({
    nama: body.data.nama,
    noHp: body.data.no_hp ?? null,
    wajibGantiSandi: body.data.wajib_ganti_sandi,
  });

  return (
    updated ?? {
      ...params.session,
      nama: body.data.nama,
      noHp: body.data.no_hp ?? null,
      wajibGantiSandi: body.data.wajib_ganti_sandi,
    }
  );
}

export async function updatePosProfile(params: {
  baseUrl: string;
  nama: string;
  noHp: string | null;
  session: PosUserSession;
  storage: PosAuthStorage;
  fetchImpl?: FetchLike;
}): Promise<PosUserSession> {
  const cleanNoHp = params.noHp && params.noHp.trim().length > 0 ? params.noHp.trim() : null;
  const resp = await authorizedFetch({
    baseUrl: params.baseUrl,
    path: "/api/v1/internal/auth/me",
    method: "PATCH",
    body: {
      nama: params.nama.trim(),
      no_hp: cleanNoHp,
    },
    storage: params.storage,
    fetchImpl: params.fetchImpl,
  });

  const body = (await resp.json().catch(() => null)) as ApiEnvelope<{
    nama: string;
    no_hp: string | null;
    wajib_ganti_sandi: boolean;
  }> | null;

  if (!resp.ok || !body || !body.success) {
    const err = body && !body.success ? body.error : null;
    throw new PosApiAuthError(err?.message ?? "Gagal memperbarui profil.", {
      status: resp.status,
      code: err?.code ?? "VALIDATION_ERROR",
    });
  }

  const updated = await params.storage.updateProfileSnapshot({
    nama: body.data.nama,
    noHp: body.data.no_hp ?? null,
    wajibGantiSandi: body.data.wajib_ganti_sandi,
  });

  return (
    updated ?? {
      ...params.session,
      nama: body.data.nama,
      noHp: body.data.no_hp ?? null,
      wajibGantiSandi: body.data.wajib_ganti_sandi,
    }
  );
}

export async function changePosPassword(params: {
  baseUrl: string;
  passwordLama: string;
  passwordBaru: string;
  username: string;
  session: PosUserSession;
  storage: PosAuthStorage;
  fetchImpl?: FetchLike;
}): Promise<void> {
  const refreshToken = await params.storage.getRefreshToken();
  const resp = await authorizedFetch({
    baseUrl: params.baseUrl,
    path: "/api/v1/internal/auth/password",
    method: "PATCH",
    body: {
      password_lama: params.passwordLama,
      password_baru: params.passwordBaru,
      ...(refreshToken ? { current_refresh_token: refreshToken } : {}),
    },
    storage: params.storage,
    fetchImpl: params.fetchImpl,
  });

  const body = (await resp.json().catch(() => null)) as ApiEnvelope<{ ok: boolean }> | null;
  if (!resp.ok || !body || !body.success) {
    const err = body && !body.success ? body.error : null;
    throw new PosApiAuthError(err?.message ?? "Gagal mengganti kata sandi.", {
      status: resp.status,
      code: err?.code ?? "VALIDATION_ERROR",
    });
  }

  const updatedSession: PosUserSession = { ...params.session, wajibGantiSandi: false };
  await params.storage.saveActiveSession(updatedSession);
  await params.storage.saveOfflineVerifier(params.username, params.passwordBaru, updatedSession);
}

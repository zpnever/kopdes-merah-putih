import { POS_CONFIG } from "../config";
import type { PosUserSession } from "../types";

export interface SecureKvStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

const KEYS = {
  accessToken: "kopdes_pos_access_token",
  refreshToken: "kopdes_pos_refresh_token",
  session: "kopdes_pos_session_v1",
  offlineVerifier: "kopdes_pos_offline_verifier_v1",
  apiBaseUrl: "kopdes_pos_api_base_url",
  kodePerangkat: "kopdes_pos_kode_perangkat",
  printerId: "kopdes_pos_printer_device_v1",
} as const;

interface StoredOfflineVerifier {
  username: string;
  saltHex: string;
  iterations: number;
  digestHex: string;
  graceUntil: number;
  sessionSnapshot: PosUserSession;
}

const HASH_ITERATIONS = 12_000;

async function sha256Hex(input: string): Promise<string> {
  // Gunakan expo-crypto pada runtime native Android/iOS, fallback ke Web Crypto API pada Bun/Web
  try {
    const expoCrypto = await import("expo-crypto");
    if (typeof expoCrypto.digestStringAsync === "function") {
      return await expoCrypto.digestStringAsync(expoCrypto.CryptoDigestAlgorithm.SHA256, input);
    }
  } catch {
    // Fallback ke Web Crypto
  }
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomSaltHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Key stretching PBKDF2-like berbasis Web Crypto (`PBKDF2-SHA256`) jika tersedia,
 * atau iterated SHA-256 fallback agar aman menyimpan verifier sandi lokal di SecureStore.
 */
async function derivePasswordDigestHex(
  username: string,
  password: string,
  saltHex: string,
  iterations: number,
): Promise<string> {
  const normalizedUser = username.trim().toLowerCase();
  const secretInput = `${normalizedUser}:${password}`;

  if (
    typeof crypto !== "undefined" &&
    crypto.subtle &&
    typeof crypto.subtle.importKey === "function"
  ) {
    try {
      const keyMat = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secretInput),
        "PBKDF2",
        false,
        ["deriveBits"],
      );
      const saltBytes = new TextEncoder().encode(saltHex);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations },
        keyMat,
        256,
      );
      return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
    } catch {
      // Fallback ke iterated SHA-256
    }
  }

  let acc = `${saltHex}:${secretInput}`;
  const rounds = Math.min(iterations, 250);
  for (let i = 0; i < rounds; i++) {
    acc = await sha256Hex(`${acc}:${saltHex}:${i}`);
  }
  return acc;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Membuat adapter `SecureKvStore` berbasis `expo-secure-store` pada Android/iOS,
 * dan fallback aman untuk web preview / unit test.
 */
export function createExpoSecureStoreAdapter(): SecureKvStore {
  const memoryFallback = new Map<string, string>();
  let modPromise: Promise<typeof import("expo-secure-store") | null> | null = null;

  async function loadMod() {
    if (!modPromise) {
      modPromise = import("expo-secure-store")
        .then(async (m) => {
          if (typeof m.isAvailableAsync === "function") {
            const avail = await m.isAvailableAsync();
            return avail ? m : null;
          }
          return m;
        })
        .catch(() => null);
    }
    return modPromise;
  }

  return {
    async getItem(key) {
      const m = await loadMod();
      if (m) return m.getItemAsync(key);
      if (typeof globalThis.localStorage !== "undefined") {
        return globalThis.localStorage.getItem(key);
      }
      return memoryFallback.get(key) ?? null;
    },
    async setItem(key, value) {
      const m = await loadMod();
      if (m) {
        await m.setItemAsync(key, value);
        return;
      }
      if (typeof globalThis.localStorage !== "undefined") {
        globalThis.localStorage.setItem(key, value);
        return;
      }
      memoryFallback.set(key, value);
    },
    async deleteItem(key) {
      const m = await loadMod();
      if (m) {
        await m.deleteItemAsync(key);
        return;
      }
      if (typeof globalThis.localStorage !== "undefined") {
        globalThis.localStorage.removeItem(key);
        return;
      }
      memoryFallback.delete(key);
    },
  };
}

export function createMemorySecureStore(): SecureKvStore {
  const map = new Map<string, string>();
  return {
    async getItem(key) {
      return map.get(key) ?? null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
    async deleteItem(key) {
      map.delete(key);
    },
  };
}

export class PosAuthStorage {
  constructor(private readonly kv: SecureKvStore) {}

  async getAccessToken(): Promise<string | null> {
    return this.kv.getItem(KEYS.accessToken);
  }

  async getRefreshToken(): Promise<string | null> {
    return this.kv.getItem(KEYS.refreshToken);
  }

  async saveTokens(accessToken: string, refreshToken?: string | null): Promise<void> {
    await this.kv.setItem(KEYS.accessToken, accessToken);
    if (refreshToken) {
      await this.kv.setItem(KEYS.refreshToken, refreshToken);
    }
  }

  async clearActiveSessionOnly(): Promise<void> {
    // PENTING: Jangan hapus offlineVerifier ataupun data SQLite/outbox saat logout/401!
    await this.kv.deleteItem(KEYS.accessToken);
    await this.kv.deleteItem(KEYS.refreshToken);
    await this.kv.deleteItem(KEYS.session);
  }

  async saveActiveSession(session: PosUserSession): Promise<void> {
    await this.kv.setItem(KEYS.session, JSON.stringify(session));
    await this.kv.setItem(KEYS.kodePerangkat, session.kodePerangkat);
  }

  /**
   * Memperbarui snapshot profil (`nama`, `noHp`, `wajibGantiSandi`) pada sesi aktif
   * maupun `offlineVerifier` tanpa mengubah hash kata sandi offline.
   */
  async updateProfileSnapshot(patch: {
    nama?: string;
    noHp?: string | null;
    wajibGantiSandi?: boolean;
  }): Promise<PosUserSession | null> {
    const session = await this.getActiveSession();
    let updated: PosUserSession | null = null;
    if (session) {
      updated = {
        ...session,
        ...(patch.nama !== undefined ? { nama: patch.nama } : {}),
        ...(patch.noHp !== undefined ? { noHp: patch.noHp } : {}),
        ...(patch.wajibGantiSandi !== undefined ? { wajibGantiSandi: patch.wajibGantiSandi } : {}),
      };
      await this.saveActiveSession(updated);
    }
    const rawVer = await this.kv.getItem(KEYS.offlineVerifier);
    if (rawVer) {
      try {
        const parsed = JSON.parse(rawVer) as StoredOfflineVerifier;
        parsed.sessionSnapshot = {
          ...parsed.sessionSnapshot,
          ...(patch.nama !== undefined ? { nama: patch.nama } : {}),
          ...(patch.noHp !== undefined ? { noHp: patch.noHp } : {}),
          ...(patch.wajibGantiSandi !== undefined
            ? { wajibGantiSandi: patch.wajibGantiSandi }
            : {}),
        };
        await this.kv.setItem(KEYS.offlineVerifier, JSON.stringify(parsed));
      } catch {
        // abaikan jika format rusak
      }
    }
    return updated;
  }

  async getActiveSession(): Promise<PosUserSession | null> {
    const raw = await this.kv.getItem(KEYS.session);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PosUserSession;
    } catch {
      return null;
    }
  }

  /**
   * Menyimpan hash verifikasi sandi lokal untuk mode *offline grace period* 72 jam (`ARCHITECTURE.md` §5).
   */
  async saveOfflineVerifier(
    username: string,
    password: string,
    sessionSnapshot: PosUserSession,
    nowMs: number = Date.now(),
  ): Promise<void> {
    const saltHex = randomSaltHex(16);
    const digestHex = await derivePasswordDigestHex(username, password, saltHex, HASH_ITERATIONS);
    const graceUntil = nowMs + POS_CONFIG.offlineGraceMs;
    const record: StoredOfflineVerifier = {
      username: username.trim().toLowerCase(),
      saltHex,
      iterations: HASH_ITERATIONS,
      digestHex,
      graceUntil,
      sessionSnapshot: { ...sessionSnapshot, offlineGraceUntil: graceUntil },
    };
    await this.kv.setItem(KEYS.offlineVerifier, JSON.stringify(record));
  }

  /**
   * Memperpanjang masa tenggang offline 72 jam setiap kali refresh token / sync berhasil.
   */
  async extendOfflineGrace(nowMs: number = Date.now()): Promise<number> {
    const graceUntil = nowMs + POS_CONFIG.offlineGraceMs;
    const session = await this.getActiveSession();
    if (session) {
      await this.saveActiveSession({
        ...session,
        offlineGraceUntil: graceUntil,
        isOfflineLogin: false,
      });
    }
    const rawVer = await this.kv.getItem(KEYS.offlineVerifier);
    if (rawVer) {
      try {
        const parsed = JSON.parse(rawVer) as StoredOfflineVerifier;
        parsed.graceUntil = graceUntil;
        parsed.sessionSnapshot.offlineGraceUntil = graceUntil;
        await this.kv.setItem(KEYS.offlineVerifier, JSON.stringify(parsed));
      } catch {
        // abaikan jika format rusak
      }
    }
    return graceUntil;
  }

  /**
   * Verifikasi login offline selama dalam *grace period* 72 jam (`FR-POS-10`).
   */
  async verifyOfflineLogin(
    username: string,
    password: string,
    nowMs: number = Date.now(),
  ): Promise<
    | { ok: true; session: PosUserSession; remainingHours: number }
    | {
        ok: false;
        reason: "NO_CACHED_USER" | "GRACE_EXPIRED" | "INVALID_CREDENTIALS";
        message: string;
      }
  > {
    const raw = await this.kv.getItem(KEYS.offlineVerifier);
    if (!raw) {
      return {
        ok: false,
        reason: "NO_CACHED_USER",
        message:
          "Belum ada sesi tersimpan di tablet ini. Hubungkan ke internet untuk login pertama kali.",
      };
    }

    let parsed: StoredOfflineVerifier;
    try {
      parsed = JSON.parse(raw) as StoredOfflineVerifier;
    } catch {
      return {
        ok: false,
        reason: "NO_CACHED_USER",
        message: "Data sesi offline tidak valid. Hubungkan ke internet untuk login ulang.",
      };
    }

    if (nowMs > parsed.graceUntil) {
      return {
        ok: false,
        reason: "GRACE_EXPIRED",
        message:
          "Masa tenggang offline (72 jam) telah berakhir. Hubungkan ke internet untuk verifikasi sesi. Data transaksi lokal tetap aman.",
      };
    }

    const normUser = username.trim().toLowerCase();
    const candidate = await derivePasswordDigestHex(
      normUser,
      password,
      parsed.saltHex,
      parsed.iterations,
    );

    if (normUser !== parsed.username || !constantTimeEqual(candidate, parsed.digestHex)) {
      return {
        ok: false,
        reason: "INVALID_CREDENTIALS",
        message: "Username atau kata sandi salah.",
      };
    }

    const session: PosUserSession = {
      ...parsed.sessionSnapshot,
      offlineGraceUntil: parsed.graceUntil,
      lastAuthenticatedAt: nowMs,
      isOfflineLogin: true,
    };
    await this.saveActiveSession(session);
    const remainingHours = Math.max(
      0,
      Math.round(((parsed.graceUntil - nowMs) / 3_600_000) * 10) / 10,
    );
    return { ok: true, session, remainingHours };
  }

  async getCachedOfflineInfo(nowMs: number = Date.now()): Promise<{
    username: string;
    nama: string;
    kopdesNama: string;
    kodePerangkat: string;
    graceUntil: number;
    isValid: boolean;
    remainingHours: number;
  } | null> {
    const raw = await this.kv.getItem(KEYS.offlineVerifier);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StoredOfflineVerifier;
      const remainingHours = Math.max(
        0,
        Math.round(((parsed.graceUntil - nowMs) / 3_600_000) * 10) / 10,
      );
      return {
        username: parsed.username,
        nama: parsed.sessionSnapshot.nama,
        kopdesNama: parsed.sessionSnapshot.kopdesNama,
        kodePerangkat: parsed.sessionSnapshot.kodePerangkat,
        graceUntil: parsed.graceUntil,
        isValid: nowMs <= parsed.graceUntil,
        remainingHours,
      };
    } catch {
      return null;
    }
  }

  async getApiBaseUrl(): Promise<string> {
    const saved = await this.kv.getItem(KEYS.apiBaseUrl);
    return saved?.trim() || POS_CONFIG.defaultApiBaseUrl;
  }

  async setApiBaseUrl(url: string): Promise<void> {
    await this.kv.setItem(KEYS.apiBaseUrl, url.trim().replace(/\/+$/, ""));
  }

  async getSavedKodePerangkat(): Promise<string> {
    return (await this.kv.getItem(KEYS.kodePerangkat)) ?? "TAB01";
  }

  async setSavedKodePerangkat(kode: string): Promise<void> {
    await this.kv.setItem(KEYS.kodePerangkat, kode.trim().toUpperCase());
  }

  async getSavedPrinterJson(): Promise<string | null> {
    return this.kv.getItem(KEYS.printerId);
  }

  async setSavedPrinterJson(value: string | null): Promise<void> {
    if (!value) {
      await this.kv.deleteItem(KEYS.printerId);
    } else {
      await this.kv.setItem(KEYS.printerId, value);
    }
  }
}

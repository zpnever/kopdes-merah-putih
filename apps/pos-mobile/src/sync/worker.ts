import type { StatusBukti, StatusVerifikasi } from "@kopdes/shared/enums";
import type { ApiEnvelope } from "@kopdes/shared/schemas";
import { type FetchLike, refreshPosTokens } from "../auth/apiAuth";
import type { PosAuthStorage } from "../auth/offlineAuth";
import { POS_CONFIG } from "../config";
import type { PosDrizzleDb } from "../db/adapter";
import {
  applySyncItemResult,
  getKopdesProfile,
  getPendingOutboxBatch,
  getPendingPhotoBatch,
  getQueueCounts,
  markOutboxSending,
  markPhotoFailed,
  markPhotoSending,
  markPhotoUploaded,
  mergeMasterDelta,
  mergeRemotePembelianStatuses,
  resetStuckSendingItems,
  revertOutboxToPending,
} from "../db/repository";
import type { MasterDeltaResponseDto, PhotoUploadQueueRow, SyncStatusSnapshot } from "../types";
import { cacheQrisImageLocally } from "./storageGuard";

export type PhotoFileLoader = (
  row: PhotoUploadQueueRow,
) => Promise<{ blob: Blob; filename: string } | { uri: string; name: string; type: string }>;

export interface SyncBatchRunReport {
  skipped: boolean;
  reason?: string;
  outboxProcessed: number;
  outboxCreated: number;
  outboxDuplicates: number;
  outboxRejected: number;
  photosUploaded: number;
  photosFailed: number;
  masterPulled: boolean;
  requiresRelogin: boolean;
  warnings: string[];
}

interface BatchApiResponse {
  server_time: string;
  results: Array<{
    idempotency_key: string;
    entity_id: string;
    status: "TERSINKRON" | "GAGAL_SINKRON";
    outcome: "CREATED" | "DUPLICATE_OK" | "REJECTED";
    warnings: string[];
    error: { code: string; message: string } | null;
  }>;
}

interface UploadBuktiApiResponse {
  id: string;
  status_bukti: "LENGKAP";
  preview_url: string;
  duplicate: boolean;
}

export interface SyncWorkerOptions {
  db: PosDrizzleDb;
  storage: PosAuthStorage;
  getBaseUrl?: () => Promise<string>;
  fetchImpl?: FetchLike;
  photoLoader?: PhotoFileLoader;
  qrisCacher?: typeof cacheQrisImageLocally;
  maxBatchSize?: number;
  intervalMs?: number;
  onStatusChange?: (snapshot: SyncStatusSnapshot) => void;
  onReloginRequired?: () => void;
  onDataUpdated?: () => void;
}

function defaultReactNativePhotoLoader(
  row: PhotoUploadQueueRow,
): Promise<{ uri: string; name: string; type: string }> {
  return Promise.resolve({
    uri: row.localFileUri,
    name: row.originalFilename,
    type: row.mimeType,
  });
}

/**
 * Worker sinkronisasi *offline-first* POS Tablet (`ARCHITECTURE.md` §6, `FR-POS-11`):
 * 1. Push `sync_outbox` FIFO (maks 25 item per batch)
 * 2. Upload `photo_upload_queue` terpisah (dengan retry backoff)
 * 3. Pull `GET /pos/master-delta?since=` + cache gambar QRIS statis lokal
 * 4. Refresh status verifikasi bukti pembelian (`POS-07`)
 * 5. Saat token `401`: coba rotasi `refresh_token`; jika tetap `401`, picu modal Login Ulang
 *    **TANPA** menghapus `expo-sqlite` / `sync_outbox`!
 */
export class SyncWorker {
  private isOnline = true;
  private isSyncing = false;
  private progressCurrent = 0;
  private progressTotal = 0;
  private lastError: string | null = null;
  private requiresRelogin = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private netInfoUnsub: (() => void) | null = null;
  private activePromise: Promise<SyncBatchRunReport> | null = null;

  constructor(private readonly opts: SyncWorkerOptions) {
    resetStuckSendingItems(this.opts.db);
  }

  private get fetchFn(): FetchLike {
    return this.opts.fetchImpl ?? fetch;
  }

  private get maxBatch(): number {
    return this.opts.maxBatchSize ?? POS_CONFIG.maxBatchSize;
  }

  setOnline(online: boolean): void {
    const becameOnline = !this.isOnline && online;
    this.isOnline = online;
    this.emitStatus();
    if (becameOnline && !this.requiresRelogin) {
      void this.syncNow();
    }
  }

  clearReloginFlag(): void {
    this.requiresRelogin = false;
    this.lastError = null;
    this.emitStatus();
  }

  getSnapshot(): SyncStatusSnapshot {
    const counts = getQueueCounts(this.opts.db);
    const profile = getKopdesProfile(this.opts.db);
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      progressCurrent: this.progressCurrent,
      progressTotal: this.progressTotal,
      pendingOutboxCount: counts.pendingOutboxCount,
      failedOutboxCount: counts.failedOutboxCount,
      pendingPhotoCount: counts.pendingPhotoCount,
      failedPhotoCount: counts.failedPhotoCount,
      lastSyncAt: profile?.lastSyncAt ?? null,
      lastError: this.lastError,
      requiresRelogin: this.requiresRelogin,
    };
  }

  emitStatus(): void {
    this.opts.onStatusChange?.(this.getSnapshot());
  }

  /**
   * Memulai NetInfo listener + interval periodik 30 detik (`P3-04`).
   */
  async start(): Promise<void> {
    this.stop();

    try {
      const NetInfo = (await import("@react-native-community/netinfo")).default;
      const initial = await NetInfo.fetch();
      this.isOnline = Boolean(initial.isConnected && initial.isInternetReachable !== false);
      this.emitStatus();

      this.netInfoUnsub = NetInfo.addEventListener((state) => {
        const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
        this.setOnline(connected);
      });
    } catch {
      // Fallback di lingkungan web/test
    }

    const intervalMs = this.opts.intervalMs ?? POS_CONFIG.syncIntervalMs;
    this.timer = setInterval(() => {
      if (this.isOnline && !this.isSyncing && !this.requiresRelogin) {
        void this.syncNow();
      }
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.netInfoUnsub) {
      this.netInfoUnsub();
      this.netInfoUnsub = null;
    }
  }

  private async resolveBaseUrl(): Promise<string> {
    if (this.opts.getBaseUrl) {
      return (await this.opts.getBaseUrl()).replace(/\/+$/, "");
    }
    return (await this.opts.storage.getApiBaseUrl()).replace(/\/+$/, "");
  }

  /**
   * Melakukan HTTP fetch terautentikasi dengan 1× auto-refresh pada HTTP 401.
   * Jika tetap 401 -> tandai `requiresRelogin = true` (TANPA menghapus data lokal!).
   */
  private async authedFetch(
    path: string,
    buildInit: (token: string) => RequestInit,
  ): Promise<{ response: Response; unauthorized: boolean }> {
    const baseUrl = await this.resolveBaseUrl();
    const url = `${baseUrl}/api/v1/internal${path}`;
    let token = await this.opts.storage.getAccessToken();

    if (!token) {
      const refreshed = await refreshPosTokens({
        baseUrl,
        storage: this.opts.storage,
        fetchImpl: this.fetchFn,
      });
      if (!refreshed) {
        this.handleUnauthorized();
        return { response: new Response(null, { status: 401 }), unauthorized: true };
      }
      token = refreshed.accessToken;
    }

    let response = await this.fetchFn(url, buildInit(token));
    if (response.status === 401) {
      const refreshed = await refreshPosTokens({
        baseUrl,
        storage: this.opts.storage,
        fetchImpl: this.fetchFn,
      });
      if (!refreshed) {
        this.handleUnauthorized();
        return { response, unauthorized: true };
      }
      response = await this.fetchFn(url, buildInit(refreshed.accessToken));
      if (response.status === 401) {
        this.handleUnauthorized();
        return { response, unauthorized: true };
      }
    }

    return { response, unauthorized: false };
  }

  private handleUnauthorized(): void {
    this.requiresRelogin = true;
    this.lastError = "Sesi kedaluwarsa (401). Silakan login ulang — data antrean lokal tetap aman.";
    this.emitStatus();
    this.opts.onReloginRequired?.();
  }

  async syncNow(options?: {
    forceFullMaster?: boolean;
    pullMasterOnly?: boolean;
  }): Promise<SyncBatchRunReport> {
    if (this.activePromise) {
      return this.activePromise;
    }
    this.activePromise = this.runSyncInternal(options).finally(() => {
      this.activePromise = null;
    });
    return this.activePromise;
  }

  private async runSyncInternal(options?: {
    forceFullMaster?: boolean;
    pullMasterOnly?: boolean;
  }): Promise<SyncBatchRunReport> {
    const report: SyncBatchRunReport = {
      skipped: false,
      outboxProcessed: 0,
      outboxCreated: 0,
      outboxDuplicates: 0,
      outboxRejected: 0,
      photosUploaded: 0,
      photosFailed: 0,
      masterPulled: false,
      requiresRelogin: false,
      warnings: [],
    };

    const session = await this.opts.storage.getActiveSession();
    if (!session) {
      return { ...report, skipped: true, reason: "NO_SESSION" };
    }

    if (!this.isOnline) {
      return { ...report, skipped: true, reason: "OFFLINE" };
    }

    this.isSyncing = true;
    this.lastError = null;
    const initialCounts = getQueueCounts(this.opts.db);
    this.progressCurrent = 0;
    this.progressTotal = initialCounts.pendingOutboxCount + initialCounts.pendingPhotoCount;
    this.emitStatus();

    try {
      // 1. Push FIFO sync_outbox (maks 25 item/batch, berulang hingga habis)
      if (!options?.pullMasterOnly) {
        for (let round = 0; round < 40; round++) {
          const batch = getPendingOutboxBatch(this.opts.db, this.maxBatch, Date.now());
          if (batch.length === 0) break;

          const seqs = batch.map((b) => b.seq);
          markOutboxSending(this.opts.db, seqs);

          const bodyPayload = {
            perangkat_id: session.perangkatId,
            kode_perangkat: session.kodePerangkat,
            items: batch.map((row) => ({
              idempotency_key: row.idempotencyKey,
              entity_type: row.entityType,
              entity_id: row.entityId,
              client_timestamp: new Date(row.createdAt).toISOString(),
              payload: JSON.parse(row.payloadJson) as Record<string, unknown>,
            })),
          };

          let resp: Response;
          let unauthorized = false;
          try {
            const res = await this.authedFetch("/pos/sync/batch", (token) => ({
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify(bodyPayload),
            }));
            resp = res.response;
            unauthorized = res.unauthorized;
          } catch (err) {
            // Network drop di tengah jalan -> kembalikan ke MENUNGGU_SINKRON (jangan hapus!)
            const msg = err instanceof Error ? err.message : "Koneksi terputus saat sinkronisasi.";
            revertOutboxToPending(this.opts.db, seqs, msg, false);
            this.lastError = msg;
            this.emitStatus();
            return report;
          }

          if (unauthorized) {
            revertOutboxToPending(
              this.opts.db,
              seqs,
              "Menunggu login ulang (token kedaluwarsa).",
              false,
            );
            report.requiresRelogin = true;
            return report;
          }

          if (!resp.ok) {
            const errJson = (await resp.json().catch(() => null)) as ApiEnvelope<unknown> | null;
            const errMsg =
              errJson && !errJson.success
                ? errJson.error.message
                : `Server menolak batch (HTTP ${resp.status}).`;
            revertOutboxToPending(this.opts.db, seqs, errMsg, true);
            this.lastError = errMsg;
            break;
          }

          const envelope = (await resp.json()) as ApiEnvelope<BatchApiResponse>;
          if (!envelope.success) {
            revertOutboxToPending(this.opts.db, seqs, envelope.error.message, true);
            this.lastError = envelope.error.message;
            break;
          }

          const byKey = new Map(envelope.data.results.map((r) => [r.idempotency_key, r]));
          for (const row of batch) {
            const itemRes = byKey.get(row.idempotencyKey);
            if (!itemRes) {
              revertOutboxToPending(
                this.opts.db,
                [row.seq],
                "Respons item tidak ditemukan dari server.",
                true,
              );
              continue;
            }
            applySyncItemResult(this.opts.db, row, itemRes, envelope.data.server_time);
            report.outboxProcessed += 1;
            if (itemRes.outcome === "CREATED") report.outboxCreated += 1;
            else if (itemRes.outcome === "DUPLICATE_OK") report.outboxDuplicates += 1;
            else report.outboxRejected += 1;
            for (const w of itemRes.warnings) report.warnings.push(w);
            this.progressCurrent += 1;
          }
          this.emitStatus();
          this.opts.onDataUpdated?.();

          if (batch.length < this.maxBatch) break;
        }

        // 2. Upload antrean foto nota terpisah (`photo_upload_queue`)
        const pendingPhotos = getPendingPhotoBatch(this.opts.db, Date.now());
        const loader = this.opts.photoLoader ?? defaultReactNativePhotoLoader;

        for (const photoRow of pendingPhotos) {
          markPhotoSending(this.opts.db, photoRow.id);
          try {
            const loaded = await loader(photoRow);
            const buildForm = () => {
              const fd = new FormData();
              if ("blob" in loaded) {
                fd.append("file", loaded.blob, loaded.filename);
              } else {
                // React Native FormData accepts `{ uri, name, type }` object
                fd.append("file", loaded as unknown as Blob);
              }
              fd.append("jenis", "NOTA");
              fd.append("pembelian_id", photoRow.pembelianId);
              return fd;
            };

            const { response, unauthorized } = await this.authedFetch(
              "/keuangan/bukti/upload",
              (token) => ({
                method: "POST",
                headers: {
                  Accept: "application/json",
                  Authorization: `Bearer ${token}`,
                },
                body: buildForm(),
              }),
            );

            if (unauthorized) {
              markPhotoFailed(this.opts.db, photoRow.id, "Menunggu login ulang.", true);
              report.requiresRelogin = true;
              return report;
            }

            const upJson = (await response
              .json()
              .catch(() => null)) as ApiEnvelope<UploadBuktiApiResponse> | null;

            if (!response.ok || !upJson || !upJson.success) {
              const errMsg =
                upJson && !upJson.success
                  ? `[${upJson.error.code}] ${upJson.error.message}`
                  : `Gagal unggah foto nota (HTTP ${response.status}).`;
              const transient = response.status >= 500 || response.status === 429;
              markPhotoFailed(this.opts.db, photoRow.id, errMsg, transient);
              report.photosFailed += 1;
            } else {
              markPhotoUploaded(
                this.opts.db,
                photoRow.id,
                photoRow.pembelianId,
                upJson.data.preview_url,
              );
              report.photosUploaded += 1;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Gagal membaca/mengunggah foto nota.";
            markPhotoFailed(this.opts.db, photoRow.id, msg, true);
            report.photosFailed += 1;
          }
          this.progressCurrent += 1;
          this.emitStatus();
          this.opts.onDataUpdated?.();
        }
      }

      // 3. Pull GET /pos/master-delta?since=
      const profile = getKopdesProfile(this.opts.db);
      const sinceParam =
        !options?.forceFullMaster && profile?.lastSyncAt
          ? `?since=${encodeURIComponent(profile.lastSyncAt)}`
          : "";

      try {
        const { response, unauthorized } = await this.authedFetch(
          `/pos/master-delta${sinceParam}`,
          (token) => ({
            method: "GET",
            headers: {
              Accept: "application/json",
              Authorization: `Bearer ${token}`,
            },
          }),
        );

        if (unauthorized) {
          report.requiresRelogin = true;
          return report;
        }

        if (response.ok) {
          const deltaEnv = (await response.json()) as ApiEnvelope<MasterDeltaResponseDto>;
          if (deltaEnv.success) {
            let cachedQrisUri: string | null | undefined;
            if (deltaEnv.data.kopdes.qris_signed_url) {
              const cacher = this.opts.qrisCacher ?? cacheQrisImageLocally;
              const baseUrl = await this.resolveBaseUrl();
              const accessToken = await this.opts.storage.getAccessToken();
              const downloaded = await cacher({
                signedUrl: deltaEnv.data.kopdes.qris_signed_url,
                baseUrl,
                accessToken,
                kopdesKode: deltaEnv.data.kopdes.kode,
              });
              if (downloaded) cachedQrisUri = downloaded;
            }
            mergeMasterDelta(this.opts.db, deltaEnv.data, { qrisLocalUri: cachedQrisUri });
            await this.opts.storage.extendOfflineGrace();
            report.masterPulled = true;
            this.opts.onDataUpdated?.();
          }
        }
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : "Gagal memuat data master terbaru.";
      }

      // 4. Refresh ringan status verifikasi bukti pembelian terbaru untuk POS-07
      if (!options?.pullMasterOnly) {
        try {
          const { response } = await this.authedFetch("/pos/pembelian?limit=30", (token) => ({
            method: "GET",
            headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
          }));
          if (response.ok) {
            const pmbEnv = (await response.json()) as ApiEnvelope<
              Array<{
                id: string;
                status_bukti: StatusBukti;
                status_verifikasi_bukti: StatusVerifikasi | null;
                catatan_verifikasi_bukti: string | null;
              }>
            >;
            if (pmbEnv.success) {
              mergeRemotePembelianStatuses(this.opts.db, pmbEnv.data);
              this.opts.onDataUpdated?.();
            }
          }
        } catch {
          // Non-fatal: verifikasi status bisa diperbarui pada siklus berikutnya
        }
      }

      return report;
    } finally {
      this.isSyncing = false;
      this.progressCurrent = 0;
      this.progressTotal = 0;
      this.emitStatus();
    }
  }
}

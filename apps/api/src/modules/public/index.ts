import { getPublicSqlClient } from "@kopdes/db/public";
import {
  ALLOWED_IMAGE_MIMES,
  DEFAULT_THRESHOLDS,
  DISCLAIMER_HARGA_INDONESIA,
} from "@kopdes/shared/constants";
import { KATEGORI_KRITIK_VALUES, STATUS_KEWAJARAN_VALUES } from "@kopdes/shared/enums";
import {
  formatDateCompactKopdes,
  generateTrackingCode,
  generateUuidV7,
} from "@kopdes/shared/format";
import { isTanggalHargaUsang } from "@kopdes/shared/rules";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { Elysia } from "elysia";
import { z } from "zod";
import { fetchPublicPriceTrendsFromClickHouse } from "../../lib/clickhouse-public.ts";
import { env } from "../../lib/env.ts";
import { AppError, isPgForeignKeyViolation, isPgUniqueViolation } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { ensureRedisConnected } from "../../lib/redis.ts";
import { inferMimeFromExtension, resolveSafeUploadPath } from "../../storage/uploads.ts";

// =============================================================================
// Helpers terisolasi (BR-10: HANYA memakai @kopdes/db/public / kopdes_public_ro)
// =============================================================================

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD");

const wilayahQuerySchema = z.object({
  level: z.enum(["NASIONAL", "PROVINSI", "KAB_KOTA"]).optional(),
  parent_kode: z.string().trim().max(16).optional(),
  q: z.string().trim().max(120).optional(),
});

const komoditasQuerySchema = z.object({
  kategori: z.string().trim().max(64).optional(),
  q: z.string().trim().max(120).optional(),
});

const kopdesListQuerySchema = paginationQuerySchema.extend({
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  q: z.string().trim().max(120).optional(),
});

const kopdesDetailQuerySchema = z.object({
  kategori: z.string().trim().max(64).optional(),
  status: z.enum(STATUS_KEWAJARAN_VALUES).optional(),
  q: z.string().trim().max(120).optional(),
});

const hargaListQuerySchema = paginationQuerySchema.extend({
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  kopdes_id: uuidSchema.optional(),
  komoditas_id: uuidSchema.optional(),
  kategori: z.string().trim().max(64).optional(),
  status: z.enum(STATUS_KEWAJARAN_VALUES).optional(),
  q: z.string().trim().max(120).optional(),
  sort: z
    .enum([
      "terbaru",
      "status",
      "selisih_desc",
      "selisih_asc",
      "harga_asc",
      "harga_desc",
      "nama_asc",
    ])
    .default("terbaru"),
});

const hargaTrenQuerySchema = z.object({
  barang_id: uuidSchema.optional(),
  komoditas_id: uuidSchema.optional(),
  kopdes_id: uuidSchema.optional(),
  wilayah_kode: z.string().trim().max(16).optional(),
  range: z.enum(["7d", "30d", "90d", "1y"]).default("30d"),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

const submitKritikSchema = z.object({
  kopdes_id: uuidSchema,
  kategori: z.enum(KATEGORI_KRITIK_VALUES),
  pesan: z
    .string()
    .trim()
    .min(10, "Pesan kritik atau saran minimal 10 karakter.")
    .max(2000, "Pesan kritik atau saran maksimal 2.000 karakter."),
  nama: z
    .string()
    .trim()
    .max(120, "Nama maksimal 120 karakter.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  kontak: z
    .string()
    .trim()
    .max(120, "Kontak maksimal 120 karakter.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  turnstile_token: z.string().trim().max(2048).optional().nullable(),
  website_hp: z.string().optional().nullable(),
});

const trackingCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^KRS-\d{8}-[A-Z0-9]{4,8}$/, "Format kode tiket tidak valid (contoh: KRS-20261207-A7F2).");

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function getClientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "127.0.0.1";
}

async function enforcePublicRateLimit(params: {
  bucket: string;
  ip: string;
  limit: number;
  windowSeconds: number;
  message: string;
}): Promise<void> {
  const ipHash = await sha256Hex(`${env.ipHashSalt}:${params.ip}`);
  const key = `public:rl:${params.bucket}:${ipHash}`;
  const redis = await ensureRedisConnected();
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, params.windowSeconds);
  }
  if (count > params.limit) {
    const ttl = Math.max(1, await redis.ttl(key));
    throw new AppError(429, "RATE_LIMITED", params.message, {
      details: { retry_after_seconds: ttl },
      headers: { "Retry-After": String(ttl) },
    });
  }
}

async function verifyTurnstileIfEnabled(token: string | null | undefined, ip: string) {
  if (!env.turnstileSecretKey) return;
  if (!token || token.trim().length === 0) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Verifikasi anti-spam (Turnstile) wajib diselesaikan sebelum mengirim masukan.",
      { details: [{ field: "turnstile_token", issue: "Token verifikasi wajib diisi" }] },
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const body = new URLSearchParams({
      secret: env.turnstileSecretKey,
      response: token.trim(),
      remoteip: ip,
    });
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: controller.signal,
    });
    const json = (await res.json()) as { success?: boolean };
    if (!json.success) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Verifikasi anti-spam gagal atau kedaluwarsa. Muat ulang dan coba lagi.",
        { details: [{ field: "turnstile_token", issue: "Verifikasi gagal" }] },
      );
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Tidak dapat memverifikasi anti-spam saat ini. Silakan coba beberapa saat lagi.",
    );
  } finally {
    clearTimeout(timer);
  }
}

function toIsoDate(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val);
  return str.length >= 10 ? str.slice(0, 10) : str;
}

function toIsoTimestamp(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const dt = new Date(val);
  return Number.isNaN(dt.getTime()) ? String(val) : dt.toISOString();
}

function toNullableInt(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function toNullableFloat(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function todayIsoWib(now: Date = new Date()): string {
  const c = formatDateCompactKopdes(now, "Asia/Jakarta");
  return `${c.slice(0, 4)}-${c.slice(4, 6)}-${c.slice(6, 8)}`;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays))
    .toISOString()
    .slice(0, 10);
}

interface RawPublicHargaRow {
  barang_id: string;
  kopdes_id: string;
  kopdes_kode: string;
  kopdes_slug: string;
  kopdes_nama: string;
  kab_kota_kode: string;
  kab_kota_nama: string;
  provinsi_kode: string;
  provinsi_nama: string;
  kode_sku: string;
  nama_barang: string;
  kategori: string;
  satuan: string;
  faktor_konversi_satuan: string | number;
  teregulasi: boolean;
  foto_url: string | null;
  komoditas_id: string | null;
  komoditas_kode: string | null;
  komoditas_nama: string | null;
  satuan_baku: string | null;
  harga_kopdes_asli: string | number;
  harga_kopdes_baku: string | number;
  harga_pasar: string | number | null;
  sumber_pasar: string | null;
  tanggal_pasar: Date | string | null;
  harga_acuan: string | number | null;
  sumber_acuan: string | null;
  no_regulasi: string | null;
  tanggal_acuan: Date | string | null;
  selisih_pasar_nominal: string | number | null;
  selisih_pasar_persen: string | number | null;
  selisih_acuan_nominal: string | number | null;
  selisih_acuan_persen: string | number | null;
  status_kewajaran: string;
  is_stale: boolean;
  tanggal_perbandingan: Date | string | null;
  waktu_pembaruan: Date | string;
}

function mapPublicHargaDto(row: RawPublicHargaRow, todayWib: string) {
  const tanggalPasar = toIsoDate(row.tanggal_pasar);
  const tanggalPerbandingan = toIsoDate(row.tanggal_perbandingan);
  // BR-06: Jika snapshot perbandingan hari ini tersedia, hormati `is_stale` (sudah memakai ambang wilayah);
  // jika snapshot lebih lama, evaluasi ulang dari `tanggal_pasar` vs hari ini agar data usang jujur bertanda.
  const isStale = tanggalPasar
    ? tanggalPerbandingan === todayWib
      ? Boolean(row.is_stale)
      : Boolean(row.is_stale) ||
        isTanggalHargaUsang(tanggalPasar, todayWib, DEFAULT_THRESHOLDS.batasUsangHari)
    : false;

  return {
    barang_id: row.barang_id,
    kopdes: {
      id: row.kopdes_id,
      kode: row.kopdes_kode,
      slug: row.kopdes_slug,
      nama: row.kopdes_nama,
      kab_kota_kode: row.kab_kota_kode,
      kab_kota_nama: row.kab_kota_nama,
      provinsi_kode: row.provinsi_kode,
      provinsi_nama: row.provinsi_nama,
    },
    kode_sku: row.kode_sku,
    nama_barang: row.nama_barang,
    kategori: row.kategori,
    satuan: row.satuan,
    faktor_konversi_satuan: Number(row.faktor_konversi_satuan),
    teregulasi: Boolean(row.teregulasi),
    foto_url: row.foto_url ?? null,
    komoditas_id: row.komoditas_id ?? null,
    komoditas_kode: row.komoditas_kode ?? null,
    komoditas_nama: row.komoditas_nama ?? null,
    harga_kopdes_asli: Math.round(Number(row.harga_kopdes_asli)),
    harga_kopdes_baku: Math.round(Number(row.harga_kopdes_baku)),
    satuan_baku: row.satuan_baku ?? row.satuan,
    harga_pasar: toNullableInt(row.harga_pasar),
    sumber_pasar: row.sumber_pasar ?? null,
    tanggal_pasar: tanggalPasar,
    harga_acuan: toNullableInt(row.harga_acuan),
    sumber_acuan: row.sumber_acuan ?? null,
    no_regulasi: row.no_regulasi ?? null,
    tanggal_acuan: toIsoDate(row.tanggal_acuan),
    selisih_pasar_nominal: toNullableInt(row.selisih_pasar_nominal),
    selisih_pasar_persen: toNullableFloat(row.selisih_pasar_persen),
    selisih_acuan_nominal: toNullableInt(row.selisih_acuan_nominal),
    selisih_acuan_persen: toNullableFloat(row.selisih_acuan_persen),
    status_kewajaran: row.status_kewajaran,
    is_stale: isStale,
    waktu_pembaruan: toIsoTimestamp(row.waktu_pembaruan) ?? new Date().toISOString(),
  };
}

/**
 * Helper test untuk membersihkan rate limit Redis namespace publik.
 */
export async function clearPublicRateLimitForTest(bucket: string, ip: string): Promise<void> {
  const ipHash = await sha256Hex(`${env.ipHashSalt}:${ip}`);
  const redis = await ensureRedisConnected();
  await redis.del(`public:rl:${bucket}:${ipHash}`);
}

/**
 * Plugin namespace publik `/api/v1/public/*` (BR-10, NFR-SEC-05).
 * HANYA memakai `@kopdes/db/public` (`kopdes_public_ro`):
 * - `wilayah`, `komoditas_referensi`
 * - `v_public_kopdes`, `v_public_harga_terkini`, `v_public_tren_harga`, `v_public_kritik_tiket`
 * - `fn_public_submit_kritik` (SECURITY DEFINER)
 * Nol akses ke data keuangan, stok, bukti, audit trail, pengguna, atau PII pelapor!
 */
export const publicPlugin = new Elysia({ prefix: "/api/v1/public", detail: { tags: ["Public"] } })
  .onBeforeHandle(async ({ request }) => {
    const url = new URL(request.url);
    if (
      url.pathname === "/api/v1/public/ping" ||
      url.pathname.startsWith("/api/v1/public/assets/") ||
      url.pathname === "/api/v1/public/kritik-saran" ||
      url.pathname.startsWith("/api/v1/public/kritik-saran/track/")
    ) {
      return;
    }
    await enforcePublicRateLimit({
      bucket: "default",
      ip: getClientIp(request),
      limit: 120,
      windowSeconds: 60,
      message: "Terlalu banyak permintaan dari perangkat Anda. Silakan tunggu sebentar.",
    });
  })
  .get("/ping", async ({ request }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const sql = getPublicSqlClient();
    const [row] = await sql<
      { count: string }[]
    >`SELECT count(*)::text AS count FROM v_public_kopdes`;
    return ok(
      {
        namespace: "public",
        active_kopdes_count: Number(row?.count ?? 0),
      },
      requestId,
    );
  })
  // 1. GET /api/v1/public/wilayah
  .get("/wilayah", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const params = parseZod(wilayahQuerySchema, query);
    const sql = getPublicSqlClient();
    const qLike = params.q ? `%${params.q}%` : null;

    const rows = await sql<
      { kode: string; nama: string; level: string; parent_kode: string | null }[]
    >`
      SELECT kode, nama, level, parent_kode
      FROM wilayah
      WHERE 1 = 1
        ${params.level ? sql`AND level = ${params.level}::scope_level` : sql``}
        ${params.parent_kode ? sql`AND parent_kode = ${params.parent_kode}` : sql``}
        ${qLike ? sql`AND (nama ILIKE ${qLike} OR kode ILIKE ${qLike})` : sql``}
      ORDER BY
        CASE level WHEN 'NASIONAL' THEN 0 WHEN 'PROVINSI' THEN 1 ELSE 2 END,
        nama ASC
    `;

    return ok(rows, requestId);
  })
  // 2. GET /api/v1/public/komoditas
  .get("/komoditas", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const params = parseZod(komoditasQuerySchema, query);
    const sql = getPublicSqlClient();
    const qLike = params.q ? `%${params.q}%` : null;

    const rows = await sql<
      {
        id: string;
        kode: string;
        nama_baku: string;
        kategori: string;
        satuan_baku: string;
        is_komoditas_teregulasi_default: boolean;
      }[]
    >`
      SELECT id, kode, nama_baku, kategori, satuan_baku, is_komoditas_teregulasi_default
      FROM komoditas_referensi
      WHERE aktif = true
        ${params.kategori ? sql`AND kategori = ${params.kategori}` : sql``}
        ${qLike ? sql`AND (nama_baku ILIKE ${qLike} OR kode ILIKE ${qLike} OR kategori ILIKE ${qLike})` : sql``}
      ORDER BY kategori ASC, nama_baku ASC
    `;

    return ok(
      rows.map((r) => ({
        id: r.id,
        kode: r.kode,
        nama_baku: r.nama_baku,
        kategori: r.kategori,
        satuan_baku: r.satuan_baku,
        teregulasi_default: Boolean(r.is_komoditas_teregulasi_default),
      })),
      requestId,
    );
  })
  // 3. GET /api/v1/public/kopdes
  .get("/kopdes", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const params = parseZod(kopdesListQuerySchema, query);
    const sql = getPublicSqlClient();
    const qLike = params.q ? `%${params.q}%` : null;
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await sql<{ total: string }[]>`
      SELECT count(*)::text AS total
      FROM v_public_kopdes k
      WHERE 1 = 1
        ${params.provinsi_kode ? sql`AND k.provinsi_kode = ${params.provinsi_kode}` : sql``}
        ${params.kab_kota_kode ? sql`AND k.kab_kota_kode = ${params.kab_kota_kode}` : sql``}
        ${
          qLike
            ? sql`AND (
                k.nama ILIKE ${qLike}
                OR k.desa_kelurahan ILIKE ${qLike}
                OR k.kecamatan ILIKE ${qLike}
                OR k.kab_kota_nama ILIKE ${qLike}
                OR k.provinsi_nama ILIKE ${qLike}
                OR k.kode ILIKE ${qLike}
              )`
            : sql``
        }
    `;

    const rows = await sql<
      {
        id: string;
        kode: string;
        slug: string;
        nama: string;
        alamat: string | null;
        desa_kelurahan: string;
        kecamatan: string;
        kab_kota_kode: string;
        kab_kota_nama: string;
        provinsi_kode: string;
        provinsi_nama: string;
        zona_waktu: string;
        total_harga: string;
        normal_count: string;
        perhatian_count: string;
        anomali_count: string;
        belum_count: string;
        terakhir_diperbarui: Date | string | null;
      }[]
    >`
      SELECT
        k.id,
        k.kode,
        k.slug,
        k.nama,
        k.alamat,
        k.desa_kelurahan,
        k.kecamatan,
        k.kab_kota_kode,
        k.kab_kota_nama,
        k.provinsi_kode,
        k.provinsi_nama,
        k.zona_waktu,
        COALESCE(h.total_harga, 0)::text AS total_harga,
        COALESCE(h.normal_count, 0)::text AS normal_count,
        COALESCE(h.perhatian_count, 0)::text AS perhatian_count,
        COALESCE(h.anomali_count, 0)::text AS anomali_count,
        COALESCE(h.belum_count, 0)::text AS belum_count,
        h.terakhir_diperbarui
      FROM v_public_kopdes k
      LEFT JOIN (
        SELECT
          kopdes_id,
          count(*) AS total_harga,
          count(*) FILTER (WHERE status_kewajaran = 'NORMAL') AS normal_count,
          count(*) FILTER (WHERE status_kewajaran = 'PERLU_PERHATIAN') AS perhatian_count,
          count(*) FILTER (WHERE status_kewajaran = 'ANOMALI') AS anomali_count,
          count(*) FILTER (WHERE status_kewajaran = 'BELUM_ADA_PEMBANDING') AS belum_count,
          max(waktu_pembaruan) AS terakhir_diperbarui
        FROM v_public_harga_terkini
        GROUP BY kopdes_id
      ) h ON h.kopdes_id = k.id
      WHERE 1 = 1
        ${params.provinsi_kode ? sql`AND k.provinsi_kode = ${params.provinsi_kode}` : sql``}
        ${params.kab_kota_kode ? sql`AND k.kab_kota_kode = ${params.kab_kota_kode}` : sql``}
        ${
          qLike
            ? sql`AND (
                k.nama ILIKE ${qLike}
                OR k.desa_kelurahan ILIKE ${qLike}
                OR k.kecamatan ILIKE ${qLike}
                OR k.kab_kota_nama ILIKE ${qLike}
                OR k.provinsi_nama ILIKE ${qLike}
                OR k.kode ILIKE ${qLike}
              )`
            : sql``
        }
      ORDER BY COALESCE(h.total_harga, 0) DESC, k.nama ASC
      LIMIT ${params.limit} OFFSET ${offset}
    `;

    return ok(
      rows.map((r) => ({
        id: r.id,
        kode: r.kode,
        slug: r.slug,
        nama: r.nama,
        alamat: r.alamat,
        desa_kelurahan: r.desa_kelurahan,
        kecamatan: r.kecamatan,
        kab_kota_kode: r.kab_kota_kode,
        kab_kota_nama: r.kab_kota_nama,
        provinsi_kode: r.provinsi_kode,
        provinsi_nama: r.provinsi_nama,
        zona_waktu: r.zona_waktu,
        terakhir_diperbarui: toIsoTimestamp(r.terakhir_diperbarui),
        ringkasan_harga: {
          total: Number(r.total_harga),
          normal: Number(r.normal_count),
          perhatian: Number(r.perhatian_count),
          anomali: Number(r.anomali_count),
          belum_ada_pembanding: Number(r.belum_count),
        },
      })),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  // 4. GET /api/v1/public/kopdes/:slug (Target QR struk thermal 58mm!)
  .get("/kopdes/:slug", async ({ request, params, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const cleanSlug = params.slug.trim().toLowerCase();
    if (!cleanSlug || cleanSlug.length > 100 || !/^[a-z0-9-]+$/.test(cleanSlug)) {
      throw new AppError(404, "NOT_FOUND", "Koperasi tidak ditemukan.");
    }
    const q = parseZod(kopdesDetailQuerySchema, query);
    const sql = getPublicSqlClient();

    const [kopdesRow] = await sql<
      {
        id: string;
        kode: string;
        slug: string;
        nama: string;
        alamat: string | null;
        desa_kelurahan: string;
        kecamatan: string;
        kab_kota_kode: string;
        kab_kota_nama: string;
        provinsi_kode: string;
        provinsi_nama: string;
        zona_waktu: string;
      }[]
    >`
      SELECT
        id, kode, slug, nama, alamat, desa_kelurahan, kecamatan,
        kab_kota_kode, kab_kota_nama, provinsi_kode, provinsi_nama, zona_waktu
      FROM v_public_kopdes
      WHERE lower(slug) = ${cleanSlug}
      LIMIT 1
    `;

    if (!kopdesRow) {
      throw new AppError(404, "NOT_FOUND", "Koperasi desa tidak ditemukan atau tidak aktif.");
    }

    const qLike = q.q ? `%${q.q}%` : null;
    const allKopdesRows = await sql<RawPublicHargaRow[]>`
      SELECT
        barang_id, kopdes_id, kopdes_kode, kopdes_slug, kopdes_nama,
        kab_kota_kode, kab_kota_nama, provinsi_kode, provinsi_nama,
        kode_sku, nama_barang, kategori, satuan, faktor_konversi_satuan,
        teregulasi, foto_url, komoditas_id, komoditas_kode, komoditas_nama,
        satuan_baku, harga_kopdes_asli, harga_kopdes_baku,
        harga_pasar, sumber_pasar, tanggal_pasar,
        harga_acuan, sumber_acuan, no_regulasi, tanggal_acuan,
        selisih_pasar_nominal, selisih_pasar_persen,
        selisih_acuan_nominal, selisih_acuan_persen,
        status_kewajaran, is_stale, tanggal_perbandingan, waktu_pembaruan
      FROM v_public_harga_terkini
      WHERE kopdes_id = ${kopdesRow.id}::uuid
      ORDER BY teregulasi DESC, kategori ASC, nama_barang ASC
    `;

    const todayWib = todayIsoWib();
    const mappedAll = allKopdesRows.map((r) => mapPublicHargaDto(r, todayWib));

    const kategoriTersedia = [...new Set(mappedAll.map((i) => i.kategori))].sort((a, b) =>
      a.localeCompare(b, "id"),
    );

    const ringkasanHarga = {
      total: mappedAll.length,
      normal: mappedAll.filter((i) => i.status_kewajaran === "NORMAL").length,
      perhatian: mappedAll.filter((i) => i.status_kewajaran === "PERLU_PERHATIAN").length,
      anomali: mappedAll.filter((i) => i.status_kewajaran === "ANOMALI").length,
      belum_ada_pembanding: mappedAll.filter((i) => i.status_kewajaran === "BELUM_ADA_PEMBANDING")
        .length,
      usang: mappedAll.filter((i) => i.is_stale).length,
    };

    const terakhirDiperbarui =
      mappedAll.length > 0
        ? mappedAll.reduce(
            (latest, cur) => (cur.waktu_pembaruan > latest ? cur.waktu_pembaruan : latest),
            mappedAll[0]?.waktu_pembaruan ?? "",
          )
        : null;

    const filtered = mappedAll.filter((item) => {
      if (q.kategori && item.kategori !== q.kategori) return false;
      if (q.status && item.status_kewajaran !== q.status) return false;
      if (qLike && q.q) {
        const needle = q.q.toLowerCase();
        const hit =
          item.nama_barang.toLowerCase().includes(needle) ||
          item.kode_sku.toLowerCase().includes(needle) ||
          item.kategori.toLowerCase().includes(needle) ||
          (item.komoditas_nama?.toLowerCase().includes(needle) ?? false);
        if (!hit) return false;
      }
      return true;
    });

    return ok(
      {
        kopdes: kopdesRow,
        ringkasan_harga: ringkasanHarga,
        kategori_tersedia: kategoriTersedia,
        items: filtered,
        terakhir_diperbarui: terakhirDiperbarui,
        disclaimer: DISCLAIMER_HARGA_INDONESIA,
      },
      requestId,
    );
  })
  // 5. GET /api/v1/public/harga
  .get("/harga", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const params = parseZod(hargaListQuerySchema, query);
    const sql = getPublicSqlClient();
    const qLike = params.q ? `%${params.q}%` : null;
    const offset = (params.page - 1) * params.limit;

    const filterFragment = sql`
      WHERE 1 = 1
        ${params.provinsi_kode ? sql`AND provinsi_kode = ${params.provinsi_kode}` : sql``}
        ${params.kab_kota_kode ? sql`AND kab_kota_kode = ${params.kab_kota_kode}` : sql``}
        ${params.kopdes_id ? sql`AND kopdes_id = ${params.kopdes_id}::uuid` : sql``}
        ${params.komoditas_id ? sql`AND komoditas_id = ${params.komoditas_id}::uuid` : sql``}
        ${params.kategori ? sql`AND kategori = ${params.kategori}` : sql``}
        ${params.status ? sql`AND status_kewajaran = ${params.status}::status_kewajaran` : sql``}
        ${
          qLike
            ? sql`AND (
                nama_barang ILIKE ${qLike}
                OR komoditas_nama ILIKE ${qLike}
                OR kategori ILIKE ${qLike}
                OR kopdes_nama ILIKE ${qLike}
                OR kab_kota_nama ILIKE ${qLike}
                OR provinsi_nama ILIKE ${qLike}
                OR kode_sku ILIKE ${qLike}
              )`
            : sql``
        }
    `;

    const orderFragment = (() => {
      switch (params.sort) {
        case "status":
          return sql`ORDER BY CASE status_kewajaran
            WHEN 'ANOMALI' THEN 0
            WHEN 'PERLU_PERHATIAN' THEN 1
            WHEN 'NORMAL' THEN 2
            ELSE 3
          END ASC, selisih_pasar_persen DESC NULLS LAST, nama_barang ASC`;
        case "selisih_desc":
          return sql`ORDER BY selisih_pasar_persen DESC NULLS LAST, nama_barang ASC`;
        case "selisih_asc":
          return sql`ORDER BY selisih_pasar_persen ASC NULLS LAST, nama_barang ASC`;
        case "harga_asc":
          return sql`ORDER BY harga_kopdes_baku ASC, nama_barang ASC`;
        case "harga_desc":
          return sql`ORDER BY harga_kopdes_baku DESC, nama_barang ASC`;
        case "nama_asc":
          return sql`ORDER BY nama_barang ASC, kopdes_nama ASC`;
        default:
          return sql`ORDER BY waktu_pembaruan DESC, teregulasi DESC, nama_barang ASC`;
      }
    })();

    const [[countRow], rows, [globalStats], [kopdesCountRow], [komCountRow], catRows] =
      await Promise.all([
        sql<{ total: string }[]>`
          SELECT count(*)::text AS total FROM v_public_harga_terkini ${filterFragment}
        `,
        sql<RawPublicHargaRow[]>`
          SELECT
            barang_id, kopdes_id, kopdes_kode, kopdes_slug, kopdes_nama,
            kab_kota_kode, kab_kota_nama, provinsi_kode, provinsi_nama,
            kode_sku, nama_barang, kategori, satuan, faktor_konversi_satuan,
            teregulasi, foto_url, komoditas_id, komoditas_kode, komoditas_nama,
            satuan_baku, harga_kopdes_asli, harga_kopdes_baku,
            harga_pasar, sumber_pasar, tanggal_pasar,
            harga_acuan, sumber_acuan, no_regulasi, tanggal_acuan,
            selisih_pasar_nominal, selisih_pasar_persen,
            selisih_acuan_nominal, selisih_acuan_persen,
            status_kewajaran, is_stale, tanggal_perbandingan, waktu_pembaruan
          FROM v_public_harga_terkini
          ${filterFragment}
          ${orderFragment}
          LIMIT ${params.limit} OFFSET ${offset}
        `,
        sql<
          {
            total: string;
            normal: string;
            perhatian: string;
            anomali: string;
            belum: string;
            terakhir_diperbarui: Date | string | null;
          }[]
        >`
          SELECT
            count(*)::text AS total,
            count(*) FILTER (WHERE status_kewajaran = 'NORMAL')::text AS normal,
            count(*) FILTER (WHERE status_kewajaran = 'PERLU_PERHATIAN')::text AS perhatian,
            count(*) FILTER (WHERE status_kewajaran = 'ANOMALI')::text AS anomali,
            count(*) FILTER (WHERE status_kewajaran = 'BELUM_ADA_PEMBANDING')::text AS belum,
            max(waktu_pembaruan) AS terakhir_diperbarui
          FROM v_public_harga_terkini
        `,
        sql<{ total: string }[]>`SELECT count(*)::text AS total FROM v_public_kopdes`,
        sql<
          { total: string }[]
        >`SELECT count(*)::text AS total FROM komoditas_referensi WHERE aktif = true`,
        sql<
          { kategori: string }[]
        >`SELECT DISTINCT kategori FROM v_public_harga_terkini ORDER BY kategori ASC`,
      ]);

    const todayWib = todayIsoWib();
    const items = rows.map((r) => mapPublicHargaDto(r, todayWib));
    const totalGlobal = Number(globalStats?.total ?? 0);
    const normalGlobal = Number(globalStats?.normal ?? 0);
    const perhatianGlobal = Number(globalStats?.perhatian ?? 0);
    const anomaliGlobal = Number(globalStats?.anomali ?? 0);
    const evaluatedGlobal = normalGlobal + perhatianGlobal + anomaliGlobal;
    const persenNormal =
      evaluatedGlobal > 0 ? Math.round((normalGlobal / evaluatedGlobal) * 1000) / 10 : null;

    return ok(
      {
        items,
        ringkasan: {
          total_kopdes_aktif: Number(kopdesCountRow?.total ?? 0),
          total_komoditas_dipantau: Number(komCountRow?.total ?? 0),
          total_barang: totalGlobal,
          normal: normalGlobal,
          perhatian: perhatianGlobal,
          anomali: anomaliGlobal,
          belum_ada_pembanding: Number(globalStats?.belum ?? 0),
          persen_normal: persenNormal,
        },
        kategori_tersedia: catRows.map((c) => c.kategori),
        terakhir_diperbarui: toIsoTimestamp(globalStats?.terakhir_diperbarui),
        disclaimer: DISCLAIMER_HARGA_INDONESIA,
      },
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(countRow?.total ?? 0)),
    );
  })
  // 6. GET /api/v1/public/harga/tren (WAJIB didefinisikan sebelum /harga/:barangId!)
  .get("/harga/tren", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const params = parseZod(hargaTrenQuerySchema, query);

    if (!params.barang_id && !params.komoditas_id) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Parameter barang_id atau komoditas_id wajib disertakan untuk melihat tren harga.",
        { details: [{ field: "barang_id", issue: "Salah satu barang_id/komoditas_id wajib" }] },
      );
    }

    const rangeDays: Record<"7d" | "30d" | "90d" | "1y", number> = {
      "7d": 7,
      "30d": 30,
      "90d": 90,
      "1y": 365,
    };
    const toDate = params.to ?? todayIsoWib();
    const fromDate = params.from ?? shiftIsoDate(toDate, -rangeDays[params.range]);

    if (toDate < fromDate) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Parameter 'to' harus sama atau setelah parameter 'from'.",
      );
    }

    // Phase 6 (ARCHITECTURE.md §1 & §9): bila ANALYTICS_DRIVER=clickhouse, baca tren publik
    // dari `analytics_public.fact_harga_harian` memakai role read-only `kopdes_ch_public_ro` (BR-10),
    // dengan fallback aman ke view PostgreSQL `v_public_tren_harga` bila ClickHouse tidak terjangkau.
    if (env.analyticsDriver === "clickhouse") {
      try {
        const chTrend = await fetchPublicPriceTrendsFromClickHouse({
          barangId: params.barang_id,
          komoditasId: params.komoditas_id,
          kopdesId: params.kopdes_id,
          wilayahKode: params.wilayah_kode,
          fromDate,
          toDate,
        });
        return ok(
          {
            range: params.range,
            from: fromDate,
            to: toDate,
            series: chTrend.series,
            sumber: chTrend.sumber,
            terakhir_diperbarui: chTrend.terakhir_diperbarui,
            disclaimer: DISCLAIMER_HARGA_INDONESIA,
          },
          requestId,
        );
      } catch {
        // Fallback tenang ke PostgreSQL public view agar web-public tetap 200 OK
      }
    }

    const sql = getPublicSqlClient();

    if (params.barang_id) {
      const rows = await sql<
        {
          tanggal: Date | string;
          harga_kopdes_baku: string | number;
          harga_pasar: string | number | null;
          sumber_pasar: string | null;
          harga_acuan: string | number | null;
          sumber_acuan: string | null;
          status_kewajaran: string;
          is_stale: boolean;
          waktu_pembaruan: Date | string;
        }[]
      >`
        SELECT
          tanggal, harga_kopdes_baku, harga_pasar, sumber_pasar,
          harga_acuan, sumber_acuan, status_kewajaran, is_stale, waktu_pembaruan
        FROM v_public_tren_harga
        WHERE barang_id = ${params.barang_id}::uuid
          AND tanggal >= ${fromDate}::date
          AND tanggal <= ${toDate}::date
        ORDER BY tanggal ASC
      `;

      const sumberSet = new Set<string>();
      let latestUpdate: string | null = null;
      const series = rows.map((r) => {
        if (r.sumber_pasar) sumberSet.add(r.sumber_pasar);
        if (r.sumber_acuan) sumberSet.add(r.sumber_acuan);
        const ts = toIsoTimestamp(r.waktu_pembaruan);
        if (ts && (!latestUpdate || ts > latestUpdate)) latestUpdate = ts;
        return {
          tanggal: toIsoDate(r.tanggal) ?? "",
          harga_kopdes_baku: Math.round(Number(r.harga_kopdes_baku)),
          harga_pasar: toNullableInt(r.harga_pasar),
          harga_acuan: toNullableInt(r.harga_acuan),
          status_kewajaran: r.status_kewajaran,
          is_stale: Boolean(r.is_stale),
        };
      });

      return ok(
        {
          range: params.range,
          from: fromDate,
          to: toDate,
          series,
          sumber: [...sumberSet],
          terakhir_diperbarui: latestUpdate,
          disclaimer: DISCLAIMER_HARGA_INDONESIA,
        },
        requestId,
      );
    }

    // Agregasi per komoditas_id (opsional filter kopdes_id / wilayah_kode)
    const wilayahCode = params.wilayah_kode?.trim();
    const wilayahFilter =
      wilayahCode && wilayahCode !== "00"
        ? wilayahCode.length === 2
          ? sql`AND provinsi_kode = ${wilayahCode}`
          : sql`AND kab_kota_kode = ${wilayahCode}`
        : sql``;

    const rows = await sql<
      {
        tanggal: Date | string;
        harga_kopdes_baku: string | number;
        harga_pasar: string | number | null;
        harga_acuan: string | number | null;
        is_stale: boolean;
        sumber_list: string[] | null;
        waktu_pembaruan: Date | string;
      }[]
    >`
      SELECT
        tanggal,
        ROUND(AVG(harga_kopdes_baku))::bigint AS harga_kopdes_baku,
        ROUND(AVG(harga_pasar))::bigint AS harga_pasar,
        ROUND(AVG(harga_acuan))::bigint AS harga_acuan,
        bool_or(is_stale) AS is_stale,
        array_remove(array_agg(DISTINCT sumber_pasar), NULL)
          || array_remove(array_agg(DISTINCT sumber_acuan), NULL) AS sumber_list,
        max(waktu_pembaruan) AS waktu_pembaruan
      FROM v_public_tren_harga
      WHERE komoditas_id = ${params.komoditas_id as string}::uuid
        ${params.kopdes_id ? sql`AND kopdes_id = ${params.kopdes_id}::uuid` : sql``}
        ${wilayahFilter}
        AND tanggal >= ${fromDate}::date
        AND tanggal <= ${toDate}::date
      GROUP BY tanggal
      ORDER BY tanggal ASC
    `;

    const sumberSet = new Set<string>();
    let latestUpdate: string | null = null;
    const series = rows.map((r) => {
      for (const s of r.sumber_list ?? []) {
        if (s) sumberSet.add(s);
      }
      const ts = toIsoTimestamp(r.waktu_pembaruan);
      if (ts && (!latestUpdate || ts > latestUpdate)) latestUpdate = ts;
      const kopdesAvg = Math.round(Number(r.harga_kopdes_baku));
      const pasarAvg = toNullableInt(r.harga_pasar);
      const acuanAvg = toNullableInt(r.harga_acuan);
      let status = "BELUM_ADA_PEMBANDING";
      if (pasarAvg && pasarAvg > 0) {
        const pct = ((kopdesAvg - pasarAvg) / pasarAvg) * 100;
        status = pct > 20 ? "ANOMALI" : pct > 10 ? "PERLU_PERHATIAN" : "NORMAL";
      } else if (acuanAvg && acuanAvg > 0) {
        status = kopdesAvg > acuanAvg ? "ANOMALI" : "NORMAL";
      }
      return {
        tanggal: toIsoDate(r.tanggal) ?? "",
        harga_kopdes_baku: kopdesAvg,
        harga_pasar: pasarAvg,
        harga_acuan: acuanAvg,
        status_kewajaran: status,
        is_stale: Boolean(r.is_stale),
      };
    });

    return ok(
      {
        range: params.range,
        from: fromDate,
        to: toDate,
        series,
        sumber: [...sumberSet],
        terakhir_diperbarui: latestUpdate,
        disclaimer: DISCLAIMER_HARGA_INDONESIA,
      },
      requestId,
    );
  })
  // 7. GET /api/v1/public/harga/:barangId
  .get("/harga/:barangId", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const barangId = parseZod(uuidSchema, params.barangId);
    const sql = getPublicSqlClient();

    const [row] = await sql<RawPublicHargaRow[]>`
      SELECT
        barang_id, kopdes_id, kopdes_kode, kopdes_slug, kopdes_nama,
        kab_kota_kode, kab_kota_nama, provinsi_kode, provinsi_nama,
        kode_sku, nama_barang, kategori, satuan, faktor_konversi_satuan,
        teregulasi, foto_url, komoditas_id, komoditas_kode, komoditas_nama,
        satuan_baku, harga_kopdes_asli, harga_kopdes_baku,
        harga_pasar, sumber_pasar, tanggal_pasar,
        harga_acuan, sumber_acuan, no_regulasi, tanggal_acuan,
        selisih_pasar_nominal, selisih_pasar_persen,
        selisih_acuan_nominal, selisih_acuan_persen,
        status_kewajaran, is_stale, tanggal_perbandingan, waktu_pembaruan
      FROM v_public_harga_terkini
      WHERE barang_id = ${barangId}::uuid
      LIMIT 1
    `;

    if (!row) {
      throw new AppError(404, "NOT_FOUND", "Data perbandingan harga barang tidak ditemukan.");
    }

    const [[kopdesMeta], historyRows] = await Promise.all([
      sql<
        {
          alamat: string | null;
          desa_kelurahan: string;
          kecamatan: string;
          zona_waktu: string;
        }[]
      >`
        SELECT alamat, desa_kelurahan, kecamatan, zona_waktu
        FROM v_public_kopdes
        WHERE id = ${row.kopdes_id}::uuid
        LIMIT 1
      `,
      sql<
        {
          tanggal: Date | string;
          harga_kopdes_baku: string | number;
          harga_pasar: string | number | null;
          harga_acuan: string | number | null;
          status_kewajaran: string;
          is_stale: boolean;
          waktu_pembaruan: Date | string;
        }[]
      >`
        SELECT
          tanggal, harga_kopdes_baku, harga_pasar, harga_acuan,
          status_kewajaran, is_stale, waktu_pembaruan
        FROM v_public_tren_harga
        WHERE barang_id = ${barangId}::uuid
        ORDER BY tanggal DESC
        LIMIT 30
      `,
    ]);

    const todayWib = todayIsoWib();
    const mapped = mapPublicHargaDto(row, todayWib);

    return ok(
      {
        ...mapped,
        kopdes: {
          ...mapped.kopdes,
          alamat: kopdesMeta?.alamat ?? null,
          desa_kelurahan: kopdesMeta?.desa_kelurahan ?? "",
          kecamatan: kopdesMeta?.kecamatan ?? "",
          zona_waktu: kopdesMeta?.zona_waktu ?? "Asia/Jakarta",
        },
        riwayat_harga: historyRows.map((h) => ({
          tanggal: toIsoDate(h.tanggal) ?? "",
          harga_kopdes_baku: Math.round(Number(h.harga_kopdes_baku)),
          harga_pasar: toNullableInt(h.harga_pasar),
          harga_acuan: toNullableInt(h.harga_acuan),
          status_kewajaran: h.status_kewajaran,
          is_stale: Boolean(h.is_stale),
          waktu_pembaruan: toIsoTimestamp(h.waktu_pembaruan) ?? mapped.waktu_pembaruan,
        })),
        aturan_ambang_default: {
          perhatian_persen: DEFAULT_THRESHOLDS.ambangHargaPerhatianPersen,
          anomali_persen: DEFAULT_THRESHOLDS.ambangHargaAnomaliPersen,
          tinggi_persen: DEFAULT_THRESHOLDS.ambangHargaTinggiPersen,
          toleransi_het_persen: DEFAULT_THRESHOLDS.toleransiHargaAcuanPersen,
          batas_usang_hari: DEFAULT_THRESHOLDS.batasUsangHari,
        },
        disclaimer: DISCLAIMER_HARGA_INDONESIA,
      },
      requestId,
    );
  })
  // 8. POST /api/v1/public/kritik-saran (UC-04, FR-KRS-01..02 — Limit: 5 / IP / jam)
  .post("/kritik-saran", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const ip = meta.ipAddress ?? getClientIp(request);

    await enforcePublicRateLimit({
      bucket: "kritik:submit",
      ip,
      limit: 5,
      windowSeconds: 3600,
      message:
        "Batas pengiriman kritik & saran tercapai (maksimal 5 kiriman per jam). Silakan coba kembali nanti.",
    });

    const input = parseZod(submitKritikSchema, body);

    // Honeypot anti-spam: harus selalu kosong untuk pengguna manusia
    if (input.website_hp && input.website_hp.trim().length > 0) {
      throw new AppError(422, "VALIDATION_ERROR", "Permintaan ditolak oleh filter anti-spam.");
    }

    await verifyTurnstileIfEnabled(input.turnstile_token, ip);

    const sql = getPublicSqlClient();
    const ipHash = await sha256Hex(`${env.ipHashSalt}:${ip}`);
    const now = new Date();

    let createdRow:
      | {
          tracking_code: string;
          kopdes_nama: string;
          kategori: string;
          status: string;
          created_at: Date | string;
        }
      | undefined;

    for (let attempt = 0; attempt < 3; attempt++) {
      const id = generateUuidV7(now.getTime());
      const trackingCode = generateTrackingCode(now, "Asia/Jakarta");
      try {
        const [row] = await sql<
          {
            tracking_code: string;
            kopdes_nama: string;
            kategori: string;
            status: string;
            created_at: Date | string;
          }[]
        >`
          SELECT tracking_code, kopdes_nama, kategori, status, created_at
          FROM fn_public_submit_kritik(
            ${id}::uuid,
            ${trackingCode}::varchar,
            ${input.kopdes_id}::uuid,
            ${input.kategori}::kategori_kritik,
            ${input.pesan}::text,
            ${input.nama}::varchar,
            ${input.kontak}::varchar,
            ${ipHash}::char(64)
          )
        `;
        createdRow = row;
        break;
      } catch (err) {
        if (isPgUniqueViolation(err).isDuplicate && attempt < 2) {
          continue;
        }
        if (isPgForeignKeyViolation(err)) {
          throw new AppError(
            422,
            "VALIDATION_ERROR",
            "Koperasi tujuan tidak ditemukan atau tidak aktif.",
            { details: [{ field: "kopdes_id", issue: "Kopdes tidak valid" }] },
          );
        }
        throw err;
      }
    }

    if (!createdRow) {
      throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan kritik dan saran.");
    }

    // BR-10: Hanya kembalikan metadata tiket non-PII (TANPA nama, kontak, atau ip_hash!)
    set.status = 201;
    return ok(
      {
        tracking_code: createdRow.tracking_code,
        kopdes_nama: createdRow.kopdes_nama,
        kategori: createdRow.kategori,
        status: createdRow.status,
        created_at: toIsoTimestamp(createdRow.created_at) ?? now.toISOString(),
      },
      requestId,
    );
  })
  // 9. GET /api/v1/public/kritik-saran/track/:trackingCode (FR-KRS-05..06 — Limit: 20 / IP / 15m)
  .get("/kritik-saran/track/:trackingCode", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const ip = meta.ipAddress ?? getClientIp(request);

    await enforcePublicRateLimit({
      bucket: "kritik:track",
      ip,
      limit: 20,
      windowSeconds: 900,
      message: "Terlalu banyak pencarian kode tiket. Silakan tunggu beberapa menit.",
    });

    const code = parseZod(trackingCodeSchema, params.trackingCode);
    const sql = getPublicSqlClient();

    // v_public_kritik_tiket secara struktural TIDAK memiliki nama_pelapor, kontak_pelapor, ip_hash
    const [row] = await sql<
      {
        tracking_code: string;
        kopdes_id: string;
        kopdes_nama: string;
        kopdes_slug: string;
        kategori: string;
        pesan: string;
        status: string;
        tanggapan: string | null;
        created_at: Date | string;
        waktu_tanggapan: Date | string | null;
      }[]
    >`
      SELECT
        tracking_code, kopdes_id, kopdes_nama, kopdes_slug,
        kategori, pesan, status, tanggapan, created_at, waktu_tanggapan
      FROM v_public_kritik_tiket
      WHERE tracking_code = ${code}
      LIMIT 1
    `;

    if (!row) {
      throw new AppError(
        404,
        "NOT_FOUND",
        `Kode tiket '${code}' tidak ditemukan. Periksa kembali penulisan kode tiket Anda.`,
      );
    }

    return ok(
      {
        tracking_code: row.tracking_code,
        kopdes_id: row.kopdes_id,
        kopdes_nama: row.kopdes_nama,
        kopdes_slug: row.kopdes_slug,
        kategori: row.kategori,
        pesan: row.pesan,
        status: row.status,
        tanggapan: row.tanggapan ?? null,
        created_at: toIsoTimestamp(row.created_at) ?? new Date().toISOString(),
        waktu_tanggapan: toIsoTimestamp(row.waktu_tanggapan),
      },
      requestId,
    );
  })
  // Foto katalog produk publik (HANYA subfolder /uploads/public-assets — QRIS & bukti dilarang di sini!)
  .get("/assets/*", async ({ params }) => {
    const rawRest = (params as Record<string, string | undefined>)["*"] ?? "";
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawRest);
    } catch {
      throw new AppError(400, "BAD_REQUEST", "Path aset tidak valid.");
    }

    const storagePath = `public-assets/${decoded}`;
    const mime = inferMimeFromExtension(storagePath);
    if (!mime || !(ALLOWED_IMAGE_MIMES as readonly string[]).includes(mime)) {
      throw new AppError(404, "NOT_FOUND", "Aset gambar tidak ditemukan.");
    }

    const absPath = resolveSafeUploadPath(storagePath, { requirePrefix: "public-assets/" });
    const file = Bun.file(absPath);
    if (!(await file.exists())) {
      throw new AppError(404, "NOT_FOUND", "Aset gambar tidak ditemukan.");
    }

    return new Response(file, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(file.size),
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=86400",
      },
    });
  });

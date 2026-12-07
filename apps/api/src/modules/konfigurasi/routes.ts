import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { DEFAULT_BOBOT_KEPATUHAN, DEFAULT_THRESHOLDS } from "@kopdes/shared/constants";
import { SCOPE_LEVELS, type ScopeLevel } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import { parseBobotKepatuhan, resolveEffectiveThresholds } from "./service.ts";

const listQuerySchema = z.object({
  scope_level: z.enum(SCOPE_LEVELS).optional(),
  wilayah_kode: z.string().trim().max(16).optional(),
  kategori: z.string().trim().max(64).optional(),
  resolve_kopdes_id: uuidSchema.optional(),
});

const bobotSchema = z
  .object({
    bukti: z.coerce.number().min(0).max(100),
    sinkron: z.coerce.number().min(0).max(100),
    anomali: z.coerce.number().min(0).max(100),
    rab: z.coerce.number().min(0).max(100),
  })
  .refine((v) => Math.abs(v.bukti + v.sinkron + v.anomali + v.rab - 100) <= 0.001, {
    message: "Total bobot kepatuhan (bukti + sinkron + anomali + rab) wajib tepat 100%.",
  });

const upsertKonfigurasiSchema = z
  .object({
    scope_level: z.enum(SCOPE_LEVELS),
    wilayah_kode: z.string().trim().min(2).max(16),
    kategori_komoditas: z.string().trim().min(1).max(64).default("*"),
    ambang_harga_perhatian_persen: z.coerce
      .number()
      .min(0)
      .max(200)
      .default(DEFAULT_THRESHOLDS.ambangHargaPerhatianPersen),
    ambang_harga_anomali_persen: z.coerce
      .number()
      .min(0)
      .max(300)
      .default(DEFAULT_THRESHOLDS.ambangHargaAnomaliPersen),
    ambang_harga_tinggi_persen: z.coerce
      .number()
      .min(0)
      .max(500)
      .default(DEFAULT_THRESHOLDS.ambangHargaTinggiPersen),
    toleransi_harga_acuan_persen: z.coerce.number().min(0).max(50).nullable().optional(),
    batas_usang_hari: z.coerce
      .number()
      .int()
      .min(1)
      .max(30)
      .default(DEFAULT_THRESHOLDS.batasUsangHari),
    ambang_besar_persen_rab: z.coerce
      .number()
      .min(1)
      .max(100)
      .default(DEFAULT_THRESHOLDS.ambangBesarPersenRab),
    ambang_besar_nominal: z.coerce
      .number()
      .int()
      .min(100_000)
      .max(1_000_000_000_000)
      .default(DEFAULT_THRESHOLDS.ambangBesarNominal),
    berulang_min_count: z.coerce
      .number()
      .int()
      .min(2)
      .max(50)
      .default(DEFAULT_THRESHOLDS.berulangMinCount),
    berulang_window_hari: z.coerce
      .number()
      .int()
      .min(1)
      .max(90)
      .default(DEFAULT_THRESHOLDS.berulangWindowHari),
    berulang_toleransi_persen: z.coerce
      .number()
      .min(0)
      .max(50)
      .default(DEFAULT_THRESHOLDS.berulangToleransiPersen),
    margin_tipis_persen: z.coerce
      .number()
      .min(0)
      .max(50)
      .default(DEFAULT_THRESHOLDS.marginTipisPersen),
    margin_tipis_nominal: z.coerce
      .number()
      .int()
      .min(0)
      .max(100_000_000)
      .default(DEFAULT_THRESHOLDS.marginTipisNominal),
    bobot_kepatuhan: bobotSchema.nullable().optional(),
    alasan_perubahan: z
      .string()
      .trim()
      .min(5, "Alasan perubahan konfigurasi wajib diisi minimal 5 karakter.")
      .max(500),
  })
  .refine(
    (v) =>
      v.ambang_harga_perhatian_persen < v.ambang_harga_anomali_persen &&
      v.ambang_harga_anomali_persen < v.ambang_harga_tinggi_persen,
    {
      message: "Urutan ambang harga wajib: Perhatian < Anomali < Tinggi (mis. 10% < 20% < 35%).",
      path: ["ambang_harga_anomali_persen"],
    },
  );

function serializeKonfigurasi(
  row: typeof schema.konfigurasiAmbang.$inferSelect,
  extra?: { wilayahNama?: string; diubahOlehNama?: string },
) {
  return {
    id: row.id,
    scope_level: row.scopeLevel,
    wilayah_kode: row.wilayahKode,
    wilayah_nama: extra?.wilayahNama ?? row.wilayahKode,
    kategori_komoditas: row.kategoriKomoditas,
    ambang_harga_perhatian_persen: Number(row.ambangHargaPerhatianPersen),
    ambang_harga_anomali_persen: Number(row.ambangHargaAnomaliPersen),
    ambang_harga_tinggi_persen: Number(row.ambangHargaTinggiPersen),
    toleransi_harga_acuan_persen:
      row.toleransiHargaAcuanPersen !== null ? Number(row.toleransiHargaAcuanPersen) : null,
    batas_usang_hari: row.batasUsangHari,
    ambang_besar_persen_rab: Number(row.ambangBesarPersenRab),
    ambang_besar_nominal: row.ambangBesarNominal,
    berulang_min_count: row.berulangMinCount,
    berulang_window_hari: row.berulangWindowHari,
    berulang_toleransi_persen: Number(row.berulangToleransiPersen),
    margin_tipis_persen: Number(row.marginTipisPersen),
    margin_tipis_nominal: row.marginTipisNominal,
    bobot_kepatuhan: parseBobotKepatuhan(row.bobotKepatuhan),
    alasan_perubahan: row.alasanPerubahan,
    diubah_oleh: row.diubahOleh,
    diubah_oleh_nama: extra?.diubahOlehNama ?? null,
    updated_at: row.updatedAt.toISOString(),
  };
}

export const konfigurasiAmbangRoutes = new Elysia({
  prefix: "/konfigurasi-ambang",
  detail: { tags: ["Konfigurasi Ambang"] },
})
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    // PENGURUS & KASIR ditolak 403 (UC-30, FR-ANM-10)
    await assertRole(user, ["PEMERINTAH", "ADMINISTRATOR"], meta, "KONFIGURASI_AMBANG");

    const params = parseZod(listQuerySchema, query);
    const db = getInternalRwDb();

    // Mode resolusi efektif untuk 1 Kopdes tertentu (?resolve_kopdes_id=&kategori=)
    if (params.resolve_kopdes_id) {
      const [kopdesRow] = await db
        .select({
          id: schema.kopdes.id,
          kode: schema.kopdes.kode,
          nama: schema.kopdes.nama,
          provinsiKode: schema.kopdes.provinsiKode,
          provinsiNama: schema.kopdes.provinsiNama,
          kabKotaKode: schema.kopdes.kabKotaKode,
          kabKotaNama: schema.kopdes.kabKotaNama,
        })
        .from(schema.kopdes)
        .where(eq(schema.kopdes.id, params.resolve_kopdes_id))
        .limit(1);

      if (!kopdesRow) {
        throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
      }

      await assertKopdesScope(user, kopdesRow, meta, "KONFIGURASI_AMBANG", kopdesRow.id);

      const resolved = await resolveEffectiveThresholds(db, {
        kabKotaKode: kopdesRow.kabKotaKode,
        provinsiKode: kopdesRow.provinsiKode,
        kategoriKomoditas: params.kategori ?? "*",
      });

      return ok(
        {
          kopdes: {
            id: kopdesRow.id,
            kode: kopdesRow.kode,
            nama: kopdesRow.nama,
            kab_kota_kode: kopdesRow.kabKotaKode,
            kab_kota_nama: kopdesRow.kabKotaNama,
            provinsi_kode: kopdesRow.provinsiKode,
            provinsi_nama: kopdesRow.provinsiNama,
          },
          kategori: params.kategori ?? "*",
          effective: {
            ambang_harga_perhatian_persen: resolved.ambangHargaPerhatianPersen,
            ambang_harga_anomali_persen: resolved.ambangHargaAnomaliPersen,
            ambang_harga_tinggi_persen: resolved.ambangHargaTinggiPersen,
            toleransi_harga_acuan_persen: resolved.toleransiHargaAcuanPersen,
            batas_usang_hari: resolved.batasUsangHari,
            ambang_besar_persen_rab: resolved.ambangBesarPersenRab,
            ambang_besar_nominal: resolved.ambangBesarNominal,
            berulang_min_count: resolved.berulangMinCount,
            berulang_window_hari: resolved.berulangWindowHari,
            berulang_toleransi_persen: resolved.berulangToleransiPersen,
            margin_tipis_persen: resolved.marginTipisPersen,
            margin_tipis_nominal: resolved.marginTipisNominal,
            bobot_kepatuhan: resolved.bobotKepatuhan,
          },
          resolved_from: {
            scope_level: resolved.resolvedFrom.scopeLevel,
            wilayah_kode: resolved.resolvedFrom.wilayahKode,
            kategori_komoditas: resolved.resolvedFrom.kategoriKomoditas,
            het_source: resolved.resolvedFrom.hetSource,
            bobot_source: resolved.resolvedFrom.bobotSource,
          },
        },
        requestId,
      );
    }

    const conditions = [];
    if (params.scope_level) {
      conditions.push(eq(schema.konfigurasiAmbang.scopeLevel, params.scope_level));
    }
    if (params.wilayah_kode) {
      conditions.push(eq(schema.konfigurasiAmbang.wilayahKode, params.wilayah_kode));
    }
    if (params.kategori) {
      conditions.push(eq(schema.konfigurasiAmbang.kategoriKomoditas, params.kategori));
    }

    // Pembatasan visibilitas untuk PEMERINTAH regional: lihat NASIONAL (referensi) + wilayahnya
    if (user.role === "PEMERINTAH" && user.scopeLevel === "PROVINSI" && user.scopeRegionCode) {
      const childRegions = await db
        .select({ kode: schema.wilayah.kode })
        .from(schema.wilayah)
        .where(eq(schema.wilayah.parentKode, user.scopeRegionCode));
      const allowedCodes = ["00", user.scopeRegionCode, ...childRegions.map((c) => c.kode)];
      conditions.push(inArray(schema.konfigurasiAmbang.wilayahKode, allowedCodes));
    } else if (
      user.role === "PEMERINTAH" &&
      user.scopeLevel === "KAB_KOTA" &&
      user.scopeRegionCode
    ) {
      const [kabRow] = await db
        .select({ parentKode: schema.wilayah.parentKode })
        .from(schema.wilayah)
        .where(eq(schema.wilayah.kode, user.scopeRegionCode))
        .limit(1);
      const allowedCodes = ["00", user.scopeRegionCode];
      if (kabRow?.parentKode) allowedCodes.push(kabRow.parentKode);
      conditions.push(inArray(schema.konfigurasiAmbang.wilayahKode, allowedCodes));
    }

    const rows = await db
      .select({
        config: schema.konfigurasiAmbang,
        wilayahNama: schema.wilayah.nama,
        diubahOlehNama: schema.pengguna.nama,
      })
      .from(schema.konfigurasiAmbang)
      .innerJoin(schema.wilayah, eq(schema.konfigurasiAmbang.wilayahKode, schema.wilayah.kode))
      .innerJoin(schema.pengguna, eq(schema.konfigurasiAmbang.diubahOleh, schema.pengguna.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(
        asc(schema.konfigurasiAmbang.scopeLevel),
        asc(schema.konfigurasiAmbang.wilayahKode),
        asc(schema.konfigurasiAmbang.kategoriKomoditas),
      );

    return ok(
      rows.map((r) =>
        serializeKonfigurasi(r.config, {
          wilayahNama: r.wilayahNama,
          diubahOlehNama: r.diubahOlehNama,
        }),
      ),
      requestId,
    );
  })
  .put("/", async ({ request, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    // PENGURUS ditolak 403 + log ACCESS_DENIED (UC-30, FR-ANM-10)
    await assertRole(user, ["PEMERINTAH", "ADMINISTRATOR"], meta, "KONFIGURASI_AMBANG");

    const input = parseZod(upsertKonfigurasiSchema, body);
    const db = getInternalRwDb();

    // Validasi kewenangan wilayah & kunci HET/bobot (FR-ANM-10)
    const isNationalAuthority =
      user.role === "ADMINISTRATOR" ||
      (user.role === "PEMERINTAH" && user.scopeLevel === "NASIONAL");

    if (!isNationalAuthority) {
      // PEMERINTAH PROVINSI / KAB_KOTA: dilarang ubah HET atau bobot kepatuhan
      if (
        input.toleransi_harga_acuan_persen !== undefined &&
        input.toleransi_harga_acuan_persen !== null
      ) {
        await writeStandaloneAudit({
          penggunaId: user.id,
          peran: user.role,
          aksi: "ACCESS_DENIED",
          objekTipe: "KONFIGURASI_AMBANG",
          nilaiSesudah: {
            reason: "FORBIDDEN_HET_OVERRIDE",
            scope_level: user.scopeLevel,
            scope_region_code: user.scopeRegionCode,
            attempted_het: input.toleransi_harga_acuan_persen,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Toleransi harga acuan (HET) hanya dapat diubah oleh Pemerintah tingkat Nasional atau Administrator.",
        );
      }

      if (input.bobot_kepatuhan !== undefined && input.bobot_kepatuhan !== null) {
        await writeStandaloneAudit({
          penggunaId: user.id,
          peran: user.role,
          aksi: "ACCESS_DENIED",
          objekTipe: "KONFIGURASI_AMBANG",
          nilaiSesudah: {
            reason: "FORBIDDEN_BOBOT_OVERRIDE",
            scope_level: user.scopeLevel,
            scope_region_code: user.scopeRegionCode,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Bobot skor kepatuhan hanya dapat diubah oleh Pemerintah tingkat Nasional atau Administrator.",
        );
      }

      // Wajib sesuai scope_level & wilayah_kode miliknya sendiri
      if (input.scope_level !== user.scopeLevel || input.wilayah_kode !== user.scopeRegionCode) {
        await writeStandaloneAudit({
          penggunaId: user.id,
          peran: user.role,
          aksi: "ACCESS_DENIED",
          objekTipe: "KONFIGURASI_AMBANG",
          nilaiSesudah: {
            reason: "FORBIDDEN_SCOPE",
            user_scope_level: user.scopeLevel,
            user_region: user.scopeRegionCode,
            target_scope_level: input.scope_level,
            target_region: input.wilayah_kode,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Anda hanya berwenang mengubah konfigurasi ambang pada wilayah kewenangan Anda sendiri.",
        );
      }
    }

    // Validasi kecocokan wilayah dengan scope_level
    if (input.scope_level === "NASIONAL" && input.wilayah_kode !== "00") {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Konfigurasi tingkat NASIONAL wajib menggunakan wilayah_kode '00'.",
      );
    }

    const [wilayahRow] = await db
      .select()
      .from(schema.wilayah)
      .where(
        and(
          eq(schema.wilayah.kode, input.wilayah_kode),
          eq(schema.wilayah.level, input.scope_level as ScopeLevel),
        ),
      )
      .limit(1);

    if (!wilayahRow) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        `Wilayah '${input.wilayah_kode}' dengan tingkat '${input.scope_level}' tidak ditemukan.`,
      );
    }

    // Untuk non-NASIONAL, pastikan HET dan bobot NULL (sesuai DB check constraint chk_ambang_het_nasional_only)
    if (input.scope_level !== "NASIONAL") {
      if (
        input.toleransi_harga_acuan_persen !== undefined &&
        input.toleransi_harga_acuan_persen !== null
      ) {
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Toleransi HET hanya boleh ditetapkan pada konfigurasi tingkat NASIONAL.",
        );
      }
      if (input.bobot_kepatuhan !== undefined && input.bobot_kepatuhan !== null) {
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Bobot kepatuhan hanya boleh ditetapkan pada konfigurasi tingkat NASIONAL.",
        );
      }
    }

    const now = new Date();
    const toleransiHetDb =
      input.scope_level === "NASIONAL"
        ? (
            input.toleransi_harga_acuan_persen ?? DEFAULT_THRESHOLDS.toleransiHargaAcuanPersen
          ).toFixed(2)
        : null;
    const bobotDb =
      input.scope_level === "NASIONAL"
        ? (input.bobot_kepatuhan ?? { ...DEFAULT_BOBOT_KEPATUHAN })
        : null;

    const saved = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.konfigurasiAmbang)
        .where(
          and(
            eq(schema.konfigurasiAmbang.scopeLevel, input.scope_level),
            eq(schema.konfigurasiAmbang.wilayahKode, input.wilayah_kode),
            eq(schema.konfigurasiAmbang.kategoriKomoditas, input.kategori_komoditas),
          ),
        )
        .limit(1);

      const values = {
        ambangHargaPerhatianPersen: input.ambang_harga_perhatian_persen.toFixed(2),
        ambangHargaAnomaliPersen: input.ambang_harga_anomali_persen.toFixed(2),
        ambangHargaTinggiPersen: input.ambang_harga_tinggi_persen.toFixed(2),
        toleransiHargaAcuanPersen: toleransiHetDb,
        batasUsangHari: input.batas_usang_hari,
        ambangBesarPersenRab: input.ambang_besar_persen_rab.toFixed(2),
        ambangBesarNominal: input.ambang_besar_nominal,
        berulangMinCount: input.berulang_min_count,
        berulangWindowHari: input.berulang_window_hari,
        berulangToleransiPersen: input.berulang_toleransi_persen.toFixed(2),
        marginTipisPersen: input.margin_tipis_persen.toFixed(2),
        marginTipisNominal: input.margin_tipis_nominal,
        bobotKepatuhan: bobotDb,
        alasanPerubahan: input.alasan_perubahan,
        diubahOleh: user.id,
        updatedAt: now,
      };

      let row: typeof schema.konfigurasiAmbang.$inferSelect;
      if (existing) {
        const [updated] = await tx
          .update(schema.konfigurasiAmbang)
          .set(values)
          .where(eq(schema.konfigurasiAmbang.id, existing.id))
          .returning();
        if (!updated) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui konfigurasi ambang.");
        }
        row = updated;
      } else {
        const id = generateUuidV7(now.getTime());
        const [inserted] = await tx
          .insert(schema.konfigurasiAmbang)
          .values({
            id,
            scopeLevel: input.scope_level,
            wilayahKode: input.wilayah_kode,
            kategoriKomoditas: input.kategori_komoditas,
            ...values,
          })
          .returning();
        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan konfigurasi ambang.");
        }
        row = inserted;
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: null,
        aksi: "CONFIG_CHANGE",
        objekTipe: "KONFIGURASI_AMBANG",
        objekId: row.id,
        nilaiSebelum: existing ? serializeKonfigurasi(existing) : null,
        nilaiSesudah: serializeKonfigurasi(row, { wilayahNama: wilayahRow.nama }),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    const [actor] = await db
      .select({ nama: schema.pengguna.nama })
      .from(schema.pengguna)
      .where(eq(schema.pengguna.id, user.id))
      .limit(1);

    return ok(
      serializeKonfigurasi(saved, {
        wilayahNama: wilayahRow.nama,
        diubahOlehNama: actor?.nama ?? undefined,
      }),
      requestId,
    );
  });

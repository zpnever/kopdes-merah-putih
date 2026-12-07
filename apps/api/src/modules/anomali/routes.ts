import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import {
  JENIS_ANOMALI_VALUES,
  type JenisAnomali,
  STATUS_ANOMALI_VALUES,
  type StatusAnomali,
  TINGKAT_KEPARAHAN_VALUES,
} from "@kopdes/shared/enums";
import { formatDateCompactKopdes, generateUuidV7 } from "@kopdes/shared/format";
import { isValidAnomalyTransition } from "@kopdes/shared/rules";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { enqueueComplianceRecalc } from "../../queues/index.ts";
import {
  createSignedDownloadToken,
  deleteUploadedFileSafe,
  isUploadedFileLike,
  readMultipartFormData,
  saveUploadedFile,
} from "../../storage/uploads.ts";
import { writeAuditTrail } from "../audit/service.ts";
import { resolveScopedKopdesReadCondition } from "../barang/helpers.ts";
import { calculateAndPersistCompliance } from "../kepatuhan/service.ts";
import { notifyPengurusForKopdes } from "../notifikasi/service.ts";

const ANOMALY_TABS = ["ALL", "HARGA", "ANGGARAN", "STOK", "BUKTI", "OVERRIDE"] as const;
type AnomalyTab = (typeof ANOMALY_TABS)[number];

export const ANOMALY_TAB_TYPES: Record<Exclude<AnomalyTab, "ALL">, readonly JenisAnomali[]> = {
  HARGA: ["HARGA_PASAR", "HARGA_HET", "MARGIN_TIPIS"],
  ANGGARAN: ["OVER_BUDGET", "PENGELUARAN_LUAR_RAB", "PENGELUARAN_BERULANG", "TRANSAKSI_BESAR"],
  STOK: ["STOK_NEGATIF", "SELISIH_OPNAME"],
  BUKTI: ["TANPA_BUKTI", "BUKTI_TIDAK_VALID"],
  OVERRIDE: ["OVERRIDE_HARGA_BERULANG"],
};

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD");

const listAnomaliQuerySchema = paginationQuerySchema.extend({
  tab: z.enum(ANOMALY_TABS).default("ALL"),
  jenis: z.enum(JENIS_ANOMALI_VALUES).optional(),
  keparahan: z.enum(TINGKAT_KEPARAHAN_VALUES).optional(),
  status: z.enum(STATUS_ANOMALI_VALUES).optional(),
  kopdes_id: uuidSchema.optional(),
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: z.string().trim().max(120).optional(),
});

const tindakLanjutSchema = z.object({
  status_baru: z.enum(STATUS_ANOMALI_VALUES),
  catatan: z
    .string()
    .trim()
    .min(5, "Catatan tindak lanjut wajib diisi minimal 5 karakter.")
    .max(2000),
  kesimpulan_akhir: z.string().trim().max(2000).nullable().optional(),
});

export const anomaliRoutes = new Elysia({
  prefix: "/anomali",
  detail: { tags: ["Anomali & Investigasi"] },
})
  .get("/ringkasan", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANOMALI");

    const kopdesIdParam =
      typeof query.kopdes_id === "string" && query.kopdes_id.trim()
        ? parseZod(uuidSchema, query.kopdes_id.trim())
        : undefined;
    const scopeCond = await resolveScopedKopdesReadCondition(user, kopdesIdParam, meta, "ANOMALI");
    const db = getInternalRwDb();

    const rows = await db
      .select({
        jenis: schema.anomali.jenis,
        keparahan: schema.anomali.keparahan,
        status: schema.anomali.status,
        total: count(),
      })
      .from(schema.anomali)
      .innerJoin(schema.kopdes, eq(schema.anomali.kopdesId, schema.kopdes.id))
      .where(scopeCond)
      .groupBy(schema.anomali.jenis, schema.anomali.keparahan, schema.anomali.status);

    const byTab: Record<AnomalyTab, number> = {
      ALL: 0,
      HARGA: 0,
      ANGGARAN: 0,
      STOK: 0,
      BUKTI: 0,
      OVERRIDE: 0,
    };
    const byStatus: Record<StatusAnomali, number> = {
      BARU: 0,
      DITINJAU: 0,
      DALAM_PEMERIKSAAN: 0,
      SELESAI_DIBENARKAN: 0,
      SELESAI_TERBUKTI: 0,
    };
    let terbukaTinggi = 0;
    let terbukaTotal = 0;

    for (const r of rows) {
      const n = Number(r.total);
      byTab.ALL += n;
      byStatus[r.status] += n;
      const isOpen =
        r.status === "BARU" || r.status === "DITINJAU" || r.status === "DALAM_PEMERIKSAAN";
      if (isOpen) {
        terbukaTotal += n;
        if (r.keparahan === "TINGGI") terbukaTinggi += n;
      }
      for (const tab of ["HARGA", "ANGGARAN", "STOK", "BUKTI", "OVERRIDE"] as const) {
        if (ANOMALY_TAB_TYPES[tab].includes(r.jenis)) {
          byTab[tab] += n;
          break;
        }
      }
    }

    return ok(
      {
        by_tab: byTab,
        by_status: byStatus,
        terbuka_total: terbukaTotal,
        terbuka_tinggi: terbukaTinggi,
        disclaimer: DISCLAIMER_HARGA_INDONESIA,
      },
      requestId,
    );
  })
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANOMALI");

    const q = parseZod(listAnomaliQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(user, q.kopdes_id, meta, "ANOMALI");
    const db = getInternalRwDb();

    const conditions = [scopeCond];
    if (q.tab !== "ALL") {
      conditions.push(inArray(schema.anomali.jenis, [...ANOMALY_TAB_TYPES[q.tab]]));
    }
    if (q.jenis) conditions.push(eq(schema.anomali.jenis, q.jenis));
    if (q.keparahan) conditions.push(eq(schema.anomali.keparahan, q.keparahan));
    if (q.status) conditions.push(eq(schema.anomali.status, q.status));
    if (q.provinsi_kode) conditions.push(eq(schema.kopdes.provinsiKode, q.provinsi_kode));
    if (q.kab_kota_kode) conditions.push(eq(schema.kopdes.kabKotaKode, q.kab_kota_kode));
    if (q.from) {
      conditions.push(gte(schema.anomali.waktuDeteksi, new Date(`${q.from}T00:00:00.000Z`)));
    }
    if (q.to) {
      conditions.push(lte(schema.anomali.waktuDeteksi, new Date(`${q.to}T23:59:59.999Z`)));
    }
    if (q.q) {
      const like = `%${q.q}%`;
      const cond = or(ilike(schema.anomali.judul, like), ilike(schema.kopdes.nama, like));
      if (cond) conditions.push(cond);
    }

    const whereClause = and(...conditions);
    const offset = (q.page - 1) * q.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.anomali)
      .innerJoin(schema.kopdes, eq(schema.anomali.kopdesId, schema.kopdes.id))
      .where(whereClause);

    const rows = await db
      .select({
        anomali: schema.anomali,
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
        kabKotaNama: schema.kopdes.kabKotaNama,
        provinsiNama: schema.kopdes.provinsiNama,
      })
      .from(schema.anomali)
      .innerJoin(schema.kopdes, eq(schema.anomali.kopdesId, schema.kopdes.id))
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN ${schema.anomali.status} IN ('BARU','DITINJAU','DALAM_PEMERIKSAAN') THEN 0 ELSE 1 END`,
        sql`CASE ${schema.anomali.keparahan} WHEN 'TINGGI' THEN 0 WHEN 'SEDANG' THEN 1 ELSE 2 END`,
        desc(schema.anomali.waktuDeteksi),
      )
      .limit(q.limit)
      .offset(offset);

    return ok(
      rows.map((r) => ({
        id: r.anomali.id,
        dedup_key: r.anomali.dedupKey,
        kopdes_id: r.anomali.kopdesId,
        kopdes_kode: r.kopdesKode,
        kopdes_nama: r.kopdesNama,
        kab_kota_nama: r.kabKotaNama,
        provinsi_nama: r.provinsiNama,
        jenis: r.anomali.jenis,
        keparahan: r.anomali.keparahan,
        referensi_tipe: r.anomali.referensiTipe,
        referensi_id: r.anomali.referensiId,
        judul: r.anomali.judul,
        nilai_terukur: r.anomali.nilaiTerukur !== null ? Number(r.anomali.nilaiTerukur) : null,
        nilai_pembanding:
          r.anomali.nilaiPembanding !== null ? Number(r.anomali.nilaiPembanding) : null,
        keandalan_rendah: r.anomali.keandalanRendah,
        metadata: r.anomali.metadata,
        status: r.anomali.status,
        kesimpulan_akhir: r.anomali.kesimpulanAkhir,
        ditutup_oleh: r.anomali.ditutupOleh,
        ditutup_pada: r.anomali.ditutupPada?.toISOString() ?? null,
        waktu_deteksi: r.anomali.waktuDeteksi.toISOString(),
        updated_at: r.anomali.updatedAt.toISOString(),
      })),
      requestId,
      buildPaginationMeta(q.page, q.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "ANOMALI", params.id);

    const anomaliId = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        anomali: schema.anomali,
        kopdes: schema.kopdes,
        ditutupOlehNama: schema.pengguna.nama,
      })
      .from(schema.anomali)
      .innerJoin(schema.kopdes, eq(schema.anomali.kopdesId, schema.kopdes.id))
      .leftJoin(schema.pengguna, eq(schema.anomali.ditutupOleh, schema.pengguna.id))
      .where(eq(schema.anomali.id, anomaliId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Temuan anomali tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "ANOMALI", found.anomali.id);

    // Ambil timeline tindak_lanjut
    const tlRows = await db
      .select({
        tl: schema.tindakLanjut,
        penggunaNama: schema.pengguna.nama,
        penggunaPeran: schema.pengguna.peran,
      })
      .from(schema.tindakLanjut)
      .innerJoin(schema.pengguna, eq(schema.tindakLanjut.penggunaId, schema.pengguna.id))
      .where(eq(schema.tindakLanjut.anomaliId, anomaliId))
      .orderBy(desc(schema.tindakLanjut.waktu));

    // Ambil bukti terkait jika referensi adalah PENGELUARAN / BUKTI_TRANSAKSI / PEMBELIAN
    let buktiTerkait: Array<{
      id: string;
      jenis: string;
      original_filename: string;
      mime_type: string;
      status_verifikasi: string;
      catatan_verifikasi: string | null;
      preview_url: string;
    }> = [];

    if (found.anomali.referensiTipe === "BUKTI_TRANSAKSI") {
      const bRows = await db
        .select()
        .from(schema.buktiTransaksi)
        .where(eq(schema.buktiTransaksi.id, found.anomali.referensiId));
      buktiTerkait = bRows.map((b) => ({
        id: b.id,
        jenis: b.jenis,
        original_filename: b.originalFilename,
        mime_type: b.mimeType,
        status_verifikasi: b.statusVerifikasi,
        catatan_verifikasi: b.catatanVerifikasi,
        preview_url: createSignedDownloadToken({
          storagePath: b.storagePath,
          userId: user.id,
          disposition: "inline",
          filename: b.originalFilename,
        }).url,
      }));
    } else if (found.anomali.referensiTipe === "PENGELUARAN") {
      const bRows = await db
        .select()
        .from(schema.buktiTransaksi)
        .where(eq(schema.buktiTransaksi.pengeluaranId, found.anomali.referensiId));
      buktiTerkait = bRows.map((b) => ({
        id: b.id,
        jenis: b.jenis,
        original_filename: b.originalFilename,
        mime_type: b.mimeType,
        status_verifikasi: b.statusVerifikasi,
        catatan_verifikasi: b.catatanVerifikasi,
        preview_url: createSignedDownloadToken({
          storagePath: b.storagePath,
          userId: user.id,
          disposition: "inline",
          filename: b.originalFilename,
        }).url,
      }));
    }

    // Ambil audit trail terkait (untuk PEMERINTAH saja, sesuai PRD §4.2)
    const auditRows =
      user.role === "PEMERINTAH"
        ? await db
            .select({
              audit: schema.auditTrail,
              penggunaNama: schema.pengguna.nama,
            })
            .from(schema.auditTrail)
            .leftJoin(schema.pengguna, eq(schema.auditTrail.penggunaId, schema.pengguna.id))
            .where(
              or(
                eq(schema.auditTrail.objekId, anomaliId),
                eq(schema.auditTrail.objekId, found.anomali.referensiId),
              ),
            )
            .orderBy(desc(schema.auditTrail.waktu))
            .limit(20)
        : [];

    return ok(
      {
        id: found.anomali.id,
        dedup_key: found.anomali.dedupKey,
        kopdes: {
          id: found.kopdes.id,
          kode: found.kopdes.kode,
          nama: found.kopdes.nama,
          kab_kota_nama: found.kopdes.kabKotaNama,
          provinsi_nama: found.kopdes.provinsiNama,
        },
        jenis: found.anomali.jenis,
        keparahan: found.anomali.keparahan,
        referensi_tipe: found.anomali.referensiTipe,
        referensi_id: found.anomali.referensiId,
        judul: found.anomali.judul,
        nilai_terukur:
          found.anomali.nilaiTerukur !== null ? Number(found.anomali.nilaiTerukur) : null,
        nilai_pembanding:
          found.anomali.nilaiPembanding !== null ? Number(found.anomali.nilaiPembanding) : null,
        keandalan_rendah: found.anomali.keandalanRendah,
        metadata: found.anomali.metadata,
        status: found.anomali.status,
        kesimpulan_akhir: found.anomali.kesimpulanAkhir,
        ditutup_oleh: found.anomali.ditutupOleh,
        ditutup_oleh_nama: found.ditutupOlehNama ?? null,
        ditutup_pada: found.anomali.ditutupPada?.toISOString() ?? null,
        waktu_deteksi: found.anomali.waktuDeteksi.toISOString(),
        updated_at: found.anomali.updatedAt.toISOString(),
        bukti_terkait: buktiTerkait,
        tindak_lanjut: tlRows.map((r) => ({
          id: r.tl.id,
          pengguna_id: r.tl.penggunaId,
          pengguna_nama: r.penggunaNama,
          pengguna_peran: r.penggunaPeran,
          status_sebelum: r.tl.statusSebelum,
          status_sesudah: r.tl.statusSesudah,
          catatan: r.tl.catatan,
          lampiran_nama: r.tl.lampiranNama,
          lampiran_mime: r.tl.lampiranMime,
          lampiran_url: r.tl.lampiranPath
            ? createSignedDownloadToken({
                storagePath: r.tl.lampiranPath,
                userId: user.id,
                disposition: "inline",
                filename: r.tl.lampiranNama ?? "lampiran",
              }).url
            : null,
          waktu: r.tl.waktu.toISOString(),
        })),
        audit_trail: auditRows.map((r) => ({
          id: r.audit.id,
          aksi: r.audit.aksi,
          objek_tipe: r.audit.objekTipe,
          objek_id: r.audit.objekId,
          pengguna_nama: r.penggunaNama ?? null,
          peran: r.audit.peran,
          nilai_sebelum: r.audit.nilaiSebelum,
          nilai_sesudah: r.audit.nilaiSesudah,
          waktu: r.audit.waktu.toISOString(),
        })),
        disclaimer: DISCLAIMER_HARGA_INDONESIA,
      },
      requestId,
    );
  })
  .post("/:id/tindak-lanjut", async ({ request, params, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    // Hanya PEMERINTAH yang dapat menindaklanjuti / mengubah status anomali (UC-19, PRD §4.2)
    await assertRole(user, ["PEMERINTAH"], meta, "ANOMALI", params.id);

    const anomaliId = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        anomali: schema.anomali,
        kopdes: schema.kopdes,
      })
      .from(schema.anomali)
      .innerJoin(schema.kopdes, eq(schema.anomali.kopdesId, schema.kopdes.id))
      .where(eq(schema.anomali.id, anomaliId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Temuan anomali tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "ANOMALI", found.anomali.id);

    // Mendukung JSON maupun multipart/form-data (untuk upload lampiran pemeriksaan <= 5 MB)
    const contentType = request.headers.get("content-type") ?? "";
    let rawPayload: Record<string, unknown>;
    let lampiranFile: Parameters<typeof saveUploadedFile>[0] | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await readMultipartFormData(request);
      rawPayload = {
        status_baru: formData.get("status_baru"),
        catatan: formData.get("catatan"),
        kesimpulan_akhir: formData.get("kesimpulan_akhir") || undefined,
      };
      const fileEntry = formData.get("lampiran");
      if (fileEntry && isUploadedFileLike(fileEntry) && fileEntry.size > 0) {
        lampiranFile = fileEntry;
      }
    } else {
      try {
        rawPayload = ((await request.json()) ?? {}) as Record<string, unknown>;
      } catch {
        throw new AppError(400, "BAD_REQUEST", "Format badan permintaan JSON tidak valid.");
      }
    }

    const input = parseZod(tindakLanjutSchema, rawPayload);

    // Validasi transisi status BR-09 -> 409 INVALID_STATE_TRANSITION
    if (!isValidAnomalyTransition(found.anomali.status, input.status_baru)) {
      throw new AppError(
        409,
        "INVALID_STATE_TRANSITION",
        `Transisi status anomali dari '${found.anomali.status}' ke '${input.status_baru}' tidak diizinkan.`,
      );
    }

    const isClosing =
      input.status_baru === "SELESAI_DIBENARKAN" || input.status_baru === "SELESAI_TERBUKTI";
    const trimmedConclusion = input.kesimpulan_akhir?.trim() ?? "";

    // Penutupan anomali wajib kesimpulan_akhir >= 10 karakter -> 422 CONCLUSION_REQUIRED (BR-09, FR-AUD-04)
    if (isClosing && trimmedConclusion.length < 10) {
      throw new AppError(
        422,
        "CONCLUSION_REQUIRED",
        "Kesimpulan akhir pemeriksaan wajib diisi minimal 10 karakter saat menutup temuan anomali.",
        {
          details: [
            {
              field: "kesimpulan_akhir",
              issue:
                "Minimal 10 karakter wajib diisi untuk status SELESAI_DIBENARKAN / SELESAI_TERBUKTI",
            },
          ],
        },
      );
    }

    const savedLampiran = lampiranFile
      ? await saveUploadedFile(lampiranFile, {
          kopdesId: found.kopdes.id,
          bucket: "evidence",
        })
      : null;

    const now = new Date();
    const metaObj = (found.anomali.metadata ?? {}) as Record<string, unknown>;
    const metaPeriode =
      typeof metaObj.periode === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(metaObj.periode)
        ? metaObj.periode
        : null;
    const compactDetect = formatDateCompactKopdes(
      found.anomali.waktuDeteksi,
      found.kopdes.zonaWaktu,
    );
    const periodeAnomali =
      metaPeriode ?? `${compactDetect.slice(0, 4)}-${compactDetect.slice(4, 6)}`;

    try {
      const outcome = await db.transaction(async (tx) => {
        const tlId = generateUuidV7(now.getTime());
        const [tlRow] = await tx
          .insert(schema.tindakLanjut)
          .values({
            id: tlId,
            anomaliId: found.anomali.id,
            penggunaId: user.id,
            statusSebelum: found.anomali.status,
            statusSesudah: input.status_baru,
            catatan: input.catatan,
            lampiranPath: savedLampiran?.storagePath ?? null,
            lampiranNama: savedLampiran?.originalFilename ?? null,
            lampiranMime: savedLampiran?.mimeType ?? null,
            waktu: now,
          })
          .returning();

        const [updatedAnomali] = await tx
          .update(schema.anomali)
          .set({
            status: input.status_baru,
            ...(isClosing
              ? {
                  kesimpulanAkhir: trimmedConclusion,
                  ditutupOleh: user.id,
                  ditutupPada: now,
                }
              : {}),
            updatedAt: now,
          })
          .where(eq(schema.anomali.id, found.anomali.id))
          .returning();

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: found.kopdes.id,
          aksi: "UPDATE",
          objekTipe: "ANOMALI",
          objekId: found.anomali.id,
          nilaiSebelum: { status: found.anomali.status },
          nilaiSesudah: {
            status: input.status_baru,
            tindak_lanjut_id: tlId,
            catatan: input.catatan,
            kesimpulan_akhir: isClosing ? trimmedConclusion : null,
            lampiran_nama: savedLampiran?.originalFilename ?? null,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        await notifyPengurusForKopdes(tx, {
          kopdesId: found.kopdes.id,
          anomaliId: found.anomali.id,
          tipe: isClosing ? "ANOMALI_SELESAI" : "ANOMALI_TINDAK_LANJUT",
          judul: `Pembaruan investigasi anomali: ${input.status_baru}`,
          pesan: isClosing
            ? `Temuan "${found.anomali.judul}" ditutup dengan status ${input.status_baru}. Kesimpulan: ${trimmedConclusion}`
            : `Status temuan "${found.anomali.judul}" diperbarui menjadi ${input.status_baru}. Catatan: ${input.catatan}`,
          now,
        });

        const compliance = await calculateAndPersistCompliance(tx, {
          kopdesId: found.kopdes.id,
          periode: periodeAnomali,
          now,
        });

        return { tlRow, updatedAnomali, compliance };
      });

      await enqueueComplianceRecalc(found.kopdes.id, periodeAnomali);

      set.status = 201;
      return ok(
        {
          id: outcome.tlRow?.id,
          anomali_id: found.anomali.id,
          status_sebelum: found.anomali.status,
          status_sesudah: outcome.updatedAnomali?.status ?? input.status_baru,
          catatan: input.catatan,
          kesimpulan_akhir: outcome.updatedAnomali?.kesimpulanAkhir ?? null,
          lampiran_nama: savedLampiran?.originalFilename ?? null,
          lampiran_url: savedLampiran
            ? createSignedDownloadToken({
                storagePath: savedLampiran.storagePath,
                userId: user.id,
                disposition: "inline",
                filename: savedLampiran.originalFilename,
              }).url
            : null,
          waktu: now.toISOString(),
          kepatuhan_terbaru: {
            periode: outcome.compliance.periode,
            skor_total: outcome.compliance.skor_total,
            skor_anomali: outcome.compliance.skor_anomali,
            kategori: outcome.compliance.kategori,
          },
        },
        requestId,
      );
    } catch (err) {
      if (savedLampiran) {
        await deleteUploadedFileSafe(savedLampiran.storagePath);
      }
      throw err;
    }
  });

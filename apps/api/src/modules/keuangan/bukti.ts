import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { JENIS_BUKTI_VALUES, STATUS_VERIFIKASI_VALUES } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq, gte, lte } from "drizzle-orm";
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
import { evaluateBuktiTidakValidAnomaly } from "../anomali/detector.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import { resolveScopedKopdesReadCondition } from "../barang/helpers.ts";
import { calculateAndPersistCompliance, currentPeriodeWib } from "../kepatuhan/service.ts";
import { notifyPengurusForKopdes } from "../notifikasi/service.ts";

const listBuktiQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  status_verifikasi: z.enum(STATUS_VERIFIKASI_VALUES).optional(),
  from: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal 'from' harus YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal 'to' harus YYYY-MM-DD")
    .optional(),
});

const verifikasiBuktiSchema = z
  .object({
    status_verifikasi: z.enum(["VALID", "TIDAK_VALID", "PERLU_KLARIFIKASI"]),
    catatan: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (v) =>
      v.status_verifikasi === "VALID" ||
      (typeof v.catatan === "string" && v.catatan.trim().length >= 5),
    {
      message:
        "Catatan verifikasi wajib diisi minimal 5 karakter untuk status TIDAK_VALID atau PERLU_KLARIFIKASI.",
      path: ["catatan"],
    },
  );

const uploadFieldsSchema = z
  .object({
    jenis: z.enum(JENIS_BUKTI_VALUES).default("NOTA"),
    pembelian_id: uuidSchema.optional(),
    pengeluaran_id: uuidSchema.optional(),
  })
  .refine((v) => Boolean(v.pembelian_id || v.pengeluaran_id), {
    message: "Minimal salah satu dari pembelian_id atau pengeluaran_id wajib diisi.",
    path: ["pembelian_id"],
  });

const downloadTokenBodySchema = z
  .object({
    disposition: z.enum(["inline", "attachment"]).default("inline"),
  })
  .optional();

/**
 * Endpoint unggah & signed-download bukti transaksi (nota pembelian POS / pengeluaran).
 * Disediakan sejak Phase 3 untuk mendukung `photo_upload_queue` POS tablet offline-first
 * (`ARCHITECTURE.md` §6, `API_CONTRACTS.md` §3.5). Endpoint keuangan lain masuk Phase 4.
 */
export const keuanganBuktiRoutes = new Elysia({
  prefix: "/keuangan",
  detail: { tags: ["Bukti Transaksi"] },
})
  .post("/bukti/upload", async ({ request, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS"], meta, "BUKTI_TRANSAKSI");

    if (!user.kopdesId) {
      throw new AppError(403, "FORBIDDEN_SCOPE", "Akun tidak terikat pada Kopdes.");
    }

    const formData = await readMultipartFormData(request);
    const fileEntry = formData.get("file");
    if (!isUploadedFileLike(fileEntry)) {
      throw new AppError(422, "VALIDATION_ERROR", "Berkas bukti transaksi (file) wajib diunggah.", {
        details: [{ field: "file", issue: "Field file tidak ditemukan pada form multipart" }],
      });
    }

    const rawJenis = formData.get("jenis");
    const rawPembelianId = formData.get("pembelian_id");
    const rawPengeluaranId = formData.get("pengeluaran_id");

    const fields = parseZod(uploadFieldsSchema, {
      jenis:
        typeof rawJenis === "string" && rawJenis.trim() ? rawJenis.trim().toUpperCase() : "NOTA",
      pembelian_id:
        typeof rawPembelianId === "string" && rawPembelianId.trim()
          ? rawPembelianId.trim()
          : undefined,
      pengeluaran_id:
        typeof rawPengeluaranId === "string" && rawPengeluaranId.trim()
          ? rawPengeluaranId.trim()
          : undefined,
    });

    // KASIR hanya berwenang mengunggah nota pembelian POS (PRD §4.2)
    if (user.role === "KASIR" && !fields.pembelian_id) {
      throw new AppError(
        403,
        "FORBIDDEN_ROLE",
        "Kasir hanya dapat mengunggah bukti nota untuk transaksi pembelian barang masuk.",
      );
    }

    const db = getInternalRwDb();
    let targetPembelianId: string | null = fields.pembelian_id ?? null;
    let targetPengeluaranId: string | null = fields.pengeluaran_id ?? null;

    if (targetPembelianId) {
      const [pembelianRow] = await db
        .select({
          pembelian: { id: schema.pembelian.id, kopdesId: schema.pembelian.kopdesId },
          kopdes: {
            id: schema.kopdes.id,
            provinsiKode: schema.kopdes.provinsiKode,
            kabKotaKode: schema.kopdes.kabKotaKode,
          },
        })
        .from(schema.pembelian)
        .innerJoin(schema.kopdes, eq(schema.pembelian.kopdesId, schema.kopdes.id))
        .where(eq(schema.pembelian.id, targetPembelianId))
        .limit(1);

      if (!pembelianRow) {
        throw new AppError(404, "NOT_FOUND", "Data pembelian barang masuk tidak ditemukan.");
      }
      await assertKopdesScope(
        user,
        pembelianRow.kopdes,
        meta,
        "BUKTI_TRANSAKSI",
        pembelianRow.pembelian.id,
      );

      // Hubungkan otomatis ke pengeluaran PEMBELIAN_BARANG terkait (BR-18, API_CONTRACTS §3.5)
      if (!targetPengeluaranId) {
        const [linkedPengeluaran] = await db
          .select({ id: schema.pengeluaran.id })
          .from(schema.pengeluaran)
          .where(
            and(
              eq(schema.pengeluaran.pembelianId, targetPembelianId),
              eq(schema.pengeluaran.entriKoreksi, false),
            ),
          )
          .limit(1);
        targetPengeluaranId = linkedPengeluaran?.id ?? null;
      }
    }

    if (targetPengeluaranId) {
      const [pengRow] = await db
        .select({
          id: schema.pengeluaran.id,
          kopdesId: schema.pengeluaran.kopdesId,
          pembelianId: schema.pengeluaran.pembelianId,
          kopdes: {
            id: schema.kopdes.id,
            provinsiKode: schema.kopdes.provinsiKode,
            kabKotaKode: schema.kopdes.kabKotaKode,
          },
        })
        .from(schema.pengeluaran)
        .innerJoin(schema.kopdes, eq(schema.pengeluaran.kopdesId, schema.kopdes.id))
        .where(eq(schema.pengeluaran.id, targetPengeluaranId))
        .limit(1);

      if (!pengRow) {
        throw new AppError(404, "NOT_FOUND", "Data pengeluaran terkait tidak ditemukan.");
      }
      await assertKopdesScope(user, pengRow.kopdes, meta, "BUKTI_TRANSAKSI", pengRow.id);

      if (targetPembelianId && pengRow.pembelianId && pengRow.pembelianId !== targetPembelianId) {
        throw new AppError(
          422,
          "VALIDATION_ERROR",
          "pengeluaran_id tidak terhubung dengan pembelian_id yang dikirim.",
        );
      }
      if (!targetPembelianId && pengRow.pembelianId) {
        targetPembelianId = pengRow.pembelianId;
      }
    }

    const saved = await saveUploadedFile(fileEntry, {
      kopdesId: user.kopdesId,
      bucket: "evidence",
    });

    try {
      const result = await db.transaction(async (tx) => {
        // Idempotensi retry upload foto dari POS (sha256 sama pada pembelian/pengeluaran sama)
        const existingCond = targetPembelianId
          ? and(
              eq(schema.buktiTransaksi.pembelianId, targetPembelianId),
              eq(schema.buktiTransaksi.sha256Checksum, saved.sha256Checksum),
            )
          : targetPengeluaranId
            ? and(
                eq(schema.buktiTransaksi.pengeluaranId, targetPengeluaranId),
                eq(schema.buktiTransaksi.sha256Checksum, saved.sha256Checksum),
              )
            : undefined;

        if (existingCond) {
          const [dup] = await tx.select().from(schema.buktiTransaksi).where(existingCond).limit(1);
          if (dup) {
            return { row: dup, duplicate: true };
          }
        }

        const now = new Date();
        const buktiId = generateUuidV7(now.getTime());
        const [inserted] = await tx
          .insert(schema.buktiTransaksi)
          .values({
            id: buktiId,
            kopdesId: user.kopdesId as string,
            pengeluaranId: targetPengeluaranId,
            pembelianId: targetPembelianId,
            jenis: fields.jenis,
            storagePath: saved.storagePath,
            originalFilename: saved.originalFilename,
            mimeType: saved.mimeType,
            sizeBytes: saved.sizeBytes,
            sha256Checksum: saved.sha256Checksum,
            statusVerifikasi: "BELUM_DIVERIFIKASI",
            diunggahOleh: user.id,
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan metadata bukti transaksi.");
        }

        if (targetPembelianId) {
          await tx
            .update(schema.pembelian)
            .set({ statusBukti: "LENGKAP" })
            .where(eq(schema.pembelian.id, targetPembelianId));
        }
        if (targetPengeluaranId) {
          await tx
            .update(schema.pengeluaran)
            .set({ statusBukti: "LENGKAP" })
            .where(eq(schema.pengeluaran.id, targetPengeluaranId));
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: user.kopdesId,
          aksi: "CREATE",
          objekTipe: "BUKTI_TRANSAKSI",
          objekId: buktiId,
          nilaiSesudah: {
            jenis: fields.jenis,
            pembelian_id: targetPembelianId,
            pengeluaran_id: targetPengeluaranId,
            mime_type: saved.mimeType,
            size_bytes: saved.sizeBytes,
            sha256_checksum: saved.sha256Checksum,
            original_filename: saved.originalFilename,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return { row: inserted, duplicate: false };
      });

      // Jika retry duplikat, hapus file fisik baru yang redundan
      if (result.duplicate) {
        await deleteUploadedFileSafe(saved.storagePath);
      }

      const signed = createSignedDownloadToken({
        storagePath: result.row.storagePath,
        userId: user.id,
        disposition: "inline",
        filename: result.row.originalFilename,
      });

      set.status = result.duplicate ? 200 : 201;
      return ok(
        {
          id: result.row.id,
          kopdes_id: result.row.kopdesId,
          pembelian_id: result.row.pembelianId,
          pengeluaran_id: result.row.pengeluaranId,
          jenis: result.row.jenis,
          original_filename: result.row.originalFilename,
          mime_type: result.row.mimeType,
          size_bytes: result.row.sizeBytes,
          sha256_checksum: result.row.sha256Checksum,
          status_verifikasi: result.row.statusVerifikasi,
          status_bukti: "LENGKAP" as const,
          duplicate: result.duplicate,
          preview_url: signed.url,
          preview_expires_at: signed.expires_at,
          created_at: result.row.createdAt.toISOString(),
        },
        requestId,
      );
    } catch (err) {
      await deleteUploadedFileSafe(saved.storagePath);
      throw err;
    }
  })
  .post("/bukti/:id/download-token", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "BUKTI_TRANSAKSI", params.id);

    const buktiId = parseZod(uuidSchema, params.id);
    const opts = parseZod(downloadTokenBodySchema, body ?? {});
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        bukti: schema.buktiTransaksi,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.buktiTransaksi)
      .innerJoin(schema.kopdes, eq(schema.buktiTransaksi.kopdesId, schema.kopdes.id))
      .where(eq(schema.buktiTransaksi.id, buktiId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Bukti transaksi tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "BUKTI_TRANSAKSI", found.bukti.id);

    if (user.role === "KASIR" && !found.bukti.pembelianId) {
      throw new AppError(
        403,
        "FORBIDDEN_ROLE",
        "Kasir hanya dapat mengunduh bukti nota pembelian barang masuk.",
      );
    }

    const signed = createSignedDownloadToken({
      storagePath: found.bukti.storagePath,
      userId: user.id,
      disposition: opts?.disposition ?? "inline",
      filename: found.bukti.originalFilename,
    });

    await db.transaction(async (tx) => {
      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: found.kopdes.id,
        aksi: "DOWNLOAD_EVIDENCE",
        objekTipe: "BUKTI_TRANSAKSI",
        objekId: found.bukti.id,
        nilaiSesudah: {
          pembelian_id: found.bukti.pembelianId,
          pengeluaran_id: found.bukti.pengeluaranId,
          disposition: opts?.disposition ?? "inline",
          expires_at: signed.expires_at,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    return ok({ url: signed.url, expires_at: signed.expires_at }, requestId);
  })
  .get("/bukti", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "BUKTI_TRANSAKSI");

    const q = parseZod(listBuktiQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      q.kopdes_id,
      meta,
      "BUKTI_TRANSAKSI",
    );
    const db = getInternalRwDb();

    const conditions = [scopeCond];
    if (q.status_verifikasi) {
      conditions.push(eq(schema.buktiTransaksi.statusVerifikasi, q.status_verifikasi));
    }
    if (q.from) {
      conditions.push(gte(schema.buktiTransaksi.createdAt, new Date(`${q.from}T00:00:00.000Z`)));
    }
    if (q.to) {
      conditions.push(lte(schema.buktiTransaksi.createdAt, new Date(`${q.to}T23:59:59.999Z`)));
    }

    const whereClause = and(...conditions);
    const offset = (q.page - 1) * q.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.buktiTransaksi)
      .innerJoin(schema.kopdes, eq(schema.buktiTransaksi.kopdesId, schema.kopdes.id))
      .where(whereClause);

    const rows = await db
      .select({
        bukti: schema.buktiTransaksi,
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
        kabKotaNama: schema.kopdes.kabKotaNama,
        provinsiNama: schema.kopdes.provinsiNama,
        pengeluaranKategori: schema.pengeluaran.kategori,
        pengeluaranNominal: schema.pengeluaran.nominal,
        pengeluaranTanggal: schema.pengeluaran.tanggal,
        pengeluaranPenerima: schema.pengeluaran.penerima,
        pengeluaranKeterangan: schema.pengeluaran.keterangan,
        pembelianNomor: schema.pembelian.nomorPembelian,
        diunggahOlehNama: schema.pengguna.nama,
      })
      .from(schema.buktiTransaksi)
      .innerJoin(schema.kopdes, eq(schema.buktiTransaksi.kopdesId, schema.kopdes.id))
      .innerJoin(schema.pengguna, eq(schema.buktiTransaksi.diunggahOleh, schema.pengguna.id))
      .leftJoin(schema.pengeluaran, eq(schema.buktiTransaksi.pengeluaranId, schema.pengeluaran.id))
      .leftJoin(schema.pembelian, eq(schema.buktiTransaksi.pembelianId, schema.pembelian.id))
      .where(whereClause)
      .orderBy(desc(schema.buktiTransaksi.createdAt))
      .limit(q.limit)
      .offset(offset);

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      aksi: "READ_FINANCIAL",
      objekTipe: "BUKTI_TRANSAKSI",
      nilaiSesudah: {
        status_verifikasi: q.status_verifikasi ?? null,
        returned: rows.length,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      rows.map((r) => ({
        id: r.bukti.id,
        kopdes_id: r.bukti.kopdesId,
        kopdes_kode: r.kopdesKode,
        kopdes_nama: r.kopdesNama,
        kab_kota_nama: r.kabKotaNama,
        provinsi_nama: r.provinsiNama,
        pengeluaran_id: r.bukti.pengeluaranId,
        pembelian_id: r.bukti.pembelianId,
        pembelian_nomor: r.pembelianNomor,
        pengeluaran: r.bukti.pengeluaranId
          ? {
              kategori: r.pengeluaranKategori,
              nominal: r.pengeluaranNominal,
              tanggal: r.pengeluaranTanggal,
              penerima: r.pengeluaranPenerima,
              keterangan: r.pengeluaranKeterangan,
            }
          : null,
        jenis: r.bukti.jenis,
        original_filename: r.bukti.originalFilename,
        mime_type: r.bukti.mimeType,
        size_bytes: r.bukti.sizeBytes,
        sha256_checksum: r.bukti.sha256Checksum,
        status_verifikasi: r.bukti.statusVerifikasi,
        diverifikasi_oleh: r.bukti.diverifikasiOleh,
        catatan_verifikasi: r.bukti.catatanVerifikasi,
        waktu_verifikasi: r.bukti.waktuVerifikasi?.toISOString() ?? null,
        diunggah_oleh: r.bukti.diunggahOleh,
        diunggah_oleh_nama: r.diunggahOlehNama,
        created_at: r.bukti.createdAt.toISOString(),
      })),
      requestId,
      buildPaginationMeta(q.page, q.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .patch("/bukti/:id/verifikasi", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PEMERINTAH"], meta, "BUKTI_TRANSAKSI", params.id);

    const buktiId = parseZod(uuidSchema, params.id);
    const input = parseZod(verifikasiBuktiSchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        bukti: schema.buktiTransaksi,
        kopdes: schema.kopdes,
        pengeluaran: {
          id: schema.pengeluaran.id,
          tanggal: schema.pengeluaran.tanggal,
          nominal: schema.pengeluaran.nominal,
        },
      })
      .from(schema.buktiTransaksi)
      .innerJoin(schema.kopdes, eq(schema.buktiTransaksi.kopdesId, schema.kopdes.id))
      .leftJoin(schema.pengeluaran, eq(schema.buktiTransaksi.pengeluaranId, schema.pengeluaran.id))
      .where(eq(schema.buktiTransaksi.id, buktiId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Bukti transaksi tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "BUKTI_TRANSAKSI", found.bukti.id);

    const now = new Date();
    const catatanTrimmed = input.catatan?.trim() || null;
    const periode = found.pengeluaran?.tanggal
      ? found.pengeluaran.tanggal.slice(0, 7)
      : currentPeriodeWib(now);

    const outcome = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(schema.buktiTransaksi)
        .set({
          statusVerifikasi: input.status_verifikasi,
          diverifikasiOleh: user.id,
          catatanVerifikasi: catatanTrimmed,
          waktuVerifikasi: now,
        })
        .where(eq(schema.buktiTransaksi.id, buktiId))
        .returning();

      if (!updated) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui status verifikasi bukti.");
      }

      let anomaliId: string | null = null;
      if (input.status_verifikasi === "TIDAK_VALID") {
        // FR-PMT-03: Otomatis buat anomali BUKTI_TIDAK_VALID (TINGGI) + notif PENGURUS & PEMERINTAH
        const anomRes = await evaluateBuktiTidakValidAnomaly(tx, {
          kopdes: found.kopdes,
          buktiRow: updated,
          catatan: catatanTrimmed ?? "Bukti transaksi dinyatakan tidak valid oleh Pemerintah.",
          diverifikasiOleh: user.id,
          nominalPengeluaran: found.pengeluaran?.nominal ?? null,
          periode,
          now,
        });
        anomaliId = anomRes.id;
      } else if (input.status_verifikasi === "PERLU_KLARIFIKASI") {
        await notifyPengurusForKopdes(tx, {
          kopdesId: found.kopdes.id,
          tipe: "BUKTI_KLARIFIKASI",
          judul: `Bukti transaksi '${updated.originalFilename}' perlu klarifikasi`,
          pesan: catatanTrimmed ?? "Pemerintah meminta klarifikasi atas bukti transaksi ini.",
          now,
        });
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: found.kopdes.id,
        aksi: "VERIFY",
        objekTipe: "BUKTI_TRANSAKSI",
        objekId: updated.id,
        nilaiSebelum: {
          status_verifikasi: found.bukti.statusVerifikasi,
          catatan_verifikasi: found.bukti.catatanVerifikasi,
        },
        nilaiSesudah: {
          status_verifikasi: updated.statusVerifikasi,
          catatan_verifikasi: updated.catatanVerifikasi,
          anomali_id: anomaliId,
        },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      const compliance = await calculateAndPersistCompliance(tx, {
        kopdesId: found.kopdes.id,
        periode,
        now,
      });

      return { updated, anomaliId, compliance };
    });

    await enqueueComplianceRecalc(found.kopdes.id, periode);

    return ok(
      {
        id: outcome.updated.id,
        kopdes_id: outcome.updated.kopdesId,
        pengeluaran_id: outcome.updated.pengeluaranId,
        pembelian_id: outcome.updated.pembelianId,
        status_verifikasi: outcome.updated.statusVerifikasi,
        catatan_verifikasi: outcome.updated.catatanVerifikasi,
        diverifikasi_oleh: outcome.updated.diverifikasiOleh,
        waktu_verifikasi: outcome.updated.waktuVerifikasi?.toISOString() ?? null,
        anomali_id: outcome.anomaliId,
        kepatuhan_terbaru: {
          periode: outcome.compliance.periode,
          skor_total: outcome.compliance.skor_total,
          skor_bukti: outcome.compliance.skor_bukti,
          skor_anomali: outcome.compliance.skor_anomali,
          kategori: outcome.compliance.kategori,
        },
      },
      requestId,
    );
  });

import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { ALLOWED_IMAGE_MIMES } from "@kopdes/shared/constants";
import { generateUuidV7 } from "@kopdes/shared/format";
import { hitungPromoGrosir } from "@kopdes/shared/rules";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { env } from "../../lib/env.ts";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import {
  deleteUploadedFileSafe,
  extractPublicAssetStoragePath,
  isUploadedFileLike,
  readMultipartFormData,
  saveUploadedFile,
} from "../../storage/uploads.ts";
import { writeAuditTrail } from "../audit/service.ts";
import { recomputeBarangPriceComparison } from "../harga/comparison.ts";
import {
  assertNoForeignKopdesIdInBody,
  booleanQuerySchema,
  computeStokStatus,
  formatNumeric3,
  formatNumeric4,
  getOwnKopdesOrThrow,
  resolveScopedKopdesReadCondition,
  round3,
} from "./helpers.ts";
import { importBarangFromCsv } from "./import-csv.ts";

const listBarangQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  kategori: z.string().trim().max(64).optional(),
  teregulasi: booleanQuerySchema,
  aktif: booleanQuerySchema,
  stok_rendah: booleanQuerySchema,
  is_quick_sku: booleanQuerySchema,
  q: z.string().trim().max(120).optional(),
});

const optionalNullableBarcode = z
  .union([
    z
      .string()
      .trim()
      .max(64, "Barcode maksimal 64 karakter")
      .refine((v) => v === "" || /^[A-Za-z0-9._-]{3,64}$/.test(v), {
        message: "Barcode harus 3–64 karakter alfanumerik (atau kosong)",
      }),
    z.null(),
  ])
  .transform((v) => (v === "" || v === null ? null : v))
  .optional();

const createBarangSchema = z.object({
  kode_sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      /^[A-Z0-9._-]{2,40}$/,
      "Kode SKU harus 2–40 karakter huruf kapital, angka, ., _, atau -",
    ),
  barcode: optionalNullableBarcode,
  nama: z.string().trim().min(2, "Nama barang minimal 2 karakter").max(160),
  kategori: z.string().trim().min(2, "Kategori minimal 2 karakter").max(64),
  satuan: z.string().trim().min(1, "Satuan wajib diisi").max(24),
  faktor_konversi_satuan: z.coerce
    .number()
    .positive("Faktor konversi satuan harus lebih dari 0")
    .max(100_000, "Faktor konversi terlalu besar")
    .default(1),
  harga_beli: z.coerce
    .number()
    .int("Harga beli harus bilangan bulat Rupiah")
    .min(0, "Harga beli tidak boleh negatif")
    .max(1_000_000_000, "Nominal harga beli terlalu besar"),
  harga_jual: z.coerce
    .number()
    .int("Harga jual harus bilangan bulat Rupiah")
    .positive("Harga jual harus lebih besar dari Rp0")
    .max(1_000_000_000, "Nominal harga jual terlalu besar"),
  teregulasi: z.boolean().default(false),
  kena_ppn: z.boolean().default(false),
  tarif_ppn_persen: z.coerce.number().min(0).max(100).optional(),
  stok_minimum: z.coerce
    .number()
    .min(0, "Stok minimum tidak boleh negatif")
    .max(999_999_999)
    .default(5),
  stok_awal: z.coerce.number().min(0, "Stok awal tidak boleh negatif").max(999_999_999).default(0),
  komoditas_referensi_id: z
    .union([uuidSchema, z.literal(""), z.null()])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  is_quick_sku: z.boolean().default(false),
});

const patchBarangSchema = z.object({
  kode_sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9._-]{2,40}$/, "Kode SKU harus 2–40 karakter huruf kapital, angka, ., _, atau -")
    .optional(),
  barcode: optionalNullableBarcode,
  nama: z.string().trim().min(2).max(160).optional(),
  kategori: z.string().trim().min(2).max(64).optional(),
  satuan: z.string().trim().min(1).max(24).optional(),
  faktor_konversi_satuan: z.coerce.number().positive().max(100_000).optional(),
  harga_beli: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  harga_jual: z.coerce.number().int().positive().max(1_000_000_000).optional(),
  alasan_perubahan_harga: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  teregulasi: z.boolean().optional(),
  kena_ppn: z.boolean().optional(),
  tarif_ppn_persen: z.coerce.number().min(0).max(100).optional(),
  stok_minimum: z.coerce.number().min(0).max(999_999_999).optional(),
  komoditas_referensi_id: z
    .union([uuidSchema, z.literal(""), z.null()])
    .transform((v) => (v === "" ? null : v))
    .optional(),
  is_quick_sku: z.boolean().optional(),
  aktif: z.boolean().optional(),
});

function toBarangBaseDto(row: typeof schema.barang.$inferSelect) {
  return {
    id: row.id,
    kopdes_id: row.kopdesId,
    kode_sku: row.kodeSku,
    barcode: row.barcode,
    nama: row.nama,
    kategori: row.kategori,
    satuan: row.satuan,
    faktor_konversi_satuan: Number(row.faktorKonversiSatuan),
    harga_beli: row.hargaBeli,
    harga_jual: row.hargaJual,
    teregulasi: row.teregulasi,
    kena_ppn: row.kenaPpn,
    tarif_ppn_persen: Number(row.tarifPpnPersen),
    stok_minimum: Number(row.stokMinimum),
    komoditas_referensi_id: row.komoditasReferensiId,
    foto_url: row.fotoUrl,
    is_quick_sku: row.isQuickSku,
    aktif: row.aktif,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapBarangUniqueError(err: unknown, kodeSku?: string, barcode?: string | null): never {
  const dup = isPgUniqueViolation(err);
  if (dup.isDuplicate) {
    const isBarcode = dup.constraint?.includes("barcode");
    throw new AppError(
      409,
      "DUPLICATE_RESOURCE",
      isBarcode
        ? `Barcode '${barcode ?? ""}' sudah digunakan oleh barang lain di Kopdes ini.`
        : `Kode SKU '${kodeSku ?? ""}' sudah terdaftar di Kopdes ini.`,
      {
        details: [
          {
            field: isBarcode ? "barcode" : "kode_sku",
            issue: isBarcode ? "Barcode sudah digunakan di Kopdes ini" : "Kode SKU sudah digunakan",
          },
        ],
      },
    );
  }
  throw err;
}

export const barangRoutes = new Elysia({ prefix: "/barang", detail: { tags: ["Barang"] } })
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "BARANG");

    const params = parseZod(listBarangQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      params.kopdes_id,
      meta,
      "BARANG",
    );

    const conditions = [scopeCond];
    if (params.kategori) {
      conditions.push(eq(schema.barang.kategori, params.kategori));
    }
    if (params.teregulasi !== undefined) {
      conditions.push(eq(schema.barang.teregulasi, params.teregulasi));
    }
    if (params.aktif !== undefined) {
      conditions.push(eq(schema.barang.aktif, params.aktif));
    }
    if (params.is_quick_sku !== undefined) {
      conditions.push(eq(schema.barang.isQuickSku, params.is_quick_sku));
    }
    if (params.stok_rendah === true) {
      conditions.push(sql`COALESCE(${schema.stok.saldo}, 0) <= ${schema.barang.stokMinimum}`);
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const searchCond = or(
        ilike(schema.barang.nama, like),
        ilike(schema.barang.kodeSku, like),
        ilike(schema.barang.barcode, like),
      );
      if (searchCond) conditions.push(searchCond);
    }

    const db = getInternalRwDb();
    const whereClause = and(...conditions);
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
      .where(whereClause);

    const rows = await db
      .select({
        barang: schema.barang,
        kopdesNama: schema.kopdes.nama,
        kopdesKode: schema.kopdes.kode,
        saldo: schema.stok.saldo,
        stokUpdatedAt: schema.stok.updatedAt,
        komoditasKode: schema.komoditasReferensi.kode,
        komoditasNama: schema.komoditasReferensi.namaBaku,
        satuanBaku: schema.komoditasReferensi.satuanBaku,
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
      .leftJoin(
        schema.komoditasReferensi,
        eq(schema.barang.komoditasReferensiId, schema.komoditasReferensi.id),
      )
      .where(whereClause)
      .orderBy(asc(schema.barang.kategori), asc(schema.barang.nama))
      .limit(params.limit)
      .offset(offset);

    const promoCountMap = new Map<string, number>();
    if (rows.length > 0) {
      const barangIds = rows.map((r) => r.barang.id);
      const promoCounts = await db
        .select({
          barangId: schema.promoBarang.barangId,
          total: count(),
        })
        .from(schema.promoBarang)
        .where(
          and(inArray(schema.promoBarang.barangId, barangIds), eq(schema.promoBarang.aktif, true)),
        )
        .groupBy(schema.promoBarang.barangId);

      for (const pc of promoCounts) {
        promoCountMap.set(pc.barangId, Number(pc.total));
      }
    }

    return ok(
      rows.map((r) => {
        const saldoNum = Number(r.saldo ?? 0);
        const minNum = Number(r.barang.stokMinimum);
        return {
          ...toBarangBaseDto(r.barang),
          kopdes_kode: r.kopdesKode,
          kopdes_nama: r.kopdesNama,
          stok_saldo: saldoNum,
          stok_status: computeStokStatus(saldoNum, minNum),
          stok_updated_at: r.stokUpdatedAt?.toISOString() ?? r.barang.updatedAt.toISOString(),
          promo_aktif_count: promoCountMap.get(r.barang.id) ?? 0,
          komoditas_referensi: r.komoditasKode
            ? {
                id: r.barang.komoditasReferensiId,
                kode: r.komoditasKode,
                nama_baku: r.komoditasNama,
                satuan_baku: r.satuanBaku,
              }
            : null,
        };
      }),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "BARANG");
    await assertNoForeignKopdesIdInBody(user, body, meta, "BARANG");

    const input = parseZod(createBarangSchema, body);
    const kopdesRow = await getOwnKopdesOrThrow(user);
    const db = getInternalRwDb();

    if (input.komoditas_referensi_id) {
      const [kom] = await db
        .select({ id: schema.komoditasReferensi.id })
        .from(schema.komoditasReferensi)
        .where(eq(schema.komoditasReferensi.id, input.komoditas_referensi_id))
        .limit(1);
      if (!kom) {
        throw new AppError(422, "VALIDATION_ERROR", "Komoditas referensi tidak ditemukan.", {
          details: [{ field: "komoditas_referensi_id", issue: "Komoditas tidak valid" }],
        });
      }
    }

    const effectiveTarifPpn = input.kena_ppn ? (input.tarif_ppn_persen ?? 11) : 0;
    const stokAwal = round3(input.stok_awal);
    const stokAwalStr = formatNumeric3(stokAwal);
    const now = new Date();
    const id = generateUuidV7(now.getTime());

    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.barang)
          .values({
            id,
            kopdesId: kopdesRow.id,
            kodeSku: input.kode_sku,
            barcode: input.barcode ?? null,
            nama: input.nama,
            kategori: input.kategori,
            satuan: input.satuan,
            faktorKonversiSatuan: formatNumeric4(input.faktor_konversi_satuan),
            hargaBeli: input.harga_beli,
            hargaJual: input.harga_jual,
            teregulasi: input.teregulasi,
            kenaPpn: input.kena_ppn,
            tarifPpnPersen: effectiveTarifPpn.toFixed(2),
            stokMinimum: formatNumeric3(input.stok_minimum),
            komoditasReferensiId: input.komoditas_referensi_id ?? null,
            isQuickSku: input.is_quick_sku,
            aktif: true,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan data barang.");
        }

        // Auto-init tabel stok (1:1 dengan barang)
        await tx.insert(schema.stok).values({
          barangId: inserted.id,
          kopdesId: kopdesRow.id,
          saldo: stokAwalStr,
          updatedAt: now,
        });

        // Catat mutasi stok awal bila stok_awal > 0 agar riwayat rekonsiliasi lengkap
        if (stokAwal > 0) {
          await tx.insert(schema.mutasiStok).values({
            id: generateUuidV7(now.getTime()),
            kopdesId: kopdesRow.id,
            barangId: inserted.id,
            jenis: "PENYESUAIAN_MANUAL",
            jumlahDelta: stokAwalStr,
            saldoSesudah: stokAwalStr,
            referensiTipe: "MANUAL",
            referensiId: inserted.id,
            alasan: "Stok awal saat pendaftaran master barang",
            dibuatOleh: user.id,
            waktu: now,
          });
        }

        // Hitung snapshot perbandingan harga awal jika terpetakan ke komoditas referensi
        if (inserted.komoditasReferensiId) {
          await recomputeBarangPriceComparison(tx, inserted, kopdesRow, now);
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: kopdesRow.id,
          aksi: "CREATE",
          objekTipe: "BARANG",
          objekId: inserted.id,
          nilaiSesudah: {
            ...toBarangBaseDto(inserted),
            stok_awal: stokAwal,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return inserted;
      });

      set.status = 201;
      return ok(
        {
          ...toBarangBaseDto(created),
          stok_saldo: stokAwal,
          stok_status: computeStokStatus(stokAwal, Number(created.stokMinimum)),
          stok_updated_at: now.toISOString(),
        },
        requestId,
      );
    } catch (err) {
      mapBarangUniqueError(err, input.kode_sku, input.barcode);
    }
  })
  .post(
    "/import-csv",
    async ({ request }) => {
      const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
      const meta = extractRequestMeta(request, requestId);
      const user = await requireAuth(request);
      await assertRole(user, ["PENGURUS"], meta, "BARANG");

      const kopdesRow = await getOwnKopdesOrThrow(user);
      const formData = await readMultipartFormData(request);
      const fileEntry = formData.get("file");

      if (!isUploadedFileLike(fileEntry)) {
        throw new AppError(
          422,
          "VALIDATION_ERROR",
          "Berkas CSV wajib diunggah pada field 'file'.",
          {
            details: [{ field: "file", issue: "Berkas CSV wajib dipilih" }],
          },
        );
      }

      if (fileEntry.size > env.maxUploadBytes) {
        throw new AppError(
          413,
          "FILE_TOO_LARGE",
          `Ukuran berkas CSV melebihi batas maksimal ${Math.round(env.maxUploadBytes / (1024 * 1024))} MB.`,
        );
      }

      if (fileEntry.size === 0) {
        throw new AppError(422, "VALIDATION_ERROR", "Berkas CSV kosong.", {
          details: [{ field: "file", issue: "Berkas tidak boleh kosong" }],
        });
      }

      const fileBytes = new Uint8Array(await fileEntry.arrayBuffer());
      const db = getInternalRwDb();
      const now = new Date();
      const result = await importBarangFromCsv(db, {
        fileBytes,
        kopdes: kopdesRow,
        userId: user.id,
        now,
      });

      await db.transaction(async (tx) => {
        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: kopdesRow.id,
          aksi: "CREATE",
          objekTipe: "BARANG_IMPORT_CSV",
          objekId: generateUuidV7(now.getTime()),
          nilaiSesudah: {
            file_name: fileEntry.name || "barang.csv",
            total_rows: result.total_rows,
            imported: result.imported,
            skipped: result.skipped,
            imported_skus_sample: result.imported_skus.slice(0, 20),
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      });

      return ok(result, requestId);
    },
    { parse: "none" },
  )
  .get("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "BARANG", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [row] = await db
      .select({
        barang: schema.barang,
        kopdes: {
          id: schema.kopdes.id,
          kode: schema.kopdes.kode,
          nama: schema.kopdes.nama,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
        saldo: schema.stok.saldo,
        stokUpdatedAt: schema.stok.updatedAt,
        komoditasKode: schema.komoditasReferensi.kode,
        komoditasNama: schema.komoditasReferensi.namaBaku,
        satuanBaku: schema.komoditasReferensi.satuanBaku,
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
      .leftJoin(
        schema.komoditasReferensi,
        eq(schema.barang.komoditasReferensiId, schema.komoditasReferensi.id),
      )
      .where(eq(schema.barang.id, id))
      .limit(1);

    if (!row) {
      throw new AppError(404, "NOT_FOUND", "Barang tidak ditemukan.");
    }

    await assertKopdesScope(user, row.kopdes, meta, "BARANG", row.barang.id);

    const [promos, riwayat, [latestComparison]] = await Promise.all([
      db
        .select()
        .from(schema.promoBarang)
        .where(eq(schema.promoBarang.barangId, row.barang.id))
        .orderBy(desc(schema.promoBarang.aktif), asc(schema.promoBarang.minQty)),
      db
        .select({
          item: schema.riwayatHargaBarang,
          diubahOlehNama: schema.pengguna.nama,
        })
        .from(schema.riwayatHargaBarang)
        .innerJoin(schema.pengguna, eq(schema.riwayatHargaBarang.diubahOleh, schema.pengguna.id))
        .where(eq(schema.riwayatHargaBarang.barangId, row.barang.id))
        .orderBy(desc(schema.riwayatHargaBarang.waktu))
        .limit(50),
      db
        .select()
        .from(schema.perbandinganHarga)
        .where(eq(schema.perbandinganHarga.barangId, row.barang.id))
        .orderBy(desc(schema.perbandinganHarga.tanggal))
        .limit(1),
    ]);

    const now = new Date();
    const saldoNum = Number(row.saldo ?? 0);
    const minNum = Number(row.barang.stokMinimum);

    const promoAktif = promos
      .filter((p) => {
        if (!p.aktif || row.barang.teregulasi) return false;
        if (now < p.berlakuMulai) return false;
        if (p.berlakuSelesai !== null && now > p.berlakuSelesai) return false;
        return true;
      })
      .map((p) => {
        const evalRes = hitungPromoGrosir({
          hargaStandar: row.barang.hargaJual,
          jumlah: Number(p.minQty),
          teregulasi: row.barang.teregulasi,
          satuan: row.barang.satuan,
          promos: [
            {
              id: p.id,
              namaLabel: p.namaLabel,
              jenis: p.jenis,
              minQty: Number(p.minQty),
              nilai: p.nilai,
              berlakuMulai: p.berlakuMulai,
              berlakuSelesai: p.berlakuSelesai,
              aktif: p.aktif,
            },
          ],
          now,
        });
        return {
          id: p.id,
          nama_label: p.namaLabel,
          jenis: p.jenis,
          min_qty: Number(p.minQty),
          nilai: p.nilai,
          harga_efektif_satuan: evalRes.hargaFinalSatuan,
          diskon_satuan: evalRes.diskonSatuan,
          berlaku_mulai: p.berlakuMulai.toISOString(),
          berlaku_selesai: p.berlakuSelesai?.toISOString() ?? null,
          aktif: p.aktif,
        };
      });

    return ok(
      {
        ...toBarangBaseDto(row.barang),
        kopdes_kode: row.kopdes.kode,
        kopdes_nama: row.kopdes.nama,
        stok_saldo: saldoNum,
        stok_status: computeStokStatus(saldoNum, minNum),
        stok_updated_at: row.stokUpdatedAt?.toISOString() ?? row.barang.updatedAt.toISOString(),
        komoditas_referensi: row.komoditasKode
          ? {
              id: row.barang.komoditasReferensiId,
              kode: row.komoditasKode,
              nama_baku: row.komoditasNama,
              satuan_baku: row.satuanBaku,
            }
          : null,
        promo_aktif: promoAktif,
        riwayat_harga: riwayat.map((h) => ({
          id: h.item.id,
          harga_lama: h.item.hargaLama,
          harga_baru: h.item.hargaBaru,
          selisih: h.item.hargaBaru - h.item.hargaLama,
          alasan: h.item.alasan,
          diubah_oleh: h.item.diubahOleh,
          diubah_oleh_nama: h.diubahOlehNama,
          waktu: h.item.waktu.toISOString(),
        })),
        perbandingan_terkini: latestComparison
          ? {
              tanggal: latestComparison.tanggal,
              harga_kopdes_baku: latestComparison.hargaKopdesBaku,
              harga_pasar: latestComparison.hargaPasar,
              harga_acuan: latestComparison.hargaAcuan,
              selisih_pasar_nominal: latestComparison.selisihPasarNominal,
              selisih_pasar_persen:
                latestComparison.selisihPasarPersen !== null
                  ? Number(latestComparison.selisihPasarPersen)
                  : null,
              selisih_acuan_nominal: latestComparison.selisihAcuanNominal,
              selisih_acuan_persen:
                latestComparison.selisihAcuanPersen !== null
                  ? Number(latestComparison.selisihAcuanPersen)
                  : null,
              status_kewajaran: latestComparison.statusKewajaran,
              is_stale: latestComparison.isStale,
              waktu_pembaruan: latestComparison.waktuPembaruan.toISOString(),
            }
          : null,
      },
      requestId,
    );
  })
  .patch("/:id", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "BARANG", params.id);
    await assertNoForeignKopdesIdInBody(user, body, meta, "BARANG");

    const id = parseZod(uuidSchema, params.id);
    const input = parseZod(patchBarangSchema, body);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        barang: schema.barang,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
          zonaWaktu: schema.kopdes.zonaWaktu,
        },
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .where(eq(schema.barang.id, id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Barang tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "BARANG", found.barang.id);
    const existing = found.barang;

    if (input.komoditas_referensi_id) {
      const [kom] = await db
        .select({ id: schema.komoditasReferensi.id })
        .from(schema.komoditasReferensi)
        .where(eq(schema.komoditasReferensi.id, input.komoditas_referensi_id))
        .limit(1);
      if (!kom) {
        throw new AppError(422, "VALIDATION_ERROR", "Komoditas referensi tidak ditemukan.", {
          details: [{ field: "komoditas_referensi_id", issue: "Komoditas tidak valid" }],
        });
      }
    }

    const nextKenaPpn = input.kena_ppn ?? existing.kenaPpn;
    const nextTarifPpn = nextKenaPpn
      ? (input.tarif_ppn_persen ??
        (Number(existing.tarifPpnPersen) > 0 ? Number(existing.tarifPpnPersen) : 11))
      : 0;
    const nextTeregulasi = input.teregulasi ?? existing.teregulasi;
    const nextHargaJual = input.harga_jual ?? existing.hargaJual;
    const priceChanged = nextHargaJual !== existing.hargaJual;
    const nextKomoditasId =
      input.komoditas_referensi_id !== undefined
        ? input.komoditas_referensi_id
        : existing.komoditasReferensiId;
    const shouldRecomputePrice =
      priceChanged ||
      nextKomoditasId !== existing.komoditasReferensiId ||
      nextTeregulasi !== existing.teregulasi ||
      (input.faktor_konversi_satuan !== undefined &&
        formatNumeric4(input.faktor_konversi_satuan) !== existing.faktorKonversiSatuan);
    const isSoftDelete = existing.aktif && input.aktif === false;
    const now = new Date();

    try {
      const { updated, deactivatedPromoCount } = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(schema.barang)
          .set({
            kodeSku: input.kode_sku ?? existing.kodeSku,
            barcode: input.barcode !== undefined ? input.barcode : existing.barcode,
            nama: input.nama ?? existing.nama,
            kategori: input.kategori ?? existing.kategori,
            satuan: input.satuan ?? existing.satuan,
            faktorKonversiSatuan:
              input.faktor_konversi_satuan !== undefined
                ? formatNumeric4(input.faktor_konversi_satuan)
                : existing.faktorKonversiSatuan,
            hargaBeli: input.harga_beli ?? existing.hargaBeli,
            hargaJual: nextHargaJual,
            teregulasi: nextTeregulasi,
            kenaPpn: nextKenaPpn,
            tarifPpnPersen: nextTarifPpn.toFixed(2),
            stokMinimum:
              input.stok_minimum !== undefined
                ? formatNumeric3(input.stok_minimum)
                : existing.stokMinimum,
            komoditasReferensiId: nextKomoditasId,
            isQuickSku: input.is_quick_sku ?? existing.isQuickSku,
            aktif: input.aktif ?? existing.aktif,
            updatedAt: now,
          })
          .where(eq(schema.barang.id, existing.id))
          .returning();

        if (!row) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui data barang.");
        }

        // BR-17: Jika barang diubah menjadi teregulasi (HET), nonaktifkan seluruh promo aktifnya
        let deactivated = 0;
        if (!existing.teregulasi && nextTeregulasi) {
          const disabledPromos = await tx
            .update(schema.promoBarang)
            .set({ aktif: false, updatedAt: now })
            .where(
              and(eq(schema.promoBarang.barangId, existing.id), eq(schema.promoBarang.aktif, true)),
            )
            .returning({ id: schema.promoBarang.id });
          deactivated = disabledPromos.length;
        }

        // FR-BRG-02: Auto-tulis riwayat_harga_barang setiap kali harga_jual berubah
        if (priceChanged) {
          await tx.insert(schema.riwayatHargaBarang).values({
            id: generateUuidV7(now.getTime()),
            barangId: existing.id,
            kopdesId: existing.kopdesId,
            hargaLama: existing.hargaJual,
            hargaBaru: nextHargaJual,
            alasan: input.alasan_perubahan_harga ?? null,
            diubahOleh: user.id,
            waktu: now,
          });
        }

        if (shouldRecomputePrice && row.komoditasReferensiId) {
          await recomputeBarangPriceComparison(tx, row, found.kopdes, now);
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: row.kopdesId,
          aksi: isSoftDelete ? "SOFT_DELETE" : "UPDATE",
          objekTipe: "BARANG",
          objekId: row.id,
          nilaiSebelum: toBarangBaseDto(existing),
          nilaiSesudah: {
            ...toBarangBaseDto(row),
            ...(priceChanged && input.alasan_perubahan_harga
              ? { alasan_perubahan_harga: input.alasan_perubahan_harga }
              : {}),
            ...(deactivated > 0 ? { deactivated_promo_count: deactivated } : {}),
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return { updated: row, deactivatedPromoCount: deactivated };
      });

      return ok(
        {
          ...toBarangBaseDto(updated),
          price_history_recorded: priceChanged,
          deactivated_promo_count: deactivatedPromoCount,
        },
        requestId,
      );
    } catch (err) {
      mapBarangUniqueError(err, input.kode_sku ?? existing.kodeSku, input.barcode);
    }
  })
  .delete("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS"], meta, "BARANG", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        barang: schema.barang,
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .where(eq(schema.barang.id, id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Barang tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "BARANG", found.barang.id);
    const existing = found.barang;

    if (!existing.aktif) {
      return ok(toBarangBaseDto(existing), requestId);
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.barang)
        .set({ aktif: false, updatedAt: new Date() })
        .where(eq(schema.barang.id, existing.id))
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal menonaktifkan barang.");
      }

      await writeAuditTrail(tx, {
        penggunaId: user.id,
        peran: user.role,
        kopdesId: row.kopdesId,
        aksi: "SOFT_DELETE",
        objekTipe: "BARANG",
        objekId: row.id,
        nilaiSebelum: toBarangBaseDto(existing),
        nilaiSesudah: toBarangBaseDto(row),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return ok(toBarangBaseDto(updated), requestId);
  })
  .post(
    "/:id/foto",
    async ({ request, params }) => {
      const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
      const meta = extractRequestMeta(request, requestId);
      const user = await requireAuth(request);
      await assertRole(user, ["PENGURUS"], meta, "BARANG", params.id);

      const id = parseZod(uuidSchema, params.id);
      const db = getInternalRwDb();

      const [found] = await db
        .select({
          barang: schema.barang,
          kopdes: {
            id: schema.kopdes.id,
            provinsiKode: schema.kopdes.provinsiKode,
            kabKotaKode: schema.kopdes.kabKotaKode,
          },
        })
        .from(schema.barang)
        .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
        .where(eq(schema.barang.id, id))
        .limit(1);

      if (!found) {
        throw new AppError(404, "NOT_FOUND", "Barang tidak ditemukan.");
      }

      await assertKopdesScope(user, found.kopdes, meta, "BARANG", found.barang.id);
      const existing = found.barang;

      const formData = await readMultipartFormData(request);
      const fileEntry = formData.get("file");
      if (!isUploadedFileLike(fileEntry)) {
        throw new AppError(
          422,
          "VALIDATION_ERROR",
          "Berkas foto produk (field 'file') wajib diisi.",
          {
            details: [{ field: "file", issue: "Berkas gambar wajib dipilih" }],
          },
        );
      }

      // Foto katalog produk disimpan di subfolder khusus `/uploads/public-assets/...`
      const saved = await saveUploadedFile(fileEntry, {
        kopdesId: existing.kopdesId,
        bucket: "public-assets",
        allowedMimes: ALLOWED_IMAGE_MIMES,
      });

      const oldStoragePath = extractPublicAssetStoragePath(existing.fotoUrl);
      try {
        const updated = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(schema.barang)
            .set({ fotoUrl: saved.publicUrl, updatedAt: new Date() })
            .where(eq(schema.barang.id, existing.id))
            .returning();

          if (!row) {
            throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui foto produk.");
          }

          await writeAuditTrail(tx, {
            penggunaId: user.id,
            peran: user.role,
            kopdesId: row.kopdesId,
            aksi: "UPDATE",
            objekTipe: "BARANG",
            objekId: row.id,
            nilaiSebelum: { foto_url: existing.fotoUrl },
            nilaiSesudah: {
              foto_url: row.fotoUrl,
              mime_type: saved.mimeType,
              size_bytes: saved.sizeBytes,
              sha256: saved.sha256Checksum,
            },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });

          return row;
        });

        if (oldStoragePath && oldStoragePath !== saved.storagePath) {
          await deleteUploadedFileSafe(oldStoragePath);
        }

        return ok(
          {
            ...toBarangBaseDto(updated),
            foto_mime_type: saved.mimeType,
            foto_size_bytes: saved.sizeBytes,
            foto_sha256: saved.sha256Checksum,
          },
          requestId,
        );
      } catch (err) {
        await deleteUploadedFileSafe(saved.storagePath);
        throw err;
      }
    },
    { parse: "none" },
  );

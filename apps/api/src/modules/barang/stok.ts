import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { JENIS_MUTASI_VALUES, type TingkatKeparahan } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, desc, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeAuditTrail } from "../audit/service.ts";
import {
  booleanQuerySchema,
  computeStokStatus,
  formatNumeric3,
  resolveScopedKopdesReadCondition,
  round3,
} from "./helpers.ts";

const STOK_STATUS_VALUES = ["AMAN", "RENDAH", "HABIS"] as const;

const listStokQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  status: z.enum(STOK_STATUS_VALUES).optional(),
  kategori: z.string().trim().max(64).optional(),
  aktif: booleanQuerySchema,
  q: z.string().trim().max(120).optional(),
});

const ringkasanQuerySchema = z.object({
  kopdes_id: uuidSchema.optional(),
  aktif: booleanQuerySchema,
});

const listMutasiQuerySchema = paginationQuerySchema.extend({
  jenis: z.enum(JENIS_MUTASI_VALUES).optional(),
  from: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), { message: "Format tanggal 'from' tidak valid" })
    .transform((v) => new Date(v))
    .optional(),
  to: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), { message: "Format tanggal 'to' tidak valid" })
    .transform((v) => new Date(v))
    .optional(),
});

const opnameSchema = z.object({
  barang_id: uuidSchema,
  stok_fisik: z.coerce
    .number()
    .min(0, "Stok fisik tidak boleh bernilai negatif")
    .max(999_999_999, "Stok fisik terlalu besar"),
  alasan: z
    .string()
    .trim()
    .min(5, "Alasan stok opname wajib diisi minimal 5 karakter")
    .max(500, "Alasan stok opname maksimal 500 karakter"),
});

type InternalTx = Parameters<Parameters<ReturnType<typeof getInternalRwDb>["transaction"]>[0]>[0];

export interface PerformStokOpnameResult {
  opname: {
    id: string;
    kopdes_id: string;
    barang_id: string;
    kode_sku: string;
    nama_barang: string;
    satuan: string;
    stok_sistem: number;
    stok_fisik: number;
    selisih: number;
    alasan: string;
    dibuat_oleh: string;
    waktu: string;
  };
  saldo_baru: number;
  status_stok: ReturnType<typeof computeStokStatus>;
  mutasi_id: string | null;
  anomali_id: string | null;
}

/**
 * Helper atomik stok opname di dalam transaksi Drizzle (`POST /stok/opname` & `POST /pos/sync/batch` OPNAME).
 * Menggunakan lock `FOR UPDATE` + delta update (`saldo = saldo + selisih`), mencatat `mutasi_stok`,
 * `anomali` (`SELISIH_OPNAME`) jika selisih != 0, serta `audit_trail` fail-closed.
 */
export async function performStokOpnameTx(
  tx: InternalTx,
  params: {
    opnameId: string;
    kopdesId: string;
    barang: {
      id: string;
      kodeSku: string;
      nama: string;
      satuan: string;
      stokMinimum: string;
    };
    stokFisik: number;
    alasan: string;
    user: { id: string; role: string };
    meta: { requestId: string; ipAddress: string; userAgent: string };
    waktu: Date;
    /** Server UTC timestamp untuk watermark `stok.updated_at` agar clock drift tablet tidak merusak delta sync. */
    serverNow?: Date;
    extraAudit?: Record<string, unknown>;
  },
): Promise<PerformStokOpnameResult> {
  const { opnameId, kopdesId, barang, alasan, user, meta, waktu } = params;
  const serverNow = params.serverNow ?? waktu;

  let [stokRow] = await tx
    .select()
    .from(schema.stok)
    .where(eq(schema.stok.barangId, barang.id))
    .for("update");

  if (!stokRow) {
    const [initialized] = await tx
      .insert(schema.stok)
      .values({
        barangId: barang.id,
        kopdesId,
        saldo: "0.000",
        updatedAt: serverNow,
      })
      .onConflictDoNothing()
      .returning();
    stokRow = initialized ?? {
      barangId: barang.id,
      kopdesId,
      saldo: "0.000",
      updatedAt: serverNow,
    };
  }

  const stokSistem = round3(Number(stokRow.saldo));
  const stokFisik = round3(params.stokFisik);
  const selisih = round3(stokFisik - stokSistem);
  const selisihStr = formatNumeric3(selisih);

  const [opnameRow] = await tx
    .insert(schema.stokOpname)
    .values({
      id: opnameId,
      kopdesId,
      barangId: barang.id,
      stokSistem: formatNumeric3(stokSistem),
      stokFisik: formatNumeric3(stokFisik),
      selisih: selisihStr,
      alasan,
      dibuatOleh: user.id,
      waktu,
    })
    .returning();

  if (!opnameRow) {
    throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan catatan stok opname.");
  }

  let saldoBaru = stokSistem;
  let mutasiId: string | null = null;
  let anomaliId: string | null = null;

  if (selisih !== 0) {
    // Update stok secara DELTA ATOMIK (saldo = saldo + delta)
    const [updatedStok] = await tx
      .update(schema.stok)
      .set({
        saldo: sql`${schema.stok.saldo} + ${selisihStr}::numeric`,
        updatedAt: serverNow,
      })
      .where(eq(schema.stok.barangId, barang.id))
      .returning();

    saldoBaru = round3(Number(updatedStok?.saldo ?? stokFisik));

    mutasiId = generateUuidV7(waktu.getTime());
    await tx.insert(schema.mutasiStok).values({
      id: mutasiId,
      kopdesId,
      barangId: barang.id,
      jenis: selisih > 0 ? "OPNAME_MASUK" : "OPNAME_KELUAR",
      jumlahDelta: selisihStr,
      saldoSesudah: formatNumeric3(saldoBaru),
      referensiTipe: "OPNAME",
      referensiId: opnameId,
      alasan,
      dibuatOleh: user.id,
      waktu,
    });

    // Catat anomali SELISIH_OPNAME secara idempoten (FR-POS-13, API_CONTRACTS §3.3)
    const absSelisih = Math.abs(selisih);
    const minStok = Number(barang.stokMinimum);
    const keparahan: TingkatKeparahan = absSelisih >= Math.max(10, minStok) ? "SEDANG" : "RENDAH";
    const candidateAnomaliId = generateUuidV7(waktu.getTime());
    const sign = selisih > 0 ? "+" : "";

    const [insertedAnomali] = await tx
      .insert(schema.anomali)
      .values({
        id: candidateAnomaliId,
        dedupKey: `SELISIH_OPNAME:${opnameId}`,
        kopdesId,
        jenis: "SELISIH_OPNAME",
        keparahan,
        referensiTipe: "OPNAME",
        referensiId: opnameId,
        judul: `Selisih opname ${barang.kodeSku} (${barang.nama}): ${sign}${selisih} ${barang.satuan}`,
        nilaiTerukur: stokFisik.toFixed(2),
        nilaiPembanding: stokSistem.toFixed(2),
        keandalanRendah: false,
        metadata: {
          barang_id: barang.id,
          kode_sku: barang.kodeSku,
          nama_barang: barang.nama,
          satuan: barang.satuan,
          stok_sistem: stokSistem,
          stok_fisik: stokFisik,
          selisih,
          alasan,
          diinput_oleh: user.id,
          diinput_oleh_peran: user.role,
        },
        status: "BARU",
        waktuDeteksi: serverNow,
        updatedAt: serverNow,
      })
      .onConflictDoNothing()
      .returning({ id: schema.anomali.id });

    anomaliId = insertedAnomali?.id ?? null;
  }

  await writeAuditTrail(tx, {
    penggunaId: user.id,
    peran: user.role,
    kopdesId,
    aksi: "CREATE",
    objekTipe: "STOK_OPNAME",
    objekId: opnameId,
    nilaiSebelum: {
      barang_id: barang.id,
      kode_sku: barang.kodeSku,
      saldo: stokSistem,
    },
    nilaiSesudah: {
      opname_id: opnameId,
      barang_id: barang.id,
      kode_sku: barang.kodeSku,
      stok_sistem: stokSistem,
      stok_fisik: stokFisik,
      selisih,
      saldo_sesudah: saldoBaru,
      alasan,
      mutasi_id: mutasiId,
      anomali_id: anomaliId,
      ...(params.extraAudit ?? {}),
    },
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    opname: {
      id: opnameRow.id,
      kopdes_id: opnameRow.kopdesId,
      barang_id: opnameRow.barangId,
      kode_sku: barang.kodeSku,
      nama_barang: barang.nama,
      satuan: barang.satuan,
      stok_sistem: stokSistem,
      stok_fisik: stokFisik,
      selisih,
      alasan: opnameRow.alasan,
      dibuat_oleh: opnameRow.dibuatOleh,
      waktu: opnameRow.waktu.toISOString(),
    },
    saldo_baru: saldoBaru,
    status_stok: computeStokStatus(saldoBaru, Number(barang.stokMinimum)),
    mutasi_id: mutasiId,
    anomali_id: anomaliId,
  };
}

export const stokRoutes = new Elysia({ prefix: "/stok", detail: { tags: ["Stok & Opname"] } })
  .get("/ringkasan", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "STOK");

    const params = parseZod(ringkasanQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(user, params.kopdes_id, meta, "STOK");
    const aktifFilter = params.aktif ?? true;

    const db = getInternalRwDb();
    const [row] = await db
      .select({
        totalSku: count(),
        aman: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${schema.stok.saldo}, 0) > ${schema.barang.stokMinimum})`,
        rendah: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${schema.stok.saldo}, 0) > 0 AND COALESCE(${schema.stok.saldo}, 0) <= ${schema.barang.stokMinimum})`,
        habis: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${schema.stok.saldo}, 0) <= 0)`,
        negatif: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${schema.stok.saldo}, 0) < 0)`,
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
      .where(and(scopeCond, eq(schema.barang.aktif, aktifFilter)));

    return ok(
      {
        total_sku: Number(row?.totalSku ?? 0),
        aman: Number(row?.aman ?? 0),
        rendah: Number(row?.rendah ?? 0),
        habis: Number(row?.habis ?? 0),
        negatif: Number(row?.negatif ?? 0),
      },
      requestId,
    );
  })
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS", "PEMERINTAH"], meta, "STOK");

    const params = parseZod(listStokQuerySchema, query);
    const scopeCond = await resolveScopedKopdesReadCondition(user, params.kopdes_id, meta, "STOK");

    const conditions = [scopeCond];
    if (params.aktif !== undefined) {
      conditions.push(eq(schema.barang.aktif, params.aktif));
    }
    if (params.kategori) {
      conditions.push(eq(schema.barang.kategori, params.kategori));
    }
    if (params.status === "HABIS") {
      conditions.push(sql`COALESCE(${schema.stok.saldo}, 0) <= 0`);
    } else if (params.status === "RENDAH") {
      conditions.push(
        sql`COALESCE(${schema.stok.saldo}, 0) > 0 AND COALESCE(${schema.stok.saldo}, 0) <= ${schema.barang.stokMinimum}`,
      );
    } else if (params.status === "AMAN") {
      conditions.push(sql`COALESCE(${schema.stok.saldo}, 0) > ${schema.barang.stokMinimum}`);
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const cond = or(
        ilike(schema.barang.nama, like),
        ilike(schema.barang.kodeSku, like),
        ilike(schema.barang.barcode, like),
      );
      if (cond) conditions.push(cond);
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
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
        saldo: schema.stok.saldo,
        stokUpdatedAt: schema.stok.updatedAt,
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN COALESCE(${schema.stok.saldo}, 0) <= 0 THEN 0 WHEN COALESCE(${schema.stok.saldo}, 0) <= ${schema.barang.stokMinimum} THEN 1 ELSE 2 END`,
        asc(schema.barang.nama),
      )
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) => {
        const saldoNum = Number(r.saldo ?? 0);
        const minNum = Number(r.barang.stokMinimum);
        return {
          barang_id: r.barang.id,
          kopdes_id: r.barang.kopdesId,
          kopdes_kode: r.kopdesKode,
          kopdes_nama: r.kopdesNama,
          kode_sku: r.barang.kodeSku,
          barcode: r.barang.barcode,
          nama: r.barang.nama,
          kategori: r.barang.kategori,
          satuan: r.barang.satuan,
          harga_jual: r.barang.hargaJual,
          teregulasi: r.barang.teregulasi,
          aktif: r.barang.aktif,
          saldo: saldoNum,
          stok_minimum: minNum,
          status_stok: computeStokStatus(saldoNum, minNum),
          updated_at: r.stokUpdatedAt?.toISOString() ?? r.barang.updatedAt.toISOString(),
        };
      }),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/:barangId/mutasi", async ({ request, params, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "MUTASI_STOK", params.barangId);

    const barangId = parseZod(uuidSchema, params.barangId);
    const q = parseZod(listMutasiQuerySchema, query);
    const db = getInternalRwDb();

    const [found] = await db
      .select({
        barang: {
          id: schema.barang.id,
          kodeSku: schema.barang.kodeSku,
          nama: schema.barang.nama,
          satuan: schema.barang.satuan,
        },
        kopdes: {
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        },
      })
      .from(schema.barang)
      .innerJoin(schema.kopdes, eq(schema.barang.kopdesId, schema.kopdes.id))
      .where(eq(schema.barang.id, barangId))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Barang tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "MUTASI_STOK", found.barang.id);

    const conditions = [eq(schema.mutasiStok.barangId, found.barang.id)];
    if (q.jenis) {
      conditions.push(eq(schema.mutasiStok.jenis, q.jenis));
    }
    if (q.from) {
      conditions.push(gte(schema.mutasiStok.waktu, q.from));
    }
    if (q.to) {
      conditions.push(lte(schema.mutasiStok.waktu, q.to));
    }

    const whereClause = and(...conditions);
    const offset = (q.page - 1) * q.limit;

    const [totalRow] = await db
      .select({ total: count() })
      .from(schema.mutasiStok)
      .where(whereClause);

    const rows = await db
      .select({
        mutasi: schema.mutasiStok,
        dibuatOlehNama: schema.pengguna.nama,
        dibuatOlehPeran: schema.pengguna.peran,
      })
      .from(schema.mutasiStok)
      .innerJoin(schema.pengguna, eq(schema.mutasiStok.dibuatOleh, schema.pengguna.id))
      .where(whereClause)
      .orderBy(desc(schema.mutasiStok.waktu), desc(schema.mutasiStok.id))
      .limit(q.limit)
      .offset(offset);

    return ok(
      rows.map((r) => ({
        id: r.mutasi.id,
        kopdes_id: r.mutasi.kopdesId,
        barang_id: r.mutasi.barangId,
        jenis: r.mutasi.jenis,
        jumlah_delta: Number(r.mutasi.jumlahDelta),
        saldo_sesudah: Number(r.mutasi.saldoSesudah),
        referensi_tipe: r.mutasi.referensiTipe,
        referensi_id: r.mutasi.referensiId,
        alasan: r.mutasi.alasan,
        dibuat_oleh: r.mutasi.dibuatOleh,
        dibuat_oleh_nama: r.dibuatOlehNama,
        dibuat_oleh_peran: r.dibuatOlehPeran,
        waktu: r.mutasi.waktu.toISOString(),
      })),
      requestId,
      buildPaginationMeta(q.page, q.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/opname", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["KASIR", "PENGURUS"], meta, "STOK_OPNAME");

    const input = parseZod(opnameSchema, body);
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
      .where(eq(schema.barang.id, input.barang_id))
      .limit(1);

    if (!found) {
      throw new AppError(404, "NOT_FOUND", "Barang untuk stok opname tidak ditemukan.");
    }

    await assertKopdesScope(user, found.kopdes, meta, "STOK_OPNAME", found.barang.id);

    const now = new Date();
    const opnameId = generateUuidV7(now.getTime());

    const result = await db.transaction((tx) =>
      performStokOpnameTx(tx, {
        opnameId,
        kopdesId: found.kopdes.id,
        barang: found.barang,
        stokFisik: input.stok_fisik,
        alasan: input.alasan,
        user: { id: user.id, role: user.role },
        meta,
        waktu: now,
      }),
    );

    set.status = 201;
    return ok(result, requestId);
  });

import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import { formatDateCompactKopdes, generateUuidV7 } from "@kopdes/shared/format";
import { isTanggalHargaUsang, klasifikasiHarga } from "@kopdes/shared/rules";
import { and, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { evaluateHargaBarangAnomaly } from "../anomali/detector.ts";
import { resolveEffectiveThresholds } from "../konfigurasi/service.ts";

type DbExecutor = Pick<ReturnType<typeof getInternalRwDb>, "select" | "insert" | "update">;

function toIsoDateKopdes(now: Date, zonaWaktu: "Asia/Jakarta" | "Asia/Makassar" | "Asia/Jayapura") {
  const compact = formatDateCompactKopdes(now, zonaWaktu);
  return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
}

async function resolveLatestHargaRef(
  db: DbExecutor,
  params: {
    komoditasId: string;
    jenis: "PASAR_PIHPS" | "HARGA_ACUAN_HET";
    kabKotaKode: string;
    provinsiKode: string;
    tanggal: string;
  },
) {
  const regionPriority = [params.kabKotaKode, params.provinsiKode, "00"];
  const rows = await db
    .select()
    .from(schema.hargaReferensi)
    .where(
      and(
        eq(schema.hargaReferensi.komoditasId, params.komoditasId),
        eq(schema.hargaReferensi.jenis, params.jenis),
        inArray(schema.hargaReferensi.wilayahKode, regionPriority),
        lte(schema.hargaReferensi.tanggal, params.tanggal),
        params.jenis === "HARGA_ACUAN_HET"
          ? or(
              isNull(schema.hargaReferensi.berlakuSelesai),
              gte(schema.hargaReferensi.berlakuSelesai, params.tanggal),
            )
          : undefined,
      ),
    )
    .orderBy(desc(schema.hargaReferensi.tanggal), desc(schema.hargaReferensi.waktuAmbil))
    .limit(15);

  for (const kode of regionPriority) {
    const match = rows.find((r) => r.wilayahKode === kode);
    if (match) return match;
  }
  return null;
}

/**
 * Menghitung & menyimpan (upsert) snapshot `perbandingan_harga` hari ini untuk 1 barang
 * menggunakan fallback wilayah `KAB_KOTA -> PROVINSI -> NASIONAL` (FR-HRG-04..06, BR-04..06).
 * Dipanggil ringan saat barang dibuat atau harga_jual/komoditas berubah (Phase 2).
 */
export async function recomputeBarangPriceComparison(
  db: DbExecutor,
  barangRow: typeof schema.barang.$inferSelect,
  kopdesRow: Pick<
    typeof schema.kopdes.$inferSelect,
    "id" | "provinsiKode" | "kabKotaKode" | "zonaWaktu"
  >,
  now: Date = new Date(),
): Promise<void> {
  const tanggal = toIsoDateKopdes(now, kopdesRow.zonaWaktu);
  const faktor = Number(barangRow.faktorKonversiSatuan);

  let pasarRow: typeof schema.hargaReferensi.$inferSelect | null = null;
  let acuanRow: typeof schema.hargaReferensi.$inferSelect | null = null;

  if (barangRow.komoditasReferensiId) {
    [pasarRow, acuanRow] = await Promise.all([
      resolveLatestHargaRef(db, {
        komoditasId: barangRow.komoditasReferensiId,
        jenis: "PASAR_PIHPS",
        kabKotaKode: kopdesRow.kabKotaKode,
        provinsiKode: kopdesRow.provinsiKode,
        tanggal,
      }),
      resolveLatestHargaRef(db, {
        komoditasId: barangRow.komoditasReferensiId,
        jenis: "HARGA_ACUAN_HET",
        kabKotaKode: kopdesRow.kabKotaKode,
        provinsiKode: kopdesRow.provinsiKode,
        tanggal,
      }),
    ]);
  }

  const thresholds = await resolveEffectiveThresholds(db, {
    kabKotaKode: kopdesRow.kabKotaKode,
    provinsiKode: kopdesRow.provinsiKode,
    kategoriKomoditas: barangRow.kategori,
  });

  // BR-06: Hitung keusangan dari `tanggal` observasi harga vs tanggal lokal Kopdes (bukan waktu_ambil)
  // Akhir pekan normal (Jumat -> Senin = 3 hari) tetap segar; >= 4 hari baru ditandai usang.
  const isStale = pasarRow
    ? isTanggalHargaUsang(pasarRow.tanggal, tanggal, thresholds.batasUsangHari)
    : false;

  const result = klasifikasiHarga({
    hargaKopdesAsli: barangRow.hargaJual,
    faktorKonversiSatuan: faktor > 0 ? faktor : 1,
    teregulasi: barangRow.teregulasi,
    hargaPasar: pasarRow?.harga ?? null,
    hargaAcuan: acuanRow?.harga ?? null,
    isStale,
    thresholds: {
      ambangHargaPerhatianPersen: thresholds.ambangHargaPerhatianPersen,
      ambangHargaAnomaliPersen: thresholds.ambangHargaAnomaliPersen,
      ambangHargaTinggiPersen: thresholds.ambangHargaTinggiPersen,
      toleransiHargaAcuanPersen: thresholds.toleransiHargaAcuanPersen,
    },
  });

  await db
    .insert(schema.perbandinganHarga)
    .values({
      id: generateUuidV7(now.getTime()),
      kopdesId: kopdesRow.id,
      barangId: barangRow.id,
      komoditasId: barangRow.komoditasReferensiId,
      tanggal,
      hargaKopdesAsli: barangRow.hargaJual,
      hargaKopdesBaku: result.hargaKopdesBaku,
      hargaPasarId: pasarRow?.id ?? null,
      hargaPasar: pasarRow?.harga ?? null,
      hargaAcuanId: acuanRow?.id ?? null,
      hargaAcuan: acuanRow?.harga ?? null,
      selisihPasarNominal: result.selisihPasarNominal,
      selisihPasarPersen:
        result.selisihPasarPersen !== null ? result.selisihPasarPersen.toFixed(2) : null,
      selisihAcuanNominal: result.selisihAcuanNominal,
      selisihAcuanPersen:
        result.selisihAcuanPersen !== null ? result.selisihAcuanPersen.toFixed(2) : null,
      statusKewajaran: result.statusKewajaran,
      isStale: result.isStale,
      waktuPembaruan: now,
    })
    .onConflictDoUpdate({
      target: [schema.perbandinganHarga.barangId, schema.perbandinganHarga.tanggal],
      set: {
        komoditasId: barangRow.komoditasReferensiId,
        hargaKopdesAsli: barangRow.hargaJual,
        hargaKopdesBaku: result.hargaKopdesBaku,
        hargaPasarId: pasarRow?.id ?? null,
        hargaPasar: pasarRow?.harga ?? null,
        hargaAcuanId: acuanRow?.id ?? null,
        hargaAcuan: acuanRow?.harga ?? null,
        selisihPasarNominal: result.selisihPasarNominal,
        selisihPasarPersen:
          result.selisihPasarPersen !== null ? result.selisihPasarPersen.toFixed(2) : null,
        selisihAcuanNominal: result.selisihAcuanNominal,
        selisihAcuanPersen:
          result.selisihAcuanPersen !== null ? result.selisihAcuanPersen.toFixed(2) : null,
        statusKewajaran: result.statusKewajaran,
        isStale: result.isStale,
        waktuPembaruan: now,
      },
    });

  // Trigger detektor anomali harga (HARGA_HET / HARGA_PASAR) secara idempoten (FR-ANM-01, FR-ANM-02)
  if (result.anomalyCandidate) {
    await evaluateHargaBarangAnomaly(db, {
      kopdes: kopdesRow,
      barangRow,
      result,
      tanggal,
      now,
    });
  }
}

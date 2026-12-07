import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import { KATEGORI_PENGELUARAN_VALUES, type KategoriPengeluaran } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { hitungRealisasiAnggaran } from "@kopdes/shared/rules";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { monthDateBounds } from "../anomali/detector.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;
type DbExecutor = Pick<InternalDb, "select" | "insert" | "update">;

export interface RincianKategoriRekap {
  kategori: KategoriPengeluaran;
  anggaran: number;
  pengeluaran_neto: number;
  sisa_anggaran: number | null;
  realisasi_persen: number | null;
  status_rab: "BELUM_DITETAPKAN" | "AMAN" | "MENDEKATI_BATAS" | "OVER_BUDGET";
  penanda: string | null;
  terkunci: boolean;
}

export interface RekapKeuanganDto {
  kopdes_id: string;
  periode: string;
  total_pemasukan: number;
  total_pengeluaran: number;
  total_anggaran: number;
  saldo_periode: number;
  saldo_kumulatif: number;
  realisasi_persen: number | null;
  penanda_rab: string | null;
  rab_terkunci: boolean;
  rincian_kategori: RincianKategoriRekap[];
  data_lengkap: boolean;
  catatan_kelengkapan: string[];
  jumlah_bukti_belum_lengkap: number;
  dihitung_pada: string;
}

/**
 * Menghitung & menyimpan snapshot `rekap_keuangan` untuk 1 Kopdes pada 1 periode YYYY-MM
 * sesuai UC-27, FR-KEU-06, dan BR-13.
 */
export async function computeAndPersistRekap(
  db: DbExecutor,
  params: {
    kopdesId: string;
    periode: string;
    now?: Date;
  },
): Promise<RekapKeuanganDto> {
  const now = params.now ?? new Date();
  const { kopdesId, periode } = params;
  const { startDate, endDate } = monthDateBounds(periode);

  const [
    [pemPeriodeRow],
    [pengPeriodeRow],
    [pemKumulatifRow],
    [pengKumulatifRow],
    pengByKatRows,
    rabRows,
    [buktiBelumLengkapRow],
  ] = await Promise.all([
    db
      .select({ total: sql<number>`COALESCE(SUM(${schema.pemasukan.nominal}), 0)` })
      .from(schema.pemasukan)
      .where(
        and(
          eq(schema.pemasukan.kopdesId, kopdesId),
          gte(schema.pemasukan.tanggal, startDate),
          lte(schema.pemasukan.tanggal, endDate),
        ),
      ),
    db
      .select({ total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)` })
      .from(schema.pengeluaran)
      .where(
        and(
          eq(schema.pengeluaran.kopdesId, kopdesId),
          gte(schema.pengeluaran.tanggal, startDate),
          lte(schema.pengeluaran.tanggal, endDate),
        ),
      ),
    db
      .select({ total: sql<number>`COALESCE(SUM(${schema.pemasukan.nominal}), 0)` })
      .from(schema.pemasukan)
      .where(and(eq(schema.pemasukan.kopdesId, kopdesId), lte(schema.pemasukan.tanggal, endDate))),
    db
      .select({ total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)` })
      .from(schema.pengeluaran)
      .where(
        and(eq(schema.pengeluaran.kopdesId, kopdesId), lte(schema.pengeluaran.tanggal, endDate)),
      ),
    db
      .select({
        kategori: schema.pengeluaran.kategori,
        total: sql<number>`COALESCE(SUM(${schema.pengeluaran.nominal}), 0)`,
      })
      .from(schema.pengeluaran)
      .where(
        and(
          eq(schema.pengeluaran.kopdesId, kopdesId),
          gte(schema.pengeluaran.tanggal, startDate),
          lte(schema.pengeluaran.tanggal, endDate),
        ),
      )
      .groupBy(schema.pengeluaran.kategori),
    db
      .select()
      .from(schema.anggaran)
      .where(and(eq(schema.anggaran.kopdesId, kopdesId), eq(schema.anggaran.periode, periode))),
    db
      .select({
        total: sql<number>`COUNT(*)`,
      })
      .from(schema.pengeluaran)
      .where(
        and(
          eq(schema.pengeluaran.kopdesId, kopdesId),
          eq(schema.pengeluaran.entriKoreksi, false),
          gte(schema.pengeluaran.tanggal, startDate),
          lte(schema.pengeluaran.tanggal, endDate),
          sql`${schema.pengeluaran.statusBukti} <> 'LENGKAP'`,
        ),
      ),
  ]);

  const totalPemasukan = Number(pemPeriodeRow?.total ?? 0);
  const totalPengeluaran = Number(pengPeriodeRow?.total ?? 0);
  const saldoPeriode = totalPemasukan - totalPengeluaran;
  const saldoKumulatif = Number(pemKumulatifRow?.total ?? 0) - Number(pengKumulatifRow?.total ?? 0);

  const pengMap = new Map<KategoriPengeluaran, number>();
  for (const r of pengByKatRows) {
    pengMap.set(r.kategori, Number(r.total ?? 0));
  }

  const rabMap = new Map<KategoriPengeluaran, typeof schema.anggaran.$inferSelect>();
  let totalAnggaran = 0;
  let rabTerkunci = false;
  for (const r of rabRows) {
    rabMap.set(r.kategori, r);
    totalAnggaran += r.nominal;
    if (r.terkunci) rabTerkunci = true;
  }

  const catatanKelengkapan: string[] = [];
  if (totalAnggaran <= 0) {
    catatanKelengkapan.push("RAB belum ditetapkan untuk periode ini.");
  }

  const rincianKategori: RincianKategoriRekap[] = KATEGORI_PENGELUARAN_VALUES.map((kat) => {
    const rabRow = rabMap.get(kat);
    const anggaranKat = rabRow?.nominal ?? 0;
    const pengeluaranKat = pengMap.get(kat) ?? 0;
    const realisasi = hitungRealisasiAnggaran(pengeluaranKat, anggaranKat > 0 ? anggaranKat : null);

    let statusRab: RincianKategoriRekap["status_rab"] = "BELUM_DITETAPKAN";
    let penanda: string | null = null;
    if (anggaranKat <= 0) {
      statusRab = "BELUM_DITETAPKAN";
      penanda = "RAB belum ditetapkan";
      if (pengeluaranKat > 0) {
        catatanKelengkapan.push(`Pengeluaran kategori ${kat} belum memiliki alokasi RAB.`);
      }
    } else if (realisasi !== null && realisasi > 100) {
      statusRab = "OVER_BUDGET";
      penanda = "Melebihi anggaran";
    } else if (realisasi !== null && realisasi >= 85) {
      statusRab = "MENDEKATI_BATAS";
      penanda = "Mendekati batas anggaran";
    } else {
      statusRab = "AMAN";
    }

    return {
      kategori: kat,
      anggaran: anggaranKat,
      pengeluaran_neto: pengeluaranKat,
      sisa_anggaran: anggaranKat > 0 ? anggaranKat - pengeluaranKat : null,
      realisasi_persen: realisasi,
      status_rab: statusRab,
      penanda,
      terkunci: rabRow?.terkunci ?? false,
    };
  });

  const jumlahBuktiBelumLengkap = Number(buktiBelumLengkapRow?.total ?? 0);
  if (jumlahBuktiBelumLengkap > 0) {
    catatanKelengkapan.push(
      `${jumlahBuktiBelumLengkap} pengeluaran belum melampirkan bukti transaksi.`,
    );
  }

  const realisasiTotal = hitungRealisasiAnggaran(
    totalPengeluaran,
    totalAnggaran > 0 ? totalAnggaran : null,
  );
  const penandaRab = realisasiTotal === null ? "RAB belum ditetapkan" : null;
  const dataLengkap = catatanKelengkapan.length === 0;

  await db
    .insert(schema.rekapKeuangan)
    .values({
      id: generateUuidV7(now.getTime()),
      kopdesId,
      periode,
      totalPemasukan,
      totalPengeluaran,
      totalAnggaran,
      saldoPeriode,
      saldoKumulatif,
      realisasiPersen: realisasiTotal !== null ? realisasiTotal.toFixed(2) : null,
      rincianKategori,
      dataLengkap,
      dihitungPada: now,
    })
    .onConflictDoUpdate({
      target: [schema.rekapKeuangan.kopdesId, schema.rekapKeuangan.periode],
      set: {
        totalPemasukan,
        totalPengeluaran,
        totalAnggaran,
        saldoPeriode,
        saldoKumulatif,
        realisasiPersen: realisasiTotal !== null ? realisasiTotal.toFixed(2) : null,
        rincianKategori,
        dataLengkap,
        dihitungPada: now,
      },
    });

  return {
    kopdes_id: kopdesId,
    periode,
    total_pemasukan: totalPemasukan,
    total_pengeluaran: totalPengeluaran,
    total_anggaran: totalAnggaran,
    saldo_periode: saldoPeriode,
    saldo_kumulatif: saldoKumulatif,
    realisasi_persen: realisasiTotal,
    penanda_rab: penandaRab,
    rab_terkunci: rabTerkunci,
    rincian_kategori: rincianKategori,
    data_lengkap: dataLengkap,
    catatan_kelengkapan: catatanKelengkapan,
    jumlah_bukti_belum_lengkap: jumlahBuktiBelumLengkap,
    dihitung_pada: now.toISOString(),
  };
}

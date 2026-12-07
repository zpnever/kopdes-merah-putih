import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { KATEGORI_PENGELUARAN_VALUES, type KategoriPengeluaran } from "@kopdes/shared/enums";
import { formatDateCompactKopdes, generateUuidV7 } from "@kopdes/shared/format";
import {
  type KepatuhanResult,
  hitungRealisasiAnggaran,
  hitungSkorKepatuhan,
} from "@kopdes/shared/rules";
import { and, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { monthDateBounds } from "../anomali/detector.ts";
import { resolveNationalBobotKepatuhan } from "../konfigurasi/service.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;
type DbExecutor = Pick<InternalDb, "select" | "insert" | "update">;

export interface ComplianceDrilldown {
  kopdes_id: string;
  periode: string;
  skor_total: number;
  kategori: KepatuhanResult["kategori"];
  skor_bukti: number;
  skor_sinkron: number;
  skor_anomali: number;
  skor_rab: number;
  bobot: KepatuhanResult["bobot"];
  komponen: {
    bukti: {
      pembilang: number;
      penyebut: number;
      skor: number;
      pemicu_penalti: Array<{
        pengeluaran_id: string;
        tanggal: string;
        kategori: KategoriPengeluaran;
        nominal: number;
        status_bukti: string;
        keterangan: string;
      }>;
    };
    sinkron: {
      pembilang: number;
      penyebut: number;
      skor: number;
      hari_terlambat: string[];
    };
    anomali: {
      tinggi: number;
      sedang: number;
      rendah: number;
      skor: number;
      pemicu_penalti: Array<{
        id: string;
        jenis: string;
        keparahan: string;
        status: string;
        judul: string;
        waktu_deteksi: string;
      }>;
    };
    rab: {
      pembilang: number;
      penyebut: number;
      ada_pengeluaran: boolean;
      skor: number;
      pemicu_penalti: Array<{
        kategori: KategoriPengeluaran;
        anggaran: number;
        pengeluaran_neto: number;
        realisasi_persen: number | null;
        alasan: string;
      }>;
    };
  };
  dihitung_pada: string;
}

/**
 * Menghitung & menyimpan (upsert) skor kepatuhan 0-100 untuk 1 Kopdes pada 1 periode YYYY-MM
 * sesuai rumus deterministik BR-19 (PRD §6, TBD-07).
 */
export async function calculateAndPersistCompliance(
  db: DbExecutor,
  params: {
    kopdesId: string;
    periode: string;
    now?: Date;
  },
): Promise<ComplianceDrilldown> {
  const now = params.now ?? new Date();
  const { kopdesId, periode } = params;
  const { startDate, endDate } = monthDateBounds(periode);

  const [kopdesRow] = await db
    .select({ id: schema.kopdes.id, zonaWaktu: schema.kopdes.zonaWaktu })
    .from(schema.kopdes)
    .where(eq(schema.kopdes.id, kopdesId))
    .limit(1);

  const zonaWaktu = kopdesRow?.zonaWaktu ?? "Asia/Jakarta";
  const bobot = await resolveNationalBobotKepatuhan(db);

  // ---------------------------------------------------------------------------
  // 1. S_bukti: pengeluaran aktif (non-koreksi) dengan minimal 1 bukti VALID
  // ---------------------------------------------------------------------------
  const expRows = await db
    .select({
      id: schema.pengeluaran.id,
      kategori: schema.pengeluaran.kategori,
      nominal: schema.pengeluaran.nominal,
      tanggal: schema.pengeluaran.tanggal,
      statusBukti: schema.pengeluaran.statusBukti,
      keterangan: schema.pengeluaran.keterangan,
      entriKoreksi: schema.pengeluaran.entriKoreksi,
    })
    .from(schema.pengeluaran)
    .where(
      and(
        eq(schema.pengeluaran.kopdesId, kopdesId),
        gte(schema.pengeluaran.tanggal, startDate),
        lte(schema.pengeluaran.tanggal, endDate),
      ),
    );

  const activePengeluaran = expRows.filter((e) => !e.entriKoreksi);
  const activeIds = activePengeluaran.map((e) => e.id);

  const validPengeluaranSet = new Set<string>();
  if (activeIds.length > 0) {
    const validBuktiRows = await db
      .select({ pengeluaranId: schema.buktiTransaksi.pengeluaranId })
      .from(schema.buktiTransaksi)
      .where(
        and(
          inArray(schema.buktiTransaksi.pengeluaranId, activeIds),
          eq(schema.buktiTransaksi.statusVerifikasi, "VALID"),
        ),
      );
    for (const r of validBuktiRows) {
      if (r.pengeluaranId) validPengeluaranSet.add(r.pengeluaranId);
    }
  }

  const buktiPenalti = activePengeluaran
    .filter((e) => !validPengeluaranSet.has(e.id))
    .slice(0, 50)
    .map((e) => ({
      pengeluaran_id: e.id,
      tanggal: e.tanggal,
      kategori: e.kategori,
      nominal: e.nominal,
      status_bukti: e.statusBukti,
      keterangan: e.keterangan,
    }));

  // ---------------------------------------------------------------------------
  // 2. S_sinkron: hari bertransaksi yang tersinkron <= 24 jam
  // ---------------------------------------------------------------------------
  const trxRows = await db
    .select({
      waktuTransaksi: schema.transaksiPenjualan.waktuTransaksi,
      syncedAt: schema.transaksiPenjualan.syncedAt,
    })
    .from(schema.transaksiPenjualan)
    .where(
      and(
        eq(schema.transaksiPenjualan.kopdesId, kopdesId),
        sql`to_char(${schema.transaksiPenjualan.waktuTransaksi} AT TIME ZONE ${zonaWaktu}, 'YYYY-MM') = ${periode}`,
      ),
    );

  const daySyncMap = new Map<string, boolean>();
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  for (const t of trxRows) {
    const compact = formatDateCompactKopdes(t.waktuTransaksi, zonaWaktu);
    const localDay = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
    const onTime = t.syncedAt.getTime() - t.waktuTransaksi.getTime() <= ONE_DAY_MS;
    const prev = daySyncMap.get(localDay);
    daySyncMap.set(localDay, prev === undefined ? onTime : prev && onTime);
  }

  const totalHariBertransaksi = daySyncMap.size;
  const hariTerlambat: string[] = [];
  let jumlahHariSinkronTepatWaktu = 0;
  for (const [day, okDay] of [...daySyncMap.entries()].sort()) {
    if (okDay) {
      jumlahHariSinkronTepatWaktu++;
    } else {
      hariTerlambat.push(day);
    }
  }

  // ---------------------------------------------------------------------------
  // 3. S_anomali: anomali status != SELESAI_DIBENARKAN & jenis != MARGIN_TIPIS
  // ---------------------------------------------------------------------------
  const anomRows = await db
    .select({
      id: schema.anomali.id,
      jenis: schema.anomali.jenis,
      keparahan: schema.anomali.keparahan,
      status: schema.anomali.status,
      judul: schema.anomali.judul,
      waktuDeteksi: schema.anomali.waktuDeteksi,
    })
    .from(schema.anomali)
    .where(
      and(
        eq(schema.anomali.kopdesId, kopdesId),
        ne(schema.anomali.status, "SELESAI_DIBENARKAN"),
        ne(schema.anomali.jenis, "MARGIN_TIPIS"),
        sql`COALESCE(${schema.anomali.metadata}->>'periode', to_char(${schema.anomali.waktuDeteksi} AT TIME ZONE ${zonaWaktu}, 'YYYY-MM')) = ${periode}`,
      ),
    )
    .orderBy(desc(schema.anomali.waktuDeteksi));

  let anomaliTinggi = 0;
  let anomaliSedang = 0;
  let anomaliRendah = 0;
  for (const a of anomRows) {
    if (a.keparahan === "TINGGI") anomaliTinggi++;
    else if (a.keparahan === "SEDANG") anomaliSedang++;
    else anomaliRendah++;
  }

  // ---------------------------------------------------------------------------
  // 4. S_rab: kategori ber-RAB dengan realisasi <= 100%
  // ---------------------------------------------------------------------------
  const rabRows = await db
    .select()
    .from(schema.anggaran)
    .where(and(eq(schema.anggaran.kopdesId, kopdesId), eq(schema.anggaran.periode, periode)));

  const rabByKat = new Map<KategoriPengeluaran, number>();
  for (const r of rabRows) {
    rabByKat.set(r.kategori, r.nominal);
  }

  const netoByKat = new Map<KategoriPengeluaran, number>();
  let totalNetoPengeluaran = 0;
  for (const e of expRows) {
    const prev = netoByKat.get(e.kategori) ?? 0;
    netoByKat.set(e.kategori, prev + e.nominal);
    totalNetoPengeluaran += e.nominal;
  }

  let totalKategoriBerRab = 0;
  let jumlahKategoriPatuhRab = 0;
  const rabPenalti: ComplianceDrilldown["komponen"]["rab"]["pemicu_penalti"] = [];

  for (const kat of KATEGORI_PENGELUARAN_VALUES) {
    const anggaranKat = rabByKat.get(kat) ?? 0;
    const netoKat = netoByKat.get(kat) ?? 0;
    if (anggaranKat > 0) {
      totalKategoriBerRab++;
      const realisasi = hitungRealisasiAnggaran(netoKat, anggaranKat);
      if (realisasi !== null && realisasi <= 100) {
        jumlahKategoriPatuhRab++;
      } else {
        rabPenalti.push({
          kategori: kat,
          anggaran: anggaranKat,
          pengeluaran_neto: netoKat,
          realisasi_persen: realisasi,
          alasan: "Realisasi melebihi 100% anggaran RAB",
        });
      }
    } else if (netoKat > 0) {
      rabPenalti.push({
        kategori: kat,
        anggaran: 0,
        pengeluaran_neto: netoKat,
        realisasi_persen: null,
        alasan: "Pengeluaran tanpa alokasi RAB pada periode ini",
      });
    }
  }

  const adaPengeluaranPeriodeIni = totalNetoPengeluaran > 0 || activePengeluaran.length > 0;

  const result = hitungSkorKepatuhan({
    totalPengeluaranAktif: activePengeluaran.length,
    jumlahPengeluaranBuktiValid: validPengeluaranSet.size,
    totalHariBertransaksi,
    jumlahHariSinkronTepatWaktu,
    anomaliTinggi,
    anomaliSedang,
    anomaliRendah,
    totalKategoriBerRab,
    jumlahKategoriPatuhRab,
    adaPengeluaranPeriodeIni,
    bobot,
  });

  const detailKomponen: ComplianceDrilldown["komponen"] = {
    bukti: {
      pembilang: validPengeluaranSet.size,
      penyebut: activePengeluaran.length,
      skor: result.skorBukti,
      pemicu_penalti: buktiPenalti,
    },
    sinkron: {
      pembilang: jumlahHariSinkronTepatWaktu,
      penyebut: totalHariBertransaksi,
      skor: result.skorSinkron,
      hari_terlambat: hariTerlambat,
    },
    anomali: {
      tinggi: anomaliTinggi,
      sedang: anomaliSedang,
      rendah: anomaliRendah,
      skor: result.skorAnomali,
      pemicu_penalti: anomRows.slice(0, 50).map((a) => ({
        id: a.id,
        jenis: a.jenis,
        keparahan: a.keparahan,
        status: a.status,
        judul: a.judul,
        waktu_deteksi: a.waktuDeteksi.toISOString(),
      })),
    },
    rab: {
      pembilang: jumlahKategoriPatuhRab,
      penyebut: totalKategoriBerRab,
      ada_pengeluaran: adaPengeluaranPeriodeIni,
      skor: result.skorRab,
      pemicu_penalti: rabPenalti,
    },
  };

  await db
    .insert(schema.indikatorKepatuhan)
    .values({
      id: generateUuidV7(now.getTime()),
      kopdesId,
      periode,
      skorTotal: result.skorTotal.toFixed(2),
      kategori: result.kategori,
      skorBukti: result.skorBukti.toFixed(2),
      skorSinkron: result.skorSinkron.toFixed(2),
      skorAnomali: result.skorAnomali.toFixed(2),
      skorRab: result.skorRab.toFixed(2),
      bobotSnapshot: result.bobot,
      detailKomponen,
      dihitungPada: now,
    })
    .onConflictDoUpdate({
      target: [schema.indikatorKepatuhan.kopdesId, schema.indikatorKepatuhan.periode],
      set: {
        skorTotal: result.skorTotal.toFixed(2),
        kategori: result.kategori,
        skorBukti: result.skorBukti.toFixed(2),
        skorSinkron: result.skorSinkron.toFixed(2),
        skorAnomali: result.skorAnomali.toFixed(2),
        skorRab: result.skorRab.toFixed(2),
        bobotSnapshot: result.bobot,
        detailKomponen,
        dihitungPada: now,
      },
    });

  return {
    kopdes_id: kopdesId,
    periode,
    skor_total: result.skorTotal,
    kategori: result.kategori,
    skor_bukti: result.skorBukti,
    skor_sinkron: result.skorSinkron,
    skor_anomali: result.skorAnomali,
    skor_rab: result.skorRab,
    bobot: result.bobot,
    komponen: detailKomponen,
    dihitung_pada: now.toISOString(),
  };
}

export async function recomputeComplianceAllActiveKopdes(
  db: DbExecutor,
  periode: string,
  now: Date = new Date(),
): Promise<number> {
  const activeKopdes = await db
    .select({ id: schema.kopdes.id })
    .from(schema.kopdes)
    .where(eq(schema.kopdes.status, "AKTIF"));

  for (const k of activeKopdes) {
    await calculateAndPersistCompliance(db, { kopdesId: k.id, periode, now });
  }
  return activeKopdes.length;
}

export function currentPeriodeWib(now: Date = new Date()): string {
  const compact = formatDateCompactKopdes(now, "Asia/Jakarta");
  return `${compact.slice(0, 4)}-${compact.slice(4, 6)}`;
}

export function getInternalDbForCompliance() {
  return getInternalRwDb();
}

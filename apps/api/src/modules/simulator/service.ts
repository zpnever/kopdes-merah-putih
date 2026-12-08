import { createHash } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import type {
  JenisAnomali,
  KategoriPengeluaran,
  MetodeBayar,
  StatusAnomali,
  SumberBayar,
  TingkatKeparahan,
} from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { and, eq, inArray, sql } from "drizzle-orm";
import { pingClickHouse } from "../../lib/clickhouse.ts";
import { env } from "../../lib/env.ts";
import { logger } from "../../lib/logger.ts";
import {
  clearClickHouseFallbackCooldown,
  formatIsoDateUtc,
} from "../../repositories/analytics/index.ts";
import { calculateAndPersistCompliance, currentPeriodeWib } from "../kepatuhan/service.ts";
import { runOlapSyncSingleFlight } from "../olap/sync.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;

// PNG 1x1 transparan valid (67 byte) agar pratinjau bukti simulasi tidak 404
const TINY_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const TINY_PNG_SHA256 = createHash("sha256").update(TINY_PNG_BYTES).digest("hex");
const SIM_PROOF_REL_PATH = "simulasi/nota-demo.png";

// Distribusi bobot jam lokal Indonesia (00..23) — ramai pagi (07-11) & sore (16-20)
const HOUR_WEIGHTS: readonly number[] = [
  0, 0, 0, 0, 0, 0, 2, 7, 12, 14, 11, 8, 5, 4, 5, 7, 11, 13, 10, 9, 6, 2, 0, 0,
];
const HOUR_WEIGHT_TOTAL = HOUR_WEIGHTS.reduce((s, w) => s + w, 0);

const VOID_REASONS = [
  "Simulasi: pembeli membatalkan pesanan sebelum keluar toko",
  "Simulasi: salah input kuantitas oleh kasir",
  "Simulasi: konsumen mengganti metode pembayaran",
];

const OVERRIDE_REASONS = [
  "Simulasi: penyesuaian harga kemasan sedikit penyok",
  "Simulasi: potongan khusus pembelian langganan warga",
  "Simulasi: pembulatan harga eceran barang non-HET",
];

const ANOMALY_CLOSED_CONCLUSIONS = {
  SELESAI_DIBENARKAN:
    "Hasil verifikasi simulasi: terdapat dokumen pendukung sah dan disetujui dinas.",
  SELESAI_TERBUKTI: "Hasil audit simulasi: temuan terbukti, pengurus diberikan surat pembinaan.",
} as const;

const OP_EXPENSE_TEMPLATES: Record<
  Exclude<KategoriPengeluaran, "PEMBELIAN_BARANG">,
  Array<{ penerima: string; ket: string; min: number; max: number }>
> = {
  OPERASIONAL: [
    {
      penerima: "PLN Persero",
      ket: "Simulasi tagihan listrik kios Kopdes",
      min: 350_000,
      max: 950_000,
    },
    {
      penerima: "PDAM & Internet Desa",
      ket: "Simulasi air bersih & internet POS",
      min: 250_000,
      max: 550_000,
    },
    {
      penerima: "Toko ATK Makmur",
      ket: "Simulasi kertas thermal 58mm & plastik",
      min: 120_000,
      max: 420_000,
    },
  ],
  TRANSPORTASI: [
    {
      penerima: "BUMDes Angkutan",
      ket: "Simulasi ongkos angkut distribusi sembako",
      min: 200_000,
      max: 750_000,
    },
    {
      penerima: "SPBU Kecamatan",
      ket: "Simulasi BBM kendaraan operasional",
      min: 180_000,
      max: 500_000,
    },
  ],
  GAJI: [
    {
      penerima: "Tim Kasir Kopdes",
      ket: "Simulasi honor bulanan kasir & petugas stok",
      min: 2_200_000,
      max: 4_800_000,
    },
  ],
  LAIN_LAIN: [
    {
      penerima: "Karang Taruna Desa",
      ket: "Simulasi kebersihan & keamanan lingkungan kios",
      min: 150_000,
      max: 450_000,
    },
  ],
};

interface CachedBarang {
  id: string;
  kodeSku: string;
  nama: string;
  kategori: string;
  satuan: string;
  hargaBeli: number;
  hargaJual: number;
  teregulasi: boolean;
  kenaPpn: boolean;
  tarifPpnPersen: number;
  stokSaldo: number;
  weight: number;
  promo: { id: string; label: string; minQty: number; diskonSatuan: number } | null;
}

interface CachedKopdes {
  id: string;
  kode: string;
  nama: string;
  provinsiKode: string;
  provinsiNama: string;
  kabKotaKode: string;
  kabKotaNama: string;
  zonaWaktu: string;
  kasirId: string;
  perangkatId: string;
  pemasok: Array<{ id: string; nama: string }>;
  barang: CachedBarang[];
  totalWeight: number;
}

export interface SimulatorStartConfig {
  kopdes_ids: string[];
  rate_per_sec: number; // 1..10
  max_duration_sec: number; // 10..300
  max_transactions: number; // 10..5000
  sync_interval_sec: number; // 3..30
  qris_ratio: number; // 0..1
  void_ratio: number; // 0..0.3
  override_ratio: number; // 0..0.3
  include_restock: boolean;
  include_anomalies: boolean;
  margin_tipis_ratio: number; // 0..0.4
  tanpa_bukti_ratio: number; // 0..0.5
}

export interface SimulatorBurstConfig {
  kopdes_ids: string[];
  days: number; // 7..180
  avg_sales_per_day_per_kopdes: number; // 1..30
  qris_ratio: number;
  void_ratio: number;
  override_ratio: number;
  include_restock: boolean;
  include_rab_expenses: boolean;
  include_anomalies: boolean;
  margin_tipis_ratio: number;
  tanpa_bukti_ratio: number;
  sync_clickhouse: boolean;
}

export interface SimulatorRecentEvent {
  waktu: string;
  jenis: "PENJUALAN" | "VOID" | "PEMBELIAN" | "ANOMALI" | "SYNC";
  kopdes_kode: string;
  ringkasan: string;
  nominal?: number;
}

export interface SimulatorStatusDto {
  enabled: boolean;
  is_production: boolean;
  running: boolean;
  burst_running: boolean;
  run_id: string | null;
  started_at: string | null;
  stopped_at: string | null;
  stop_reason: string | null;
  elapsed_sec: number;
  config: SimulatorStartConfig | null;
  target_kopdes: Array<{ id: string; kode: string; nama: string; kab_kota_nama: string }>;
  stats: {
    generated_sales: number;
    generated_voids: number;
    generated_overrides: number;
    generated_purchases: number;
    generated_anomalies: number;
    total_omzet_neto: number;
    total_pembelian: number;
    actual_tps: number;
    sync_runs: number;
    last_synced_at: string | null;
    last_sync_status: "idle" | "ok" | "clickhouse_unavailable" | "error";
  };
  last_error: string | null;
  recent_events: SimulatorRecentEvent[];
}

export interface SimulatorBurstResult {
  kopdes_count: number;
  days: number;
  from_date: string;
  to_date: string;
  duration_ms: number;
  generated_sales: number;
  generated_voids: number;
  generated_overrides: number;
  generated_purchases: number;
  generated_rab: number;
  generated_operational_expenses: number;
  generated_anomalies: number;
  total_omzet_neto: number;
  total_pembelian: number;
  periodes_recomputed: string[];
  clickhouse_sync: "synced" | "skipped_unavailable" | "skipped_busy" | "disabled";
}

let proofEnsured = false;
let seqCounter = 0;

function nextShortCode(): string {
  seqCounter = (seqCounter + 1) % 1_679_616; // 36^4
  const tsPart = (Date.now() % 46_656).toString(36).toUpperCase().padStart(3, "0");
  const cntPart = seqCounter.toString(36).toUpperCase().padStart(4, "0");
  return `${tsPart}${cntPart}`;
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickOne<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)] as T;
}

function pickWeightedHour(): number {
  let r = Math.random() * HOUR_WEIGHT_TOTAL;
  for (let h = 0; h < HOUR_WEIGHTS.length; h++) {
    r -= HOUR_WEIGHTS[h] ?? 0;
    if (r <= 0) return h;
  }
  return 9;
}

function pickWeightedBarang(k: CachedKopdes): CachedBarang {
  let r = Math.random() * k.totalWeight;
  for (const b of k.barang) {
    r -= b.weight;
    if (r <= 0) return b;
  }
  return k.barang[0] as CachedBarang;
}

function tzOffsetHours(zonaWaktu: string): number {
  if (zonaWaktu === "Asia/Makassar") return 8;
  if (zonaWaktu === "Asia/Jayapura") return 9;
  return 7;
}

function formatNum3(v: number): string {
  return v.toFixed(3);
}

async function ensureSimProofFile(): Promise<void> {
  if (proofEnsured) return;
  const fullPath = join(env.uploadRoot, SIM_PROOF_REL_PATH);
  try {
    await stat(fullPath);
    proofEnsured = true;
    return;
  } catch {
    await mkdir(join(env.uploadRoot, "simulasi"), { recursive: true });
    await writeFile(fullPath, TINY_PNG_BYTES);
    proofEnsured = true;
  }
}

async function loadTargetKopdes(
  db: InternalDb,
  kopdesIds: string[],
  fallbackActorId: string,
): Promise<CachedKopdes[]> {
  const kRows = await db
    .select()
    .from(schema.kopdes)
    .where(and(inArray(schema.kopdes.id, kopdesIds), eq(schema.kopdes.status, "AKTIF")));

  if (kRows.length === 0) return [];
  const ids = kRows.map((k) => k.id);

  const [users, devices, suppliers, products, promos] = await Promise.all([
    db
      .select({
        id: schema.pengguna.id,
        kopdesId: schema.pengguna.kopdesId,
        peran: schema.pengguna.peran,
      })
      .from(schema.pengguna)
      .where(and(inArray(schema.pengguna.kopdesId, ids), eq(schema.pengguna.status, "AKTIF"))),
    db
      .select({
        id: schema.perangkatPos.id,
        kopdesId: schema.perangkatPos.kopdesId,
        kodePerangkat: schema.perangkatPos.kodePerangkat,
      })
      .from(schema.perangkatPos)
      .where(
        and(
          inArray(schema.perangkatPos.kopdesId, ids),
          eq(schema.perangkatPos.kodePerangkat, "SIM01"),
        ),
      ),
    db
      .select({
        id: schema.pemasok.id,
        kopdesId: schema.pemasok.kopdesId,
        nama: schema.pemasok.nama,
      })
      .from(schema.pemasok)
      .where(and(inArray(schema.pemasok.kopdesId, ids), eq(schema.pemasok.aktif, true))),
    db
      .select({
        id: schema.barang.id,
        kopdesId: schema.barang.kopdesId,
        kodeSku: schema.barang.kodeSku,
        nama: schema.barang.nama,
        kategori: schema.barang.kategori,
        satuan: schema.barang.satuan,
        hargaBeli: schema.barang.hargaBeli,
        hargaJual: schema.barang.hargaJual,
        teregulasi: schema.barang.teregulasi,
        kenaPpn: schema.barang.kenaPpn,
        tarifPpnPersen: schema.barang.tarifPpnPersen,
        stokSaldo: schema.stok.saldo,
      })
      .from(schema.barang)
      .leftJoin(schema.stok, eq(schema.barang.id, schema.stok.barangId))
      .where(and(inArray(schema.barang.kopdesId, ids), eq(schema.barang.aktif, true))),
    db
      .select({
        id: schema.promoBarang.id,
        barangId: schema.promoBarang.barangId,
        namaLabel: schema.promoBarang.namaLabel,
        jenis: schema.promoBarang.jenis,
        minQty: schema.promoBarang.minQty,
        nilai: schema.promoBarang.nilai,
      })
      .from(schema.promoBarang)
      .where(and(inArray(schema.promoBarang.kopdesId, ids), eq(schema.promoBarang.aktif, true))),
  ]);

  const deviceMap = new Map(devices.map((d) => [d.kopdesId, d.id]));
  const missingDevices = ids.filter((id) => !deviceMap.has(id));
  if (missingDevices.length > 0) {
    const inserted = missingDevices.map((kopdesId) => ({
      id: generateUuidV7(),
      kopdesId,
      kodePerangkat: "SIM01",
      nama: "Perangkat Simulator Demo OLAP",
      deviceFingerprint: `sim-${kopdesId.slice(0, 8)}`,
      status: "AKTIF" as const,
    }));
    await db.insert(schema.perangkatPos).values(inserted).onConflictDoNothing();
    const reloaded = await db
      .select({ id: schema.perangkatPos.id, kopdesId: schema.perangkatPos.kopdesId })
      .from(schema.perangkatPos)
      .where(
        and(
          inArray(schema.perangkatPos.kopdesId, missingDevices),
          eq(schema.perangkatPos.kodePerangkat, "SIM01"),
        ),
      );
    for (const d of reloaded) deviceMap.set(d.kopdesId, d.id);
  }

  const promoByBarang = new Map<string, (typeof promos)[number]>();
  for (const pr of promos) {
    if (!promoByBarang.has(pr.barangId)) promoByBarang.set(pr.barangId, pr);
  }

  const result: CachedKopdes[] = [];
  for (const k of kRows) {
    const perangkatId = deviceMap.get(k.id);
    if (!perangkatId) continue;

    const kUsers = users.filter((u) => u.kopdesId === k.id);
    const kasirId =
      kUsers.find((u) => u.peran === "KASIR")?.id ??
      kUsers.find((u) => u.peran === "PENGURUS")?.id ??
      fallbackActorId;

    const kProducts = products
      .filter((p) => p.kopdesId === k.id)
      .sort((a, b) => a.kodeSku.localeCompare(b.kodeSku));
    if (kProducts.length === 0) continue;

    // Pastikan baris stok ada untuk setiap barang
    const missingStok = kProducts.filter((p) => p.stokSaldo === null);
    if (missingStok.length > 0) {
      await db
        .insert(schema.stok)
        .values(
          missingStok.map((p) => ({
            barangId: p.id,
            kopdesId: k.id,
            saldo: "50.000",
            updatedAt: new Date(),
          })),
        )
        .onConflictDoNothing();
    }

    // Bobot Zipf agar produk terlaris & slow-moving terlihat realistis
    const cachedBarang: CachedBarang[] = kProducts.map((p, idx) => {
      const isTailSlow = kProducts.length >= 5 && idx >= kProducts.length - 1;
      const weight = isTailSlow ? 0.08 : Math.max(1, Math.round(14 / (idx + 1.2)));
      const hargaJual = Number(p.hargaJual);
      const hargaBeli = Number(p.hargaBeli);
      let promo: CachedBarang["promo"] = null;
      const rawPromo = promoByBarang.get(p.id);
      // BR-17: barang teregulasi (HET) DILARANG diberi promo/diskon!
      if (!p.teregulasi && rawPromo) {
        let diskonSatuan = 0;
        const nilai = Number(rawPromo.nilai);
        if (rawPromo.jenis === "DISKON_NOMINAL") diskonSatuan = Math.min(hargaJual - 100, nilai);
        else if (rawPromo.jenis === "DISKON_PERSEN")
          diskonSatuan = Math.round((hargaJual * Math.min(40, nilai)) / 100);
        else if (rawPromo.jenis === "HARGA_SPESIAL" || rawPromo.jenis === "GROSIR_BERTINGKAT")
          diskonSatuan = Math.max(0, hargaJual - nilai);
        if (diskonSatuan > 0 && diskonSatuan < hargaJual) {
          promo = {
            id: rawPromo.id,
            label: rawPromo.namaLabel,
            minQty: Math.max(1, Number(rawPromo.minQty)),
            diskonSatuan,
          };
        }
      }
      return {
        id: p.id,
        kodeSku: p.kodeSku,
        nama: p.nama,
        kategori: p.kategori,
        satuan: p.satuan,
        hargaBeli,
        hargaJual,
        teregulasi: Boolean(p.teregulasi),
        kenaPpn: Boolean(p.kenaPpn),
        tarifPpnPersen: Number(p.tarifPpnPersen ?? 0),
        stokSaldo: Number(p.stokSaldo ?? 50),
        weight,
        promo,
      };
    });

    const totalWeight = cachedBarang.reduce((s, b) => s + b.weight, 0);
    result.push({
      id: k.id,
      kode: k.kode,
      nama: k.nama,
      provinsiKode: k.provinsiKode,
      provinsiNama: k.provinsiNama,
      kabKotaKode: k.kabKotaKode,
      kabKotaNama: k.kabKotaNama,
      zonaWaktu: k.zonaWaktu,
      kasirId,
      perangkatId,
      pemasok: suppliers
        .filter((s) => s.kopdesId === k.id)
        .map((s) => ({ id: s.id, nama: s.nama })),
      barang: cachedBarang,
      totalWeight,
    });
  }

  return result;
}

interface GeneratedBatchCounters {
  sales: number;
  voids: number;
  overrides: number;
  purchases: number;
  anomalies: number;
  omzetNeto: number;
  totalPembelian: number;
  events: SimulatorRecentEvent[];
}

async function insertSimulatedTickBatch(
  db: InternalDb,
  params: {
    targets: CachedKopdes[];
    timestamps: Array<{ kopdes: CachedKopdes; waktu: Date; priceDriftFactor: number }>;
    actorId: string;
    qrisRatio: number;
    voidRatio: number;
    overrideRatio: number;
    includeRestock: boolean;
    includeAnomalies: boolean;
    marginTipisRatio: number;
    tanpaBuktiRatio: number;
    allowClosedAnomalies: boolean;
    recordEventsLimit: number;
  },
): Promise<GeneratedBatchCounters> {
  const trxValues: Array<typeof schema.transaksiPenjualan.$inferInsert> = [];
  const detailValues: Array<typeof schema.detailPenjualan.$inferInsert> = [];
  const pemValues: Array<typeof schema.pemasukan.$inferInsert> = [];
  const mutasiValues: Array<typeof schema.mutasiStok.$inferInsert> = [];
  const pembValues: Array<typeof schema.pembelian.$inferInsert> = [];
  const detailPembValues: Array<typeof schema.detailPembelian.$inferInsert> = [];
  const pengValues: Array<typeof schema.pengeluaran.$inferInsert> = [];
  const buktiValues: Array<typeof schema.buktiTransaksi.$inferInsert> = [];
  const anomValues: Array<typeof schema.anomali.$inferInsert> = [];
  const touchedBarangStok = new Map<string, { saldo: number; updatedAt: Date }>();

  const counters: GeneratedBatchCounters = {
    sales: 0,
    voids: 0,
    overrides: 0,
    purchases: 0,
    anomalies: 0,
    omzetNeto: 0,
    totalPembelian: 0,
    events: [],
  };

  const pushEvent = (ev: SimulatorRecentEvent) => {
    if (counters.events.length < params.recordEventsLimit) {
      counters.events.push(ev);
    }
  };

  // Helper auto-restock PO saat stok barang menipis (< 12) atau secara berkala
  const maybeQueueRestock = (k: CachedKopdes, waktu: Date, drift: number, force = false) => {
    if (!params.includeRestock || k.pemasok.length === 0) return;
    const lowItems = k.barang.filter((b) => b.stokSaldo < 12);
    const chosen: CachedBarang[] =
      lowItems.length > 0
        ? lowItems.slice(0, randInt(1, Math.min(3, lowItems.length)))
        : force
          ? [pickWeightedBarang(k)]
          : [];
    if (chosen.length === 0) return;

    const sup = pickOne(k.pemasok);
    const pembId = generateUuidV7(waktu.getTime());
    const dateCompact = formatIsoDateUtc(waktu).replace(/-/g, "");
    const dateIso = formatIsoDateUtc(waktu);
    const nomorPembelian = `PO-${k.kode}-${dateCompact}-SIM01-${nextShortCode()}`.slice(0, 48);
    const sumberBayar: SumberBayar = Math.random() < 0.72 ? "TRANSFER_PUSAT" : "LACI_KASIR";
    const isTanpaBukti = Math.random() < params.tanpaBuktiRatio;
    const statusBukti = isTanpaBukti ? "TANPA_BUKTI" : "LENGKAP";

    let totalPo = 0;
    let marginTipisItemName: string | null = null;
    let marginTipisHargaBeli = 0;
    let marginTipisHargaJual = 0;

    for (const b of chosen) {
      const qty = randInt(15, 45);
      const isMarginTipis = Math.random() < params.marginTipisRatio;
      const jitter = 0.96 + Math.random() * 0.09; // ±4-5%
      let hargaBeli = Math.max(500, Math.round((b.hargaBeli * drift * jitter) / 100) * 100);
      if (isMarginTipis) {
        // Pastikan kena aturan BR-20 (margin <= max(500, 5% harga_jual))
        const tight = Math.max(
          500,
          Math.round((b.hargaJual * (0.96 + Math.random() * 0.03)) / 100) * 100,
        );
        hargaBeli = Math.min(b.hargaJual, tight);
      }
      const actualMarginTipis =
        b.hargaJual - hargaBeli <= Math.max(500, Math.round(b.hargaJual * 0.05));
      const subtotal = qty * hargaBeli;
      totalPo += subtotal;

      const prevSaldo = b.stokSaldo;
      const newSaldo = prevSaldo + qty;
      b.stokSaldo = newSaldo;
      touchedBarangStok.set(b.id, { saldo: newSaldo, updatedAt: waktu });

      detailPembValues.push({
        id: generateUuidV7(waktu.getTime()),
        pembelianId: pembId,
        barangId: b.id,
        jumlah: formatNum3(qty),
        hargaBeliSatuan: hargaBeli,
        hargaBeliSebelumnya: b.hargaBeli,
        hargaJualSaatItu: b.hargaJual,
        isMarginTipis: actualMarginTipis,
        subtotal,
      });

      mutasiValues.push({
        id: generateUuidV7(waktu.getTime()),
        kopdesId: k.id,
        barangId: b.id,
        jenis: "PEMBELIAN",
        jumlahDelta: formatNum3(qty),
        saldoSesudah: formatNum3(newSaldo),
        referensiTipe: "PEMBELIAN",
        referensiId: pembId,
        alasan: `Simulasi kulakan dari ${sup.nama}`,
        dibuatOleh: k.kasirId,
        waktu,
      });

      if (actualMarginTipis && !marginTipisItemName) {
        marginTipisItemName = b.nama;
        marginTipisHargaBeli = hargaBeli;
        marginTipisHargaJual = b.hargaJual;
      }
    }

    if (totalPo <= 0) return;

    pembValues.push({
      id: pembId,
      nomorPembelian,
      kopdesId: k.id,
      pemasokId: sup.id,
      kasirId: k.kasirId,
      perangkatId: k.perangkatId,
      nomorNotaPemasok: `SIM-INV-${nextShortCode()}`,
      waktuPembelian: waktu,
      total: totalPo,
      sumberBayar,
      statusBukti,
      catatan: "Restock otomatis oleh Simulator Demo OLAP",
      createdOffline: false,
      syncedAt: new Date(),
    });

    const pengId = generateUuidV7(waktu.getTime());
    pengValues.push({
      id: pengId,
      kopdesId: k.id,
      kategori: "PEMBELIAN_BARANG",
      nominal: totalPo,
      tanggal: dateIso,
      penerima: sup.nama,
      keterangan: `Simulasi pembelian stok ${nomorPembelian}`,
      sumberBayar,
      statusBukti,
      pembelianId: pembId,
      entriKoreksi: false,
      dibuatOleh: k.kasirId,
      createdAt: new Date(),
    });

    if (!isTanpaBukti) {
      const isValid = Math.random() < 0.86;
      buktiValues.push({
        id: generateUuidV7(waktu.getTime()),
        kopdesId: k.id,
        pengeluaranId: pengId,
        pembelianId: pembId,
        jenis: "NOTA",
        storagePath: SIM_PROOF_REL_PATH,
        originalFilename: `simulasi-${nomorPembelian}.png`,
        mimeType: "image/png",
        sizeBytes: TINY_PNG_BYTES.length,
        sha256Checksum: TINY_PNG_SHA256,
        statusVerifikasi: isValid ? "VALID" : "BELUM_DIVERIFIKASI",
        diverifikasiOleh: isValid ? params.actorId : null,
        catatanVerifikasi: isValid ? "Terverifikasi otomatis (data simulasi demo)" : null,
        waktuVerifikasi: isValid ? new Date() : null,
        diunggahOleh: k.kasirId,
        createdAt: new Date(),
      });
    } else if (params.includeAnomalies) {
      const st = pickAnomalyStatus(params.allowClosedAnomalies);
      anomValues.push(
        buildAnomalyInsert({
          kopdesId: k.id,
          jenis: "TANPA_BUKTI",
          keparahan: "SEDANG",
          referensiTipe: "PENGELUARAN",
          referensiId: pengId,
          judul: `[Simulasi] Pembelian ${nomorPembelian} tanpa nota bukti`,
          nilaiTerukur: totalPo,
          nilaiPembanding: 0,
          status: st,
          waktu,
          actorId: params.actorId,
        }),
      );
      counters.anomalies++;
    }

    if (params.includeAnomalies && marginTipisItemName) {
      const st = pickAnomalyStatus(params.allowClosedAnomalies);
      anomValues.push(
        buildAnomalyInsert({
          kopdesId: k.id,
          jenis: "MARGIN_TIPIS",
          keparahan: "RENDAH",
          referensiTipe: "PEMBELIAN",
          referensiId: pembId,
          judul: `[Simulasi] Margin tipis pada kulakan ${marginTipisItemName}`,
          nilaiTerukur: marginTipisHargaBeli,
          nilaiPembanding: marginTipisHargaJual,
          status: st,
          waktu,
          actorId: params.actorId,
        }),
      );
      counters.anomalies++;
    }

    if (params.includeAnomalies && totalPo > 5_000_000) {
      const st = pickAnomalyStatus(params.allowClosedAnomalies);
      anomValues.push(
        buildAnomalyInsert({
          kopdesId: k.id,
          jenis: "TRANSAKSI_BESAR",
          keparahan: "TINGGI",
          referensiTipe: "PENGELUARAN",
          referensiId: pengId,
          judul: `[Simulasi] Pengeluaran kulakan bernilai besar (${nomorPembelian})`,
          nilaiTerukur: totalPo,
          nilaiPembanding: 5_000_000,
          status: st,
          waktu,
          actorId: params.actorId,
        }),
      );
      counters.anomalies++;
    }

    counters.purchases++;
    counters.totalPembelian += totalPo;
    pushEvent({
      waktu: waktu.toISOString(),
      jenis: "PEMBELIAN",
      kopdes_kode: k.kode,
      ringkasan: `Restock ${chosen.length} item dari ${sup.nama}`,
      nominal: totalPo,
    });
  };

  for (const item of params.timestamps) {
    const { kopdes: k, waktu, priceDriftFactor } = item;
    // Pastikan stok mencukupi sebelum transaksi
    maybeQueueRestock(
      k,
      new Date(waktu.getTime() - 60_000),
      priceDriftFactor,
      Math.random() < 0.045,
    );

    const lineCount = randInt(1, Math.min(4, k.barang.length));
    const chosenSet = new Set<string>();
    const chosenLines: CachedBarang[] = [];
    for (let attempt = 0; attempt < lineCount * 4 && chosenLines.length < lineCount; attempt++) {
      const candidate = pickWeightedBarang(k);
      if (chosenSet.has(candidate.id)) continue;
      chosenSet.add(candidate.id);
      chosenLines.push(candidate);
    }
    if (chosenLines.length === 0) continue;

    const trxId = generateUuidV7(waktu.getTime());
    const dateCompact = formatIsoDateUtc(waktu).replace(/-/g, "");
    const dateIso = formatIsoDateUtc(waktu);
    const nomorTransaksi = `${k.kode}-${dateCompact}-SIM01-${nextShortCode()}`.slice(0, 48);
    const metodeBayar: MetodeBayar = Math.random() < params.qrisRatio ? "QRIS_STATIS" : "TUNAI";
    const isVoid = Math.random() < params.voidRatio;
    const voidAlasan = isVoid ? pickOne(VOID_REASONS) : null;
    const wantOverride = Math.random() < params.overrideRatio;

    let subtotalNormal = 0;
    let totalDiskon = 0;
    let totalPpn = 0;
    let total = 0;
    let hasOverride = false;

    const pendingDetails: Array<typeof schema.detailPenjualan.$inferInsert> = [];
    const pendingSoldQty: Array<{ barang: CachedBarang; qty: number }> = [];

    for (const b of chosenLines) {
      const qty = randInt(1, b.teregulasi ? 3 : 5);
      const hargaStandar = b.hargaJual;
      let promoId: string | null = null;
      let promoLabel: string | null = null;
      let diskonSatuan = 0;
      let isOverride = false;
      let alasanOverride: string | null = null;

      // BR-05 & BR-17: barang HET tidak boleh promo atau override!
      if (!b.teregulasi) {
        if (b.promo && qty >= b.promo.minQty) {
          promoId = b.promo.id;
          promoLabel = b.promo.label;
          diskonSatuan = b.promo.diskonSatuan;
        } else if (wantOverride && !hasOverride) {
          isOverride = true;
          hasOverride = true;
          diskonSatuan = Math.min(
            Math.max(200, Math.round((hargaStandar * 0.08) / 100) * 100),
            Math.max(0, hargaStandar - 500),
          );
          alasanOverride = pickOne(OVERRIDE_REASONS);
        }
      }

      const hargaJualSnapshot = Math.max(100, hargaStandar - diskonSatuan);
      const lineNormal = qty * hargaStandar;
      const lineAfterDisc = qty * hargaJualSnapshot;
      const linePpn =
        b.kenaPpn && b.tarifPpnPersen > 0
          ? Math.round((lineAfterDisc * b.tarifPpnPersen) / 100)
          : 0;
      const lineSubtotal = lineAfterDisc + linePpn;

      subtotalNormal += lineNormal;
      totalDiskon += qty * diskonSatuan;
      totalPpn += linePpn;
      total += lineSubtotal;

      pendingDetails.push({
        id: generateUuidV7(waktu.getTime()),
        transaksiId: trxId,
        barangId: b.id,
        kodeSkuSnapshot: b.kodeSku,
        namaBarangSnapshot: b.nama,
        satuanSnapshot: b.satuan,
        teregulasiSnapshot: b.teregulasi,
        jumlah: formatNum3(qty),
        hargaStandar,
        promoId,
        promoLabelSnapshot: promoLabel,
        diskonSatuan,
        hargaJualSnapshot,
        tarifPpnPersen: b.tarifPpnPersen.toFixed(2),
        nominalPpn: linePpn,
        subtotal: lineSubtotal,
        isOverride,
        alasanOverride,
      });
      pendingSoldQty.push({ barang: b, qty });
    }

    if (total <= 0) continue;

    const uangDiterima = metodeBayar === "QRIS_STATIS" ? total : Math.ceil(total / 10_000) * 10_000;
    const kembalian = Math.max(0, uangDiterima - total);
    const nowSync = new Date();

    trxValues.push({
      id: trxId,
      nomorTransaksi,
      kopdesId: k.id,
      kasirId: k.kasirId,
      perangkatId: k.perangkatId,
      waktuTransaksi: waktu,
      subtotalNormal,
      totalDiskon,
      totalPpn,
      total,
      metodeBayar,
      uangDiterima,
      kembalian,
      referensiPembayaran: metodeBayar === "QRIS_STATIS" ? `SIM-RRN-${nextShortCode()}` : null,
      hasOverride,
      status: isVoid ? "VOID" : "NORMAL",
      voidAlasan,
      voidOleh: isVoid ? k.kasirId : null,
      voidWaktu: isVoid ? nowSync : null,
      createdOffline: Math.random() < 0.12,
      syncedAt: nowSync,
    });

    detailValues.push(...pendingDetails);

    // Mutasi stok & saldo
    for (const s of pendingSoldQty) {
      const afterSale = s.barang.stokSaldo - s.qty;
      s.barang.stokSaldo = afterSale;
      mutasiValues.push({
        id: generateUuidV7(waktu.getTime()),
        kopdesId: k.id,
        barangId: s.barang.id,
        jenis: "PENJUALAN",
        jumlahDelta: formatNum3(-s.qty),
        saldoSesudah: formatNum3(afterSale),
        referensiTipe: "PENJUALAN",
        referensiId: trxId,
        alasan: "Simulasi penjualan POS",
        dibuatOleh: k.kasirId,
        waktu,
      });
      if (isVoid) {
        const afterVoid = s.barang.stokSaldo + s.qty;
        s.barang.stokSaldo = afterVoid;
        mutasiValues.push({
          id: generateUuidV7(waktu.getTime()),
          kopdesId: k.id,
          barangId: s.barang.id,
          jenis: "VOID_PENJUALAN",
          jumlahDelta: formatNum3(s.qty),
          saldoSesudah: formatNum3(afterVoid),
          referensiTipe: "PENJUALAN",
          referensiId: trxId,
          alasan: voidAlasan ?? "Simulasi void penjualan",
          dibuatOleh: k.kasirId,
          waktu,
        });
      }
      touchedBarangStok.set(s.barang.id, { saldo: s.barang.stokSaldo, updatedAt: nowSync });
    }

    // Auto pemasukan (BR-18) + koreksi negatif bila VOID
    const pemId = generateUuidV7(waktu.getTime());
    pemValues.push({
      id: pemId,
      kopdesId: k.id,
      sumber: "PENJUALAN_POS",
      nominal: total,
      tanggal: dateIso,
      keterangan: `Simulasi penjualan POS ${nomorTransaksi}`,
      transaksiPenjualanId: trxId,
      entriKoreksi: false,
      dibuatOleh: k.kasirId,
      createdAt: nowSync,
    });
    if (isVoid) {
      pemValues.push({
        id: generateUuidV7(waktu.getTime()),
        kopdesId: k.id,
        sumber: "PENJUALAN_POS",
        nominal: -total,
        tanggal: dateIso,
        keterangan: `Koreksi VOID simulasi ${nomorTransaksi}`,
        transaksiPenjualanId: trxId,
        entriKoreksi: true,
        referensiKoreksiId: pemId,
        alasanKoreksi: voidAlasan ?? "Simulasi pembatalan transaksi",
        dibuatOleh: k.kasirId,
        createdAt: nowSync,
      });
      counters.voids++;
      pushEvent({
        waktu: waktu.toISOString(),
        jenis: "VOID",
        kopdes_kode: k.kode,
        ringkasan: `${nomorTransaksi} dibatalkan (${chosenLines.length} item)`,
        nominal: total,
      });
    } else {
      counters.omzetNeto += total;
      pushEvent({
        waktu: waktu.toISOString(),
        jenis: "PENJUALAN",
        kopdes_kode: k.kode,
        ringkasan: `${chosenLines.length} item · ${metodeBayar === "QRIS_STATIS" ? "QRIS" : "Tunai"}${hasOverride ? " · Override" : ""}`,
        nominal: total,
      });
    }

    if (hasOverride) {
      counters.overrides++;
      if (params.includeAnomalies && Math.random() < 0.25) {
        const st = pickAnomalyStatus(params.allowClosedAnomalies);
        anomValues.push(
          buildAnomalyInsert({
            kopdesId: k.id,
            jenis: "OVERRIDE_HARGA_BERULANG",
            keparahan: "SEDANG",
            referensiTipe: "PENJUALAN",
            referensiId: trxId,
            judul: `[Simulasi] Override harga non-HET pada ${nomorTransaksi}`,
            nilaiTerukur: totalDiskon,
            nilaiPembanding: subtotalNormal,
            status: st,
            waktu,
            actorId: params.actorId,
          }),
        );
        counters.anomalies++;
      }
    }

    counters.sales++;
  }

  if (buktiValues.length > 0) {
    await ensureSimProofFile();
  }

  await db.transaction(async (tx) => {
    if (pembValues.length > 0) await tx.insert(schema.pembelian).values(pembValues);
    if (detailPembValues.length > 0)
      await tx.insert(schema.detailPembelian).values(detailPembValues);
    if (pengValues.length > 0) await tx.insert(schema.pengeluaran).values(pengValues);
    if (buktiValues.length > 0) await tx.insert(schema.buktiTransaksi).values(buktiValues);

    if (trxValues.length > 0) await tx.insert(schema.transaksiPenjualan).values(trxValues);
    if (detailValues.length > 0) await tx.insert(schema.detailPenjualan).values(detailValues);
    if (pemValues.length > 0) await tx.insert(schema.pemasukan).values(pemValues);
    if (mutasiValues.length > 0) await tx.insert(schema.mutasiStok).values(mutasiValues);
    if (anomValues.length > 0)
      await tx.insert(schema.anomali).values(anomValues).onConflictDoNothing();

    for (const [barangId, st] of touchedBarangStok.entries()) {
      await tx
        .update(schema.stok)
        .set({ saldo: formatNum3(st.saldo), updatedAt: st.updatedAt })
        .where(eq(schema.stok.barangId, barangId));
    }
  });

  return counters;
}

function pickAnomalyStatus(allowClosed: boolean): StatusAnomali {
  if (!allowClosed) {
    return Math.random() < 0.8 ? "BARU" : "DITINJAU";
  }
  const r = Math.random();
  if (r < 0.34) return "BARU";
  if (r < 0.5) return "DITINJAU";
  if (r < 0.62) return "DALAM_PEMERIKSAAN";
  if (r < 0.82) return "SELESAI_DIBENARKAN";
  return "SELESAI_TERBUKTI";
}

function buildAnomalyInsert(input: {
  kopdesId: string;
  jenis: JenisAnomali;
  keparahan: TingkatKeparahan;
  referensiTipe: string;
  referensiId: string;
  judul: string;
  nilaiTerukur: number;
  nilaiPembanding: number;
  status: StatusAnomali;
  waktu: Date;
  actorId: string;
}): typeof schema.anomali.$inferInsert {
  const closed = input.status === "SELESAI_DIBENARKAN" || input.status === "SELESAI_TERBUKTI";
  return {
    id: generateUuidV7(input.waktu.getTime()),
    dedupKey: `SIM:${input.jenis}:${input.referensiId}:${nextShortCode()}`,
    kopdesId: input.kopdesId,
    jenis: input.jenis,
    keparahan: input.keparahan,
    referensiTipe: input.referensiTipe,
    referensiId: input.referensiId,
    judul: input.judul.slice(0, 200),
    nilaiTerukur: input.nilaiTerukur.toFixed(2),
    nilaiPembanding: input.nilaiPembanding.toFixed(2),
    keandalanRendah: false,
    metadata: { simulated: true },
    status: input.status,
    kesimpulanAkhir:
      input.status === "SELESAI_DIBENARKAN" || input.status === "SELESAI_TERBUKTI"
        ? ANOMALY_CLOSED_CONCLUSIONS[input.status]
        : null,
    ditutupOleh: closed ? input.actorId : null,
    ditutupPada: closed ? new Date() : null,
    waktuDeteksi: input.waktu,
    updatedAt: new Date(),
  };
}

// =============================================================================
// Singleton State Live Stream Simulator (in-process)
// =============================================================================

interface LiveRuntime {
  running: boolean;
  burstRunning: boolean;
  runId: string | null;
  actorId: string | null;
  startedAtMs: number | null;
  stoppedAtIso: string | null;
  stopReason: string | null;
  config: SimulatorStartConfig | null;
  targets: CachedKopdes[];
  timer: ReturnType<typeof setInterval> | null;
  tickBusy: boolean;
  lastSyncTriggerMs: number;
  db: InternalDb | null;
  stats: SimulatorStatusDto["stats"];
  lastError: string | null;
  recentEvents: SimulatorRecentEvent[];
}

const runtime: LiveRuntime = {
  running: false,
  burstRunning: false,
  runId: null,
  actorId: null,
  startedAtMs: null,
  stoppedAtIso: null,
  stopReason: null,
  config: null,
  targets: [],
  timer: null,
  tickBusy: false,
  lastSyncTriggerMs: 0,
  db: null,
  stats: {
    generated_sales: 0,
    generated_voids: 0,
    generated_overrides: 0,
    generated_purchases: 0,
    generated_anomalies: 0,
    total_omzet_neto: 0,
    total_pembelian: 0,
    actual_tps: 0,
    sync_runs: 0,
    last_synced_at: null,
    last_sync_status: "idle",
  },
  lastError: null,
  recentEvents: [],
};

function appendRecentEvents(items: SimulatorRecentEvent[]) {
  if (items.length === 0) return;
  runtime.recentEvents = [...items.reverse(), ...runtime.recentEvents].slice(0, 25);
}

async function triggerIncrementalClickHouseSync(
  db: InternalDb,
  actorId: string | null,
  recordLog: boolean,
): Promise<"synced" | "skipped_unavailable" | "skipped_busy"> {
  const chStatus = await pingClickHouse(1000);
  if (chStatus !== "ok") {
    runtime.stats.last_sync_status = "clickhouse_unavailable";
    return "skipped_unavailable";
  }
  const out = await runOlapSyncSingleFlight(db, {
    mode: "incremental",
    triggeredBy: "MANUAL",
    triggeredByUserId: actorId,
    recordLog,
  });
  if (out.skipped) return "skipped_busy";
  clearClickHouseFallbackCooldown();
  runtime.stats.sync_runs += 1;
  runtime.stats.last_synced_at = new Date().toISOString();
  runtime.stats.last_sync_status = "ok";
  appendRecentEvents([
    {
      waktu: new Date().toISOString(),
      jenis: "SYNC",
      kopdes_kode: "OLAP",
      ringkasan: `Sinkron inkremental ClickHouse (${out.result?.totalRows ?? 0} baris)`,
    },
  ]);
  return "synced";
}

export function getSimulatorStatus(): SimulatorStatusDto {
  const elapsedSec =
    runtime.startedAtMs !== null
      ? runtime.running
        ? Math.max(0, Math.round((Date.now() - runtime.startedAtMs) / 100) / 10)
        : runtime.stoppedAtIso
          ? Math.max(
              0,
              Math.round((new Date(runtime.stoppedAtIso).getTime() - runtime.startedAtMs) / 100) /
                10,
            )
          : 0
      : 0;

  return {
    enabled: env.enableDemoSimulator,
    is_production: env.isProd,
    running: runtime.running,
    burst_running: runtime.burstRunning,
    run_id: runtime.runId,
    started_at: runtime.startedAtMs ? new Date(runtime.startedAtMs).toISOString() : null,
    stopped_at: runtime.stoppedAtIso,
    stop_reason: runtime.stopReason,
    elapsed_sec: elapsedSec,
    config: runtime.config,
    target_kopdes: runtime.targets.map((t) => ({
      id: t.id,
      kode: t.kode,
      nama: t.nama,
      kab_kota_nama: t.kabKotaNama,
    })),
    stats: {
      ...runtime.stats,
      actual_tps:
        elapsedSec > 0.2 ? Math.round((runtime.stats.generated_sales / elapsedSec) * 10) / 10 : 0,
    },
    last_error: runtime.lastError,
    recent_events: runtime.recentEvents,
  };
}

export async function startLiveSimulator(
  db: InternalDb,
  config: SimulatorStartConfig,
  actorId: string,
): Promise<SimulatorStatusDto> {
  const targets = await loadTargetKopdes(db, config.kopdes_ids, actorId);
  if (targets.length === 0) {
    throw new Error(
      "Tidak ada Kopdes aktif dengan master barang aktif pada daftar target yang dipilih.",
    );
  }

  runtime.running = true;
  runtime.runId = generateUuidV7();
  runtime.actorId = actorId;
  runtime.startedAtMs = Date.now();
  runtime.stoppedAtIso = null;
  runtime.stopReason = null;
  runtime.config = config;
  runtime.targets = targets;
  runtime.tickBusy = false;
  runtime.lastSyncTriggerMs = Date.now();
  runtime.db = db;
  runtime.lastError = null;
  runtime.recentEvents = [];
  runtime.stats = {
    generated_sales: 0,
    generated_voids: 0,
    generated_overrides: 0,
    generated_purchases: 0,
    generated_anomalies: 0,
    total_omzet_neto: 0,
    total_pembelian: 0,
    actual_tps: 0,
    sync_runs: 0,
    last_synced_at: null,
    last_sync_status: "idle",
  };

  const runTick = async () => {
    if (!runtime.running || runtime.tickBusy || !runtime.config || !runtime.db) return;
    const elapsedSec = (Date.now() - (runtime.startedAtMs ?? Date.now())) / 1000;
    if (elapsedSec >= runtime.config.max_duration_sec) {
      await stopLiveSimulator("Batas durasi simulasi tercapai");
      return;
    }
    const remaining = runtime.config.max_transactions - runtime.stats.generated_sales;
    if (remaining <= 0) {
      await stopLiveSimulator("Batas maksimum transaksi tercapai");
      return;
    }

    runtime.tickBusy = true;
    try {
      const countThisTick = Math.min(runtime.config.rate_per_sec, remaining);
      const baseNow = Date.now();
      const timestamps = Array.from({ length: countThisTick }, (_, i) => ({
        kopdes: pickOne(runtime.targets),
        waktu: new Date(baseNow - (countThisTick - 1 - i) * Math.floor(900 / countThisTick)),
        priceDriftFactor: 0.98 + Math.random() * 0.06,
      }));

      const res = await insertSimulatedTickBatch(runtime.db, {
        targets: runtime.targets,
        timestamps,
        actorId: runtime.actorId ?? actorId,
        qrisRatio: runtime.config.qris_ratio,
        voidRatio: runtime.config.void_ratio,
        overrideRatio: runtime.config.override_ratio,
        includeRestock: runtime.config.include_restock,
        includeAnomalies: runtime.config.include_anomalies,
        marginTipisRatio: runtime.config.margin_tipis_ratio,
        tanpaBuktiRatio: runtime.config.tanpa_bukti_ratio,
        allowClosedAnomalies: false,
        recordEventsLimit: 4,
      });

      runtime.stats.generated_sales += res.sales;
      runtime.stats.generated_voids += res.voids;
      runtime.stats.generated_overrides += res.overrides;
      runtime.stats.generated_purchases += res.purchases;
      runtime.stats.generated_anomalies += res.anomalies;
      runtime.stats.total_omzet_neto += res.omzetNeto;
      runtime.stats.total_pembelian += res.totalPembelian;
      appendRecentEvents(res.events);

      const sinceLastSync = (Date.now() - runtime.lastSyncTriggerMs) / 1000;
      if (sinceLastSync >= runtime.config.sync_interval_sec) {
        runtime.lastSyncTriggerMs = Date.now();
        void triggerIncrementalClickHouseSync(runtime.db, runtime.actorId, false).catch((e) => {
          runtime.stats.last_sync_status = "error";
          logger.warn({ err: String(e) }, "Auto-sync ClickHouse simulator gagal");
        });
      }

      if (runtime.stats.generated_sales >= runtime.config.max_transactions) {
        await stopLiveSimulator("Batas maksimum transaksi tercapai");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      runtime.lastError = msg.slice(0, 500);
      logger.error({ err: msg }, "Tick simulator data gagal");
      await stopLiveSimulator("Dihentikan otomatis karena galat database");
    } finally {
      runtime.tickBusy = false;
    }
  };

  // Jalankan tick pertama segera lalu tiap 1 detik
  void runTick();
  runtime.timer = setInterval(() => {
    void runTick();
  }, 1000);

  return getSimulatorStatus();
}

export async function stopLiveSimulator(
  reason = "Dihentikan manual oleh Administrator",
): Promise<SimulatorStatusDto> {
  if (runtime.timer) {
    clearInterval(runtime.timer);
    runtime.timer = null;
  }
  const wasRunning = runtime.running;
  runtime.running = false;
  if (wasRunning) {
    runtime.stoppedAtIso = new Date().toISOString();
    runtime.stopReason = reason;
    if (runtime.db && runtime.targets.length > 0) {
      const periodeNow = currentPeriodeWib();
      try {
        await Promise.all(
          runtime.targets.map((k) =>
            calculateAndPersistCompliance(runtime.db as InternalDb, {
              kopdesId: k.id,
              periode: periodeNow,
            }),
          ),
        );
        await triggerIncrementalClickHouseSync(runtime.db, runtime.actorId, true);
      } catch (err) {
        logger.warn({ err: String(err) }, "Sinkronisasi akhir setelah stop simulator gagal");
      }
    }
  }
  return getSimulatorStatus();
}

export async function runHistoricalBurst(
  db: InternalDb,
  config: SimulatorBurstConfig,
  actorId: string,
): Promise<SimulatorBurstResult> {
  if (runtime.burstRunning || runtime.running) {
    throw new Error("Simulasi lain sedang berjalan. Hentikan live stream terlebih dahulu.");
  }
  runtime.burstRunning = true;
  const startedMs = performance.now();

  try {
    const targets = await loadTargetKopdes(db, config.kopdes_ids, actorId);
    if (targets.length === 0) {
      throw new Error(
        "Tidak ada Kopdes aktif dengan master barang aktif pada daftar target yang dipilih.",
      );
    }

    const totalEstimated = targets.length * config.days * config.avg_sales_per_day_per_kopdes;
    if (totalEstimated > 12_000) {
      throw new Error(
        `Estimasi transaksi (${totalEstimated.toLocaleString("id-ID")}) melebihi batas aman 12.000 transaksi per burst. Kurangi hari, jumlah Kopdes, atau rata-rata/hari.`,
      );
    }

    const now = new Date();
    const wibToday = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const toDateStr = formatIsoDateUtc(wibToday);
    const fromDt = new Date(wibToday.getTime() - (config.days - 1) * 86_400_000);
    const fromDateStr = formatIsoDateUtc(fromDt);

    // 1. Kumpulkan seluruh periode YYYY-MM untuk RAB & pengeluaran operasional
    const periodesSet = new Set<string>();
    const allEvents: Array<{ kopdes: CachedKopdes; waktu: Date; priceDriftFactor: number }> = [];

    for (let offset = config.days - 1; offset >= 0; offset--) {
      const dayDt = new Date(wibToday.getTime() - offset * 86_400_000);
      const dayIso = formatIsoDateUtc(dayDt);
      periodesSet.add(dayIso.slice(0, 7));
      const dow = dayDt.getUTCDay();
      const weekendBoost = dow === 0 || dow === 6 ? 1.28 : 1.0;
      // Tren kenaikan ringan harga beli +0..8% dari awal ke akhir periode
      const progress = config.days > 1 ? (config.days - 1 - offset) / (config.days - 1) : 1;
      const drift = 0.96 + progress * 0.08;

      for (const k of targets) {
        const variance = 0.6 + Math.random() * 0.85;
        const countToday = Math.max(
          0,
          Math.round(config.avg_sales_per_day_per_kopdes * weekendBoost * variance),
        );
        const tzH = tzOffsetHours(k.zonaWaktu);
        for (let i = 0; i < countToday; i++) {
          const localHour = pickWeightedHour();
          const minute = randInt(0, 59);
          const second = randInt(0, 59);
          const [y, m, d] = dayIso.split("-").map(Number);
          const utcMs = Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1, localHour - tzH, minute, second);
          // Jangan buat transaksi di masa depan
          const clampedMs = Math.min(utcMs, now.getTime() - randInt(5_000, 60_000));
          allEvents.push({
            kopdes: k,
            waktu: new Date(clampedMs),
            priceDriftFactor: drift,
          });
        }
      }
    }

    allEvents.sort((a, b) => a.waktu.getTime() - b.waktu.getTime());

    let generatedSales = 0;
    let generatedVoids = 0;
    let generatedOverrides = 0;
    let generatedPurchases = 0;
    let generatedAnomalies = 0;
    let totalOmzetNeto = 0;
    let totalPembelian = 0;
    let generatedRab = 0;
    let generatedOpExp = 0;

    // 2. Seed RAB & pengeluaran operasional realistis per bulan
    const periodes = [...periodesSet].sort();
    if (config.include_rab_expenses) {
      await ensureSimProofFile();
      const rabValues: Array<typeof schema.anggaran.$inferInsert> = [];
      const opPengValues: Array<typeof schema.pengeluaran.$inferInsert> = [];
      const opBuktiValues: Array<typeof schema.buktiTransaksi.$inferInsert> = [];
      const opAnomValues: Array<typeof schema.anomali.$inferInsert> = [];

      const scale = Math.max(1, config.avg_sales_per_day_per_kopdes / 6);
      for (const p of periodes) {
        for (const k of targets) {
          const rabByCat: Record<KategoriPengeluaran, number> = {
            PEMBELIAN_BARANG: Math.round((randInt(14, 28) * 1_000_000 * scale) / 100_000) * 100_000,
            OPERASIONAL: randInt(15, 32) * 100_000,
            TRANSPORTASI: randInt(8, 18) * 100_000,
            GAJI: randInt(30, 55) * 100_000,
            LAIN_LAIN: randInt(5, 12) * 100_000,
          };
          for (const [kat, nominal] of Object.entries(rabByCat) as Array<
            [KategoriPengeluaran, number]
          >) {
            rabValues.push({
              id: generateUuidV7(),
              kopdesId: k.id,
              periode: p,
              kategori: kat,
              nominal,
              catatan: "Draf RAB otomatis Simulator Demo OLAP",
              dibuatOleh: k.kasirId,
              terkunci: p < currentPeriodeWib(),
              dikunciOleh: p < currentPeriodeWib() ? actorId : null,
              dikunciPada: p < currentPeriodeWib() ? now : null,
            });
          }

          for (const kat of ["OPERASIONAL", "TRANSPORTASI", "GAJI", "LAIN_LAIN"] as const) {
            const tplList = OP_EXPENSE_TEMPLATES[kat];
            const picks = kat === "OPERASIONAL" ? randInt(1, 2) : 1;
            let catSpend = 0;
            for (let i = 0; i < picks; i++) {
              const tpl = pickOne(tplList);
              const nominal = Math.round(randInt(tpl.min, tpl.max) / 10_000) * 10_000;
              catSpend += nominal;
              const dayOfMonth = String(randInt(3, 25)).padStart(2, "0");
              const tgl = `${p}-${dayOfMonth}`;
              if (tgl > toDateStr) continue;
              const isTanpa = Math.random() < config.tanpa_bukti_ratio;
              const pengId = generateUuidV7();
              opPengValues.push({
                id: pengId,
                kopdesId: k.id,
                kategori: kat,
                nominal,
                tanggal: tgl,
                penerima: tpl.penerima,
                keterangan: tpl.ket,
                sumberBayar: "TRANSFER_PUSAT",
                statusBukti: isTanpa ? "TANPA_BUKTI" : "LENGKAP",
                entriKoreksi: false,
                dibuatOleh: k.kasirId,
                createdAt: now,
              });
              if (!isTanpa) {
                opBuktiValues.push({
                  id: generateUuidV7(),
                  kopdesId: k.id,
                  pengeluaranId: pengId,
                  jenis: "INVOICE",
                  storagePath: SIM_PROOF_REL_PATH,
                  originalFilename: `simulasi-${kat.toLowerCase()}-${p}.png`,
                  mimeType: "image/png",
                  sizeBytes: TINY_PNG_BYTES.length,
                  sha256Checksum: TINY_PNG_SHA256,
                  statusVerifikasi: "VALID",
                  diverifikasiOleh: actorId,
                  catatanVerifikasi: "Terverifikasi otomatis (data simulasi demo)",
                  waktuVerifikasi: now,
                  diunggahOleh: k.kasirId,
                  createdAt: now,
                });
              }
            }
            if (config.include_anomalies && catSpend > rabByCat[kat]) {
              const dt = new Date(`${p}-20T09:00:00.000Z`);
              opAnomValues.push(
                buildAnomalyInsert({
                  kopdesId: k.id,
                  jenis: "OVER_BUDGET",
                  keparahan: "TINGGI",
                  referensiTipe: "ANGGARAN",
                  referensiId: k.id,
                  judul: `[Simulasi] Realisasi ${kat} melebihi RAB ${p}`,
                  nilaiTerukur: catSpend,
                  nilaiPembanding: rabByCat[kat],
                  status: pickAnomalyStatus(true),
                  waktu: dt > now ? now : dt,
                  actorId,
                }),
              );
            }
          }
        }
      }

      await db.transaction(async (tx) => {
        if (rabValues.length > 0) {
          const res = await tx
            .insert(schema.anggaran)
            .values(rabValues)
            .onConflictDoNothing()
            .returning({ id: schema.anggaran.id });
          generatedRab = res.length;
        }
        if (opPengValues.length > 0) {
          await tx.insert(schema.pengeluaran).values(opPengValues);
          generatedOpExp = opPengValues.length;
        }
        if (opBuktiValues.length > 0) {
          await tx.insert(schema.buktiTransaksi).values(opBuktiValues);
        }
        if (opAnomValues.length > 0) {
          await tx.insert(schema.anomali).values(opAnomValues).onConflictDoNothing();
          generatedAnomalies += opAnomValues.length;
        }
      });
    }

    // 3. Insert transaksi penjualan & auto-restock pembelian dalam chunk 200 transaksi
    const CHUNK = 200;
    for (let i = 0; i < allEvents.length; i += CHUNK) {
      const slice = allEvents.slice(i, i + CHUNK);
      const res = await insertSimulatedTickBatch(db, {
        targets,
        timestamps: slice,
        actorId,
        qrisRatio: config.qris_ratio,
        voidRatio: config.void_ratio,
        overrideRatio: config.override_ratio,
        includeRestock: config.include_restock,
        includeAnomalies: config.include_anomalies,
        marginTipisRatio: config.margin_tipis_ratio,
        tanpaBuktiRatio: config.tanpa_bukti_ratio,
        allowClosedAnomalies: true,
        recordEventsLimit: 0,
      });
      generatedSales += res.sales;
      generatedVoids += res.voids;
      generatedOverrides += res.overrides;
      generatedPurchases += res.purchases;
      generatedAnomalies += res.anomalies;
      totalOmzetNeto += res.omzetNeto;
      totalPembelian += res.totalPembelian;
    }

    // 4. Hitung ulang skor kepatuhan BR-19 untuk setiap periode terdampak
    for (const p of periodes) {
      await Promise.all(
        targets.map((k) => calculateAndPersistCompliance(db, { kopdesId: k.id, periode: p })),
      );
    }

    // 5. Auto-sync ClickHouse jika diminta & aktif
    let clickhouseSync: SimulatorBurstResult["clickhouse_sync"] = "disabled";
    if (config.sync_clickhouse) {
      clickhouseSync = await triggerIncrementalClickHouseSync(db, actorId, true);
    }

    // Update riwayat singkat di status
    appendRecentEvents([
      {
        waktu: new Date().toISOString(),
        jenis: "PENJUALAN",
        kopdes_kode: `${targets.length} KPD`,
        ringkasan: `Burst ${config.days}H selesai: ${generatedSales.toLocaleString("id-ID")} penjualan, ${generatedPurchases.toLocaleString("id-ID")} PO`,
        nominal: totalOmzetNeto,
      },
    ]);

    return {
      kopdes_count: targets.length,
      days: config.days,
      from_date: fromDateStr,
      to_date: toDateStr,
      duration_ms: Math.round(performance.now() - startedMs),
      generated_sales: generatedSales,
      generated_voids: generatedVoids,
      generated_overrides: generatedOverrides,
      generated_purchases: generatedPurchases,
      generated_rab: generatedRab,
      generated_operational_expenses: generatedOpExp,
      generated_anomalies: generatedAnomalies,
      total_omzet_neto: totalOmzetNeto,
      total_pembelian: totalPembelian,
      periodes_recomputed: periodes,
      clickhouse_sync: clickhouseSync,
    };
  } finally {
    runtime.burstRunning = false;
  }
}

export async function resolveSimulatorKopdesIds(
  db: InternalDb,
  input: { kopdes_ids?: string[]; provinsi_kode?: string; kab_kota_kode?: string },
): Promise<string[]> {
  if (input.kopdes_ids && input.kopdes_ids.length > 0) {
    return [...new Set(input.kopdes_ids)];
  }
  const conds = [eq(schema.kopdes.status, "AKTIF")];
  if (input.provinsi_kode) conds.push(eq(schema.kopdes.provinsiKode, input.provinsi_kode));
  if (input.kab_kota_kode) conds.push(eq(schema.kopdes.kabKotaKode, input.kab_kota_kode));
  const rows = await db
    .select({ id: schema.kopdes.id })
    .from(schema.kopdes)
    .where(and(...conds))
    .orderBy(sql`${schema.kopdes.kode} ASC`);
  return rows.map((r) => r.id);
}

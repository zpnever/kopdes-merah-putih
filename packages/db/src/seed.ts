import { DEFAULT_BOBOT_KEPATUHAN, DEFAULT_THRESHOLDS } from "@kopdes/shared/constants";
import { klasifikasiHarga } from "@kopdes/shared/rules";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.ts";

// Deterministic UUID helpers agar seed 100% idempoten (ON CONFLICT DO NOTHING)
const u = (group: string, num: number) =>
  `01930000-${group}-7000-8000-${String(num).padStart(12, "0")}`;

const SEED_DATE = "2026-12-06";
const PROMO_START = new Date("2026-01-01T00:00:00.000Z");
const PROMO_END = new Date("2027-12-31T23:59:59.000Z");

export async function runSeed(url?: string): Promise<void> {
  const dbUrl =
    url ??
    process.env.DATABASE_MIGRATION_URL ??
    "postgresql://kopdes_admin:kopdes_admin_dev_only@127.0.0.1:5432/kopdes";

  const isProd = process.env.NODE_ENV === "production";
  const client = postgres(dbUrl, { max: 1, onnotice: () => {} });
  const db = drizzle(client, { schema });

  try {
    console.log("[db:seed] Mulai seeding data deterministik (idempoten)...");

    // 1. Wilayah (Nasional + 3 Provinsi + 6 Kab/Kota)
    await db
      .insert(schema.wilayah)
      .values([
        { kode: "00", nama: "Nasional", level: "NASIONAL", parentKode: null },
        { kode: "32", nama: "Jawa Barat", level: "PROVINSI", parentKode: "00" },
        { kode: "33", nama: "Jawa Tengah", level: "PROVINSI", parentKode: "00" },
        { kode: "35", nama: "Jawa Timur", level: "PROVINSI", parentKode: "00" },
        { kode: "3204", nama: "Kab. Bandung", level: "KAB_KOTA", parentKode: "32" },
        { kode: "3273", nama: "Kota Bandung", level: "KAB_KOTA", parentKode: "32" },
        { kode: "3302", nama: "Kab. Banyumas", level: "KAB_KOTA", parentKode: "33" },
        { kode: "3374", nama: "Kota Semarang", level: "KAB_KOTA", parentKode: "33" },
        { kode: "3507", nama: "Kab. Malang", level: "KAB_KOTA", parentKode: "35" },
        { kode: "3578", nama: "Kota Surabaya", level: "KAB_KOTA", parentKode: "35" },
      ])
      .onConflictDoNothing();

    // 2. 10 Kopdes Pilot (incl. KMPSKM Sukamaju sesuai Mockup Figma)
    const kopdesList = [
      {
        id: u("1000", 1),
        kode: "KMPSKM",
        slug: "sukamaju",
        nama: "Kopdeskel Merah Putih Sukamaju",
        alamat: "Jl. Raya Desa Sukamaju No. 12",
        desaKelurahan: "Sukamaju",
        kecamatan: "Majalaya",
        kabKotaKode: "3204",
        kabKotaNama: "Kab. Bandung",
        provinsiKode: "32",
        provinsiNama: "Jawa Barat",
        qrisNmid: "ID1026004918273",
        telepon: "022-5950112",
      },
      {
        id: u("1000", 2),
        kode: "KMPCBR",
        slug: "cibiru-wetan",
        nama: "Kopdeskel Merah Putih Cibiru Wetan",
        alamat: "Jl. Manisi No. 45",
        desaKelurahan: "Cibiru Wetan",
        kecamatan: "Cileunyi",
        kabKotaKode: "3204",
        kabKotaNama: "Kab. Bandung",
        provinsiKode: "32",
        provinsiNama: "Jawa Barat",
        qrisNmid: "ID1026004918274",
        telepon: "022-7801201",
      },
      {
        id: u("1000", 3),
        kode: "KMPANT",
        slug: "antapani-kulon",
        nama: "Kopdeskel Merah Putih Antapani Kulon",
        alamat: "Jl. Terusan Jakarta No. 88",
        desaKelurahan: "Antapani Kulon",
        kecamatan: "Antapani",
        kabKotaKode: "3273",
        kabKotaNama: "Kota Bandung",
        provinsiKode: "32",
        provinsiNama: "Jawa Barat",
        qrisNmid: "ID1026004918275",
        telepon: "022-7204411",
      },
      {
        id: u("1000", 4),
        kode: "KMPDGO",
        slug: "dago-utara",
        nama: "Kopdeskel Merah Putih Dago",
        alamat: "Jl. Ir. H. Juanda No. 210",
        desaKelurahan: "Dago",
        kecamatan: "Coblong",
        kabKotaKode: "3273",
        kabKotaNama: "Kota Bandung",
        provinsiKode: "32",
        provinsiNama: "Jawa Barat",
        qrisNmid: "ID1026004918276",
        telepon: "022-2501123",
      },
      {
        id: u("1000", 5),
        kode: "KMPSKR",
        slug: "sokaraja-tengah",
        nama: "Kopdeskel Merah Putih Sokaraja Tengah",
        alamat: "Jl. Jenderal Sudirman No. 19",
        desaKelurahan: "Sokaraja Tengah",
        kecamatan: "Sokaraja",
        kabKotaKode: "3302",
        kabKotaNama: "Kab. Banyumas",
        provinsiKode: "33",
        provinsiNama: "Jawa Tengah",
        qrisNmid: "ID1026004918277",
        telepon: "0281-644021",
      },
      {
        id: u("1000", 6),
        kode: "KMPBTR",
        slug: "baturraden-indah",
        nama: "Kopdeskel Merah Putih Rempoah",
        alamat: "Jl. Raya Baturraden KM 7",
        desaKelurahan: "Rempoah",
        kecamatan: "Baturraden",
        kabKotaKode: "3302",
        kabKotaNama: "Kab. Banyumas",
        provinsiKode: "33",
        provinsiNama: "Jawa Tengah",
        qrisNmid: "ID1026004918278",
        telepon: "0281-681044",
      },
      {
        id: u("1000", 7),
        kode: "KMPBNY",
        slug: "banyumanik-jaya",
        nama: "Kopdeskel Merah Putih Banyumanik",
        alamat: "Jl. Karangrejo Raya No. 34",
        desaKelurahan: "Banyumanik",
        kecamatan: "Banyumanik",
        kabKotaKode: "3374",
        kabKotaNama: "Kota Semarang",
        provinsiKode: "33",
        provinsiNama: "Jawa Tengah",
        qrisNmid: "ID1026004918279",
        telepon: "024-7471190",
      },
      {
        id: u("1000", 8),
        kode: "KMPKPN",
        slug: "kepanjen-makmur",
        nama: "Kopdeskel Merah Putih Kepanjen",
        alamat: "Jl. Ahmad Yani No. 55",
        desaKelurahan: "Kepanjen",
        kecamatan: "Kepanjen",
        kabKotaKode: "3507",
        kabKotaNama: "Kab. Malang",
        provinsiKode: "35",
        provinsiNama: "Jawa Timur",
        qrisNmid: "ID1026004918280",
        telepon: "0341-395210",
      },
      {
        id: u("1000", 9),
        kode: "KMPSGS",
        slug: "singosari-sejahtera",
        nama: "Kopdeskel Merah Putih Singosari",
        alamat: "Jl. Raya Singosari No. 102",
        desaKelurahan: "Pagentan",
        kecamatan: "Singosari",
        kabKotaKode: "3507",
        kabKotaNama: "Kab. Malang",
        provinsiKode: "35",
        provinsiNama: "Jawa Timur",
        qrisNmid: "ID1026004918281",
        telepon: "0341-458012",
      },
      {
        id: u("1000", 10),
        kode: "KMPRKT",
        slug: "rungkut-kidul",
        nama: "Kopdeskel Merah Putih Rungkut Kidul",
        alamat: "Jl. Rungkut Kidul Industri No. 7",
        desaKelurahan: "Rungkut Kidul",
        kecamatan: "Rungkut",
        kabKotaKode: "3578",
        kabKotaNama: "Kota Surabaya",
        provinsiKode: "35",
        provinsiNama: "Jawa Timur",
        qrisNmid: "ID1026004918282",
        telepon: "031-8432201",
      },
    ] as const;

    await db
      .insert(schema.kopdes)
      .values(
        kopdesList.map((k) => ({
          ...k,
          zonaWaktu: "Asia/Jakarta" as const,
          status: "AKTIF" as const,
        })),
      )
      .onConflictDoNothing();

    // 3. 10 Komoditas Referensi
    const komoditasList = [
      {
        id: u("2000", 1),
        kode: "BERAS_SPHP",
        namaBaku: "Beras Medium SPHP",
        kategori: "Beras & Pangan",
        satuanBaku: "kg",
        kodePihps: "PIHPS_BERAS_MED",
        kodeHargaAcuan: "HET_BERAS_SPHP",
        isKomoditasTeregulasiDefault: true,
      },
      {
        id: u("2000", 2),
        kode: "MINYAKITA",
        namaBaku: "Minyak Goreng Minyakita",
        kategori: "Minyak & Gula",
        satuanBaku: "liter",
        kodePihps: "PIHPS_MG_KEMASAN",
        kodeHargaAcuan: "HET_MINYAKITA",
        isKomoditasTeregulasiDefault: true,
      },
      {
        id: u("2000", 3),
        kode: "GULA_PASIR",
        namaBaku: "Gula Pasir Konsumsi",
        kategori: "Minyak & Gula",
        satuanBaku: "kg",
        kodePihps: "PIHPS_GULA_LOKAL",
        kodeHargaAcuan: "HAP_GULA",
        isKomoditasTeregulasiDefault: false,
      },
      {
        id: u("2000", 4),
        kode: "TELUR_AYAM",
        namaBaku: "Telur Ayam Ras Segar",
        kategori: "Telur & Segar",
        satuanBaku: "kg",
        kodePihps: "PIHPS_TELUR_RAS",
        kodeHargaAcuan: "HAP_TELUR",
        isKomoditasTeregulasiDefault: false,
      },
      {
        id: u("2000", 5),
        kode: "TEPUNG_TERIGU",
        namaBaku: "Tepung Terigu Kemasan",
        kategori: "Sembako",
        satuanBaku: "kg",
        kodePihps: "PIHPS_TERIGU",
        kodeHargaAcuan: null,
        isKomoditasTeregulasiDefault: false,
      },
      {
        id: u("2000", 6),
        kode: "BAWANG_MERAH",
        namaBaku: "Bawang Merah Ukuran Sedang",
        kategori: "Bumbu Desa",
        satuanBaku: "kg",
        kodePihps: "PIHPS_BWMERAH",
        kodeHargaAcuan: "HAP_BWMERAH",
        isKomoditasTeregulasiDefault: false,
      },
      {
        id: u("2000", 7),
        kode: "BAWANG_PUTIH",
        namaBaku: "Bawang Putih Ukuran Sedang",
        kategori: "Bumbu Desa",
        satuanBaku: "kg",
        kodePihps: "PIHPS_BWPUTIH",
        kodeHargaAcuan: null,
        isKomoditasTeregulasiDefault: false,
      },
      {
        id: u("2000", 8),
        kode: "CABAI_RAWIT",
        namaBaku: "Cabai Rawit Merah",
        kategori: "Bumbu Desa",
        satuanBaku: "kg",
        kodePihps: "PIHPS_CABAI_RAWIT",
        kodeHargaAcuan: "HAP_CABAI_RAWIT",
        isKomoditasTeregulasiDefault: false,
      },
      {
        id: u("2000", 9),
        kode: "PUPUK_UREA",
        namaBaku: "Pupuk Urea Bersubsidi",
        kategori: "Subsidi",
        satuanBaku: "kg",
        kodePihps: null,
        kodeHargaAcuan: "HET_PUPUK_UREA",
        isKomoditasTeregulasiDefault: true,
      },
      {
        id: u("2000", 10),
        kode: "LPG_3KG",
        namaBaku: "LPG Tabung 3 Kg Bersubsidi",
        kategori: "Subsidi",
        satuanBaku: "tabung",
        kodePihps: null,
        kodeHargaAcuan: "HET_LPG_3KG",
        isKomoditasTeregulasiDefault: true,
      },
    ];

    await db.insert(schema.komoditasReferensi).values(komoditasList).onConflictDoNothing();

    // 4. Akun Demo (HANYA non-production!) + admin system account
    const adminId = u("3000", 1);
    const pengurusSukamajuId = u("3000", 5);

    if (!isProd) {
      const demoPassword = process.env.SEED_DEMO_PASSWORD ?? "KopdesDemo2026!";
      const passwordHash = await Bun.password.hash(demoPassword, {
        algorithm: "argon2id",
        memoryCost: 19456,
        timeCost: 2,
      });

      await db
        .insert(schema.pengguna)
        .values([
          {
            id: adminId,
            nama: "Administrator Sistem",
            username: "admin",
            passwordHash,
            peran: "ADMINISTRATOR",
            kopdesId: null,
            scopeLevel: null,
            scopeRegionCode: null,
            instansi: "Tim Pengelola Nasional Kopdes",
            status: "AKTIF",
          },
          {
            id: u("3000", 2),
            nama: "Budi Santoso (Kemenkop)",
            username: "pemerintah_pusat",
            passwordHash,
            peran: "PEMERINTAH",
            kopdesId: null,
            scopeLevel: "NASIONAL",
            scopeRegionCode: "00",
            instansi: "Kementerian Koperasi RI",
            noSuratTugas: "ST/001/KOP/2026",
            status: "AKTIF",
          },
          {
            id: u("3000", 3),
            nama: "Rina Kartika (Dinas Jabar)",
            username: "dinas_jabar",
            passwordHash,
            peran: "PEMERINTAH",
            kopdesId: null,
            scopeLevel: "PROVINSI",
            scopeRegionCode: "32",
            instansi: "Dinas Koperasi & UKM Prov. Jawa Barat",
            noSuratTugas: "ST/032/DKUKM-JB/2026",
            status: "AKTIF",
          },
          {
            id: u("3000", 4),
            nama: "Hendra Wijaya (Dinas Kab. Bandung)",
            username: "dinas_bandung",
            passwordHash,
            peran: "PEMERINTAH",
            kopdesId: null,
            scopeLevel: "KAB_KOTA",
            scopeRegionCode: "3204",
            instansi: "Dinas Koperasi & UKM Kab. Bandung",
            noSuratTugas: "ST/3204/DKUKM-BDG/2026",
            status: "AKTIF",
          },
          {
            id: pengurusSukamajuId,
            nama: "Ahmad Hidayat",
            username: "pengurus_sukamaju",
            passwordHash,
            peran: "PENGURUS",
            kopdesId: u("1000", 1),
            scopeLevel: null,
            scopeRegionCode: null,
            noHp: "081234560001",
            status: "AKTIF",
          },
          {
            id: u("3000", 6),
            nama: "Siti Rahma",
            username: "kasir_siti",
            passwordHash,
            peran: "KASIR",
            kopdesId: u("1000", 1),
            scopeLevel: null,
            scopeRegionCode: null,
            noHp: "081234560002",
            status: "AKTIF",
          },
        ])
        .onConflictDoNothing();

      // 5. Konfigurasi Ambang Default NASIONAL (TBD-09 & BR-19)
      await db
        .insert(schema.konfigurasiAmbang)
        .values({
          id: u("4000", 1),
          scopeLevel: "NASIONAL",
          wilayahKode: "00",
          kategoriKomoditas: "*",
          ambangHargaPerhatianPersen: DEFAULT_THRESHOLDS.ambangHargaPerhatianPersen.toFixed(2),
          ambangHargaAnomaliPersen: DEFAULT_THRESHOLDS.ambangHargaAnomaliPersen.toFixed(2),
          ambangHargaTinggiPersen: DEFAULT_THRESHOLDS.ambangHargaTinggiPersen.toFixed(2),
          toleransiHargaAcuanPersen: DEFAULT_THRESHOLDS.toleransiHargaAcuanPersen.toFixed(2),
          batasUsangHari: DEFAULT_THRESHOLDS.batasUsangHari,
          ambangBesarPersenRab: DEFAULT_THRESHOLDS.ambangBesarPersenRab.toFixed(2),
          ambangBesarNominal: DEFAULT_THRESHOLDS.ambangBesarNominal,
          berulangMinCount: DEFAULT_THRESHOLDS.berulangMinCount,
          berulangWindowHari: DEFAULT_THRESHOLDS.berulangWindowHari,
          berulangToleransiPersen: DEFAULT_THRESHOLDS.berulangToleransiPersen.toFixed(2),
          marginTipisPersen: DEFAULT_THRESHOLDS.marginTipisPersen.toFixed(2),
          marginTipisNominal: DEFAULT_THRESHOLDS.marginTipisNominal,
          bobotKepatuhan: DEFAULT_BOBOT_KEPATUHAN,
          alasanPerubahan: "Konfigurasi default awal sesuai PRD TBD-09 & BR-19",
          diubahOleh: adminId,
        })
        .onConflictDoNothing();

      // 6. Perangkat POS (TAB01 & TAB02 untuk Sukamaju, TAB01 untuk lainnya)
      const perangkatValues = [
        {
          id: u("4100", 1),
          kopdesId: u("1000", 1),
          kodePerangkat: "TAB01",
          nama: "Tablet Kasir Utama",
        },
        {
          id: u("4100", 2),
          kopdesId: u("1000", 1),
          kodePerangkat: "TAB02",
          nama: "Tablet Kasir Cadangan",
        },
        ...kopdesList.slice(1).map((k, idx) => ({
          id: u("4100", idx + 3),
          kopdesId: k.id,
          kodePerangkat: "TAB01",
          nama: `Tablet Kasir ${k.desaKelurahan}`,
        })),
      ];
      await db.insert(schema.perangkatPos).values(perangkatValues).onConflictDoNothing();

      // 7. Pemasok untuk KMPSKM (sesuai Mockup #7 & #8)
      await db
        .insert(schema.pemasok)
        .values([
          {
            id: u("4200", 1),
            kopdesId: u("1000", 1),
            kode: "PM-001",
            nama: "Perum BULOG Cabang Bandung",
            kontak: "022-5201900",
            alamat: "Jl. Soekarno Hatta No. 711, Bandung",
            terverifikasi: true,
          },
          {
            id: u("4200", 2),
            kopdesId: u("1000", 1),
            kode: "PM-002",
            nama: "PT Indofood Sukses Makmur",
            kontak: "022-6014420",
            alamat: "Kawasan Industri Cimareme, Bandung Barat",
            terverifikasi: true,
          },
          {
            id: u("4200", 3),
            kopdesId: u("1000", 1),
            kode: "PM-004",
            nama: "Kelompok Tani Makmur Desa",
            kontak: "081322009911",
            alamat: "Desa Sukamaju RW 04, Majalaya",
            terverifikasi: true,
          },
        ])
        .onConflictDoNothing();

      // 8. Harga Referensi (HET Nasional & PIHPS Jawa Barat)
      const refHetBerasId = u("5000", 1);
      const refHetMinyakId = u("5000", 2);
      const refPasarBerasId = u("5000", 3);
      const refPasarMinyakId = u("5000", 4);
      const refPasarGulaId = u("5000", 5);
      const refPasarTelurId = u("5000", 6);
      const refPasarTeriguId = u("5000", 7);
      const refPasarBawangId = u("5000", 8);

      await db
        .insert(schema.hargaReferensi)
        .values([
          {
            id: refHetBerasId,
            komoditasId: u("2000", 1),
            jenis: "HARGA_ACUAN_HET",
            wilayahKode: "00",
            tanggal: SEED_DATE,
            harga: 12500,
            sumber: "Badan Pangan Nasional (Bapanas)",
            noRegulasi: "Perbadan No. 5/2026",
            diverifikasiOleh: adminId,
          },
          {
            id: refHetMinyakId,
            komoditasId: u("2000", 2),
            jenis: "HARGA_ACUAN_HET",
            wilayahKode: "00",
            tanggal: SEED_DATE,
            harga: 15700,
            sumber: "Kementerian Perdagangan RI",
            noRegulasi: "Permendag No. 18/2024",
            diverifikasiOleh: adminId,
          },
          {
            id: refPasarBerasId,
            komoditasId: u("2000", 1),
            jenis: "PASAR_PIHPS",
            wilayahKode: "32",
            tanggal: SEED_DATE,
            harga: 13800,
            sumber: "PIHPS Bank Indonesia (Seed)",
          },
          {
            id: refPasarMinyakId,
            komoditasId: u("2000", 2),
            jenis: "PASAR_PIHPS",
            wilayahKode: "32",
            tanggal: SEED_DATE,
            harga: 16200,
            sumber: "PIHPS Bank Indonesia (Seed)",
          },
          {
            id: refPasarGulaId,
            komoditasId: u("2000", 3),
            jenis: "PASAR_PIHPS",
            wilayahKode: "32",
            tanggal: SEED_DATE,
            harga: 17800,
            sumber: "PIHPS Bank Indonesia (Seed)",
          },
          {
            id: refPasarTelurId,
            komoditasId: u("2000", 4),
            jenis: "PASAR_PIHPS",
            wilayahKode: "32",
            tanggal: SEED_DATE,
            harga: 28500,
            sumber: "PIHPS Bank Indonesia (Seed)",
          },
          {
            id: refPasarTeriguId,
            komoditasId: u("2000", 5),
            jenis: "PASAR_PIHPS",
            wilayahKode: "32",
            tanggal: SEED_DATE,
            harga: 13200,
            sumber: "PIHPS Bank Indonesia (Seed)",
          },
          {
            id: refPasarBawangId,
            komoditasId: u("2000", 6),
            jenis: "PASAR_PIHPS",
            wilayahKode: "32",
            tanggal: SEED_DATE,
            harga: 35000,
            sumber: "PIHPS Bank Indonesia (Seed)",
          },
        ])
        .onConflictDoNothing();

      // 9. 6 Barang + Stok + Promo Mockup Figma untuk KMPSKM Sukamaju
      const sukamajuBarang = [
        {
          id: u("6000", 1),
          kodeSku: "BRS-001",
          barcode: "8992761145001",
          nama: "Beras SPHP Bulog 5kg",
          kategori: "Beras & Pangan",
          satuan: "sak",
          faktorKonversiSatuan: "5.0000",
          hargaBeli: 57500,
          hargaJual: 62500,
          teregulasi: true,
          stokAwal: "42.000",
          stokMinimum: "10.000",
          komoditasReferensiId: u("2000", 1),
          isQuickSku: true,
          pasarId: refPasarBerasId,
          pasarHarga: 13800,
          acuanId: refHetBerasId,
          acuanHarga: 12500,
        },
        {
          id: u("6000", 2),
          kodeSku: "MNY-002",
          barcode: "8992761145002",
          nama: "MinyakKita Pouch 1L",
          kategori: "Minyak & Gula",
          satuan: "pouch",
          faktorKonversiSatuan: "1.0000",
          hargaBeli: 14500,
          hargaJual: 15700,
          teregulasi: true,
          stokAwal: "4.000",
          stokMinimum: "10.000",
          komoditasReferensiId: u("2000", 2),
          isQuickSku: true,
          pasarId: refPasarMinyakId,
          pasarHarga: 16200,
          acuanId: refHetMinyakId,
          acuanHarga: 15700,
        },
        {
          id: u("6000", 3),
          kodeSku: "GLA-003",
          barcode: "8992761145024",
          nama: "Gula Pasir Kristal 1kg",
          kategori: "Minyak & Gula",
          satuan: "bks",
          faktorKonversiSatuan: "1.0000",
          hargaBeli: 14500,
          hargaJual: 17500,
          teregulasi: false,
          stokAwal: "28.000",
          stokMinimum: "10.000",
          komoditasReferensiId: u("2000", 3),
          isQuickSku: false,
          pasarId: refPasarGulaId,
          pasarHarga: 17800,
          acuanId: null,
          acuanHarga: null,
        },
        {
          id: u("6000", 4),
          kodeSku: "TLR-004",
          barcode: "8992761145004",
          nama: "Telur Ayam Ras 1kg",
          kategori: "Telur & Segar",
          satuan: "kg",
          faktorKonversiSatuan: "1.0000",
          hargaBeli: 25000,
          hargaJual: 28000,
          teregulasi: false,
          stokAwal: "18.000",
          stokMinimum: "8.000",
          komoditasReferensiId: u("2000", 4),
          isQuickSku: true,
          pasarId: refPasarTelurId,
          pasarHarga: 28500,
          acuanId: null,
          acuanHarga: null,
        },
        {
          id: u("6000", 5),
          kodeSku: "TPG-005",
          barcode: "8992761145005",
          nama: "Tepung Terigu 1kg",
          kategori: "Sembako",
          satuan: "bks",
          faktorKonversiSatuan: "1.0000",
          hargaBeli: 11000,
          hargaJual: 13500,
          teregulasi: false,
          stokAwal: "30.000",
          stokMinimum: "8.000",
          komoditasReferensiId: u("2000", 5),
          isQuickSku: false,
          pasarId: refPasarTeriguId,
          pasarHarga: 13200,
          acuanId: null,
          acuanHarga: null,
        },
        {
          id: u("6000", 6),
          kodeSku: "BWG-006",
          barcode: "8992761145006",
          nama: "Bawang Merah Brebes 1kg",
          kategori: "Bumbu Desa",
          satuan: "kg",
          faktorKonversiSatuan: "1.0000",
          hargaBeli: 30000,
          hargaJual: 36000,
          teregulasi: false,
          stokAwal: "15.000",
          stokMinimum: "5.000",
          komoditasReferensiId: u("2000", 6),
          isQuickSku: true,
          pasarId: refPasarBawangId,
          pasarHarga: 35000,
          acuanId: null,
          acuanHarga: null,
        },
      ] as const;

      await db
        .insert(schema.barang)
        .values(
          sukamajuBarang.map((b) => ({
            id: b.id,
            kopdesId: u("1000", 1),
            kodeSku: b.kodeSku,
            barcode: b.barcode,
            nama: b.nama,
            kategori: b.kategori,
            satuan: b.satuan,
            faktorKonversiSatuan: b.faktorKonversiSatuan,
            hargaBeli: b.hargaBeli,
            hargaJual: b.hargaJual,
            teregulasi: b.teregulasi,
            kenaPpn: false,
            tarifPpnPersen: "0.00",
            stokMinimum: b.stokMinimum,
            komoditasReferensiId: b.komoditasReferensiId,
            isQuickSku: b.isQuickSku,
            aktif: true,
          })),
        )
        .onConflictDoNothing();

      await db
        .insert(schema.stok)
        .values(
          sukamajuBarang.map((b) => ({
            barangId: b.id,
            kopdesId: u("1000", 1),
            saldo: b.stokAwal,
          })),
        )
        .onConflictDoNothing();

      // Promo & Grosir (HANYA barang non-HET sesuai BR-17!)
      await db
        .insert(schema.promoBarang)
        .values([
          {
            id: u("6100", 1),
            kopdesId: u("1000", 1),
            barangId: u("6000", 3), // Gula Pasir
            namaLabel: "GROSIR x3",
            jenis: "GROSIR_BERTINGKAT",
            minQty: "3.000",
            nilai: 16000,
            berlakuMulai: PROMO_START,
            berlakuSelesai: PROMO_END,
            dibuatOleh: pengurusSukamajuId,
          },
          {
            id: u("6100", 2),
            kopdesId: u("1000", 1),
            barangId: u("6000", 4), // Telur Ayam
            namaLabel: "PROMO -2rb",
            jenis: "DISKON_NOMINAL",
            minQty: "1.000",
            nilai: 2000,
            berlakuMulai: PROMO_START,
            berlakuSelesai: PROMO_END,
            dibuatOleh: pengurusSukamajuId,
          },
          {
            id: u("6100", 3),
            kopdesId: u("1000", 1),
            barangId: u("6000", 5), // Tepung Terigu
            namaLabel: "GROSIR x3",
            jenis: "GROSIR_BERTINGKAT",
            minQty: "3.000",
            nilai: 12500,
            berlakuMulai: PROMO_START,
            berlakuSelesai: PROMO_END,
            dibuatOleh: pengurusSukamajuId,
          },
          {
            id: u("6100", 4),
            kopdesId: u("1000", 1),
            barangId: u("6000", 6), // Bawang Merah
            namaLabel: "PROMO -3rb",
            jenis: "DISKON_NOMINAL",
            minQty: "1.000",
            nilai: 3000,
            berlakuMulai: PROMO_START,
            berlakuSelesai: PROMO_END,
            dibuatOleh: pengurusSukamajuId,
          },
        ])
        .onConflictDoNothing();

      // Snapshot perbandingan_harga awal untuk Sukamaju
      await db
        .insert(schema.perbandinganHarga)
        .values(
          sukamajuBarang.map((b, idx) => {
            const evalRes = klasifikasiHarga({
              hargaKopdesAsli: b.hargaJual,
              faktorKonversiSatuan: Number(b.faktorKonversiSatuan),
              teregulasi: b.teregulasi,
              hargaPasar: b.pasarHarga,
              hargaAcuan: b.acuanHarga,
            });
            return {
              id: u("6200", idx + 1),
              kopdesId: u("1000", 1),
              barangId: b.id,
              komoditasId: b.komoditasReferensiId,
              tanggal: SEED_DATE,
              hargaKopdesAsli: b.hargaJual,
              hargaKopdesBaku: evalRes.hargaKopdesBaku,
              hargaPasarId: b.pasarId,
              hargaPasar: b.pasarHarga,
              hargaAcuanId: b.acuanId,
              hargaAcuan: b.acuanHarga,
              selisihPasarNominal: evalRes.selisihPasarNominal,
              selisihPasarPersen:
                evalRes.selisihPasarPersen !== null ? evalRes.selisihPasarPersen.toFixed(2) : null,
              selisihAcuanNominal: evalRes.selisihAcuanNominal,
              selisihAcuanPersen:
                evalRes.selisihAcuanPersen !== null ? evalRes.selisihAcuanPersen.toFixed(2) : null,
              statusKewajaran: evalRes.statusKewajaran,
              isStale: false,
            };
          }),
        )
        .onConflictDoNothing();

      console.log(
        "[db:seed] Akun demo aktif (sandi default dari SEED_DEMO_PASSWORD): admin, pemerintah_pusat, dinas_jabar, dinas_bandung, pengurus_sukamaju, kasir_siti",
      );
    } else {
      console.log("[db:seed] NODE_ENV=production: akun demo dilewati.");
    }

    console.log("[db:seed] Selesai (10 wilayah, 10 Kopdes, 10 komoditas referensi).");
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  await runSeed();
}

import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import {
  ArrowRight,
  Clock,
  Database,
  Droplets,
  Lock,
  MapPin,
  QrCode,
  Scale,
  TicketCheck,
} from "lucide-react";
import Link from "next/link";
import {
  DisclaimerBanner,
  HetBadge,
  StaleBadge,
  StatusKewajaranBadge,
} from "../../components/PriceBadges.tsx";
import { PublicShell } from "../../components/PublicShell.tsx";

export default function PublicPanduanPage() {
  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-5xl space-y-10 px-4 sm:px-6 lg:px-8">
        <header className="border-b border-line pb-6">
          <p className="font-mono text-[11px] tracking-[0.06em] text-brand uppercase">
            Panduan Warga &amp; Metodologi · EI-UI-07
          </p>
          <h1 className="font-display mt-1 text-3xl font-normal text-ink sm:text-5xl">
            Memahami status harga &amp; sumber data
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
            Penjelasan ringkas mengenai arti label kewajaran harga, aturan Harga Eceran Tertinggi
            (HET), konversi satuan, sumber data resmi, serta cara menyampaikan dan melacak masukan
            warga.
          </p>
        </header>

        <DisclaimerBanner text={DISCLAIMER_HARGA_INDONESIA} />

        {/* Arti Label Status Kewajaran */}
        <section aria-labelledby="arti-status" className="space-y-4">
          <h2 id="arti-status" className="font-display text-2xl font-medium text-ink sm:text-3xl">
            1. Arti Label Status Kewajaran Harga
          </h2>
          <p className="text-sm text-muted">
            Sistem membandingkan harga jual Kopdes (yang telah disetarakan ke satuan baku seperti{" "}
            <code className="font-mono">kg</code> atau <code className="font-mono">liter</code>)
            dengan rata-rata harga pasar tradisional wilayah terdekat (
            <code className="font-mono">Kab/Kota → Provinsi → Nasional</code>) serta HET resmi untuk
            komoditas teregulasi.
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[12px] border border-[#C2D3BE] bg-card p-5">
              <StatusKewajaranBadge status="NORMAL" />
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Harga Kopdes <strong>lebih murah</strong> atau paling tinggi{" "}
                <strong className="text-ink">+10%</strong> dari rata-rata harga pasar wilayah. Untuk
                barang bersubsidi/teregulasi, harga tidak melebihi batas HET resmi pemerintah.
              </p>
            </div>

            <div className="rounded-[12px] border border-[#DFC9A1] bg-card p-5">
              <StatusKewajaranBadge status="PERLU_PERHATIAN" />
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Harga Kopdes berada di kisaran{" "}
                <strong className="text-ink">&gt;10% hingga 20%</strong> di atas rata-rata pasar
                wilayah. Dapat dipengaruhi biaya angkut desa atau variasi kualitas merek; patut
                dicermati konteks wilayah dan tanggal data.
              </p>
            </div>

            <div className="rounded-[12px] border border-[#E3BFB6] bg-card p-5">
              <StatusKewajaranBadge status="ANOMALI" />
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Harga Kopdes melebihi <strong className="text-ink">&gt;20%</strong> dari rata-rata
                pasar wilayah, <em>atau</em> barang teregulasi dijual{" "}
                <strong className="text-ink">di atas HET resmi (&gt;0%)</strong>. Label ini adalah{" "}
                <em>indikasi awal otomatis</em>, bukan putusan pelanggaran.
              </p>
            </div>

            <div className="rounded-[12px] border border-line bg-card p-5">
              <StatusKewajaranBadge status="BELUM_ADA_PEMBANDING" />
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Produk belum dipetakan ke daftar komoditas referensi nasional atau belum tersedia
                data harga pasar/HET pada wilayah terkait (misalnya produk lokal non-pangan pokok).
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[12px] border border-[#BDD0D9] bg-[#E3ECF0]/40 p-5">
              <div className="flex items-center gap-2">
                <HetBadge />
                <span className="text-xs font-semibold text-[#284958]">
                  Komoditas Teregulasi (Terkunci di Kasir)
                </span>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-[#284958]">
                Contoh: <strong>Beras Medium SPHP</strong>, <strong>Minyakita</strong>,{" "}
                <strong>Pupuk Urea Bersubsidi</strong>, dan <strong>LPG 3 Kg</strong>. Evaluasi
                kepatuhan HET selalu didahulukan dibanding harga pasar bebas.
              </p>
            </div>

            <div className="rounded-[12px] border border-[#DFC9A1] bg-[#F7ECD9]/45 p-5">
              <StaleBadge tanggalPasar="2026-12-02" />
              <p className="mt-2.5 text-xs leading-relaxed text-[#5C3D0E]">
                Muncul otomatis bila <strong>tanggal observasi harga pasar PIHPS</strong> berusia{" "}
                <strong>lebih dari 3 hari kalender</strong>. Akhir pekan normal (Jumat → Senin = 3
                hari, saat survei pasar BI libur) tetap dianggap segar; libur panjang atau jeda
                rilis ≥4 hari ditandai usang secara jujur.
              </p>
            </div>
          </div>
        </section>

        {/* Sumber Data Resmi */}
        <section aria-labelledby="sumber-data" className="space-y-4">
          <h2 id="sumber-data" className="font-display text-2xl font-medium text-ink sm:text-3xl">
            2. Sumber Data &amp; Normalisasi Satuan
          </h2>

          <div className="divide-y divide-line rounded-[12px] border border-line bg-card">
            <div className="flex items-start gap-4 p-5">
              <Database className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  PIHPS Nasional — Bank Indonesia (Pasar Tradisional)
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Diperbarui otomatis dua kali sehari pukul <strong>07:00 &amp; 15:00 WIB</strong>{" "}
                  mencakup 21 sub-komoditas pangan strategis (10 kategori utama: beras, daging ayam,
                  daging sapi, telur, bawang merah, bawang putih, cabai merah, cabai rawit, minyak
                  goreng, dan gula pasir) pada 1 agregat nasional, 34 provinsi BI, dan 98 kab/kota
                  sampel BI.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 p-5">
              <Droplets className="mt-0.5 h-5 w-5 shrink-0 text-[#284958]" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  Konversi Minyak Goreng (Rp/kg → Rp/liter × 0,90)
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  PIHPS Bank Indonesia melaporkan minyak goreng dalam satuan <strong>Rp/kg</strong>,
                  sedangkan HET resmi Kemendag dan kemasan eceran memakai <strong>Rp/liter</strong>.
                  Sistem mengalikan harga PIHPS minyak goreng dengan faktor{" "}
                  <code className="font-mono">0,90 kg/L</code> (mis. Rp24.000/kg → Rp21.600/liter)
                  dan mencantumkannya secara transparan pada label sumber.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 p-5">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  Cakupan 38 Provinsi &amp; Resolusi Wilayah Fallback
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Bila kabupaten/kota Kopdes belum termasuk 98 kota sampel BI (misalnya Kab.
                  Bandung, Kab. Malang, atau Kota Surabaya), sistem otomatis memakai rata-rata harga
                  provinsi induknya. Untuk 4 provinsi pemekaran Papua (Papua Selatan, Papua Tengah,
                  Papua Pegunungan, dan Papua Barat Daya), digunakan data proksi dari provinsi induk
                  Papua / Papua Barat sampai BI menerbitkan indeks terpisah.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 p-5">
              <Scale className="mt-0.5 h-5 w-5 shrink-0 text-[#284958]" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  Badan Pangan Nasional (Bapanas) &amp; Kementerian Perdagangan RI
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Menjadi acuan resmi Harga Eceran Tertinggi (HET) dan Harga Acuan Pemerintah (HAP)
                  lengkap dengan nomor regulasi serta masa berlaku, diverifikasi secara berkala.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Cara Pakai QR Struk & Privasi */}
        <section aria-labelledby="qr-privasi" className="grid gap-5 md:grid-cols-3">
          <div className="rounded-[12px] border border-line bg-card p-6">
            <QrCode className="h-5 w-5 text-brand" aria-hidden="true" />
            <h3 id="qr-privasi" className="font-display mt-3 text-xl font-medium text-ink">
              Pindai QR pada Struk
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Setiap struk belanja Kopdes memuat kode QR menuju halaman{" "}
              <code className="font-mono">/kopdes/[nama-desa]</code> agar warga dapat langsung
              mencocokkan harga yang dibayar dengan daftar harga publik.
            </p>
          </div>

          <div className="rounded-[12px] border border-line bg-card p-6">
            <TicketCheck className="h-5 w-5 text-brand" aria-hidden="true" />
            <h3 className="font-display mt-3 text-xl font-medium text-ink">
              Tiket Kritik &amp; Saran
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Setiap masukan menghasilkan kode unik{" "}
              <code className="font-mono">KRS-YYYYMMDD-XXXX</code>. Gunakan kode tersebut di halaman
              Lacak Tiket untuk membaca tanggapan resmi pengurus.
            </p>
          </div>

          <div className="rounded-[12px] border border-line bg-card p-6">
            <Lock className="h-5 w-5 text-[#2F4F2B]" aria-hidden="true" />
            <h3 className="font-display mt-3 text-xl font-medium text-ink">
              Privasi &amp; Batas Data
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Nama dan kontak opsional pelapor dijaga sesuai UU PDP dan tidak pernah muncul di
              halaman publik. Portal ini juga dipisahkan penuh dari data operasional internal
              koperasi.
            </p>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-line bg-sidebar p-6">
          <div className="flex items-center gap-3 text-xs text-muted">
            <Clock className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <span>
              Siap memeriksa harga kebutuhan pokok hari ini atau mengecek gerai desa terdekat?
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/" className="pub-btn-primary text-xs">
              Lihat Daftar Harga
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link href="/kopdes/sukamaju" className="pub-btn-ghost text-xs">
              Contoh Profil: Sukamaju
            </Link>
          </div>
        </div>
      </div>
    </PublicShell>
  );
}

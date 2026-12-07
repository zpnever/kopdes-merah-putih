"use client";

import { DEFAULT_BOBOT_KEPATUHAN, DEFAULT_THRESHOLDS } from "@kopdes/shared/constants";
import type { ScopeLevel } from "@kopdes/shared/enums";
import { formatRupiah } from "@kopdes/shared/format";
import { SCOPE_LEVEL_LABELS } from "@kopdes/ui/tokens";
import { CheckCircle2, Lock, Save, Search } from "lucide-react";
import {
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { ApiClientError, apiRequest } from "../lib/api.ts";
import { useAuth } from "../lib/auth-context.tsx";
import type { KonfigurasiAmbangDto, KopdesDto, WilayahDto } from "../lib/types.ts";
import { TableRegion } from "./TableRegion.tsx";

interface ResolvedPreviewDto {
  kopdes: {
    id: string;
    kode: string;
    nama: string;
    kab_kota_nama: string;
    provinsi_nama: string;
  };
  effective: {
    ambang_harga_perhatian_persen: number;
    ambang_harga_anomali_persen: number;
    ambang_harga_tinggi_persen: number;
    toleransi_harga_acuan_persen: number;
    batas_usang_hari: number;
    ambang_besar_persen_rab: number;
    ambang_besar_nominal: number;
    berulang_min_count: number;
    berulang_window_hari: number;
    berulang_toleransi_persen: number;
    margin_tipis_persen: number;
    margin_tipis_nominal: number;
    bobot_kepatuhan: { bukti: number; sinkron: number; anomali: number; rab: number };
  };
  resolved_from: {
    scope_level: string;
    wilayah_kode: string;
    kategori_komoditas: string;
    het_source: string;
    bobot_source: string;
  };
}

/* ---------- Bagian kecil form ---------- */

function UnitInput({
  id,
  value,
  onChange,
  unit,
  prefix,
  className = "",
  ...rest
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  prefix?: string;
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "id">) {
  return (
    <div className={`relative ${className}`}>
      {prefix ? (
        <span
          className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-subtle"
          aria-hidden="true"
        >
          {prefix}
        </span>
      ) : null}
      <input
        id={id}
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`kopdes-input ${prefix ? "pl-9" : ""} ${unit ? "pr-12" : ""}`}
        {...rest}
      />
      {unit ? (
        <span
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-subtle"
          aria-hidden="true"
        >
          {unit}
        </span>
      ) : null}
    </div>
  );
}

function Field({
  htmlFor,
  label,
  hint,
  locked,
  children,
}: {
  htmlFor: string;
  label: ReactNode;
  hint?: string;
  locked?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink"
      >
        {label}
        {locked ? (
          <Lock
            className="h-3 w-3 text-subtle"
            aria-label="Hanya dapat diubah di tingkat Nasional"
          />
        ) : null}
      </label>
      {children}
      {hint ? <p className="mt-1.5 text-xs leading-snug text-subtle">{hint}</p> : null}
    </div>
  );
}

/** Satu baris pengaturan: penjelasan di kiri, isian di kanan. */
function SettingRow({
  title,
  description,
  aside,
  children,
}: {
  title: string;
  description: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-x-10 gap-y-4 border-t border-line px-6 py-6 first:border-t-0 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div>
        <h3 className="font-display text-xl font-medium text-ink">{title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">{description}</p>
        {aside}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/**
 * Tangga kewajaran harga: memperlihatkan di mana tiap ambang memotong rentang selisih
 * harga terhadap PIHPS. Diperbarui langsung saat angka diketik.
 */
function TanggaKewajaran({
  perhatian,
  sedang,
  tinggi,
}: {
  perhatian: number;
  sedang: number;
  tinggi: number;
}) {
  const valid = perhatian >= 0 && perhatian < sedang && sedang < tinggi;
  const max = Math.max(tinggi * 1.35, 40);
  const pos = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const bands = [
    { from: 0, to: perhatian, label: "Wajar", cls: "bg-sage-soft" },
    { from: perhatian, to: sedang, label: "Perlu perhatian", cls: "bg-[#E2CCA4]" },
    { from: sedang, to: tinggi, label: "Anomali sedang", cls: "bg-blush" },
    { from: tinggi, to: max, label: "Anomali tinggi", cls: "bg-brand" },
  ];

  if (!valid) {
    return (
      <p className="kopdes-alert-warning px-3 py-2 text-xs">
        Ambang harus naik berurutan: perhatian &lt; anomali sedang &lt; anomali tinggi.
      </p>
    );
  }

  return (
    <figure className="m-0" aria-label="Pratinjau tangga kewajaran harga">
      <div className="relative">
        <div className="flex h-3 overflow-hidden rounded-full">
          {bands.map((b) => (
            <div
              key={b.label}
              className={b.cls}
              style={{ width: `calc(${pos(b.to)} - ${pos(b.from)})` }}
            />
          ))}
        </div>
        {[perhatian, sedang, tinggi].map((v) => (
          <div
            key={v}
            className="absolute top-0 h-5 w-px bg-ink"
            style={{ left: pos(v) }}
            aria-hidden="true"
          >
            <span className="absolute top-5 -translate-x-1/2 text-[11px] font-semibold text-ink tabular-nums">
              {v}%
            </span>
          </div>
        ))}
      </div>
      <figcaption className="mt-7 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
        {bands.map((b) => (
          <span key={b.label} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${b.cls}`} aria-hidden="true" />
            {b.label}
          </span>
        ))}
        <span className="text-subtle">Harga di bawah PIHPS selalu wajar.</span>
      </figcaption>
    </figure>
  );
}

const BOBOT_WARNA = {
  bukti: "#1A2935",
  sinkron: "#8FA9B4",
  anomali: "#B8432E",
  rab: "#7E9179",
} as const;

export function KonfigurasiAmbangPanel() {
  const { user } = useAuth();
  const isNationalAuth =
    user?.peran === "ADMINISTRATOR" ||
    (user?.peran === "PEMERINTAH" && user.scope_level === "NASIONAL");

  const [configs, setConfigs] = useState<KonfigurasiAmbangDto[]>([]);
  const [wilayah, setWilayah] = useState<WilayahDto[]>([]);
  const [kopdesList, setKopdesList] = useState<KopdesDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form state
  const [scopeLevel, setScopeLevel] = useState<ScopeLevel>(
    isNationalAuth ? "NASIONAL" : (user?.scope_level ?? "KAB_KOTA"),
  );
  const [wilayahKode, setWilayahKode] = useState<string>(
    isNationalAuth ? "00" : (user?.scope_region_code ?? "00"),
  );
  const [kategori, setKategori] = useState("*");
  const [perhatian, setPerhatian] = useState(String(DEFAULT_THRESHOLDS.ambangHargaPerhatianPersen));
  const [anomaliPct, setAnomaliPct] = useState(String(DEFAULT_THRESHOLDS.ambangHargaAnomaliPersen));
  const [tinggiPct, setTinggiPct] = useState(String(DEFAULT_THRESHOLDS.ambangHargaTinggiPersen));
  const [toleransiHet, setToleransiHet] = useState(
    String(DEFAULT_THRESHOLDS.toleransiHargaAcuanPersen),
  );
  const [batasUsang, setBatasUsang] = useState(String(DEFAULT_THRESHOLDS.batasUsangHari));
  const [besarPersen, setBesarPersen] = useState(String(DEFAULT_THRESHOLDS.ambangBesarPersenRab));
  const [besarNominal, setBesarNominal] = useState(String(DEFAULT_THRESHOLDS.ambangBesarNominal));
  const [berulangMin, setBerulangMin] = useState(String(DEFAULT_THRESHOLDS.berulangMinCount));
  const [berulangWin, setBerulangWin] = useState(String(DEFAULT_THRESHOLDS.berulangWindowHari));
  const [berulangTol, setBerulangTol] = useState(
    String(DEFAULT_THRESHOLDS.berulangToleransiPersen),
  );
  const [marginPct, setMarginPct] = useState(String(DEFAULT_THRESHOLDS.marginTipisPersen));
  const [marginNom, setMarginNom] = useState(String(DEFAULT_THRESHOLDS.marginTipisNominal));
  const [bobotBukti, setBobotBukti] = useState(String(DEFAULT_BOBOT_KEPATUHAN.bukti));
  const [bobotSinkron, setBobotSinkron] = useState(String(DEFAULT_BOBOT_KEPATUHAN.sinkron));
  const [bobotAnomali, setBobotAnomali] = useState(String(DEFAULT_BOBOT_KEPATUHAN.anomali));
  const [bobotRab, setBobotRab] = useState(String(DEFAULT_BOBOT_KEPATUHAN.rab));
  const [alasan, setAlasan] = useState("");

  // Preview resolver
  const [previewKopdesId, setPreviewKopdesId] = useState("");
  const [previewData, setPreviewData] = useState<ResolvedPreviewDto | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, wilRes, kopRes] = await Promise.all([
        apiRequest<KonfigurasiAmbangDto[]>("/konfigurasi-ambang"),
        apiRequest<WilayahDto[]>("/wilayah"),
        apiRequest<KopdesDto[]>("/kopdes?limit=100"),
      ]);
      setConfigs(cfgRes.data);
      setWilayah(wilRes.data);
      setKopdesList(kopRes.data);
      if (kopRes.data[0] && !previewKopdesId) {
        setPreviewKopdesId(kopRes.data[0].id);
      }

      // Isi form dengan konfigurasi milik scope aktif jika ada
      const targetLevel = isNationalAuth ? "NASIONAL" : (user?.scope_level ?? "KAB_KOTA");
      const targetKode = isNationalAuth ? "00" : (user?.scope_region_code ?? "00");
      setScopeLevel(targetLevel);
      setWilayahKode(targetKode);

      const matched =
        cfgRes.data.find(
          (c) =>
            c.scope_level === targetLevel &&
            c.wilayah_kode === targetKode &&
            c.kategori_komoditas === "*",
        ) ?? cfgRes.data.find((c) => c.scope_level === "NASIONAL" && c.kategori_komoditas === "*");

      if (matched) {
        setPerhatian(String(matched.ambang_harga_perhatian_persen));
        setAnomaliPct(String(matched.ambang_harga_anomali_persen));
        setTinggiPct(String(matched.ambang_harga_tinggi_persen));
        setBatasUsang(String(matched.batas_usang_hari));
        setBesarPersen(String(matched.ambang_besar_persen_rab));
        setBesarNominal(String(matched.ambang_besar_nominal));
        setBerulangMin(String(matched.berulang_min_count));
        setBerulangWin(String(matched.berulang_window_hari));
        setBerulangTol(String(matched.berulang_toleransi_persen));
        setMarginPct(String(matched.margin_tipis_persen));
        setMarginNom(String(matched.margin_tipis_nominal));
      }

      const national = cfgRes.data.find(
        (c) => c.scope_level === "NASIONAL" && c.kategori_komoditas === "*",
      );
      if (national) {
        setToleransiHet(String(national.toleransi_harga_acuan_persen ?? 0));
        if (national.bobot_kepatuhan) {
          setBobotBukti(String(national.bobot_kepatuhan.bukti));
          setBobotSinkron(String(national.bobot_kepatuhan.sinkron));
          setBobotAnomali(String(national.bobot_kepatuhan.anomali));
          setBobotRab(String(national.bobot_kepatuhan.rab));
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Konfigurasi ambang tidak dapat dimuat. Muat ulang halaman untuk mencoba lagi.",
      );
    } finally {
      setLoading(false);
    }
  }, [isNationalAuth, user?.scope_level, user?.scope_region_code, previewKopdesId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleResolvePreview = async () => {
    if (!previewKopdesId) return;
    try {
      const res = await apiRequest<ResolvedPreviewDto>(
        `/konfigurasi-ambang?resolve_kopdes_id=${previewKopdesId}&kategori=*`,
      );
      setPreviewData(res.data);
    } catch {
      setPreviewData(null);
    }
  };

  const canEditNationalFields = isNationalAuth && scopeLevel === "NASIONAL";
  const bobotSum =
    Number(bobotBukti || 0) +
    Number(bobotSinkron || 0) +
    Number(bobotAnomali || 0) +
    Number(bobotRab || 0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!(Number(perhatian) < Number(anomaliPct) && Number(anomaliPct) < Number(tinggiPct))) {
      setError(
        "Ambang harga harus naik berurutan: perhatian < anomali sedang < anomali tinggi. Periksa ketiga angka itu.",
      );
      return;
    }

    if (canEditNationalFields && Math.abs(bobotSum - 100) > 0.001) {
      setError(`Total bobot skor kepatuhan harus tepat 100%. Saat ini ${bobotSum}%.`);
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        scope_level: scopeLevel,
        wilayah_kode: scopeLevel === "NASIONAL" ? "00" : wilayahKode,
        kategori_komoditas: kategori.trim() || "*",
        ambang_harga_perhatian_persen: Number(perhatian),
        ambang_harga_anomali_persen: Number(anomaliPct),
        ambang_harga_tinggi_persen: Number(tinggiPct),
        batas_usang_hari: Number(batasUsang),
        ambang_besar_persen_rab: Number(besarPersen),
        ambang_besar_nominal: Number(besarNominal),
        berulang_min_count: Number(berulangMin),
        berulang_window_hari: Number(berulangWin),
        berulang_toleransi_persen: Number(berulangTol),
        margin_tipis_persen: Number(marginPct),
        margin_tipis_nominal: Number(marginNom),
        alasan_perubahan: alasan.trim(),
      };

      if (canEditNationalFields) {
        payload.toleransi_harga_acuan_persen = Number(toleransiHet);
        payload.bobot_kepatuhan = {
          bukti: Number(bobotBukti),
          sinkron: Number(bobotSinkron),
          anomali: Number(bobotAnomali),
          rab: Number(bobotRab),
        };
      }

      await apiRequest("/konfigurasi-ambang", { method: "PUT", body: payload });
      setSuccessMsg("Konfigurasi disimpan dan dicatat di jejak audit.");
      setAlasan("");
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Konfigurasi belum tersimpan. Periksa koneksi, lalu simpan lagi.",
      );
    } finally {
      setSaving(false);
    }
  };

  const filteredWilayah = wilayah.filter((w) => w.level === scopeLevel);
  const bobotOk = Math.abs(bobotSum - 100) <= 0.001;
  const bobotItems = [
    {
      id: "b-bukti",
      key: "bukti",
      label: "Bukti transaksi valid",
      val: bobotBukti,
      set: setBobotBukti,
    },
    {
      id: "b-sinkron",
      key: "sinkron",
      label: "Sinkron tepat waktu",
      val: bobotSinkron,
      set: setBobotSinkron,
    },
    {
      id: "b-anomali",
      key: "anomali",
      label: "Bebas anomali",
      val: bobotAnomali,
      set: setBobotAnomali,
    },
    { id: "b-rab", key: "rab", label: "Disiplin RAB", val: bobotRab, set: setBobotRab },
  ] as const;
  const scopeSummary =
    scopeLevel === "NASIONAL"
      ? "Nilai default untuk seluruh Indonesia"
      : `Override untuk ${SCOPE_LEVEL_LABELS[scopeLevel]} ${
          filteredWilayah.find((w) => w.kode === wilayahKode)?.nama ?? wilayahKode
        }`;

  return (
    <div className="space-y-10">
      {error ? (
        <div role="alert" className="kopdes-alert-error px-4 py-3 text-sm">
          {error}
        </div>
      ) : null}

      {successMsg ? (
        <output className="kopdes-alert-success flex items-center gap-2 px-4 py-3 text-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {successMsg}
        </output>
      ) : null}

      {/* Form konfigurasi */}
      <form
        onSubmit={handleSubmit}
        className="overflow-hidden rounded-[12px] border border-line bg-card"
        aria-describedby="cfg-scope-summary"
      >
        {/* Cakupan: menentukan baris konfigurasi mana yang sedang diedit */}
        <div className="border-b border-line bg-elevated/45 px-6 py-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 className="font-display text-2xl font-medium text-ink">Berlaku untuk</h2>
            <p id="cfg-scope-summary" className="text-xs text-muted">
              {scopeSummary}
              {kategori.trim() && kategori.trim() !== "*"
                ? `, kategori ${kategori.trim()}`
                : ", semua kategori komoditas"}
            </p>
          </div>
          {!isNationalAuth ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Anda hanya dapat menimpa ambang untuk wilayah tugas Anda.
            </p>
          ) : null}
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field htmlFor="cfg-scope" label="Tingkat">
              <select
                id="cfg-scope"
                value={scopeLevel}
                disabled={!isNationalAuth}
                onChange={(e) => {
                  const lv = e.target.value as ScopeLevel;
                  setScopeLevel(lv);
                  if (lv === "NASIONAL") setWilayahKode("00");
                  else {
                    const first = wilayah.find((w) => w.level === lv);
                    if (first) setWilayahKode(first.kode);
                  }
                }}
                className="kopdes-input"
              >
                <option value="NASIONAL">Nasional (default)</option>
                <option value="PROVINSI">Provinsi (override)</option>
                <option value="KAB_KOTA">Kabupaten/kota (override)</option>
              </select>
            </Field>
            <Field htmlFor="cfg-wilayah" label="Wilayah">
              <select
                id="cfg-wilayah"
                value={wilayahKode}
                disabled={!isNationalAuth || scopeLevel === "NASIONAL"}
                onChange={(e) => setWilayahKode(e.target.value)}
                className="kopdes-input"
              >
                {filteredWilayah.map((w) => (
                  <option key={w.kode} value={w.kode}>
                    {w.nama} ({w.kode})
                  </option>
                ))}
              </select>
            </Field>
            <Field htmlFor="cfg-kat" label="Kategori komoditas" hint="Isi * untuk semua kategori.">
              <input
                id="cfg-kat"
                type="text"
                required
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="kopdes-input"
              />
            </Field>
          </div>
        </div>

        <SettingRow
          title="Kewajaran harga"
          description={
            <>
              Selisih harga jual kopdes terhadap harga pasar PIHPS. Kabupaten/kota mengikuti
              provinsi, provinsi mengikuti nasional, kecuali punya override sendiri.
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field htmlFor="cfg-perhatian" label="Perlu perhatian di atas">
              <UnitInput
                id="cfg-perhatian"
                unit="%"
                step="0.5"
                min={0}
                max={200}
                required
                value={perhatian}
                onChange={setPerhatian}
              />
            </Field>
            <Field htmlFor="cfg-anomali" label="Anomali sedang di atas">
              <UnitInput
                id="cfg-anomali"
                unit="%"
                step="0.5"
                min={1}
                max={300}
                required
                value={anomaliPct}
                onChange={setAnomaliPct}
              />
            </Field>
            <Field htmlFor="cfg-tinggi" label="Anomali tinggi di atas">
              <UnitInput
                id="cfg-tinggi"
                unit="%"
                step="0.5"
                min={2}
                max={500}
                required
                value={tinggiPct}
                onChange={setTinggiPct}
              />
            </Field>
          </div>
          <div className="mt-6">
            <TanggaKewajaran
              perhatian={Number(perhatian)}
              sedang={Number(anomaliPct)}
              tinggi={Number(tinggiPct)}
            />
          </div>
          <div className="mt-7 grid gap-4 border-t border-dashed border-line pt-6 sm:grid-cols-2">
            <Field
              htmlFor="cfg-het"
              label="Toleransi di atas HET"
              locked={!canEditNationalFields}
              hint="Harga barang teregulasi di atas HET plus toleransi ini langsung menjadi anomali tinggi."
            >
              <UnitInput
                id="cfg-het"
                unit="%"
                step="0.5"
                min={0}
                max={50}
                disabled={!canEditNationalFields}
                value={toleransiHet}
                onChange={setToleransiHet}
              />
            </Field>
            <Field
              htmlFor="cfg-usang"
              label="Harga pembanding usang setelah"
              hint="Harga PIHPS yang lebih tua dari ini diberi tanda data usang."
            >
              <UnitInput
                id="cfg-usang"
                unit="hari"
                min={1}
                max={30}
                required
                value={batasUsang}
                onChange={setBatasUsang}
              />
            </Field>
          </div>
        </SettingRow>

        <SettingRow
          title="Transaksi besar"
          description="Pengeluaran ditandai besar bila melewati batas yang lebih kecil dari dua nilai ini. Tanpa RAB kategori, batas nominal yang dipakai."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field htmlFor="cfg-besar-pct" label="Persentase RAB bulanan kategori">
              <UnitInput
                id="cfg-besar-pct"
                unit="%"
                min={1}
                max={100}
                required
                value={besarPersen}
                onChange={setBesarPersen}
              />
            </Field>
            <Field htmlFor="cfg-besar-nom" label="Batas nominal">
              <UnitInput
                id="cfg-besar-nom"
                prefix="Rp"
                min={100000}
                step={100000}
                required
                value={besarNominal}
                onChange={setBesarNominal}
              />
            </Field>
          </div>
        </SettingRow>

        <SettingRow
          title="Pengeluaran berulang"
          description="Menangkap pengeluaran serupa yang dipecah-pecah dalam waktu singkat."
        >
          <fieldset className="m-0 border-0 p-0">
            <legend className="sr-only">Aturan pengeluaran berulang</legend>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3 text-sm text-ink">
              <span>Tandai bila</span>
              <UnitInput
                aria-label="Jumlah pengeluaran minimal"
                className="w-20"
                min={2}
                max={50}
                required
                value={berulangMin}
                onChange={setBerulangMin}
              />
              <span>pengeluaran serupa terjadi dalam</span>
              <UnitInput
                aria-label="Rentang hari kalender"
                className="w-24"
                unit="hari"
                min={1}
                max={90}
                required
                value={berulangWin}
                onChange={setBerulangWin}
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-3 text-sm text-ink">
              <span>Dianggap serupa bila selisih nominalnya paling banyak</span>
              <UnitInput
                aria-label="Toleransi selisih nominal, persen"
                className="w-24"
                unit="%"
                step="0.5"
                min={0}
                max={50}
                required
                value={berulangTol}
                onChange={setBerulangTol}
              />
            </div>
          </fieldset>
        </SettingRow>

        <SettingRow
          title="Margin tipis"
          description="Dicek saat barang masuk dicatat. Pengurus diberi tahu; harga jual tidak berubah otomatis."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field htmlFor="cfg-margin-pct" label="Margin minimal dari harga jual">
              <UnitInput
                id="cfg-margin-pct"
                unit="%"
                step="0.5"
                min={0}
                max={50}
                required
                value={marginPct}
                onChange={setMarginPct}
              />
            </Field>
            <Field htmlFor="cfg-margin-nom" label="Margin minimal per unit">
              <UnitInput
                id="cfg-margin-nom"
                prefix="Rp"
                min={0}
                step={50}
                required
                value={marginNom}
                onChange={setMarginNom}
              />
            </Field>
          </div>
          <p className="mt-3 text-xs text-subtle">Yang dipakai adalah nilai yang lebih besar.</p>
        </SettingRow>

        <SettingRow
          title="Bobot skor kepatuhan"
          description={
            canEditNationalFields
              ? "Empat komponen yang membentuk skor kepatuhan tiap kopdes. Totalnya harus 100%."
              : "Hanya dapat diubah di tingkat Nasional. Nilai di bawah adalah bobot yang berlaku."
          }
        >
          <div className="flex h-3 overflow-hidden rounded-full bg-elevated" aria-hidden="true">
            {bobotItems.map((b) => (
              <div
                key={b.key}
                style={{
                  width: `${Math.max(0, Math.min(100, Number(b.val) || 0))}%`,
                  backgroundColor: BOBOT_WARNA[b.key],
                }}
              />
            ))}
          </div>
          <p
            className={`mt-2 font-mono text-xs font-bold tabular-nums ${
              bobotOk ? "text-[#2F4F2B]" : "text-brand"
            }`}
            aria-live="polite"
          >
            {bobotOk
              ? "Total 100%"
              : bobotSum < 100
                ? `Total ${bobotSum}%, kurang ${100 - bobotSum}%`
                : `Total ${bobotSum}%, lebih ${bobotSum - 100}%`}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {bobotItems.map((b) => (
              <Field
                key={b.id}
                htmlFor={b.id}
                locked={!canEditNationalFields}
                label={
                  <>
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: BOBOT_WARNA[b.key] }}
                      aria-hidden="true"
                    />
                    {b.label}
                  </>
                }
              >
                <UnitInput
                  id={b.id}
                  unit="%"
                  min={0}
                  max={100}
                  disabled={!canEditNationalFields}
                  value={b.val}
                  onChange={b.set}
                />
              </Field>
            ))}
          </div>
        </SettingRow>

        {/* Simpan: alasan wajib karena tercatat di jejak audit */}
        <div className="flex flex-col gap-4 border-t border-line bg-elevated/45 px-6 py-5 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label htmlFor="cfg-alasan" className="mb-1.5 block text-xs font-semibold text-ink">
              Alasan perubahan <span className="text-brand">*</span>
            </label>
            <textarea
              id="cfg-alasan"
              required
              minLength={5}
              rows={2}
              placeholder="Contoh: Menyesuaikan lonjakan harga cabai menjelang Lebaran"
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              className="kopdes-input resize-y"
            />
            <p className="mt-1.5 text-xs text-subtle">
              Tercatat di jejak audit bersama nama Anda. Minimal 5 karakter.
            </p>
          </div>
          <button type="submit" disabled={saving} className="kopdes-btn-primary lg:mb-6">
            <Save className="h-4 w-4" aria-hidden="true" />
            {saving ? "Menyimpan…" : "Simpan konfigurasi"}
          </button>
        </div>
      </form>

      {/* Ambang efektif per kopdes */}
      <section aria-labelledby="cfg-preview-title">
        <h2 id="cfg-preview-title" className="font-display text-xl font-medium text-ink">
          Ambang yang berlaku untuk satu kopdes
        </h2>
        <p className="mt-1 text-xs text-muted">
          Pilih kopdes untuk melihat nilai akhir setelah override wilayah diterapkan.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <select
            aria-label="Kopdes"
            value={previewKopdesId}
            onChange={(e) => setPreviewKopdesId(e.target.value)}
            className="kopdes-input w-auto min-w-[18rem] max-w-full"
          >
            {kopdesList.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nama}, {k.kab_kota_nama} ({k.kode})
              </option>
            ))}
          </select>
          <button type="button" onClick={handleResolvePreview} className="kopdes-btn-secondary">
            <Search className="h-4 w-4" aria-hidden="true" />
            Tampilkan
          </button>
        </div>

        {previewData ? (
          <dl className="mt-4 grid gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: "Sumber ambang",
                value: `${SCOPE_LEVEL_LABELS[previewData.resolved_from.scope_level as ScopeLevel] ?? previewData.resolved_from.scope_level} (${previewData.resolved_from.wilayah_kode})`,
              },
              {
                label: "Perhatian / sedang / tinggi",
                value: `${previewData.effective.ambang_harga_perhatian_persen}% / ${previewData.effective.ambang_harga_anomali_persen}% / ${previewData.effective.ambang_harga_tinggi_persen}%`,
              },
              {
                label: `Toleransi HET (dari ${previewData.resolved_from.het_source.toLowerCase()})`,
                value: `${previewData.effective.toleransi_harga_acuan_persen}%`,
              },
              {
                label: "Transaksi besar",
                value: `${previewData.effective.ambang_besar_persen_rab}% RAB atau ${formatRupiah(previewData.effective.ambang_besar_nominal)}`,
              },
            ].map((d) => (
              <div key={d.label} className="bg-card px-4 py-3.5">
                <dt className="text-xs text-muted">{d.label}</dt>
                <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                  {d.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </section>

      {/* Daftar konfigurasi tersimpan */}
      <section aria-labelledby="cfg-table-caption" className="space-y-4">
        <div>
          <h2 id="cfg-table-caption" className="font-display text-xl font-medium text-ink">
            Konfigurasi tersimpan
          </h2>
          <p className="mt-1 text-xs text-muted">
            Satu baris per cakupan. Wilayah tanpa baris sendiri mengikuti tingkat di atasnya.
          </p>
        </div>
        <TableRegion labelledBy="cfg-table-caption">
          <table className="kopdes-table">
            <thead>
              <tr>
                <th>Cakupan</th>
                <th>Kategori</th>
                <th className="text-right">Harga (P / S / T)</th>
                <th className="text-right">Toleransi HET</th>
                <th className="text-right">Transaksi besar</th>
                <th>Alasan terakhir</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-muted">
                    Memuat konfigurasi…
                  </td>
                </tr>
              ) : configs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-muted">
                    Belum ada konfigurasi. Semua kopdes memakai nilai default sistem sampai Anda
                    menyimpan konfigurasi Nasional di atas.
                  </td>
                </tr>
              ) : (
                configs.map((c) => (
                  <tr key={c.id}>
                    <td data-label="Cakupan">
                      <div className="font-semibold text-ink">
                        {c.scope_level === "NASIONAL" ? "Nasional" : c.wilayah_nama}
                      </div>
                      <div className="text-xs text-subtle">
                        {c.scope_level === "NASIONAL"
                          ? "Default"
                          : `${SCOPE_LEVEL_LABELS[c.scope_level]} · ${c.wilayah_kode}`}
                      </div>
                    </td>
                    <td data-label="Kategori">
                      {c.kategori_komoditas === "*" ? (
                        <span className="text-muted">Semua</span>
                      ) : (
                        c.kategori_komoditas
                      )}
                    </td>
                    <td data-label="Harga (P / S / T)" className="text-right whitespace-nowrap">
                      {c.ambang_harga_perhatian_persen} / {c.ambang_harga_anomali_persen} /{" "}
                      {c.ambang_harga_tinggi_persen}%
                    </td>
                    <td data-label="Toleransi HET" className="text-right">
                      {c.toleransi_harga_acuan_persen !== null ? (
                        `${c.toleransi_harga_acuan_persen}%`
                      ) : (
                        <span className="text-muted">Ikut nasional</span>
                      )}
                    </td>
                    <td data-label="Transaksi besar" className="text-right whitespace-nowrap">
                      {c.ambang_besar_persen_rab}% atau {formatRupiah(c.ambang_besar_nominal)}
                    </td>
                    <td data-label="Alasan terakhir" className="max-w-xs">
                      <div className="truncate text-ink" title={c.alasan_perubahan}>
                        {c.alasan_perubahan}
                      </div>
                      <div className="text-xs text-subtle">
                        {c.diubah_oleh_nama ?? "Sistem"},{" "}
                        {new Date(c.updated_at).toLocaleString("id-ID", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableRegion>
      </section>
    </div>
  );
}

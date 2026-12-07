import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import { DEFAULT_BOBOT_KEPATUHAN, DEFAULT_THRESHOLDS } from "@kopdes/shared/constants";
import type { ScopeLevel } from "@kopdes/shared/enums";
import type { BobotKepatuhan } from "@kopdes/shared/rules";
import { and, eq, inArray } from "drizzle-orm";

type InternalDb = ReturnType<typeof getInternalRwDb>;
type DbExecutor = Pick<InternalDb, "select">;

export interface ResolvedThresholds {
  ambangHargaPerhatianPersen: number;
  ambangHargaAnomaliPersen: number;
  ambangHargaTinggiPersen: number;
  toleransiHargaAcuanPersen: number;
  batasUsangHari: number;
  ambangBesarPersenRab: number;
  ambangBesarNominal: number;
  berulangMinCount: number;
  berulangWindowHari: number;
  berulangToleransiPersen: number;
  marginTipisPersen: number;
  marginTipisNominal: number;
  bobotKepatuhan: BobotKepatuhan;
  resolvedFrom: {
    scopeLevel: ScopeLevel | "DEFAULT";
    wilayahKode: string;
    kategoriKomoditas: string;
    hetSource: "NASIONAL" | "DEFAULT";
    bobotSource: "NASIONAL" | "DEFAULT";
  };
}

export function parseBobotKepatuhan(raw: unknown): BobotKepatuhan | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const bukti = Number(obj.bukti);
  const sinkron = Number(obj.sinkron);
  const anomali = Number(obj.anomali);
  const rab = Number(obj.rab);
  if (
    !Number.isFinite(bukti) ||
    !Number.isFinite(sinkron) ||
    !Number.isFinite(anomali) ||
    !Number.isFinite(rab)
  ) {
    return null;
  }
  if (bukti < 0 || sinkron < 0 || anomali < 0 || rab < 0) return null;
  if (Math.abs(bukti + sinkron + anomali + rab - 100) > 0.001) return null;
  return { bukti, sinkron, anomali, rab };
}

/**
 * Resolusi hierarkis konfigurasi ambang batas (FR-ANM-10, UC-30, TBD-09):
 * Prioritas: KAB_KOTA -> PROVINSI -> NASIONAL -> DEFAULT_THRESHOLDS.
 * Di setiap level, kategori spesifik lebih diprioritaskan daripada wildcard '*'.
 * Khusus `toleransiHargaAcuanPersen` (HET) dan `bobotKepatuhan` SELALU diambil dari NASIONAL.
 */
export async function resolveEffectiveThresholds(
  db: DbExecutor,
  params: {
    kabKotaKode: string;
    provinsiKode: string;
    kategoriKomoditas?: string | null;
  },
): Promise<ResolvedThresholds> {
  const regions = [...new Set([params.kabKotaKode, params.provinsiKode, "00"])];
  const kategori = params.kategoriKomoditas?.trim() || "*";
  const categories = kategori === "*" ? ["*"] : [kategori, "*"];

  const rows = await db
    .select()
    .from(schema.konfigurasiAmbang)
    .where(
      and(
        inArray(schema.konfigurasiAmbang.wilayahKode, regions),
        inArray(schema.konfigurasiAmbang.kategoriKomoditas, categories),
      ),
    );

  const scopePriority: Array<{ level: ScopeLevel; kode: string }> = [
    { level: "KAB_KOTA", kode: params.kabKotaKode },
    { level: "PROVINSI", kode: params.provinsiKode },
    { level: "NASIONAL", kode: "00" },
  ];

  let matched: (typeof rows)[number] | undefined;
  for (const sp of scopePriority) {
    if (kategori !== "*") {
      matched = rows.find(
        (r) =>
          r.scopeLevel === sp.level &&
          r.wilayahKode === sp.kode &&
          r.kategoriKomoditas === kategori,
      );
      if (matched) break;
    }
    matched = rows.find(
      (r) => r.scopeLevel === sp.level && r.wilayahKode === sp.kode && r.kategoriKomoditas === "*",
    );
    if (matched) break;
  }

  // HET dan bobot kepatuhan dikunci hanya pada level NASIONAL
  const nationalRow =
    (kategori !== "*"
      ? rows.find(
          (r) =>
            r.scopeLevel === "NASIONAL" &&
            r.wilayahKode === "00" &&
            r.kategoriKomoditas === kategori,
        )
      : undefined) ??
    rows.find(
      (r) => r.scopeLevel === "NASIONAL" && r.wilayahKode === "00" && r.kategoriKomoditas === "*",
    );

  const parsedBobot = parseBobotKepatuhan(nationalRow?.bobotKepatuhan);
  const hetRaw =
    nationalRow?.toleransiHargaAcuanPersen !== null &&
    nationalRow?.toleransiHargaAcuanPersen !== undefined
      ? Number(nationalRow.toleransiHargaAcuanPersen)
      : null;

  return {
    ambangHargaPerhatianPersen: matched
      ? Number(matched.ambangHargaPerhatianPersen)
      : DEFAULT_THRESHOLDS.ambangHargaPerhatianPersen,
    ambangHargaAnomaliPersen: matched
      ? Number(matched.ambangHargaAnomaliPersen)
      : DEFAULT_THRESHOLDS.ambangHargaAnomaliPersen,
    ambangHargaTinggiPersen: matched
      ? Number(matched.ambangHargaTinggiPersen)
      : DEFAULT_THRESHOLDS.ambangHargaTinggiPersen,
    toleransiHargaAcuanPersen:
      hetRaw !== null && Number.isFinite(hetRaw)
        ? hetRaw
        : DEFAULT_THRESHOLDS.toleransiHargaAcuanPersen,
    batasUsangHari: matched ? matched.batasUsangHari : DEFAULT_THRESHOLDS.batasUsangHari,
    ambangBesarPersenRab: matched
      ? Number(matched.ambangBesarPersenRab)
      : DEFAULT_THRESHOLDS.ambangBesarPersenRab,
    ambangBesarNominal: matched
      ? Number(matched.ambangBesarNominal)
      : DEFAULT_THRESHOLDS.ambangBesarNominal,
    berulangMinCount: matched ? matched.berulangMinCount : DEFAULT_THRESHOLDS.berulangMinCount,
    berulangWindowHari: matched
      ? matched.berulangWindowHari
      : DEFAULT_THRESHOLDS.berulangWindowHari,
    berulangToleransiPersen: matched
      ? Number(matched.berulangToleransiPersen)
      : DEFAULT_THRESHOLDS.berulangToleransiPersen,
    marginTipisPersen: matched
      ? Number(matched.marginTipisPersen)
      : DEFAULT_THRESHOLDS.marginTipisPersen,
    marginTipisNominal: matched
      ? Number(matched.marginTipisNominal)
      : DEFAULT_THRESHOLDS.marginTipisNominal,
    bobotKepatuhan: parsedBobot ?? { ...DEFAULT_BOBOT_KEPATUHAN },
    resolvedFrom: {
      scopeLevel: matched ? matched.scopeLevel : "DEFAULT",
      wilayahKode: matched ? matched.wilayahKode : "00",
      kategoriKomoditas: matched ? matched.kategoriKomoditas : "*",
      hetSource: hetRaw !== null && Number.isFinite(hetRaw) ? "NASIONAL" : "DEFAULT",
      bobotSource: parsedBobot ? "NASIONAL" : "DEFAULT",
    },
  };
}

export async function resolveNationalBobotKepatuhan(db: DbExecutor): Promise<BobotKepatuhan> {
  const [row] = await db
    .select({ bobotKepatuhan: schema.konfigurasiAmbang.bobotKepatuhan })
    .from(schema.konfigurasiAmbang)
    .where(
      and(
        eq(schema.konfigurasiAmbang.scopeLevel, "NASIONAL"),
        eq(schema.konfigurasiAmbang.wilayahKode, "00"),
        eq(schema.konfigurasiAmbang.kategoriKomoditas, "*"),
      ),
    )
    .limit(1);

  return parseBobotKepatuhan(row?.bobotKepatuhan) ?? { ...DEFAULT_BOBOT_KEPATUHAN };
}

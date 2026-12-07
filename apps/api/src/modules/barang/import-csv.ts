import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import type { ZonaWaktu } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { uuidSchema } from "@kopdes/shared/schemas";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import { recomputeBarangPriceComparison } from "../harga/comparison.ts";
import { formatNumeric3, formatNumeric4, round3 } from "./helpers.ts";

export const MAX_BARANG_CSV_ROWS = 1000;

export interface BarangCsvErrorItem {
  row: number;
  kode_sku: string | null;
  field?: string;
  reason: string;
}

export interface BarangCsvImportResult {
  total_rows: number;
  imported: number;
  skipped: number;
  imported_skus: string[];
  errors: BarangCsvErrorItem[];
}

interface ParsedCsvRow {
  rowNumber: number; // 1-based line number (header = baris 1, data mulai baris 2)
  cells: string[];
}

const REQUIRED_COLUMNS = [
  "kode_sku",
  "nama",
  "kategori",
  "satuan",
  "harga_beli",
  "harga_jual",
] as const;

const HEADER_ALIASES: Record<string, string> = {
  sku: "kode_sku",
  kode_sku: "kode_sku",
  barcode: "barcode",
  ean: "barcode",
  nama: "nama",
  nama_barang: "nama",
  kategori: "kategori",
  satuan: "satuan",
  faktor_konversi_satuan: "faktor_konversi_satuan",
  faktor_konversi: "faktor_konversi_satuan",
  konversi: "faktor_konversi_satuan",
  harga_beli: "harga_beli",
  harga_jual: "harga_jual",
  teregulasi: "teregulasi",
  het: "teregulasi",
  is_het: "teregulasi",
  kena_ppn: "kena_ppn",
  ppn: "kena_ppn",
  tarif_ppn_persen: "tarif_ppn_persen",
  tarif_ppn: "tarif_ppn_persen",
  stok_minimum: "stok_minimum",
  stok_min: "stok_minimum",
  stok_awal: "stok_awal",
  stok: "stok_awal",
  komoditas_kode: "komoditas_kode",
  komoditas_referensi_kode: "komoditas_kode",
  kode_komoditas: "komoditas_kode",
  komoditas_referensi_id: "komoditas_referensi_id",
  is_quick_sku: "is_quick_sku",
  quick_sku: "is_quick_sku",
};

/**
 * Tolak berkas biner tersamar sebagai .csv (null byte / magic bytes PE, ELF, PDF, PNG, JPEG, ZIP).
 */
export function assertCsvTextBytes(bytes: Uint8Array): void {
  const sampleLen = Math.min(bytes.length, 512);
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0x00) {
      throw new AppError(
        415,
        "UNSUPPORTED_FILE_TYPE",
        "Berkas yang diunggah bukan teks CSV yang valid.",
      );
    }
  }
  const isMagicBinary =
    (bytes[0] === 0x4d && bytes[1] === 0x5a) || // MZ (EXE)
    (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) || // ELF
    (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) || // PDF
    (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) || // PNG
    (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || // JPEG
    (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04); // ZIP/XLSX
  if (isMagicBinary) {
    throw new AppError(
      415,
      "UNSUPPORTED_FILE_TYPE",
      "Berkas yang diunggah bukan teks CSV yang valid (terdeteksi berkas biner).",
    );
  }
}

function detectDelimiter(headerSample: string): "," | ";" {
  let commaCount = 0;
  let semiCount = 0;
  let inQuotes = false;
  for (let i = 0; i < headerSample.length; i++) {
    const ch = headerSample[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === "\n" || ch === "\r") break;
      if (ch === ",") commaCount++;
      else if (ch === ";") semiCount++;
    }
  }
  return semiCount > commaCount ? ";" : ",";
}

/**
 * Parser CSV RFC-4180 (mendukung delimiter `,` atau `;`, field ber-quote, escaped `""`, dan CRLF/LF).
 */
export function parseCsvTable(rawText: string): ParsedCsvRow[] {
  const text = rawText.startsWith("\uFEFF") ? rawText.slice(1) : rawText;
  const delimiter = detectDelimiter(text);

  const rows: ParsedCsvRow[] = [];
  let cells: string[] = [];
  let current = "";
  let inQuotes = false;
  let lineNo = 1;
  let rowStartLine = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") lineNo++;
        current += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(current);
      current = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      cells.push(current);
      if (cells.some((c) => c.trim().length > 0)) {
        rows.push({ rowNumber: rowStartLine, cells });
      }
      cells = [];
      current = "";
      lineNo++;
      rowStartLine = lineNo;
    } else {
      current += ch;
    }
  }

  if (inQuotes) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      `Format CSV tidak valid: tanda kutip ganda tidak ditutup pada baris ${rowStartLine}.`,
      { details: [{ field: "file", issue: `Tanda kutip tidak ditutup (baris ${rowStartLine})` }] },
    );
  }

  cells.push(current);
  if (cells.some((c) => c.trim().length > 0)) {
    rows.push({ rowNumber: rowStartLine, cells });
  }

  return rows;
}

function parseBoolCell(
  raw: string | undefined,
  defaultVal: boolean,
): { ok: true; value: boolean } | { ok: false } {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "") return { ok: true, value: defaultVal };
  if (v === "true" || v === "1" || v === "ya" || v === "yes" || v === "y") {
    return { ok: true, value: true };
  }
  if (v === "false" || v === "0" || v === "tidak" || v === "no" || v === "n") {
    return { ok: true, value: false };
  }
  return { ok: false };
}

function parseStrictInt(raw: string | undefined): number | null {
  const trimmed = (raw ?? "").trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

function parseDecimal(raw: string | undefined, defaultVal: number): number | null {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") return defaultVal;
  // Terima koma desimal hanya bila formatnya angka sederhana mis. "1,5" (ketika delimiter ;)
  const normalized = /^\d+,\d+$/.test(trimmed) ? trimmed.replace(",", ".") : trimmed;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

const skuRegex = /^[A-Z0-9._-]{2,40}$/;
const barcodeRegex = /^[A-Za-z0-9._-]{3,64}$/;

const validatedRowSchema = z.object({
  kode_sku: z
    .string()
    .regex(skuRegex, "Kode SKU harus 2–40 karakter huruf kapital, angka, ., _, atau -"),
  barcode: z
    .string()
    .regex(barcodeRegex, "Barcode harus 3–64 karakter alfanumerik (., _, -)")
    .nullable(),
  nama: z.string().min(2, "Nama barang minimal 2 karakter").max(160, "Nama maksimal 160 karakter"),
  kategori: z
    .string()
    .min(2, "Kategori minimal 2 karakter")
    .max(64, "Kategori maksimal 64 karakter"),
  satuan: z.string().min(1, "Satuan wajib diisi").max(24, "Satuan maksimal 24 karakter"),
  faktor_konversi_satuan: z
    .number()
    .positive("Faktor konversi satuan harus lebih dari 0")
    .max(100_000, "Faktor konversi terlalu besar"),
  harga_beli: z
    .number()
    .int("Harga beli harus bilangan bulat Rupiah")
    .min(0, "Harga beli tidak boleh negatif")
    .max(1_000_000_000, "Nominal harga beli terlalu besar"),
  harga_jual: z
    .number()
    .int("Harga jual harus bilangan bulat Rupiah")
    .positive("Harga jual harus lebih besar dari Rp0")
    .max(1_000_000_000, "Nominal harga jual terlalu besar"),
  teregulasi: z.boolean(),
  kena_ppn: z.boolean(),
  tarif_ppn_persen: z.number().min(0, "Tarif PPN minimal 0%").max(100, "Tarif PPN maksimal 100%"),
  stok_minimum: z.number().min(0, "Stok minimum tidak boleh negatif").max(999_999_999),
  stok_awal: z.number().min(0, "Stok awal tidak boleh negatif").max(999_999_999),
  is_quick_sku: z.boolean(),
});

type InternalDb = ReturnType<typeof getInternalRwDb>;

export async function importBarangFromCsv(
  db: InternalDb,
  params: {
    fileBytes: Uint8Array;
    kopdes: {
      id: string;
      provinsiKode: string;
      kabKotaKode: string;
      zonaWaktu: ZonaWaktu;
    };
    userId: string;
    now?: Date;
  },
): Promise<BarangCsvImportResult> {
  assertCsvTextBytes(params.fileBytes);

  const rawText = new TextDecoder("utf-8").decode(params.fileBytes);
  const parsed = parseCsvTable(rawText);

  if (parsed.length === 0) {
    throw new AppError(422, "VALIDATION_ERROR", "Berkas CSV kosong.", {
      details: [{ field: "file", issue: "Tidak ada baris header maupun data" }],
    });
  }

  const headerRow = parsed[0];
  if (!headerRow) {
    throw new AppError(422, "VALIDATION_ERROR", "Header CSV tidak ditemukan.");
  }

  const colIndex = new Map<string, number>();
  headerRow.cells.forEach((rawHeader, idx) => {
    const normalized = rawHeader.trim().toLowerCase().replace(/\s+/g, "_");
    const canonical = HEADER_ALIASES[normalized];
    if (canonical && !colIndex.has(canonical)) {
      colIndex.set(canonical, idx);
    }
  });

  const missingHeaders = REQUIRED_COLUMNS.filter((col) => !colIndex.has(col));
  if (missingHeaders.length > 0) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      `Kolom wajib CSV tidak lengkap: ${missingHeaders.join(", ")}.`,
      {
        details: missingHeaders.map((col) => ({
          field: col,
          issue: `Kolom header '${col}' wajib ada di baris pertama CSV`,
        })),
      },
    );
  }

  const dataRows = parsed.slice(1);
  if (dataRows.length === 0) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Berkas CSV hanya berisi header tanpa baris data.",
      {
        details: [{ field: "file", issue: "Minimal 1 baris data barang diperlukan" }],
      },
    );
  }

  if (dataRows.length > MAX_BARANG_CSV_ROWS) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      `Berkas CSV berisi ${dataRows.length} baris data, melebihi batas maksimal ${MAX_BARANG_CSV_ROWS} baris per impor (FR-BRG-06).`,
      {
        details: [
          {
            field: "file",
            issue: `Maksimal ${MAX_BARANG_CSV_ROWS} baris data per berkas CSV`,
          },
        ],
      },
    );
  }

  // Muat SKU & barcode eksisting Kopdes + master komoditas referensi
  const [existingBarang, komRows] = await Promise.all([
    db
      .select({ kodeSku: schema.barang.kodeSku, barcode: schema.barang.barcode })
      .from(schema.barang)
      .where(eq(schema.barang.kopdesId, params.kopdes.id)),
    db
      .select({ id: schema.komoditasReferensi.id, kode: schema.komoditasReferensi.kode })
      .from(schema.komoditasReferensi),
  ]);

  const usedSkus = new Set(existingBarang.map((b) => b.kodeSku.toUpperCase()));
  const usedBarcodes = new Set(
    existingBarang.filter((b) => b.barcode !== null).map((b) => b.barcode as string),
  );
  const komByKode = new Map(komRows.map((k) => [k.kode.toUpperCase(), k.id]));
  const komById = new Set(komRows.map((k) => k.id));

  const cell = (row: ParsedCsvRow, key: string): string => {
    const idx = colIndex.get(key);
    if (idx === undefined) return "";
    return (row.cells[idx] ?? "").trim();
  };

  const now = params.now ?? new Date();
  const errors: BarangCsvErrorItem[] = [];
  const importedSkus: string[] = [];

  for (const row of dataRows) {
    const rawSku = cell(row, "kode_sku").toUpperCase();
    const skuLabel = rawSku || null;

    const rawBarcode = cell(row, "barcode");
    const barcode = rawBarcode === "" ? null : rawBarcode;

    const hargaBeli = parseStrictInt(cell(row, "harga_beli"));
    if (hargaBeli === null) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "harga_beli",
        reason: "Harga beli wajib berupa bilangan bulat Rupiah (tanpa koma/desimal).",
      });
      continue;
    }

    const hargaJual = parseStrictInt(cell(row, "harga_jual"));
    if (hargaJual === null) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "harga_jual",
        reason: "Harga jual wajib berupa bilangan bulat Rupiah (tanpa koma/desimal).",
      });
      continue;
    }

    const faktorKonversi = parseDecimal(cell(row, "faktor_konversi_satuan"), 1);
    if (faktorKonversi === null) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "faktor_konversi_satuan",
        reason: "Faktor konversi satuan harus berupa angka valid.",
      });
      continue;
    }

    const stokMin = parseDecimal(cell(row, "stok_minimum"), 5);
    if (stokMin === null) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "stok_minimum",
        reason: "Stok minimum harus berupa angka valid.",
      });
      continue;
    }

    const stokAwalRaw = parseDecimal(cell(row, "stok_awal"), 0);
    if (stokAwalRaw === null) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "stok_awal",
        reason: "Stok awal harus berupa angka valid.",
      });
      continue;
    }

    const teregulasiRes = parseBoolCell(cell(row, "teregulasi"), false);
    if (!teregulasiRes.ok) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "teregulasi",
        reason: "Kolom teregulasi harus bernilai true/false, 1/0, atau ya/tidak.",
      });
      continue;
    }

    const kenaPpnRes = parseBoolCell(cell(row, "kena_ppn"), false);
    if (!kenaPpnRes.ok) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "kena_ppn",
        reason: "Kolom kena_ppn harus bernilai true/false, 1/0, atau ya/tidak.",
      });
      continue;
    }

    const quickSkuRes = parseBoolCell(cell(row, "is_quick_sku"), false);
    if (!quickSkuRes.ok) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "is_quick_sku",
        reason: "Kolom is_quick_sku harus bernilai true/false, 1/0, atau ya/tidak.",
      });
      continue;
    }

    const defaultPpn = kenaPpnRes.value ? 11 : 0;
    const tarifPpnRaw = parseDecimal(cell(row, "tarif_ppn_persen"), defaultPpn);
    if (tarifPpnRaw === null) {
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: "tarif_ppn_persen",
        reason: "Tarif PPN harus berupa angka valid (0–100).",
      });
      continue;
    }
    const effectiveTarifPpn = kenaPpnRes.value ? tarifPpnRaw : 0;

    // Validasi skema field dasar
    const check = validatedRowSchema.safeParse({
      kode_sku: rawSku,
      barcode,
      nama: cell(row, "nama"),
      kategori: cell(row, "kategori"),
      satuan: cell(row, "satuan"),
      faktor_konversi_satuan: faktorKonversi,
      harga_beli: hargaBeli,
      harga_jual: hargaJual,
      teregulasi: teregulasiRes.value,
      kena_ppn: kenaPpnRes.value,
      tarif_ppn_persen: effectiveTarifPpn,
      stok_minimum: stokMin,
      stok_awal: stokAwalRaw,
      is_quick_sku: quickSkuRes.value,
    });

    if (!check.success) {
      const firstIssue = check.error.issues[0];
      errors.push({
        row: row.rowNumber,
        kode_sku: skuLabel,
        field: firstIssue?.path.join(".") || undefined,
        reason: firstIssue?.message ?? "Data baris tidak valid.",
      });
      continue;
    }

    // Validasi referensi komoditas opsional
    let komoditasReferensiId: string | null = null;
    const rawKomId = cell(row, "komoditas_referensi_id");
    const rawKomKode = cell(row, "komoditas_kode").toUpperCase();
    if (rawKomId) {
      if (!uuidSchema.safeParse(rawKomId).success || !komById.has(rawKomId)) {
        errors.push({
          row: row.rowNumber,
          kode_sku: skuLabel,
          field: "komoditas_referensi_id",
          reason: `Komoditas referensi ID '${rawKomId}' tidak ditemukan.`,
        });
        continue;
      }
      komoditasReferensiId = rawKomId;
    } else if (rawKomKode) {
      const mappedId = komByKode.get(rawKomKode);
      if (!mappedId) {
        errors.push({
          row: row.rowNumber,
          kode_sku: skuLabel,
          field: "komoditas_kode",
          reason: `Kode komoditas referensi '${rawKomKode}' tidak ditemukan.`,
        });
        continue;
      }
      komoditasReferensiId = mappedId;
    }

    // Cek duplikat SKU & barcode (terhadap DB maupun baris CSV sebelumnya)
    if (usedSkus.has(check.data.kode_sku)) {
      errors.push({
        row: row.rowNumber,
        kode_sku: check.data.kode_sku,
        field: "kode_sku",
        reason: `Kode SKU '${check.data.kode_sku}' duplikat atau sudah terdaftar di Kopdes ini.`,
      });
      continue;
    }
    if (check.data.barcode && usedBarcodes.has(check.data.barcode)) {
      errors.push({
        row: row.rowNumber,
        kode_sku: check.data.kode_sku,
        field: "barcode",
        reason: `Barcode '${check.data.barcode}' duplikat atau sudah digunakan di Kopdes ini.`,
      });
      continue;
    }

    const stokAwal = round3(check.data.stok_awal);
    const stokAwalStr = formatNumeric3(stokAwal);
    const barangId = generateUuidV7(now.getTime());

    try {
      await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.barang)
          .values({
            id: barangId,
            kopdesId: params.kopdes.id,
            kodeSku: check.data.kode_sku,
            barcode: check.data.barcode,
            nama: check.data.nama,
            kategori: check.data.kategori,
            satuan: check.data.satuan,
            faktorKonversiSatuan: formatNumeric4(check.data.faktor_konversi_satuan),
            hargaBeli: check.data.harga_beli,
            hargaJual: check.data.harga_jual,
            teregulasi: check.data.teregulasi,
            kenaPpn: check.data.kena_ppn,
            tarifPpnPersen: check.data.tarif_ppn_persen.toFixed(2),
            stokMinimum: formatNumeric3(check.data.stok_minimum),
            komoditasReferensiId,
            isQuickSku: check.data.is_quick_sku,
            aktif: true,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        if (!inserted) {
          throw new Error("Gagal menyimpan baris barang.");
        }

        await tx.insert(schema.stok).values({
          barangId: inserted.id,
          kopdesId: params.kopdes.id,
          saldo: stokAwalStr,
          updatedAt: now,
        });

        if (stokAwal > 0) {
          await tx.insert(schema.mutasiStok).values({
            id: generateUuidV7(now.getTime()),
            kopdesId: params.kopdes.id,
            barangId: inserted.id,
            jenis: "PENYESUAIAN_MANUAL",
            jumlahDelta: stokAwalStr,
            saldoSesudah: stokAwalStr,
            referensiTipe: "MANUAL",
            referensiId: inserted.id,
            alasan: "Stok awal saat impor CSV master barang (FR-BRG-06)",
            dibuatOleh: params.userId,
            waktu: now,
          });
        }

        if (inserted.komoditasReferensiId) {
          await recomputeBarangPriceComparison(tx, inserted, params.kopdes, now);
        }
      });

      usedSkus.add(check.data.kode_sku);
      if (check.data.barcode) usedBarcodes.add(check.data.barcode);
      importedSkus.push(check.data.kode_sku);
    } catch (err) {
      const dup = isPgUniqueViolation(err);
      if (dup.isDuplicate) {
        const isBarcode = dup.constraint?.includes("barcode");
        errors.push({
          row: row.rowNumber,
          kode_sku: check.data.kode_sku,
          field: isBarcode ? "barcode" : "kode_sku",
          reason: isBarcode
            ? `Barcode '${check.data.barcode ?? ""}' sudah digunakan di Kopdes ini.`
            : `Kode SKU '${check.data.kode_sku}' sudah terdaftar di Kopdes ini.`,
        });
      } else {
        errors.push({
          row: row.rowNumber,
          kode_sku: check.data.kode_sku,
          reason: err instanceof Error ? err.message : "Gagal menyimpan baris ke basis data.",
        });
      }
    }
  }

  return {
    total_rows: dataRows.length,
    imported: importedSkus.length,
    skipped: errors.length,
    imported_skus: importedSkus,
    errors,
  };
}

import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import { formatRupiah } from "@kopdes/shared/format";
import { periodeSchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, desc, eq, gte, inArray, lte, or } from "drizzle-orm";
import { Elysia } from "elysia";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { extractRequestMeta, parseZod } from "../../lib/http.ts";
import {
  assertKopdesScope,
  assertRole,
  buildKopdesScopeCondition,
  requireAuth,
} from "../../middleware/auth.ts";
import { runWithAnalyticsFallback } from "../../repositories/analytics/index.ts";
import { monthDateBounds } from "../anomali/detector.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import { calculateAndPersistCompliance, currentPeriodeWib } from "../kepatuhan/service.ts";
import { computeAndPersistRekap } from "../keuangan/rekap.ts";

const EXPORT_JENIS = ["keuangan", "audit", "kepatuhan", "anomali", "audit_trail"] as const;
const EXPORT_FORMAT = ["pdf", "csv", "xlsx"] as const;

const exportQuerySchema = z.object({
  jenis: z.enum(EXPORT_JENIS),
  format: z.enum(EXPORT_FORMAT),
  kopdes_id: uuidSchema.optional(),
  wilayah_kode: z.string().trim().max(16).optional(),
  periode: periodeSchema.optional(),
  from: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal 'from' harus YYYY-MM-DD")
    .optional(),
  to: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal 'to' harus YYYY-MM-DD")
    .optional(),
});

// Netralisasi potensi CSV formula injection (=, +, -, @) + RFC 4180 escaping
function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value).replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvBuffer(headers: string[], rows: Array<Array<unknown>>): Uint8Array {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  // UTF-8 BOM agar dibuka rapi di Microsoft Excel / LibreOffice
  return new TextEncoder().encode(`\uFEFF${lines.join("\r\n")}\r\n`);
}

function sanitizeExcelCell(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  const str = String(value);
  // Netralisasi potensi Excel formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

const SHEET_NAMES: Record<(typeof EXPORT_JENIS)[number], string> = {
  keuangan: "Rekap Keuangan",
  audit: "Audit Terpadu",
  kepatuhan: "Kepatuhan BR-19",
  anomali: "Monitoring Anomali",
  audit_trail: "Audit Trail",
};

async function buildXlsxBuffer(params: {
  jenis: (typeof EXPORT_JENIS)[number];
  title: string;
  subtitle: string;
  metaLines: string[];
  headers: string[];
  rows: Array<Array<unknown>>;
  summaryLines?: string[];
}): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Kopdes Merah Putih";
  workbook.lastModifiedBy = "Kopdes Merah Putih API";
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet(SHEET_NAMES[params.jenis], {
    views: [{ state: "frozen", ySplit: 5 }],
  });

  const colCount = Math.max(1, params.headers.length);
  const lastColLetter = sheet.getColumn(colCount).letter;

  // Header identitas Kopdes Merah Putih
  sheet.mergeCells(`A1:${lastColLetter}1`);
  const brandCell = sheet.getCell("A1");
  brandCell.value = "KOPDES MERAH PUTIH — SISTEM TRANSPARANSI HARGA & PENGAWASAN ANGGARAN";
  brandCell.font = { name: "Calibri", size: 9, bold: true, color: { argb: "FFB8432E" } };
  sheet.getRow(1).height = 16;

  sheet.mergeCells(`A2:${lastColLetter}2`);
  const titleCell = sheet.getCell("A2");
  titleCell.value = params.title;
  titleCell.font = { name: "Calibri", size: 14, bold: true, color: { argb: "FF1A2935" } };
  sheet.getRow(2).height = 22;

  sheet.mergeCells(`A3:${lastColLetter}3`);
  const subCell = sheet.getCell("A3");
  subCell.value = params.subtitle;
  subCell.font = { name: "Calibri", size: 10, color: { argb: "FF4C5A64" } };
  sheet.getRow(3).height = 17;

  sheet.getRow(4).height = 8;

  // Baris header tabel (baris 5)
  const headerRow = sheet.getRow(5);
  headerRow.height = 24;
  params.headers.forEach((h, idx) => {
    const c = headerRow.getCell(idx + 1);
    c.value = h;
    c.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF1A2935" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFE8DC" } };
    c.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    c.border = {
      top: { style: "thin", color: { argb: "FFDDD4C6" } },
      bottom: { style: "medium", color: { argb: "FFB8432E" } },
      left: { style: "thin", color: { argb: "FFDDD4C6" } },
      right: { style: "thin", color: { argb: "FFDDD4C6" } },
    };
  });

  // Lacak lebar kolom ideal
  const colWidths = params.headers.map((h) => Math.max(12, Math.min(44, h.length + 4)));

  params.rows.forEach((rowVals, rIdx) => {
    const excelRow = sheet.getRow(6 + rIdx);
    excelRow.height = 19;
    const isAlt = rIdx % 2 === 1;

    rowVals.forEach((rawVal, cIdx) => {
      const sanitized = sanitizeExcelCell(rawVal);
      const cell = excelRow.getCell(cIdx + 1);
      cell.value = sanitized;
      cell.font = { name: "Calibri", size: 10, color: { argb: "FF1A2935" } };
      if (isAlt) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFBF8F3" } };
      }
      cell.border = {
        bottom: { style: "hair", color: { argb: "FFDDD4C6" } },
        left: { style: "hair", color: { argb: "FFDDD4C6" } },
        right: { style: "hair", color: { argb: "FFDDD4C6" } },
      };

      const headerLabel = params.headers[cIdx] ?? "";
      if (typeof sanitized === "number") {
        cell.alignment = { vertical: "middle", horizontal: "right" };
        if (headerLabel.includes("(Rp)")) {
          cell.numFmt = "#,##0";
        } else if (headerLabel.startsWith("Skor")) {
          cell.numFmt = "0.00";
        } else {
          cell.numFmt = "#,##0.##";
        }
      } else {
        cell.alignment = { vertical: "middle", horizontal: "left" };
      }

      const displayLen = sanitized === null ? 1 : String(sanitized).length + 3;
      const curWidth = colWidths[cIdx] ?? 12;
      if (displayLen > curWidth) {
        colWidths[cIdx] = Math.min(44, displayLen);
      }
    });
  });

  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  sheet.autoFilter = {
    from: { row: 5, column: 1 },
    to: { row: Math.max(5, 5 + params.rows.length), column: colCount },
  };

  // Worksheet kedua: metadata, ringkasan & disclaimer resmi
  const metaSheet = workbook.addWorksheet("Info & Ringkasan");
  metaSheet.getColumn(1).width = 24;
  metaSheet.getColumn(2).width = 76;

  const mTitle = metaSheet.getCell("A1");
  mTitle.value = "Informasi & Ringkasan Laporan";
  mTitle.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF1A2935" } };
  metaSheet.mergeCells("A1:B1");

  let nextRow = 3;
  metaSheet.getCell(nextRow, 1).value = "Judul Laporan";
  metaSheet.getCell(nextRow, 1).font = { bold: true };
  metaSheet.getCell(nextRow, 2).value = params.title;
  nextRow++;

  metaSheet.getCell(nextRow, 1).value = "Cakupan";
  metaSheet.getCell(nextRow, 1).font = { bold: true };
  metaSheet.getCell(nextRow, 2).value = params.subtitle;
  nextRow++;

  for (const line of params.metaLines) {
    metaSheet.getCell(nextRow, 1).value = "Metadata";
    metaSheet.getCell(nextRow, 1).font = { bold: true };
    metaSheet.getCell(nextRow, 2).value = line;
    nextRow++;
  }

  if (params.summaryLines && params.summaryLines.length > 0) {
    nextRow++;
    const sHead = metaSheet.getCell(nextRow, 1);
    sHead.value = "Ringkasan";
    sHead.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFB8432E" } };
    nextRow++;
    for (const s of params.summaryLines) {
      metaSheet.getCell(nextRow, 1).value = "•";
      metaSheet.getCell(nextRow, 2).value = s;
      nextRow++;
    }
  }

  nextRow++;
  metaSheet.getCell(nextRow, 1).value = "Disclaimer";
  metaSheet.getCell(nextRow, 1).font = { bold: true, color: { argb: "FF4C5A64" } };
  const discCell = metaSheet.getCell(nextRow, 2);
  discCell.value = DISCLAIMER_HARGA_INDONESIA;
  discCell.alignment = { wrapText: true };
  discCell.font = { size: 9, italic: true, color: { argb: "FF66737C" } };

  const buf = await workbook.xlsx.writeBuffer();
  return buf instanceof Uint8Array ? buf : new Uint8Array(buf);
}

async function buildPdfBuffer(params: {
  title: string;
  subtitle: string;
  metaLines: string[];
  headers: string[];
  rows: Array<Array<unknown>>;
  summaryLines?: string[];
}): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36 });
    const chunks: Uint8Array[] = [];

    doc.on("data", (chunk: Uint8Array) => chunks.push(chunk));
    doc.on("end", () => {
      const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
      const out = new Uint8Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        out.set(c, offset);
        offset += c.byteLength;
      }
      resolve(out);
    });
    doc.on("error", reject);

    // Header Kopdes Merah Putih
    doc
      .fillColor("#B8432E")
      .fontSize(9)
      .font("Helvetica-Bold")
      .text("KOPDES MERAH PUTIH — SISTEM TRANSPARANSI HARGA & PENGAWASAN ANGGARAN");
    doc.moveDown(0.3);
    doc.fillColor("#1A2935").fontSize(16).font("Helvetica-Bold").text(params.title);
    doc.fillColor("#4C5A64").fontSize(10).font("Helvetica").text(params.subtitle);
    doc.moveDown(0.4);

    for (const line of params.metaLines) {
      doc.fillColor("#4C5A64").fontSize(8.5).text(line);
    }
    doc.moveDown(0.6);

    // Garis pemisah
    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const startX = doc.page.margins.left;
    doc
      .strokeColor("#DDD4C6")
      .lineWidth(1)
      .moveTo(startX, doc.y)
      .lineTo(startX + pageWidth, doc.y)
      .stroke();
    doc.moveDown(0.5);

    // Tabel sederhana dengan lebar kolom proporsional
    const colCount = Math.max(1, params.headers.length);
    const colWidth = pageWidth / colCount;

    const drawHeaderRow = () => {
      const y = doc.y;
      doc.rect(startX, y, pageWidth, 18).fill("#EFE8DC");
      doc.fillColor("#1A2935").font("Helvetica-Bold").fontSize(8);
      params.headers.forEach((h, idx) => {
        doc.text(h, startX + idx * colWidth + 4, y + 5, {
          width: colWidth - 8,
          height: 12,
          ellipsis: true,
        });
      });
      doc.y = y + 20;
    };

    drawHeaderRow();
    doc.font("Helvetica").fontSize(7.5).fillColor("#1A2935");

    const maxRows = 500;
    const displayedRows = params.rows.slice(0, maxRows);

    for (let rIdx = 0; rIdx < displayedRows.length; rIdx++) {
      if (doc.y > doc.page.height - 75) {
        doc.addPage({ size: "A4", layout: "landscape", margin: 36 });
        drawHeaderRow();
        doc.font("Helvetica").fontSize(7.5).fillColor("#1A2935");
      }
      const row = displayedRows[rIdx] ?? [];
      const rowY = doc.y;
      if (rIdx % 2 === 1) {
        doc.rect(startX, rowY, pageWidth, 16).fill("#FBF8F3");
        doc.fillColor("#1A2935");
      }
      row.forEach((cell, idx) => {
        const text = cell === null || cell === undefined ? "-" : String(cell);
        doc.text(text, startX + idx * colWidth + 4, rowY + 4, {
          width: colWidth - 8,
          height: 12,
          ellipsis: true,
        });
      });
      doc.y = rowY + 17;
    }

    if (params.rows.length > maxRows) {
      doc.moveDown(0.4);
      doc
        .fillColor("#714A10")
        .fontSize(8)
        .text(
          `Catatan: Menampilkan ${maxRows} dari ${params.rows.length} baris pada PDF. Gunakan format CSV atau persempit filter untuk seluruh data.`,
        );
    }

    if (params.summaryLines && params.summaryLines.length > 0) {
      doc.moveDown(0.7);
      doc.fillColor("#1A2935").font("Helvetica-Bold").fontSize(9).text("Ringkasan:");
      doc.font("Helvetica").fontSize(8.5).fillColor("#4C5A64");
      for (const s of params.summaryLines) {
        doc.text(`• ${s}`);
      }
    }

    doc.moveDown(0.8);
    doc
      .fillColor("#66737C")
      .fontSize(7.5)
      .text(`Disclaimer: ${DISCLAIMER_HARGA_INDONESIA}`, { width: pageWidth });

    doc.end();
  });
}

export const laporanRoutes = new Elysia({
  prefix: "/laporan",
  detail: { tags: ["Laporan & Ekspor"] },
}).get("/export", async ({ request, query }) => {
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  const meta = extractRequestMeta(request, requestId);
  const user = await requireAuth(request);
  await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "LAPORAN");

  const q = parseZod(exportQuerySchema, query);

  // PENGURUS hanya boleh mengekspor rekap keuangan Kopdes sendiri (FR-KEU-08, PRD §4.2)
  if (user.role === "PENGURUS" && q.jenis !== "keuangan") {
    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: user.kopdesId,
      aksi: "ACCESS_DENIED",
      objekTipe: "LAPORAN",
      nilaiSesudah: { reason: "FORBIDDEN_ROLE", attempted_jenis: q.jenis },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new AppError(
      403,
      "FORBIDDEN_ROLE",
      "Pengurus hanya berwenang mengekspor laporan keuangan Kopdes sendiri.",
    );
  }

  const db = getInternalRwDb();
  const periode = q.periode ?? currentPeriodeWib();
  const { startDate: periodeStart, endDate: periodeEnd } = monthDateBounds(periode);
  const fromDate = q.from ?? periodeStart;
  const toDate = q.to ?? periodeEnd;

  // Resolve target Kopdes IDs dalam scope
  let kopdesRows: Array<typeof schema.kopdes.$inferSelect>;
  if (q.kopdes_id) {
    const [k] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, q.kopdes_id))
      .limit(1);
    if (!k) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }
    await assertKopdesScope(user, k, meta, "LAPORAN", k.id);
    kopdesRows = [k];
  } else {
    const scopeCond = buildKopdesScopeCondition(user);
    const conds = [scopeCond];
    if (q.wilayah_kode && q.wilayah_kode !== "00") {
      const regionCond = or(
        eq(schema.kopdes.provinsiKode, q.wilayah_kode),
        eq(schema.kopdes.kabKotaKode, q.wilayah_kode),
      );
      if (regionCond) conds.push(regionCond);
    }
    kopdesRows = await db
      .select()
      .from(schema.kopdes)
      .where(and(...conds));
  }

  const kopdesIds = kopdesRows.map((k) => k.id);
  const kopdesMap = new Map(kopdesRows.map((k) => [k.id, k]));

  let title = "";
  let subtitle = "";
  let headers: string[] = [];
  const rows: Array<Array<unknown>> = [];
  const summaryLines: string[] = [];

  if (q.jenis === "keuangan") {
    title = `Laporan Rekapitulasi Keuangan (${periode})`;
    subtitle =
      kopdesRows.length === 1
        ? `${kopdesRows[0]?.nama} (${kopdesRows[0]?.kode})`
        : `Cakupan ${kopdesRows.length} Kopdes`;
    headers = [
      "Kode Kopdes",
      "Nama Kopdes",
      "Periode",
      "Total Pemasukan (Rp)",
      "Total Pengeluaran (Rp)",
      "Saldo Periode (Rp)",
      "Total RAB (Rp)",
      "Realisasi RAB (%)",
      "Data Lengkap",
    ];
    let grandMasuk = 0;
    let grandKeluar = 0;
    for (const k of kopdesRows) {
      const rekap = await computeAndPersistRekap(db, { kopdesId: k.id, periode });
      grandMasuk += rekap.total_pemasukan;
      grandKeluar += rekap.total_pengeluaran;
      rows.push([
        k.kode,
        k.nama,
        periode,
        rekap.total_pemasukan,
        rekap.total_pengeluaran,
        rekap.saldo_periode,
        rekap.total_anggaran,
        rekap.realisasi_persen !== null ? `${rekap.realisasi_persen}%` : "RAB belum ditetapkan",
        rekap.data_lengkap ? "Lengkap" : "Tidak Lengkap",
      ]);
    }
    summaryLines.push(`Total Pemasukan: ${formatRupiah(grandMasuk)}`);
    summaryLines.push(`Total Pengeluaran: ${formatRupiah(grandKeluar)}`);
    summaryLines.push(`Saldo Gabungan Periode: ${formatRupiah(grandMasuk - grandKeluar)}`);
  } else if (q.jenis === "kepatuhan") {
    title = `Laporan Kepatuhan Koperasi (${periode})`;
    subtitle = `Skor Kepatuhan BR-19 (0–100) • ${kopdesRows.length} Kopdes`;
    headers = [
      "Kode",
      "Nama Kopdes",
      "Kab/Kota",
      "Skor Total",
      "Kategori",
      "Skor Bukti",
      "Skor Sinkron",
      "Skor Anomali",
      "Skor RAB",
    ];
    for (const k of kopdesRows) {
      const comp = await calculateAndPersistCompliance(db, { kopdesId: k.id, periode });
      rows.push([
        k.kode,
        k.nama,
        k.kabKotaNama,
        comp.skor_total,
        comp.kategori,
        comp.skor_bukti,
        comp.skor_sinkron,
        comp.skor_anomali,
        comp.skor_rab,
      ]);
    }
  } else if (q.jenis === "anomali") {
    title = `Laporan Monitoring Anomali (${fromDate} s.d. ${toDate})`;
    subtitle = `Cakupan ${kopdesRows.length} Kopdes`;
    headers = [
      "Waktu Deteksi",
      "Kode Kopdes",
      "Jenis Anomali",
      "Keparahan",
      "Status",
      "Judul",
      "Nilai Terukur",
      "Pembanding",
      "Kesimpulan Akhir",
    ];
    if (kopdesIds.length > 0) {
      const anomRows = await db
        .select()
        .from(schema.anomali)
        .where(
          and(
            inArray(schema.anomali.kopdesId, kopdesIds),
            gte(schema.anomali.waktuDeteksi, new Date(`${fromDate}T00:00:00.000Z`)),
            lte(schema.anomali.waktuDeteksi, new Date(`${toDate}T23:59:59.999Z`)),
          ),
        )
        .orderBy(desc(schema.anomali.waktuDeteksi))
        .limit(2000);

      for (const a of anomRows) {
        const k = kopdesMap.get(a.kopdesId);
        rows.push([
          a.waktuDeteksi.toISOString(),
          k?.kode ?? a.kopdesId,
          a.jenis,
          a.keparahan,
          a.status,
          a.judul,
          a.nilaiTerukur ?? "-",
          a.nilaiPembanding ?? "-",
          a.kesimpulanAkhir ?? "-",
        ]);
      }
      summaryLines.push(`Total Temuan Anomali: ${anomRows.length}`);
    }
  } else if (q.jenis === "audit_trail") {
    title = `Laporan Audit Trail (${fromDate} s.d. ${toDate})`;
    subtitle = `Jejak Aktivitas Append-Only • Cakupan ${kopdesRows.length} Kopdes`;
    headers = [
      "Waktu (UTC)",
      "Pengguna",
      "Peran",
      "Kopdes",
      "Aksi",
      "Objek Tipe",
      "Objek ID",
      "IP Address",
      "Request ID",
    ];
    const conds = [
      gte(schema.auditTrail.waktu, new Date(`${fromDate}T00:00:00.000Z`)),
      lte(schema.auditTrail.waktu, new Date(`${toDate}T23:59:59.999Z`)),
    ];
    if (q.kopdes_id) {
      conds.push(eq(schema.auditTrail.kopdesId, q.kopdes_id));
    } else if (user.scopeLevel !== "NASIONAL" && kopdesIds.length > 0) {
      conds.push(inArray(schema.auditTrail.kopdesId, kopdesIds));
    }
    const auditRows = await db
      .select({
        audit: schema.auditTrail,
        penggunaNama: schema.pengguna.nama,
      })
      .from(schema.auditTrail)
      .leftJoin(schema.pengguna, eq(schema.auditTrail.penggunaId, schema.pengguna.id))
      .where(and(...conds))
      .orderBy(desc(schema.auditTrail.waktu))
      .limit(2000);

    for (const r of auditRows) {
      const k = r.audit.kopdesId ? kopdesMap.get(r.audit.kopdesId) : null;
      rows.push([
        r.audit.waktu.toISOString(),
        r.penggunaNama ?? "-",
        r.audit.peran ?? "-",
        k?.kode ?? r.audit.kopdesId ?? "-",
        r.audit.aksi,
        r.audit.objekTipe,
        r.audit.objekId ?? "-",
        r.audit.ipAddress ?? "-",
        r.audit.requestId ?? "-",
      ]);
    }
    summaryLines.push(`Total Baris Audit Trail: ${auditRows.length}`);
  } else {
    // jenis === "audit" (laporan konsolidasi lintas Kopdes: keuangan + RAB + kepatuhan + anomali)
    title = `Laporan Audit Terpadu Kopdes (${periode})`;
    subtitle = `Konsolidasi Keuangan, Realisasi RAB, Anomali & Kepatuhan • ${kopdesRows.length} Kopdes`;
    headers = [
      "Kode",
      "Nama Kopdes",
      "Wilayah",
      "Pemasukan (Rp)",
      "Pengeluaran (Rp)",
      "Realisasi RAB (%)",
      "Anomali Terbuka",
      "Anomali Tinggi",
      "Skor Kepatuhan",
      "Status",
    ];
    const { data: comparison } = await runWithAnalyticsFallback("reports:audit:compare", (repo) =>
      repo.getNationalKopdesComparison({
        kopdesIds,
        periode,
        page: 1,
        limit: Math.max(100, kopdesIds.length || 1),
      }),
    );
    for (const row of comparison.items) {
      rows.push([
        row.kode,
        row.nama,
        `${row.kab_kota_nama}, ${row.provinsi_nama}`,
        row.total_pemasukan,
        row.total_pengeluaran,
        row.realisasi_persen !== null ? `${row.realisasi_persen}%` : "Belum ada RAB",
        row.anomali_terbuka,
        row.anomali_tinggi,
        row.skor_kepatuhan,
        row.kategori_kepatuhan,
      ]);
    }
    summaryLines.push(`Jumlah Kopdes Diaudit: ${comparison.items.length}`);
  }

  // Catat aksi EXPORT secara fail-closed ke audit_trail (FR-KEU-08, FR-AUD-06, BR-15)
  await db.transaction(async (tx) => {
    await writeAuditTrail(tx, {
      penggunaId: user.id,
      peran: user.role,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      aksi: "EXPORT",
      objekTipe: "LAPORAN",
      objekId: `${q.jenis}:${q.format}:${periode}`,
      nilaiSesudah: {
        jenis: q.jenis,
        format: q.format,
        periode,
        from: fromDate,
        to: toDate,
        kopdes_count: kopdesIds.length,
        row_count: rows.length,
      },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  });

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const filename = `kopdes-${q.jenis}-${periode}-${stamp}.${q.format}`;

  if (q.format === "csv") {
    const csvBytes = buildCsvBuffer(headers, rows);
    return new Response(csvBytes, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Request-Id": requestId,
      },
    });
  }

  const exportMetaLines = [
    `Diekspor pada: ${new Date().toISOString()} • Oleh peran: ${user.role} • Periode: ${periode}`,
    `Rentang tanggal: ${fromDate} s.d. ${toDate} • Jumlah baris: ${rows.length}`,
  ];

  if (q.format === "xlsx") {
    const xlsxBytes = await buildXlsxBuffer({
      jenis: q.jenis,
      title,
      subtitle,
      metaLines: exportMetaLines,
      headers,
      rows,
      summaryLines,
    });
    return new Response(xlsxBytes, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Request-Id": requestId,
      },
    });
  }

  const pdfBytes = await buildPdfBuffer({
    title,
    subtitle,
    metaLines: exportMetaLines,
    headers,
    rows,
    summaryLines,
  });

  return new Response(pdfBytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "X-Request-Id": requestId,
    },
  });
});

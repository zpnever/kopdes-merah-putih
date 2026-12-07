import { describe, expect, it } from "bun:test";
import { TRACKING_CODE_CHARSET } from "./constants.ts";
import {
  formatDateCompactKopdes,
  formatPeriode,
  formatRupiah,
  formatTanggalKopdes,
  generateNomorPembelian,
  generateNomorTransaksi,
  generateTrackingCode,
  generateUuidV7,
} from "./format.ts";

describe("formatRupiah", () => {
  it("memformat angka bulat positif, nol, negatif, dan bigint", () => {
    expect(formatRupiah(0)).toBe("Rp0");
    expect(formatRupiah(163500)).toBe("Rp163.500");
    expect(formatRupiah(5_000_000)).toBe("Rp5.000.000");
    expect(formatRupiah(-6500)).toBe("-Rp6.500");
    expect(formatRupiah(1234567890123n)).toBe("Rp1.234.567.890.123");
  });
});

describe("zona waktu & periode Kopdes", () => {
  const utcLate = new Date("2026-12-06T17:30:00.000Z"); // 7 Des 00:30 WIB

  it("mengonversi tanggal sesuai WIB/WITA/WIT", () => {
    expect(formatDateCompactKopdes(utcLate, "Asia/Jakarta")).toBe("20261207");
    expect(formatPeriode(utcLate, "Asia/Jakarta")).toBe("2026-12");
    expect(formatTanggalKopdes(utcLate, "Asia/Jakarta")).toContain("WIB");
    expect(formatTanggalKopdes(utcLate, "Asia/Makassar")).toContain("WITA");
    expect(formatTanggalKopdes(utcLate, "Asia/Jayapura")).toContain("WIT");
  });
});

describe("BR-16 nomor transaksi & pembelian", () => {
  it("menghasilkan format [KODE_KOPDES]-[YYYYMMDD]-[KODE_PERANGKAT]-[NNNN]", () => {
    const tanggal = new Date("2026-12-06T03:00:00.000Z"); // 2026-12-06 10:00 WIB
    expect(
      generateNomorTransaksi({
        kodeKopdes: "kmpskm",
        tanggal,
        kodePerangkat: "tab01",
        nomorUrut: 42,
      }),
    ).toBe("KMPSKM-20261206-TAB01-0042");

    expect(
      generateNomorPembelian({
        kodeKopdes: "KMPSKM",
        tanggal,
        kodePerangkat: "TAB02",
        nomorUrut: 1,
      }),
    ).toBe("PO-KMPSKM-20261206-TAB02-0001");
  });

  it("tidak memotong nomor urut >= 10000 dan menolak <= 0", () => {
    const tanggal = new Date("2026-12-06T03:00:00.000Z");
    expect(
      generateNomorTransaksi({
        kodeKopdes: "KMPSKM",
        tanggal,
        kodePerangkat: "TAB01",
        nomorUrut: 12345,
      }),
    ).toBe("KMPSKM-20261206-TAB01-12345");

    expect(() =>
      generateNomorTransaksi({
        kodeKopdes: "KMPSKM",
        tanggal,
        kodePerangkat: "TAB01",
        nomorUrut: 0,
      }),
    ).toThrow();
  });
});

describe("generateTrackingCode", () => {
  it("menghasilkan format KRS-YYYYMMDD-XXXX tanpa karakter ambigu (0/O/1/I/L)", () => {
    const tanggal = new Date("2026-12-06T05:00:00.000Z");
    for (let i = 0; i < 50; i++) {
      const code = generateTrackingCode(tanggal, "Asia/Jakarta");
      expect(code).toMatch(/^KRS-20261206-[A-Z2-9]{4}$/);
      const suffix = code.slice(-4);
      for (const ch of suffix) {
        expect(TRACKING_CODE_CHARSET).toContain(ch);
      }
    }
  });
});

describe("generateUuidV7", () => {
  it("menghasilkan UUID versi 7 valid dan time-sortable", () => {
    const a = generateUuidV7(1765000000000);
    const b = generateUuidV7(1765000001000);
    const uuidV7Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(a).toMatch(uuidV7Regex);
    expect(b).toMatch(uuidV7Regex);
    expect(a < b).toBe(true);
  });
});

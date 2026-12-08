export type AnalyticsGranularity = "harian" | "mingguan" | "bulanan";

export const HARI_MINGGU_LABELS = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
] as const;

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function round3(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

export function parseIsoDateUtc(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

export function formatIsoDateUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysUtc(isoDate: string, deltaDays: number): string {
  const dt = parseIsoDateUtc(isoDate);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDateUtc(dt);
}

export function diffDaysInclusive(fromDate: string, toDate: string): number {
  const start = parseIsoDateUtc(fromDate).getTime();
  const end = parseIsoDateUtc(toDate).getTime();
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

export function computePreviousDateRange(
  fromDate: string,
  toDate: string,
): { prevFrom: string; prevTo: string; spanDays: number } {
  const spanDays = diffDaysInclusive(fromDate, toDate);
  const prevTo = addDaysUtc(fromDate, -1);
  const prevFrom = addDaysUtc(prevTo, -(spanDays - 1));
  return { prevFrom, prevTo, spanDays };
}

/**
 * Mengembalikan tanggal hari Senin (awal minggu ISO) untuk tanggal YYYY-MM-DD.
 */
export function startOfIsoWeekUtc(isoDate: string): string {
  const dt = parseIsoDateUtc(isoDate);
  const dow = dt.getUTCDay(); // 0=Min, 1=Sen, ... 6=Sab
  const offset = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + offset);
  return formatIsoDateUtc(dt);
}

export function toBucketKey(isoDate: string, granularity: AnalyticsGranularity): string {
  if (granularity === "bulanan") return isoDate.slice(0, 7);
  if (granularity === "mingguan") return startOfIsoWeekUtc(isoDate);
  return isoDate.slice(0, 10);
}

export function buildBucketSequence(
  fromDate: string,
  toDate: string,
  granularity: AnalyticsGranularity,
): string[] {
  const out: string[] = [];
  if (fromDate > toDate) return out;

  if (granularity === "bulanan") {
    return buildPeriodeRange(fromDate, toDate);
  }

  if (granularity === "mingguan") {
    let cur = startOfIsoWeekUtc(fromDate);
    const endBucket = startOfIsoWeekUtc(toDate);
    let guard = 0;
    while (cur <= endBucket && guard < 200) {
      out.push(cur);
      cur = addDaysUtc(cur, 7);
      guard++;
    }
    return out;
  }

  let cur = fromDate.slice(0, 10);
  const end = toDate.slice(0, 10);
  let guard = 0;
  while (cur <= end && guard < 800) {
    out.push(cur);
    cur = addDaysUtc(cur, 1);
    guard++;
  }
  return out;
}

export function buildPeriodeRange(fromDate: string, toDate: string): string[] {
  const startY = Number(fromDate.slice(0, 4));
  const startM = Number(fromDate.slice(5, 7));
  const endY = Number(toDate.slice(0, 4));
  const endM = Number(toDate.slice(5, 7));
  const out: string[] = [];
  let y = startY;
  let m = startM;
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 60) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    guard++;
  }
  return out;
}

export function buildPreviousPeriodeRange(periodes: string[]): string[] {
  if (periodes.length === 0) return [];
  const first = periodes[0] as string;
  const [yStr, mStr] = first.split("-");
  const baseYear = Number(yStr);
  const baseMonth = Number(mStr);
  const out: string[] = [];
  for (let i = periodes.length; i >= 1; i--) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - 1 - i, 1));
    out.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function buildMonthSequence(endPeriode: string, months: number): string[] {
  const [yStr, mStr] = endPeriode.split("-");
  const baseYear = Number(yStr);
  const baseMonth = Number(mStr);
  const out: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - 1 - i, 1));
    out.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/**
 * Menghitung perubahan persentase dibanding periode sebelumnya.
 * Mengembalikan `null` jika `previous === 0` agar UI menampilkan status "Baru" atau "—".
 */
export function computeDeltaPct(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return round2(((current - previous) / Math.abs(previous)) * 100);
}

export function computeSharePct(part: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return round2((part / total) * 100);
}

export function formatHourLabel(hour: number): string {
  return `${String(Math.max(0, Math.min(23, Math.floor(hour)))).padStart(2, "0")}:00`;
}

export function defaultAnalyticsDateRangeWib(days = 30): { fromDate: string; toDate: string } {
  const wibNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const toDate = formatIsoDateUtc(wibNow);
  const fromDate = addDaysUtc(toDate, -(Math.max(1, days) - 1));
  return { fromDate, toDate };
}

export function resolveAutoGranularity(fromDate: string, toDate: string): AnalyticsGranularity {
  const span = diffDaysInclusive(fromDate, toDate);
  if (span <= 45) return "harian";
  if (span <= 150) return "mingguan";
  return "bulanan";
}

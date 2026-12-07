import { type getInternalRwDb, schema } from "@kopdes/db/internal";
import type { JenisAnomali, TingkatKeparahan } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { and, eq, or } from "drizzle-orm";
import { scheduleHighSeverityAnomalyEmail } from "./email.ts";

type InternalDb = ReturnType<typeof getInternalRwDb>;
type DbExecutor = Pick<InternalDb, "select" | "insert">;

export interface TargetKopdesInfo {
  id: string;
  nama?: string;
  provinsiKode: string;
  kabKotaKode: string;
}

/**
 * Mengirim notifikasi in-app ke seluruh akun PEMERINTAH aktif yang berwenang atas Kopdes target
 * (NASIONAL, PROVINSI sesuai provinsi_kode, dan KAB_KOTA sesuai kab_kota_kode).
 */
export async function notifyPemerintahForKopdes(
  db: DbExecutor,
  params: {
    kopdes: TargetKopdesInfo;
    anomaliId?: string | null;
    tipe: string;
    judul: string;
    pesan: string;
    now?: Date;
  },
): Promise<number> {
  const now = params.now ?? new Date();
  const recipients = await db
    .select({ id: schema.pengguna.id })
    .from(schema.pengguna)
    .where(
      and(
        eq(schema.pengguna.peran, "PEMERINTAH"),
        eq(schema.pengguna.status, "AKTIF"),
        or(
          eq(schema.pengguna.scopeLevel, "NASIONAL"),
          and(
            eq(schema.pengguna.scopeLevel, "PROVINSI"),
            eq(schema.pengguna.scopeRegionCode, params.kopdes.provinsiKode),
          ),
          and(
            eq(schema.pengguna.scopeLevel, "KAB_KOTA"),
            eq(schema.pengguna.scopeRegionCode, params.kopdes.kabKotaKode),
          ),
        ),
      ),
    );

  if (recipients.length === 0) return 0;

  await db.insert(schema.notifikasi).values(
    recipients.map((r) => ({
      id: generateUuidV7(now.getTime()),
      penggunaId: r.id,
      kopdesId: params.kopdes.id,
      anomaliId: params.anomaliId ?? null,
      tipe: params.tipe,
      judul: params.judul.slice(0, 160),
      pesan: params.pesan,
      dibaca: false,
      waktu: now,
    })),
  );

  return recipients.length;
}

/**
 * Mengirim notifikasi in-app ke seluruh akun PENGURUS aktif pada Kopdes target.
 */
export async function notifyPengurusForKopdes(
  db: DbExecutor,
  params: {
    kopdesId: string;
    anomaliId?: string | null;
    tipe: string;
    judul: string;
    pesan: string;
    now?: Date;
  },
): Promise<number> {
  const now = params.now ?? new Date();
  const recipients = await db
    .select({ id: schema.pengguna.id })
    .from(schema.pengguna)
    .where(
      and(
        eq(schema.pengguna.peran, "PENGURUS"),
        eq(schema.pengguna.status, "AKTIF"),
        eq(schema.pengguna.kopdesId, params.kopdesId),
      ),
    );

  if (recipients.length === 0) return 0;

  await db.insert(schema.notifikasi).values(
    recipients.map((r) => ({
      id: generateUuidV7(now.getTime()),
      penggunaId: r.id,
      kopdesId: params.kopdesId,
      anomaliId: params.anomaliId ?? null,
      tipe: params.tipe,
      judul: params.judul.slice(0, 160),
      pesan: params.pesan,
      dibaca: false,
      waktu: now,
    })),
  );

  return recipients.length;
}

/**
 * Distribusi notifikasi anomali sesuai FR-ANM-09 & TBD-08:
 * - Seluruh PEMERINTAH berwenang atas wilayah Kopdes menerima notifikasi in-app.
 * - Khusus MARGIN_TIPIS dan BUKTI_TIDAK_VALID, PENGURUS Kopdes terkait juga menerima notifikasi.
 * - Khusus keparahan `TINGGI`, kirim pula email opsional (SMTP/Resend bila terkonfigurasi) non-blocking.
 */
export async function notifyAnomalyCreated(
  db: DbExecutor,
  params: {
    kopdes: TargetKopdesInfo;
    anomaliId: string;
    jenis: JenisAnomali;
    keparahan: TingkatKeparahan;
    judul: string;
    pesan: string;
    now?: Date;
  },
): Promise<number> {
  const now = params.now ?? new Date();
  const tipe = `ANOMALI_${params.keparahan}`;
  let sent = await notifyPemerintahForKopdes(db, {
    kopdes: params.kopdes,
    anomaliId: params.anomaliId,
    tipe,
    judul: params.judul,
    pesan: params.pesan,
    now,
  });

  if (params.jenis === "MARGIN_TIPIS" || params.jenis === "BUKTI_TIDAK_VALID") {
    sent += await notifyPengurusForKopdes(db, {
      kopdesId: params.kopdes.id,
      anomaliId: params.anomaliId,
      tipe: params.jenis,
      judul: params.judul,
      pesan: params.pesan,
      now,
    });
  }

  // Phase 6 (P6-06, TBD-08): Adapter email opsional KHUSUS anomali keparahan TINGGI
  if (params.keparahan === "TINGGI") {
    scheduleHighSeverityAnomalyEmail({
      anomaliId: params.anomaliId,
      kopdesId: params.kopdes.id,
      kopdesNama: params.kopdes.nama,
      provinsiKode: params.kopdes.provinsiKode,
      kabKotaKode: params.kopdes.kabKotaKode,
      jenis: params.jenis,
      keparahan: params.keparahan,
      judul: params.judul,
      pesan: params.pesan,
      waktu: now,
    });
  }

  return sent;
}

/**
 * Mengirim notifikasi in-app ke seluruh akun ADMINISTRATOR aktif (mis. JOB_GAGAL / PARTIAL Price Engine).
 */
export async function notifyAdmins(
  db: DbExecutor,
  params: {
    tipe: string;
    judul: string;
    pesan: string;
    now?: Date;
  },
): Promise<number> {
  const now = params.now ?? new Date();
  const recipients = await db
    .select({ id: schema.pengguna.id })
    .from(schema.pengguna)
    .where(and(eq(schema.pengguna.peran, "ADMINISTRATOR"), eq(schema.pengguna.status, "AKTIF")));

  if (recipients.length === 0) return 0;

  await db.insert(schema.notifikasi).values(
    recipients.map((r) => ({
      id: generateUuidV7(now.getTime()),
      penggunaId: r.id,
      kopdesId: null,
      anomaliId: null,
      tipe: params.tipe,
      judul: params.judul.slice(0, 160),
      pesan: params.pesan,
      dibaca: false,
      waktu: now,
    })),
  );

  return recipients.length;
}

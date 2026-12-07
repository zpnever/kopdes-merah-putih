import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { AUDIT_AKSI_VALUES } from "@kopdes/shared/enums";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, count, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import {
  assertKopdesScope,
  assertRole,
  buildKopdesScopeCondition,
  requireAuth,
} from "../../middleware/auth.ts";

const ADMIN_SYSTEM_OBJECT_TYPES = [
  "AUTH",
  "PENGGUNA",
  "KOPDES",
  "PERANGKAT_POS",
  "KONFIGURASI_AMBANG",
  "KOMODITAS_REFERENSI",
  "HARGA_REFERENSI",
  "HARGA_REFERENSI_IMPORT",
  "JOB",
  "JOB_PRICE_FETCH",
  "JOB_LOG",
] as const;

const listAuditQuerySchema = paginationQuerySchema.extend({
  from: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), { message: "Format tanggal 'from' tidak valid" })
    .optional(),
  to: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), { message: "Format tanggal 'to' tidak valid" })
    .optional(),
  kopdes_id: uuidSchema.optional(),
  pengguna_id: uuidSchema.optional(),
  objek_tipe: z.string().trim().max(48).optional(),
  objek_id: z.string().trim().max(64).optional(),
  aksi: z.enum(AUDIT_AKSI_VALUES).optional(),
});

export const auditTrailRoutes = new Elysia({
  prefix: "/audit-trail",
  detail: { tags: ["Audit Trail"] },
}).get("/", async ({ request, query }) => {
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  const meta = extractRequestMeta(request, requestId);
  const user = await requireAuth(request);
  await assertRole(user, ["PEMERINTAH", "ADMINISTRATOR"], meta, "AUDIT_TRAIL");

  const q = parseZod(listAuditQuerySchema, query);
  const db = getInternalRwDb();
  const conditions = [];

  if (user.role === "ADMINISTRATOR") {
    // ADMINISTRATOR hanya melihat log akun, konfigurasi, referensi, & sistem (PRD §4.2, UI_SCREENS §4.4)
    conditions.push(inArray(schema.auditTrail.objekTipe, [...ADMIN_SYSTEM_OBJECT_TYPES]));
    if (q.kopdes_id) {
      conditions.push(eq(schema.auditTrail.kopdesId, q.kopdes_id));
    }
  } else {
    // PEMERINTAH sesuai scope wilayah
    if (q.kopdes_id) {
      const [kRow] = await db
        .select({
          id: schema.kopdes.id,
          provinsiKode: schema.kopdes.provinsiKode,
          kabKotaKode: schema.kopdes.kabKotaKode,
        })
        .from(schema.kopdes)
        .where(eq(schema.kopdes.id, q.kopdes_id))
        .limit(1);
      if (!kRow) {
        throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
      }
      await assertKopdesScope(user, kRow, meta, "AUDIT_TRAIL", kRow.id);
      conditions.push(eq(schema.auditTrail.kopdesId, kRow.id));
    } else if (user.scopeLevel !== "NASIONAL") {
      const scopeCond = buildKopdesScopeCondition(user);
      const scopedKopdes = await db
        .select({ id: schema.kopdes.id })
        .from(schema.kopdes)
        .where(scopeCond);
      const ids = scopedKopdes.map((k) => k.id);
      if (ids.length === 0) {
        return ok([], requestId, buildPaginationMeta(q.page, q.limit, 0));
      }
      conditions.push(inArray(schema.auditTrail.kopdesId, ids));
    }
  }

  if (q.pengguna_id) conditions.push(eq(schema.auditTrail.penggunaId, q.pengguna_id));
  if (q.objek_tipe) conditions.push(eq(schema.auditTrail.objekTipe, q.objek_tipe.toUpperCase()));
  if (q.objek_id) conditions.push(eq(schema.auditTrail.objekId, q.objek_id));
  if (q.aksi) conditions.push(eq(schema.auditTrail.aksi, q.aksi));
  if (q.from) {
    const dt = q.from.length === 10 ? new Date(`${q.from}T00:00:00.000Z`) : new Date(q.from);
    conditions.push(gte(schema.auditTrail.waktu, dt));
  }
  if (q.to) {
    const dt = q.to.length === 10 ? new Date(`${q.to}T23:59:59.999Z`) : new Date(q.to);
    conditions.push(lte(schema.auditTrail.waktu, dt));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : sql`true`;
  const offset = (q.page - 1) * q.limit;

  const [[totalRow], rows] = await Promise.all([
    db.select({ total: count() }).from(schema.auditTrail).where(whereClause),
    db
      .select({
        audit: schema.auditTrail,
        penggunaNama: schema.pengguna.nama,
        penggunaUsername: schema.pengguna.username,
        kopdesKode: schema.kopdes.kode,
        kopdesNama: schema.kopdes.nama,
      })
      .from(schema.auditTrail)
      .leftJoin(schema.pengguna, eq(schema.auditTrail.penggunaId, schema.pengguna.id))
      .leftJoin(schema.kopdes, eq(schema.auditTrail.kopdesId, schema.kopdes.id))
      .where(whereClause)
      .orderBy(desc(schema.auditTrail.waktu), desc(schema.auditTrail.id))
      .limit(q.limit)
      .offset(offset),
  ]);

  return ok(
    rows.map((r) => ({
      id: r.audit.id,
      pengguna_id: r.audit.penggunaId,
      pengguna_nama: r.penggunaNama ?? null,
      pengguna_username: r.penggunaUsername ?? null,
      peran: r.audit.peran,
      kopdes_id: r.audit.kopdesId,
      kopdes_kode: r.kopdesKode ?? null,
      kopdes_nama: r.kopdesNama ?? null,
      aksi: r.audit.aksi,
      objek_tipe: r.audit.objekTipe,
      objek_id: r.audit.objekId,
      nilai_sebelum: r.audit.nilaiSebelum,
      nilai_sesudah: r.audit.nilaiSesudah,
      request_id: r.audit.requestId,
      ip_address: r.audit.ipAddress,
      user_agent: r.audit.userAgent,
      waktu: r.audit.waktu.toISOString(),
    })),
    requestId,
    buildPaginationMeta(q.page, q.limit, Number(totalRow?.total ?? 0)),
  );
});

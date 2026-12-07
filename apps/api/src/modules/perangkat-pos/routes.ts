import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { ENTITY_STATUSES } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import { extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";

const listQuerySchema = z.object({
  kopdes_id: uuidSchema.optional(),
  status: z.enum(ENTITY_STATUSES).optional(),
});

const createDeviceSchema = z.object({
  kopdes_id: uuidSchema.optional(),
  kode_perangkat: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      /^[A-Z0-9]{2,12}$/,
      "Kode perangkat harus 2–12 karakter huruf kapital/angka (mis. TAB01)",
    ),
  nama: z.string().trim().min(2, "Nama perangkat minimal 2 karakter").max(80),
  device_fingerprint: z.string().trim().max(128).nullable().optional(),
});

const patchDeviceSchema = z.object({
  nama: z.string().trim().min(2).max(80).optional(),
  device_fingerprint: z.string().trim().max(128).nullable().optional(),
  status: z.enum(ENTITY_STATUSES).optional(),
});

function toDeviceDto(row: typeof schema.perangkatPos.$inferSelect) {
  return {
    id: row.id,
    kopdes_id: row.kopdesId,
    kode_perangkat: row.kodePerangkat,
    nama: row.nama,
    device_fingerprint: row.deviceFingerprint,
    status: row.status,
    last_sync_at: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
  };
}

export const perangkatPosRoutes = new Elysia({
  prefix: "/perangkat-pos",
  detail: { tags: ["Perangkat POS"] },
})
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const actor = await requireAuth(request);
    await assertRole(actor, ["ADMINISTRATOR", "PENGURUS"], meta, "PERANGKAT_POS");

    const params = parseZod(listQuerySchema, query);
    const conditions = [];

    if (actor.role === "PENGURUS") {
      if (!actor.kopdesId) {
        throw new AppError(403, "FORBIDDEN_SCOPE", "Akun pengurus tidak terikat pada Kopdes.");
      }
      if (params.kopdes_id && params.kopdes_id !== actor.kopdesId) {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: params.kopdes_id,
          aksi: "ACCESS_DENIED",
          objekTipe: "PERANGKAT_POS",
          nilaiSesudah: { reason: "CROSS_KOPDES_DEVICE_LIST" },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Pengurus hanya dapat melihat perangkat POS pada Kopdes sendiri.",
        );
      }
      conditions.push(eq(schema.perangkatPos.kopdesId, actor.kopdesId));
    } else if (params.kopdes_id) {
      conditions.push(eq(schema.perangkatPos.kopdesId, params.kopdes_id));
    }

    if (params.status) {
      conditions.push(eq(schema.perangkatPos.status, params.status));
    }

    const db = getInternalRwDb();
    const rows = await db
      .select()
      .from(schema.perangkatPos)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(schema.perangkatPos.kodePerangkat));

    return ok(rows.map(toDeviceDto), requestId);
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const actor = await requireAuth(request);
    await assertRole(actor, ["ADMINISTRATOR", "PENGURUS"], meta, "PERANGKAT_POS");

    const input = parseZod(createDeviceSchema, body);

    let kopdesId: string;
    if (actor.role === "PENGURUS") {
      if (!actor.kopdesId) {
        throw new AppError(403, "FORBIDDEN_SCOPE", "Akun pengurus tidak terikat pada Kopdes.");
      }
      if (input.kopdes_id && input.kopdes_id !== actor.kopdesId) {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: input.kopdes_id,
          aksi: "ACCESS_DENIED",
          objekTipe: "PERANGKAT_POS",
          nilaiSesudah: { reason: "CROSS_KOPDES_DEVICE_CREATE" },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Pengurus hanya dapat mendaftarkan perangkat POS pada Kopdes sendiri.",
        );
      }
      kopdesId = actor.kopdesId;
    } else {
      if (!input.kopdes_id) {
        throw new AppError(422, "VALIDATION_ERROR", "kopdes_id wajib diisi oleh Administrator.", {
          details: [{ field: "kopdes_id", issue: "Wajib dipilih" }],
        });
      }
      kopdesId = input.kopdes_id;
    }

    const db = getInternalRwDb();
    const [k] = await db
      .select({ id: schema.kopdes.id })
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, kopdesId))
      .limit(1);
    if (!k) {
      throw new AppError(422, "VALIDATION_ERROR", "Kopdes tidak ditemukan.", {
        details: [{ field: "kopdes_id", issue: "Kopdes tidak ditemukan" }],
      });
    }

    const id = generateUuidV7();
    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.perangkatPos)
          .values({
            id,
            kopdesId,
            kodePerangkat: input.kode_perangkat,
            nama: input.nama,
            deviceFingerprint: input.device_fingerprint ?? null,
            status: "AKTIF",
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal mendaftarkan perangkat POS.");
        }

        await writeAuditTrail(tx, {
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: inserted.kopdesId,
          aksi: "CREATE",
          objekTipe: "PERANGKAT_POS",
          objekId: inserted.id,
          nilaiSesudah: toDeviceDto(inserted),
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return inserted;
      });

      set.status = 201;
      return ok(toDeviceDto(created), requestId);
    } catch (err) {
      const dup = isPgUniqueViolation(err);
      if (dup.isDuplicate) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          `Kode perangkat '${input.kode_perangkat}' sudah terdaftar pada Kopdes ini.`,
          { details: [{ field: "kode_perangkat", issue: "Sudah terdaftar" }] },
        );
      }
      throw err;
    }
  })
  .patch("/:id", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const actor = await requireAuth(request);
    await assertRole(actor, ["ADMINISTRATOR", "PENGURUS"], meta, "PERANGKAT_POS", params.id);

    const id = parseZod(uuidSchema, params.id);
    const input = parseZod(patchDeviceSchema, body);
    const db = getInternalRwDb();

    const [existing] = await db
      .select()
      .from(schema.perangkatPos)
      .where(eq(schema.perangkatPos.id, id))
      .limit(1);

    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Perangkat POS tidak ditemukan.");
    }

    if (actor.role === "PENGURUS" && existing.kopdesId !== actor.kopdesId) {
      await writeStandaloneAudit({
        penggunaId: actor.id,
        peran: actor.role,
        kopdesId: existing.kopdesId,
        aksi: "ACCESS_DENIED",
        objekTipe: "PERANGKAT_POS",
        objekId: existing.id,
        nilaiSesudah: { reason: "CROSS_KOPDES_DEVICE_PATCH" },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        403,
        "FORBIDDEN_SCOPE",
        "Pengurus hanya dapat mengubah perangkat POS pada Kopdes sendiri.",
      );
    }

    const isSoftDelete = existing.status === "AKTIF" && input.status === "NONAKTIF";

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.perangkatPos)
        .set({
          nama: input.nama ?? existing.nama,
          deviceFingerprint:
            input.device_fingerprint !== undefined
              ? input.device_fingerprint
              : existing.deviceFingerprint,
          status: input.status ?? existing.status,
        })
        .where(eq(schema.perangkatPos.id, existing.id))
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui perangkat POS.");
      }

      await writeAuditTrail(tx, {
        penggunaId: actor.id,
        peran: actor.role,
        kopdesId: row.kopdesId,
        aksi: isSoftDelete ? "SOFT_DELETE" : "UPDATE",
        objekTipe: "PERANGKAT_POS",
        objekId: row.id,
        nilaiSebelum: toDeviceDto(existing),
        nilaiSesudah: toDeviceDto(row),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    return ok(toDeviceDto(updated), requestId);
  });

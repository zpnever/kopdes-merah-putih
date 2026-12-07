import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { ENTITY_STATUSES, SCOPE_LEVELS, USER_ROLES } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, eq, ilike, isNull, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";
import { strongPasswordSchema } from "../auth/routes.ts";
import { toSafeUser } from "../auth/service.ts";
import {
  generateTemporaryPassword,
  hashPassword,
  markUserTokensRevokedNow,
} from "../auth/tokens.ts";

const listUsersQuerySchema = paginationQuerySchema.extend({
  peran: z.enum(USER_ROLES).optional(),
  status: z.enum(ENTITY_STATUSES).optional(),
  kopdes_id: uuidSchema.optional(),
  q: z.string().trim().max(120).optional(),
});

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Username minimal 3 karakter")
  .max(64, "Username maksimal 64 karakter")
  .regex(
    /^[a-z0-9_.-]+$/,
    "Username hanya boleh huruf kecil, angka, titik, underscore, atau strip",
  );

const createUserSchema = z.object({
  nama: z.string().trim().min(2, "Nama minimal 2 karakter").max(120),
  username: usernameSchema,
  password: strongPasswordSchema.optional(),
  peran: z.enum(USER_ROLES),
  kopdes_id: uuidSchema.nullable().optional(),
  scope_level: z.enum(SCOPE_LEVELS).nullable().optional(),
  scope_region_code: z.string().trim().max(16).nullable().optional(),
  instansi: z.string().trim().max(160).nullable().optional(),
  no_surat_tugas: z.string().trim().max(100).nullable().optional(),
  no_hp: z.string().trim().max(32).nullable().optional(),
});

const patchUserSchema = z.object({
  nama: z.string().trim().min(2).max(120).optional(),
  no_hp: z.string().trim().max(32).nullable().optional(),
  instansi: z.string().trim().max(160).nullable().optional(),
  no_surat_tugas: z.string().trim().max(100).nullable().optional(),
  status: z.enum(ENTITY_STATUSES).optional(),
  peran: z.enum(USER_ROLES).optional(),
  kopdes_id: uuidSchema.nullable().optional(),
  scope_level: z.enum(SCOPE_LEVELS).nullable().optional(),
  scope_region_code: z.string().trim().max(16).nullable().optional(),
});

async function validateRoleAssignments(input: {
  peran: (typeof USER_ROLES)[number];
  kopdesId: string | null;
  scopeLevel: (typeof SCOPE_LEVELS)[number] | null;
  scopeRegionCode: string | null;
}) {
  const db = getInternalRwDb();

  if (input.peran === "KASIR" || input.peran === "PENGURUS") {
    if (!input.kopdesId) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        `Peran ${input.peran} wajib memiliki kopdes_id.`,
        {
          details: [{ field: "kopdes_id", issue: "Wajib dipilih" }],
        },
      );
    }
    const [k] = await db
      .select({ id: schema.kopdes.id })
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, input.kopdesId))
      .limit(1);
    if (!k) {
      throw new AppError(422, "VALIDATION_ERROR", "Kopdes penugasan tidak ditemukan.", {
        details: [{ field: "kopdes_id", issue: "Kopdes tidak ditemukan" }],
      });
    }
    return {
      kopdesId: input.kopdesId,
      scopeLevel: null,
      scopeRegionCode: null,
    };
  }

  if (input.peran === "PEMERINTAH") {
    if (!input.scopeLevel) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Peran PEMERINTAH wajib menentukan scope_level (NASIONAL/PROVINSI/KAB_KOTA).",
        { details: [{ field: "scope_level", issue: "Wajib dipilih" }] },
      );
    }
    const regionCode =
      input.scopeLevel === "NASIONAL" ? "00" : (input.scopeRegionCode?.trim() ?? "");
    if (!regionCode) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Peran PEMERINTAH tingkat daerah wajib menentukan scope_region_code.",
        { details: [{ field: "scope_region_code", issue: "Wajib dipilih" }] },
      );
    }
    const [w] = await db
      .select()
      .from(schema.wilayah)
      .where(and(eq(schema.wilayah.kode, regionCode), eq(schema.wilayah.level, input.scopeLevel)))
      .limit(1);
    if (!w) {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Kode wilayah tidak valid atau tidak cocok dengan level cakupan.",
        { details: [{ field: "scope_region_code", issue: "Wilayah tidak sesuai level" }] },
      );
    }
    return {
      kopdesId: null,
      scopeLevel: input.scopeLevel,
      scopeRegionCode: w.kode,
    };
  }

  // ADMINISTRATOR
  return {
    kopdesId: null,
    scopeLevel: null,
    scopeRegionCode: null,
  };
}

export const usersRoutes = new Elysia({ prefix: "/users", detail: { tags: ["Users"] } })
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const actor = await requireAuth(request);
    await assertRole(actor, ["ADMINISTRATOR", "PENGURUS"], meta, "PENGGUNA");

    const params = parseZod(listUsersQuerySchema, query);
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
          objekTipe: "PENGGUNA",
          nilaiSesudah: {
            reason: "CROSS_KOPDES_USER_LIST",
            requested_kopdes_id: params.kopdes_id,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Pengurus hanya dapat melihat akun kasir pada Kopdes sendiri.",
        );
      }
      if (params.peran && params.peran !== "KASIR") {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: actor.kopdesId,
          aksi: "ACCESS_DENIED",
          objekTipe: "PENGGUNA",
          nilaiSesudah: {
            reason: "NON_KASIR_LIST_BY_PENGURUS",
            requested_peran: params.peran,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Pengurus hanya berwenang mengelola akun dengan peran KASIR.",
        );
      }
      conditions.push(eq(schema.pengguna.kopdesId, actor.kopdesId));
      conditions.push(eq(schema.pengguna.peran, "KASIR"));
    } else {
      if (params.peran) conditions.push(eq(schema.pengguna.peran, params.peran));
      if (params.kopdes_id) conditions.push(eq(schema.pengguna.kopdesId, params.kopdes_id));
    }

    if (params.status) conditions.push(eq(schema.pengguna.status, params.status));
    if (params.q) {
      const like = `%${params.q}%`;
      const searchCond = or(
        ilike(schema.pengguna.nama, like),
        ilike(schema.pengguna.username, like),
        ilike(schema.pengguna.instansi, like),
      );
      if (searchCond) conditions.push(searchCond);
    }

    const db = getInternalRwDb();
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db.select({ total: count() }).from(schema.pengguna).where(whereClause);

    const rows = await db
      .select({
        user: schema.pengguna,
        kopdes: schema.kopdes,
      })
      .from(schema.pengguna)
      .leftJoin(schema.kopdes, eq(schema.pengguna.kopdesId, schema.kopdes.id))
      .where(whereClause)
      .orderBy(asc(schema.pengguna.nama))
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) => toSafeUser(r.user, r.kopdes)),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const actor = await requireAuth(request);
    await assertRole(actor, ["ADMINISTRATOR", "PENGURUS"], meta, "PENGGUNA");

    const input = parseZod(createUserSchema, body);

    if (actor.role === "PENGURUS") {
      if (input.peran !== "KASIR") {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: actor.kopdesId,
          aksi: "ACCESS_DENIED",
          objekTipe: "PENGGUNA",
          nilaiSesudah: {
            reason: "PENGURUS_CREATE_NON_KASIR",
            attempted_peran: input.peran,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Pengurus hanya dapat membuat akun dengan peran KASIR.",
        );
      }
      if (input.kopdes_id && input.kopdes_id !== actor.kopdesId) {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: input.kopdes_id,
          aksi: "ACCESS_DENIED",
          objekTipe: "PENGGUNA",
          nilaiSesudah: {
            reason: "CROSS_KOPDES_CREATE_KASIR",
            attempted_kopdes_id: input.kopdes_id,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Pengurus hanya dapat menambahkan kasir pada Kopdes sendiri.",
        );
      }
    }

    const effectiveKopdesId =
      actor.role === "PENGURUS" ? actor.kopdesId : (input.kopdes_id ?? null);

    const assigned = await validateRoleAssignments({
      peran: input.peran,
      kopdesId: effectiveKopdesId,
      scopeLevel: input.scope_level ?? null,
      scopeRegionCode: input.scope_region_code ?? null,
    });

    const isGeneratedPassword = !input.password;
    const rawPassword = input.password ?? generateTemporaryPassword();
    const passwordHash = await hashPassword(rawPassword);
    const id = generateUuidV7();
    const db = getInternalRwDb();

    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.pengguna)
          .values({
            id,
            nama: input.nama,
            username: input.username,
            passwordHash,
            peran: input.peran,
            kopdesId: assigned.kopdesId,
            scopeLevel: assigned.scopeLevel,
            scopeRegionCode: assigned.scopeRegionCode,
            instansi:
              input.peran === "PEMERINTAH" ? (input.instansi ?? null) : (input.instansi ?? null),
            noSuratTugas: input.peran === "PEMERINTAH" ? (input.no_surat_tugas ?? null) : null,
            noHp: input.no_hp ?? null,
            wajibGantiSandi: isGeneratedPassword,
            status: "AKTIF",
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal membuat akun pengguna.");
        }

        await writeAuditTrail(tx, {
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: inserted.kopdesId,
          aksi: "CREATE",
          objekTipe: "PENGGUNA",
          objekId: inserted.id,
          nilaiSesudah: toSafeUser(inserted),
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return inserted;
      });

      set.status = 201;
      return ok(
        {
          user: toSafeUser(created),
          ...(isGeneratedPassword ? { temporary_password: rawPassword } : {}),
        },
        requestId,
      );
    } catch (err) {
      const dup = isPgUniqueViolation(err);
      if (dup.isDuplicate) {
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          `Username '${input.username}' sudah digunakan.`,
          { details: [{ field: "username", issue: "Sudah terdaftar" }] },
        );
      }
      throw err;
    }
  })
  .patch("/:id", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const actor = await requireAuth(request);
    await assertRole(actor, ["ADMINISTRATOR", "PENGURUS"], meta, "PENGGUNA", params.id);

    const id = parseZod(uuidSchema, params.id);
    const input = parseZod(patchUserSchema, body);
    const db = getInternalRwDb();

    const [existing] = await db
      .select()
      .from(schema.pengguna)
      .where(eq(schema.pengguna.id, id))
      .limit(1);

    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Akun pengguna tidak ditemukan.");
    }

    if (actor.role === "PENGURUS") {
      if (existing.kopdesId !== actor.kopdesId) {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: existing.kopdesId,
          aksi: "ACCESS_DENIED",
          objekTipe: "PENGGUNA",
          objekId: existing.id,
          nilaiSesudah: { reason: "CROSS_KOPDES_PATCH_USER" },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Pengurus hanya dapat mengubah akun kasir pada Kopdes sendiri.",
        );
      }
      if (
        existing.peran !== "KASIR" ||
        (input.peran && input.peran !== "KASIR") ||
        input.scope_level !== undefined ||
        input.scope_region_code !== undefined ||
        (input.kopdes_id !== undefined && input.kopdes_id !== actor.kopdesId)
      ) {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: actor.kopdesId,
          aksi: "ACCESS_DENIED",
          objekTipe: "PENGGUNA",
          objekId: existing.id,
          nilaiSesudah: { reason: "PENGURUS_PATCH_PRIVILEGED_FIELD" },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Pengurus hanya dapat mengubah nama, no. HP, atau status akun KASIR.",
        );
      }
    }

    if (actor.id === existing.id && input.status === "NONAKTIF") {
      throw new AppError(
        422,
        "VALIDATION_ERROR",
        "Anda tidak dapat menonaktifkan akun Anda sendiri.",
      );
    }

    const nextPeran = input.peran ?? existing.peran;
    const assigned = await validateRoleAssignments({
      peran: nextPeran,
      kopdesId: input.kopdes_id !== undefined ? input.kopdes_id : existing.kopdesId,
      scopeLevel: input.scope_level !== undefined ? input.scope_level : existing.scopeLevel,
      scopeRegionCode:
        input.scope_region_code !== undefined ? input.scope_region_code : existing.scopeRegionCode,
    });

    const mustRevokeSessions =
      (input.status && input.status === "NONAKTIF" && existing.status !== "NONAKTIF") ||
      nextPeran !== existing.peran ||
      assigned.kopdesId !== existing.kopdesId ||
      assigned.scopeLevel !== existing.scopeLevel ||
      assigned.scopeRegionCode !== existing.scopeRegionCode;

    const isSoftDelete = existing.status === "AKTIF" && input.status === "NONAKTIF";
    const now = new Date();

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.pengguna)
        .set({
          nama: input.nama ?? existing.nama,
          noHp: input.no_hp !== undefined ? input.no_hp : existing.noHp,
          instansi: input.instansi !== undefined ? input.instansi : existing.instansi,
          noSuratTugas:
            input.no_surat_tugas !== undefined ? input.no_surat_tugas : existing.noSuratTugas,
          status: input.status ?? existing.status,
          peran: nextPeran,
          kopdesId: assigned.kopdesId,
          scopeLevel: assigned.scopeLevel,
          scopeRegionCode: assigned.scopeRegionCode,
          updatedAt: now,
        })
        .where(eq(schema.pengguna.id, existing.id))
        .returning();

      if (!row) {
        throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui akun pengguna.");
      }

      if (mustRevokeSessions) {
        await tx
          .update(schema.refreshTokens)
          .set({ revokedAt: now })
          .where(
            and(
              eq(schema.refreshTokens.penggunaId, row.id),
              isNull(schema.refreshTokens.revokedAt),
            ),
          );
      }

      await writeAuditTrail(tx, {
        penggunaId: actor.id,
        peran: actor.role,
        kopdesId: row.kopdesId,
        aksi: isSoftDelete ? "SOFT_DELETE" : "UPDATE",
        objekTipe: "PENGGUNA",
        objekId: row.id,
        nilaiSebelum: toSafeUser(existing),
        nilaiSesudah: toSafeUser(row),
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return row;
    });

    if (mustRevokeSessions) {
      await markUserTokensRevokedNow(updated.id);
    }

    return ok(toSafeUser(updated), requestId);
  })
  .post("/:id/reset-password", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const actor = await requireAuth(request);
    await assertRole(actor, ["ADMINISTRATOR", "PENGURUS"], meta, "PENGGUNA", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();

    const [existing] = await db
      .select()
      .from(schema.pengguna)
      .where(eq(schema.pengguna.id, id))
      .limit(1);

    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Akun pengguna tidak ditemukan.");
    }

    if (actor.role === "PENGURUS") {
      if (existing.kopdesId !== actor.kopdesId) {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: existing.kopdesId,
          aksi: "ACCESS_DENIED",
          objekTipe: "PENGGUNA",
          objekId: existing.id,
          nilaiSesudah: { reason: "CROSS_KOPDES_RESET_PASSWORD" },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Pengurus hanya dapat mereset sandi kasir pada Kopdes sendiri.",
        );
      }
      if (existing.peran !== "KASIR") {
        await writeStandaloneAudit({
          penggunaId: actor.id,
          peran: actor.role,
          kopdesId: actor.kopdesId,
          aksi: "ACCESS_DENIED",
          objekTipe: "PENGGUNA",
          objekId: existing.id,
          nilaiSesudah: { reason: "PENGURUS_RESET_NON_KASIR" },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          "Pengurus hanya berwenang mereset kata sandi akun KASIR.",
        );
      }
    }

    const tempPassword = generateTemporaryPassword(12);
    const passwordHash = await hashPassword(tempPassword);
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx
        .update(schema.pengguna)
        .set({
          passwordHash,
          wajibGantiSandi: true,
          updatedAt: now,
        })
        .where(eq(schema.pengguna.id, existing.id));

      await tx
        .update(schema.refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(schema.refreshTokens.penggunaId, existing.id),
            isNull(schema.refreshTokens.revokedAt),
          ),
        );

      await writeAuditTrail(tx, {
        penggunaId: actor.id,
        peran: actor.role,
        kopdesId: existing.kopdesId,
        aksi: "UPDATE",
        objekTipe: "PENGGUNA_RESET_PASSWORD",
        objekId: existing.id,
        nilaiSebelum: { wajib_ganti_sandi: existing.wajibGantiSandi },
        nilaiSesudah: { wajib_ganti_sandi: true, sessions_revoked: true },
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    });

    await markUserTokensRevokedNow(existing.id);

    return ok(
      {
        user_id: existing.id,
        username: existing.username,
        temporary_password: tempPassword,
        wajib_ganti_sandi: true,
      },
      requestId,
    );
  });

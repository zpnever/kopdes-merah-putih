import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { ALLOWED_IMAGE_MIMES } from "@kopdes/shared/constants";
import { ENTITY_STATUSES, ZONA_WAKTU_VALUES } from "@kopdes/shared/enums";
import { generateUuidV7 } from "@kopdes/shared/format";
import { paginationQuerySchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, asc, count, eq, ilike, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError, isPgUniqueViolation } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import {
  assertKopdesScope,
  assertRole,
  buildKopdesScopeCondition,
  requireAuth,
} from "../../middleware/auth.ts";
import {
  createSignedDownloadToken,
  deleteUploadedFileSafe,
  isUploadedFileLike,
  readMultipartFormData,
  saveUploadedFile,
} from "../../storage/uploads.ts";
import { writeAuditTrail, writeStandaloneAudit } from "../audit/service.ts";

const listQuerySchema = paginationQuerySchema.extend({
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  status: z.enum(ENTITY_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
});

const createKopdesSchema = z.object({
  kode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{3,16}$/, "Kode Kopdes harus 3–16 karakter huruf kapital/angka"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug hanya boleh huruf kecil, angka, dan tanda hubung")
    .min(3)
    .max(100),
  nama: z.string().trim().min(3, "Nama Kopdes minimal 3 karakter").max(160),
  alamat: z.string().trim().min(5, "Alamat minimal 5 karakter").max(500),
  desa_kelurahan: z.string().trim().min(2).max(100),
  kecamatan: z.string().trim().min(2).max(100),
  provinsi_kode: z.string().trim().min(2).max(16),
  kab_kota_kode: z.string().trim().min(2).max(16),
  zona_waktu: z.enum(ZONA_WAKTU_VALUES).default("Asia/Jakarta"),
  qris_nmid: z.string().trim().max(64).nullable().optional(),
  telepon: z.string().trim().max(32).nullable().optional(),
});

const adminPatchKopdesSchema = z.object({
  nama: z.string().trim().min(3).max(160).optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug hanya boleh huruf kecil, angka, dan tanda hubung")
    .min(3)
    .max(100)
    .optional(),
  alamat: z.string().trim().min(5).max(500).optional(),
  desa_kelurahan: z.string().trim().min(2).max(100).optional(),
  kecamatan: z.string().trim().min(2).max(100).optional(),
  provinsi_kode: z.string().trim().min(2).max(16).optional(),
  kab_kota_kode: z.string().trim().min(2).max(16).optional(),
  zona_waktu: z.enum(ZONA_WAKTU_VALUES).optional(),
  qris_nmid: z.string().trim().max(64).nullable().optional(),
  telepon: z.string().trim().max(32).nullable().optional(),
  status: z.enum(ENTITY_STATUSES).optional(),
});

const pengurusAllowedPatchKeys = new Set(["alamat", "telepon", "qris_nmid"]);

function toKopdesDto(row: typeof schema.kopdes.$inferSelect, viewerUserId?: string) {
  const signed =
    row.qrisImagePath && viewerUserId
      ? createSignedDownloadToken({
          storagePath: row.qrisImagePath,
          userId: viewerUserId,
          disposition: "inline",
          filename: `qris-${row.kode.toLowerCase()}.${row.qrisImagePath.split(".").pop() ?? "png"}`,
        })
      : null;

  return {
    id: row.id,
    kode: row.kode,
    slug: row.slug,
    nama: row.nama,
    alamat: row.alamat,
    desa_kelurahan: row.desaKelurahan,
    kecamatan: row.kecamatan,
    kab_kota_kode: row.kabKotaKode,
    kab_kota_nama: row.kabKotaNama,
    provinsi_kode: row.provinsiKode,
    provinsi_nama: row.provinsiNama,
    zona_waktu: row.zonaWaktu,
    qris_image_path: row.qrisImagePath,
    qris_has_image: Boolean(row.qrisImagePath),
    ...(viewerUserId
      ? {
          qris_signed_url: signed?.url ?? null,
          qris_signed_url_expires_at: signed?.expires_at ?? null,
        }
      : {}),
    qris_nmid: row.qrisNmid,
    telepon: row.telepon,
    status: row.status,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

async function resolveWilayahPair(provinsiKode: string, kabKotaKode: string) {
  const db = getInternalRwDb();
  const [prov] = await db
    .select()
    .from(schema.wilayah)
    .where(and(eq(schema.wilayah.kode, provinsiKode), eq(schema.wilayah.level, "PROVINSI")))
    .limit(1);

  if (!prov) {
    throw new AppError(422, "VALIDATION_ERROR", "Kode provinsi tidak valid.", {
      details: [{ field: "provinsi_kode", issue: "Provinsi tidak ditemukan" }],
    });
  }

  const [kab] = await db
    .select()
    .from(schema.wilayah)
    .where(
      and(
        eq(schema.wilayah.kode, kabKotaKode),
        eq(schema.wilayah.level, "KAB_KOTA"),
        eq(schema.wilayah.parentKode, provinsiKode),
      ),
    )
    .limit(1);

  if (!kab) {
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Kabupaten/Kota tidak ditemukan atau tidak berada di bawah provinsi terpilih.",
      { details: [{ field: "kab_kota_kode", issue: "Kab/Kota tidak cocok dengan provinsi" }] },
    );
  }

  return { prov, kab };
}

export const kopdesRoutes = new Elysia({ prefix: "/kopdes", detail: { tags: ["Kopdes"] } })
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PEMERINTAH"], meta, "KOPDES");

    const params = parseZod(listQuerySchema, query);

    // Tolak eksplisit bila PEMERINTAH memfilter wilayah di luar kewenangannya (FR-AUT-05)
    if (user.role === "PEMERINTAH") {
      const deniedProv =
        user.scopeLevel === "PROVINSI" &&
        params.provinsi_kode &&
        params.provinsi_kode !== user.scopeRegionCode;
      const deniedKab =
        user.scopeLevel === "KAB_KOTA" &&
        params.kab_kota_kode &&
        params.kab_kota_kode !== user.scopeRegionCode;
      const deniedKabProv =
        user.scopeLevel === "KAB_KOTA" &&
        params.provinsi_kode &&
        user.scopeRegionCode &&
        !user.scopeRegionCode.startsWith(params.provinsi_kode);

      if (deniedProv || deniedKab || deniedKabProv) {
        await writeStandaloneAudit({
          penggunaId: user.id,
          peran: user.role,
          aksi: "ACCESS_DENIED",
          objekTipe: "KOPDES",
          nilaiSesudah: {
            reason: "FORBIDDEN_REGION_FILTER",
            user_scope_level: user.scopeLevel,
            user_scope_region_code: user.scopeRegionCode,
            requested_provinsi_kode: params.provinsi_kode ?? null,
            requested_kab_kota_kode: params.kab_kota_kode ?? null,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_SCOPE",
          "Akses ditolak: filter wilayah berada di luar kewenangan akun Anda.",
        );
      }
    }

    const conditions = [buildKopdesScopeCondition(user)];
    if (params.provinsi_kode) {
      conditions.push(eq(schema.kopdes.provinsiKode, params.provinsi_kode));
    }
    if (params.kab_kota_kode) {
      conditions.push(eq(schema.kopdes.kabKotaKode, params.kab_kota_kode));
    }
    if (params.status) {
      conditions.push(eq(schema.kopdes.status, params.status));
    }
    if (params.q) {
      const like = `%${params.q}%`;
      const searchCond = or(
        ilike(schema.kopdes.nama, like),
        ilike(schema.kopdes.kode, like),
        ilike(schema.kopdes.desaKelurahan, like),
        ilike(schema.kopdes.kecamatan, like),
      );
      if (searchCond) conditions.push(searchCond);
    }

    const db = getInternalRwDb();
    const whereClause = and(...conditions);
    const offset = (params.page - 1) * params.limit;

    const [totalRow] = await db.select({ total: count() }).from(schema.kopdes).where(whereClause);

    const rows = await db
      .select()
      .from(schema.kopdes)
      .where(whereClause)
      .orderBy(asc(schema.kopdes.nama))
      .limit(params.limit)
      .offset(offset);

    return ok(
      rows.map((r) => toKopdesDto(r)),
      requestId,
      buildPaginationMeta(params.page, params.limit, Number(totalRow?.total ?? 0)),
    );
  })
  .get("/:id", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PEMERINTAH", "PENGURUS"], meta, "KOPDES", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();
    const [row] = await db.select().from(schema.kopdes).where(eq(schema.kopdes.id, id)).limit(1);

    if (!row) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }

    await assertKopdesScope(user, row, meta, "KOPDES", row.id);
    return ok(toKopdesDto(row, user.id), requestId);
  })
  .post("/", async ({ request, body, set }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR"], meta, "KOPDES");

    const input = parseZod(createKopdesSchema, body);
    const { prov, kab } = await resolveWilayahPair(input.provinsi_kode, input.kab_kota_kode);

    const db = getInternalRwDb();
    const id = generateUuidV7();

    try {
      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(schema.kopdes)
          .values({
            id,
            kode: input.kode,
            slug: input.slug,
            nama: input.nama,
            alamat: input.alamat,
            desaKelurahan: input.desa_kelurahan,
            kecamatan: input.kecamatan,
            provinsiKode: prov.kode,
            provinsiNama: prov.nama,
            kabKotaKode: kab.kode,
            kabKotaNama: kab.nama,
            zonaWaktu: input.zona_waktu,
            qrisNmid: input.qris_nmid ?? null,
            telepon: input.telepon ?? null,
            status: "AKTIF",
          })
          .returning();

        if (!inserted) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal menyimpan data Kopdes.");
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: inserted.id,
          aksi: "CREATE",
          objekTipe: "KOPDES",
          objekId: inserted.id,
          nilaiSesudah: toKopdesDto(inserted),
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return inserted;
      });

      set.status = 201;
      return ok(toKopdesDto(created), requestId);
    } catch (err) {
      const dup = isPgUniqueViolation(err);
      if (dup.isDuplicate) {
        const isSlug = dup.constraint?.includes("slug");
        throw new AppError(
          409,
          "DUPLICATE_RESOURCE",
          isSlug
            ? `Slug '${input.slug}' sudah digunakan oleh Kopdes lain.`
            : `Kode Kopdes '${input.kode}' sudah terdaftar.`,
          {
            details: [
              {
                field: isSlug ? "slug" : "kode",
                issue: "Sudah digunakan",
              },
            ],
          },
        );
      }
      throw err;
    }
  })
  .patch("/:id", async ({ request, params, body }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["ADMINISTRATOR", "PENGURUS"], meta, "KOPDES", params.id);

    const id = parseZod(uuidSchema, params.id);
    const db = getInternalRwDb();
    const [existing] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, id))
      .limit(1);

    if (!existing) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }

    await assertKopdesScope(user, existing, meta, "KOPDES", existing.id);

    if (user.role === "PENGURUS" && body && typeof body === "object") {
      const forbiddenKeys = Object.keys(body as Record<string, unknown>).filter(
        (k) => !pengurusAllowedPatchKeys.has(k),
      );
      if (forbiddenKeys.length > 0) {
        await writeStandaloneAudit({
          penggunaId: user.id,
          peran: user.role,
          kopdesId: existing.id,
          aksi: "ACCESS_DENIED",
          objekTipe: "KOPDES",
          objekId: existing.id,
          nilaiSesudah: {
            reason: "FORBIDDEN_FIELD_UPDATE",
            fields: forbiddenKeys,
          },
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        throw new AppError(
          403,
          "FORBIDDEN_ROLE",
          `Pengurus hanya dapat mengubah alamat, telepon, dan QRIS NMID (ditolak: ${forbiddenKeys.join(", ")}).`,
        );
      }
    }

    const input = parseZod(adminPatchKopdesSchema, body);
    if (Object.keys(input).length === 0) {
      return ok(toKopdesDto(existing, user.id), requestId);
    }

    let provNama = existing.provinsiNama;
    let kabNama = existing.kabKotaNama;
    const nextProv = input.provinsi_kode ?? existing.provinsiKode;
    const nextKab = input.kab_kota_kode ?? existing.kabKotaKode;
    if (input.provinsi_kode || input.kab_kota_kode) {
      const pair = await resolveWilayahPair(nextProv, nextKab);
      provNama = pair.prov.nama;
      kabNama = pair.kab.nama;
    }

    const isSoftDelete = existing.status === "AKTIF" && input.status === "NONAKTIF";

    try {
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(schema.kopdes)
          .set({
            nama: input.nama ?? existing.nama,
            slug: input.slug ?? existing.slug,
            alamat: input.alamat ?? existing.alamat,
            desaKelurahan: input.desa_kelurahan ?? existing.desaKelurahan,
            kecamatan: input.kecamatan ?? existing.kecamatan,
            provinsiKode: nextProv,
            provinsiNama: provNama,
            kabKotaKode: nextKab,
            kabKotaNama: kabNama,
            zonaWaktu: input.zona_waktu ?? existing.zonaWaktu,
            qrisNmid: input.qris_nmid !== undefined ? input.qris_nmid : existing.qrisNmid,
            telepon: input.telepon !== undefined ? input.telepon : existing.telepon,
            status: input.status ?? existing.status,
            updatedAt: new Date(),
          })
          .where(eq(schema.kopdes.id, existing.id))
          .returning();

        if (!row) {
          throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui data Kopdes.");
        }

        await writeAuditTrail(tx, {
          penggunaId: user.id,
          peran: user.role,
          kopdesId: row.id,
          aksi: isSoftDelete ? "SOFT_DELETE" : "UPDATE",
          objekTipe: "KOPDES",
          objekId: row.id,
          nilaiSebelum: toKopdesDto(existing),
          nilaiSesudah: toKopdesDto(row),
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });

        return row;
      });

      return ok(toKopdesDto(updated, user.id), requestId);
    } catch (err) {
      const dup = isPgUniqueViolation(err);
      if (dup.isDuplicate) {
        throw new AppError(409, "DUPLICATE_RESOURCE", "Slug Kopdes sudah digunakan.", {
          details: [{ field: "slug", issue: "Sudah digunakan" }],
        });
      }
      throw err;
    }
  })
  .post(
    "/:id/qris",
    async ({ request, params }) => {
      const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
      const meta = extractRequestMeta(request, requestId);
      const user = await requireAuth(request);
      await assertRole(user, ["ADMINISTRATOR", "PENGURUS"], meta, "KOPDES", params.id);

      const id = parseZod(uuidSchema, params.id);
      const db = getInternalRwDb();
      const [existing] = await db
        .select()
        .from(schema.kopdes)
        .where(eq(schema.kopdes.id, id))
        .limit(1);

      if (!existing) {
        throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
      }

      await assertKopdesScope(user, existing, meta, "KOPDES", existing.id);

      const formData = await readMultipartFormData(request);
      const fileEntry = formData.get("file");
      if (!isUploadedFileLike(fileEntry)) {
        throw new AppError(
          422,
          "VALIDATION_ERROR",
          "Berkas gambar QRIS (field 'file') wajib diunggah.",
          {
            details: [{ field: "file", issue: "Berkas gambar wajib dipilih" }],
          },
        );
      }

      const rawNmid = formData.get("qris_nmid");
      let nextNmid = existing.qrisNmid;
      if (typeof rawNmid === "string") {
        const trimmedNmid = rawNmid.trim();
        if (trimmedNmid.length > 64) {
          throw new AppError(422, "VALIDATION_ERROR", "NMID QRIS maksimal 64 karakter.", {
            details: [{ field: "qris_nmid", issue: "Maksimal 64 karakter" }],
          });
        }
        nextNmid = trimmedNmid.length > 0 ? trimmedNmid : null;
      }

      // Simpan ke bucket "qris" (TERPISAH dari public-assets — hanya POS & Pengurus via signed URL!)
      const saved = await saveUploadedFile(fileEntry, {
        kopdesId: existing.id,
        bucket: "qris",
        allowedMimes: ALLOWED_IMAGE_MIMES,
      });

      const oldPath = existing.qrisImagePath;
      try {
        const updated = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(schema.kopdes)
            .set({
              qrisImagePath: saved.storagePath,
              qrisNmid: nextNmid,
              updatedAt: new Date(),
            })
            .where(eq(schema.kopdes.id, existing.id))
            .returning();

          if (!row) {
            throw new AppError(500, "INTERNAL_ERROR", "Gagal memperbarui gambar QRIS Kopdes.");
          }

          await writeAuditTrail(tx, {
            penggunaId: user.id,
            peran: user.role,
            kopdesId: row.id,
            aksi: "UPDATE",
            objekTipe: "KOPDES",
            objekId: row.id,
            nilaiSebelum: {
              qris_image_path: existing.qrisImagePath,
              qris_nmid: existing.qrisNmid,
            },
            nilaiSesudah: {
              qris_image_path: row.qrisImagePath,
              qris_nmid: row.qrisNmid,
              qris_mime_type: saved.mimeType,
              qris_size_bytes: saved.sizeBytes,
              qris_sha256: saved.sha256Checksum,
            },
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          });

          return row;
        });

        if (oldPath && oldPath !== saved.storagePath) {
          await deleteUploadedFileSafe(oldPath);
        }

        return ok(
          {
            ...toKopdesDto(updated, user.id),
            qris_mime_type: saved.mimeType,
            qris_size_bytes: saved.sizeBytes,
            qris_sha256: saved.sha256Checksum,
          },
          requestId,
        );
      } catch (err) {
        await deleteUploadedFileSafe(saved.storagePath);
        throw err;
      }
    },
    { parse: "none" },
  );

import { getInternalRwDb, schema } from "@kopdes/db/internal";
import { KATEGORI_KEPATUHAN_VALUES } from "@kopdes/shared/enums";
import { paginationQuerySchema, periodeSchema, uuidSchema } from "@kopdes/shared/schemas";
import { and, eq } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import { buildPaginationMeta, extractRequestMeta, ok, parseZod } from "../../lib/http.ts";
import { assertKopdesScope, assertRole, requireAuth } from "../../middleware/auth.ts";
import { writeStandaloneAudit } from "../audit/service.ts";
import { resolveScopedKopdesReadCondition } from "../barang/helpers.ts";
import { calculateAndPersistCompliance, currentPeriodeWib } from "./service.ts";

const listKepatuhanQuerySchema = paginationQuerySchema.extend({
  kopdes_id: uuidSchema.optional(),
  provinsi_kode: z.string().trim().max(16).optional(),
  kab_kota_kode: z.string().trim().max(16).optional(),
  periode: periodeSchema.optional(),
  kategori: z.enum(KATEGORI_KEPATUHAN_VALUES).optional(),
});

export const kepatuhanRoutes = new Elysia({
  prefix: "/kepatuhan",
  detail: { tags: ["Kepatuhan"] },
})
  .get("/", async ({ request, query }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(user, ["PENGURUS", "PEMERINTAH"], meta, "INDIKATOR_KEPATUHAN");

    const q = parseZod(listKepatuhanQuerySchema, query);
    const periode = q.periode ?? currentPeriodeWib();
    const scopeCond = await resolveScopedKopdesReadCondition(
      user,
      q.kopdes_id,
      meta,
      "INDIKATOR_KEPATUHAN",
    );
    const db = getInternalRwDb();

    const conditions = [scopeCond, eq(schema.kopdes.status, "AKTIF")];
    if (q.provinsi_kode) conditions.push(eq(schema.kopdes.provinsiKode, q.provinsi_kode));
    if (q.kab_kota_kode) conditions.push(eq(schema.kopdes.kabKotaKode, q.kab_kota_kode));

    const kopdesRows = await db
      .select({
        id: schema.kopdes.id,
        kode: schema.kopdes.kode,
        nama: schema.kopdes.nama,
        provinsiKode: schema.kopdes.provinsiKode,
        provinsiNama: schema.kopdes.provinsiNama,
        kabKotaKode: schema.kopdes.kabKotaKode,
        kabKotaNama: schema.kopdes.kabKotaNama,
      })
      .from(schema.kopdes)
      .where(and(...conditions));

    // Hitung/sinkronkan kepatuhan untuk semua Kopdes dalam filter agar skor selalu mutakhir
    const computed = await Promise.all(
      kopdesRows.map(async (k) => {
        const score = await calculateAndPersistCompliance(db, { kopdesId: k.id, periode });
        return {
          kopdes_id: k.id,
          kopdes_kode: k.kode,
          kopdes_nama: k.nama,
          provinsi_kode: k.provinsiKode,
          provinsi_nama: k.provinsiNama,
          kab_kota_kode: k.kabKotaKode,
          kab_kota_nama: k.kabKotaNama,
          periode: score.periode,
          skor_total: score.skor_total,
          kategori: score.kategori,
          skor_bukti: score.skor_bukti,
          skor_sinkron: score.skor_sinkron,
          skor_anomali: score.skor_anomali,
          skor_rab: score.skor_rab,
          bobot: score.bobot,
          dihitung_pada: score.dihitung_pada,
        };
      }),
    );

    const filtered = q.kategori ? computed.filter((c) => c.kategori === q.kategori) : computed;

    filtered.sort(
      (a, b) => b.skor_total - a.skor_total || a.kopdes_nama.localeCompare(b.kopdes_nama),
    );

    const offset = (q.page - 1) * q.limit;
    const paged = filtered.slice(offset, offset + q.limit);

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: q.kopdes_id ?? user.kopdesId,
      aksi: "READ_FINANCIAL",
      objekTipe: "INDIKATOR_KEPATUHAN",
      nilaiSesudah: { periode, total: filtered.length },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(paged, requestId, buildPaginationMeta(q.page, q.limit, filtered.length));
  })
  .get("/:kopdesId/:periode", async ({ request, params }) => {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const meta = extractRequestMeta(request, requestId);
    const user = await requireAuth(request);
    await assertRole(
      user,
      ["PENGURUS", "PEMERINTAH"],
      meta,
      "INDIKATOR_KEPATUHAN",
      params.kopdesId,
    );

    const kopdesId = parseZod(uuidSchema, params.kopdesId);
    const periode = parseZod(periodeSchema, params.periode);
    const db = getInternalRwDb();

    const [kopdesRow] = await db
      .select()
      .from(schema.kopdes)
      .where(eq(schema.kopdes.id, kopdesId))
      .limit(1);

    if (!kopdesRow) {
      throw new AppError(404, "NOT_FOUND", "Kopdes tidak ditemukan.");
    }
    await assertKopdesScope(user, kopdesRow, meta, "INDIKATOR_KEPATUHAN", kopdesRow.id);

    const drilldown = await calculateAndPersistCompliance(db, { kopdesId, periode });

    await writeStandaloneAudit({
      penggunaId: user.id,
      peran: user.role,
      kopdesId: kopdesRow.id,
      aksi: "READ_FINANCIAL",
      objekTipe: "INDIKATOR_KEPATUHAN",
      objekId: `${kopdesRow.id}:${periode}`,
      nilaiSesudah: { periode, skor_total: drilldown.skor_total, kategori: drilldown.kategori },
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return ok(
      {
        ...drilldown,
        kopdes_kode: kopdesRow.kode,
        kopdes_nama: kopdesRow.nama,
        provinsi_nama: kopdesRow.provinsiNama,
        kab_kota_nama: kopdesRow.kabKotaNama,
      },
      requestId,
    );
  });

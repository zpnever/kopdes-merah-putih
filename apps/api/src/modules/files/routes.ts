import { Elysia } from "elysia";
import { COOKIE_NAMES } from "../../lib/env.ts";
import { AppError } from "../../lib/errors.ts";
import { parseCookies } from "../../lib/http.ts";
import {
  resolveSafeUploadPath,
  sanitizeOriginalFilename,
  verifySignedDownloadToken,
} from "../../storage/uploads.ts";
import { verifyAccessToken } from "../auth/tokens.ts";

async function extractOptionalCallerUserId(request: Request): Promise<string | undefined> {
  const authHeader = request.headers.get("authorization");
  let token: string | null = null;
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(request.headers.get("cookie"));
    token = cookies[COOKIE_NAMES.access] ?? null;
  }
  if (!token) return undefined;
  try {
    const claims = await verifyAccessToken(token);
    return claims.sub;
  } catch {
    // Jika access token kedaluwarsa saat memuat <img> bertanda tangan valid, tetap validasi HMAC tokennya.
    return undefined;
  }
}

export const filesRoutes = new Elysia({ prefix: "/files", detail: { tags: ["Files"] } }).get(
  "/download",
  async ({ request, query }) => {
    const token = typeof query.token === "string" ? query.token : "";
    if (!token) {
      throw new AppError(401, "UNAUTHORIZED", "Token unduhan berkas diperlukan.");
    }

    const callerUserId = await extractOptionalCallerUserId(request);
    const payload = verifySignedDownloadToken(token, {
      ...(callerUserId ? { expectedUserId: callerUserId } : {}),
    });

    const absPath = resolveSafeUploadPath(payload.p);
    const file = Bun.file(absPath);
    if (!(await file.exists())) {
      throw new AppError(404, "NOT_FOUND", "Berkas tidak ditemukan pada penyimpanan.");
    }

    const filename = sanitizeOriginalFilename(payload.fn ?? payload.p.split("/").pop() ?? "berkas");
    return new Response(file, {
      status: 200,
      headers: {
        "Content-Type": payload.m,
        "Content-Length": String(file.size),
        "Content-Disposition": `${payload.d}; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "X-Frame-Options": "SAMEORIGIN",
      },
    });
  },
);

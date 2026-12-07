import type { ErrorCode } from "@kopdes/shared/enums";
import type { ErrorEnvelope, PaginationMeta, SuccessEnvelope } from "@kopdes/shared/schemas";
import type { ZodType, z } from "zod";
import { AppError } from "./errors.ts";

export function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    total_pages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export function ok<T>(data: T, requestId: string, pagination?: PaginationMeta): SuccessEnvelope<T> {
  return {
    success: true,
    data,
    meta: {
      request_id: requestId,
      timestamp: new Date().toISOString(),
      ...(pagination ? { pagination } : {}),
    },
  };
}

export function fail(
  code: ErrorCode,
  message: string,
  requestId: string,
  details?: unknown,
): ErrorEnvelope {
  return {
    success: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
    meta: {
      request_id: requestId,
      timestamp: new Date().toISOString(),
    },
  };
}

export function parseZod<T extends ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      issue: issue.message,
    }));
    throw new AppError(
      422,
      "VALIDATION_ERROR",
      "Data masukan tidak valid. Periksa kembali kolom yang ditandai.",
      {
        details,
      },
    );
  }
  return result.data;
}

export interface RequestMeta {
  requestId: string;
  ipAddress: string;
  userAgent: string;
}

export function extractRequestMeta(request: Request, requestId: string): RequestMeta {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ipAddress = forwarded?.split(",")[0]?.trim() || realIp?.trim() || "127.0.0.1";
  const userAgent = request.headers.get("user-agent")?.slice(0, 500) || "unknown";
  return { requestId, ipAddress, userAgent };
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

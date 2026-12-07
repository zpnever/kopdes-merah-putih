import type { ErrorCode } from "@kopdes/shared/enums";

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly headers?: Record<string, string>;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    options?: {
      details?: unknown;
      headers?: Record<string, string>;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.headers = options?.headers;
  }
}

export function isPgUniqueViolation(err: unknown): { isDuplicate: boolean; constraint?: string } {
  if (!err || typeof err !== "object") return { isDuplicate: false };
  const record = err as { code?: string; constraint_name?: string; cause?: unknown };
  if (record.code === "23505") {
    return { isDuplicate: true, constraint: record.constraint_name };
  }
  if (record.cause) {
    return isPgUniqueViolation(record.cause);
  }
  return { isDuplicate: false };
}

export function isPgForeignKeyViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { code?: string; cause?: unknown };
  if (record.code === "23503") return true;
  return record.cause ? isPgForeignKeyViolation(record.cause) : false;
}

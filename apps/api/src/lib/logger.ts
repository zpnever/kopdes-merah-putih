import pino from "pino";
import { env } from "./env.ts";

export const logger = pino({
  level: env.logLevel,
  base: { service: "@kopdes/api" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "password",
      "password_lama",
      "password_baru",
      "passwordHash",
      "password_hash",
      "temporary_password",
      "authorization",
      "cookie",
      "refresh_token",
      "access_token",
      "token",
      "token_hash",
      "kontak",
      "kontak_pelapor",
      "*.password",
      "*.password_hash",
      "*.passwordHash",
      "*.authorization",
      "*.cookie",
      "*.refresh_token",
      "*.access_token",
      "*.token",
      "req.headers.authorization",
      "req.headers.cookie",
    ],
    censor: "[REDACTED]",
  },
});

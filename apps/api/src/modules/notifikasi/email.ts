import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import type { JenisAnomali, TingkatKeparahan } from "@kopdes/shared/enums";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../../lib/env.ts";
import { logger } from "../../lib/logger.ts";

export interface EmailMessage {
  to: string[];
  subject: string;
  text: string;
  html: string;
  tags?: Record<string, string>;
}

export interface EmailSendResult {
  sent: boolean;
  provider: "noop" | "smtp" | "resend";
  messageId?: string;
  recipients: string[];
  skippedReason?: string;
  error?: string;
}

export interface EmailNotificationAdapter {
  readonly provider: "noop" | "smtp" | "resend";
  isConfigured(): boolean;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export interface EmailAdapterConfig {
  provider: "auto" | "smtp" | "resend" | "noop";
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  from: string;
  resendApiKey: string;
  resendBaseUrl?: string;
  fetchImpl?: typeof fetch;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length <= 254 && EMAIL_RE.test(trimmed);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Adapter default (nonaktif) bila `SMTP_HOST` maupun `RESEND_API_KEY` belum dikonfigurasi.
 */
export class NoopEmailAdapter implements EmailNotificationAdapter {
  readonly provider = "noop" as const;

  isConfigured(): boolean {
    return false;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    return {
      sent: false,
      provider: this.provider,
      recipients: message.to,
      skippedReason: "NOT_CONFIGURED",
    };
  }
}

/**
 * Adapter SMTP via `nodemailer` — aktif otomatis saat `SMTP_HOST` terisi (P6-06, TBD-08).
 */
export class SmtpEmailAdapter implements EmailNotificationAdapter {
  readonly provider = "smtp" as const;
  private readonly host: string;
  private readonly port: number;
  private readonly secure: boolean;
  private readonly user: string;
  private readonly pass: string;
  private readonly from: string;
  private transporter: Transporter | null = null;

  constructor(opts: {
    host: string;
    port: number;
    secure?: boolean;
    user?: string;
    pass?: string;
    from: string;
  }) {
    this.host = opts.host.trim();
    this.port = opts.port;
    this.secure = opts.secure ?? opts.port === 465;
    this.user = (opts.user ?? "").trim();
    this.pass = opts.pass ?? "";
    this.from = opts.from.trim();
  }

  isConfigured(): boolean {
    return this.host.length > 0 && this.from.length > 0;
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.host,
        port: this.port,
        secure: this.secure,
        auth: this.user ? { user: this.user, pass: this.pass } : undefined,
        connectionTimeout: 5_000,
        greetingTimeout: 5_000,
        socketTimeout: 10_000,
        tls: {
          // Izinkan server dev lokal (mis. Mailpit/mock SMTP) saat non-produksi
          rejectUnauthorized: env.isProd,
        },
      });
    }
    return this.transporter;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.isConfigured()) {
      return {
        sent: false,
        provider: this.provider,
        recipients: message.to,
        skippedReason: "NOT_CONFIGURED",
      };
    }
    if (message.to.length === 0) {
      return {
        sent: false,
        provider: this.provider,
        recipients: [],
        skippedReason: "NO_RECIPIENTS",
      };
    }

    const info = await this.getTransporter().sendMail({
      from: this.from,
      to: message.to.join(", "),
      subject: message.subject,
      text: message.text,
      html: message.html,
      headers: message.tags
        ? Object.fromEntries(
            Object.entries(message.tags).map(([k, v]) => [`X-Kopdes-${k}`, String(v)]),
          )
        : undefined,
    });

    return {
      sent: true,
      provider: this.provider,
      messageId: typeof info.messageId === "string" ? info.messageId : undefined,
      recipients: message.to,
    };
  }
}

/**
 * Adapter HTTP Resend (`https://api.resend.com/emails`) — opsional saat `RESEND_API_KEY` terisi.
 */
export class ResendEmailAdapter implements EmailNotificationAdapter {
  readonly provider = "resend" as const;
  private readonly apiKey: string;
  private readonly from: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: {
    apiKey: string;
    from: string;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
  }) {
    this.apiKey = opts.apiKey.trim();
    this.from = opts.from.trim();
    this.baseUrl = (opts.baseUrl ?? "https://api.resend.com").replace(/\/+$/, "");
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0 && this.from.length > 0;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.isConfigured()) {
      return {
        sent: false,
        provider: this.provider,
        recipients: message.to,
        skippedReason: "NOT_CONFIGURED",
      };
    }
    if (message.to.length === 0) {
      return {
        sent: false,
        provider: this.provider,
        recipients: [],
        skippedReason: "NO_RECIPIENTS",
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/emails`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          from: this.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          tags: message.tags
            ? Object.entries(message.tags).map(([name, value]) => ({ name, value }))
            : undefined,
        }),
        signal: controller.signal,
      });

      const bodyText = await res.text();
      if (!res.ok) {
        throw new Error(`Resend HTTP ${res.status}: ${bodyText.slice(0, 240)}`);
      }
      let messageId: string | undefined;
      try {
        const parsed = JSON.parse(bodyText) as { id?: string };
        messageId = parsed.id;
      } catch {
        // abaikan bila body bukan JSON
      }
      return {
        sent: true,
        provider: this.provider,
        messageId,
        recipients: message.to,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createEmailNotificationAdapter(
  override?: Partial<EmailAdapterConfig>,
): EmailNotificationAdapter {
  const cfg: EmailAdapterConfig = {
    provider: override?.provider ?? env.emailProvider,
    smtpHost: override?.smtpHost ?? env.smtpHost,
    smtpPort: override?.smtpPort ?? env.smtpPort,
    smtpSecure: override?.smtpSecure ?? env.smtpSecure,
    smtpUser: override?.smtpUser ?? env.smtpUser,
    smtpPass: override?.smtpPass ?? env.smtpPass,
    from: override?.from ?? env.smtpFrom,
    resendApiKey: override?.resendApiKey ?? env.resendApiKey,
    resendBaseUrl: override?.resendBaseUrl,
    fetchImpl: override?.fetchImpl,
  };

  if (cfg.provider === "noop") {
    return new NoopEmailAdapter();
  }
  if (cfg.provider === "smtp" || (cfg.provider === "auto" && cfg.smtpHost.trim().length > 0)) {
    const smtp = new SmtpEmailAdapter({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
      from: cfg.from,
    });
    return smtp.isConfigured() ? smtp : new NoopEmailAdapter();
  }
  if (
    cfg.provider === "resend" ||
    (cfg.provider === "auto" && cfg.resendApiKey.trim().length > 0)
  ) {
    const resend = new ResendEmailAdapter({
      apiKey: cfg.resendApiKey,
      from: cfg.from,
      baseUrl: cfg.resendBaseUrl,
      fetchImpl: cfg.fetchImpl,
    });
    return resend.isConfigured() ? resend : new NoopEmailAdapter();
  }
  return new NoopEmailAdapter();
}

let singletonAdapter: EmailNotificationAdapter | null = null;
let overrideAlertEmailTo: string | null = null;

export function getEmailNotificationAdapter(): EmailNotificationAdapter {
  if (!singletonAdapter) {
    singletonAdapter = createEmailNotificationAdapter();
  }
  return singletonAdapter;
}

export function setEmailNotificationAdapterForTest(
  adapter: EmailNotificationAdapter | null,
  alertEmailToOverride?: string | null,
): void {
  singletonAdapter = adapter;
  overrideAlertEmailTo = alertEmailToOverride ?? null;
}

export function parseRegionEmailMap(raw: string): Record<string, string[]> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        out[k] = v.filter((item): item is string => typeof item === "string" && isValidEmail(item));
      } else if (typeof v === "string" && isValidEmail(v)) {
        out[k] = [v];
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Menentukan daftar alamat email penerima notifikasi anomali `TINGGI`:
 * 1. `ALERT_EMAIL_TO` global (dipisah koma / titik koma)
 * 2. `ALERT_EMAIL_REGION_MAP` JSON untuk kunci `"00"`, `provinsiKode`, `kabKotaKode`, atau `kopdesId`
 * 3. `username` penerima internal bila berbentuk alamat email valid
 */
export function resolveHighAnomalyEmailRecipients(params: {
  kopdesId: string;
  provinsiKode: string;
  kabKotaKode: string;
  candidateUsernames?: readonly string[];
  alertEmailTo?: string;
  regionMapRaw?: string;
}): string[] {
  const set = new Set<string>();
  const addList = (items: readonly string[]) => {
    for (const raw of items) {
      const cleaned = raw.trim().toLowerCase();
      if (isValidEmail(cleaned)) set.add(cleaned);
    }
  };

  const globalRaw = params.alertEmailTo ?? overrideAlertEmailTo ?? env.alertEmailTo;
  if (globalRaw) {
    addList(globalRaw.split(/[,;]+/));
  }

  const regionMap = parseRegionEmailMap(params.regionMapRaw ?? env.alertEmailRegionMapRaw);
  for (const key of ["00", params.provinsiKode, params.kabKotaKode, params.kopdesId]) {
    const list = regionMap[key];
    if (list) addList(list);
  }

  if (params.candidateUsernames) {
    addList(params.candidateUsernames);
  }

  return [...set];
}

export interface HighAnomalyEmailParams {
  anomaliId: string;
  kopdesId: string;
  kopdesNama?: string;
  provinsiKode: string;
  kabKotaKode: string;
  jenis: JenisAnomali;
  keparahan: TingkatKeparahan;
  judul: string;
  pesan: string;
  waktu: Date;
  candidateUsernames?: readonly string[];
  adminBaseUrl?: string;
  adapter?: EmailNotificationAdapter;
  alertEmailTo?: string;
  regionMapRaw?: string;
}

export function buildHighSeverityAnomalyEmail(
  params: HighAnomalyEmailParams,
  recipients: string[],
): EmailMessage {
  const adminBase = (params.adminBaseUrl ?? env.corsAdminOrigin).replace(/\/+$/, "");
  const detailUrl = `${adminBase}/pemerintah/anomali/${encodeURIComponent(params.anomaliId)}`;
  const kopdesLabel = params.kopdesNama?.trim() || `Kopdes (${params.kopdesId.slice(0, 8)})`;
  const waktuIso = params.waktu.toISOString();

  const subject = `[Kopdes Alert TINGGI] ${params.jenis} — ${kopdesLabel}`.slice(0, 180);

  const text = [
    "PERINGATAN ANOMALI KEPARAHAN TINGGI — KOPDES MERAH PUTIH",
    "========================================================",
    `Kopdes        : ${kopdesLabel}`,
    `Wilayah       : Provinsi ${params.provinsiKode} / Kab-Kota ${params.kabKotaKode}`,
    `Jenis Anomali : ${params.jenis}`,
    `Keparahan     : ${params.keparahan}`,
    `Waktu Deteksi : ${waktuIso}`,
    `Judul         : ${params.judul}`,
    "",
    params.pesan,
    "",
    `Tindak lanjut di panel pengawasan: ${detailUrl}`,
    "",
    `Disclaimer: ${DISCLAIMER_HARGA_INDONESIA}`,
  ].join("\n");

  const html = `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background:#F6F1E9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1A2935;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #DDD4C6;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="background:#B8432E;color:#F6F1E9;padding:16px 24px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">Kopdes Merah Putih · Pengawasan</div>
          <div style="font-size:18px;font-weight:700;margin-top:4px;">Peringatan Anomali Keparahan TINGGI</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h2 style="margin:0 0 12px 0;font-size:16px;color:#1A2935;">${escapeHtml(params.judul)}</h2>
          <p style="margin:0 0 16px 0;font-size:14px;line-height:1.55;color:#394650;">${escapeHtml(params.pesan)}</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="6" style="background:#FBF8F3;border:1px solid #DDD4C6;border-radius:8px;font-size:13px;">
            <tr><td style="color:#66737C;width:140px;">Kopdes</td><td style="font-weight:600;">${escapeHtml(kopdesLabel)}</td></tr>
            <tr><td style="color:#66737C;">Wilayah</td><td>Prov. ${escapeHtml(params.provinsiKode)} / Kab-Kota ${escapeHtml(params.kabKotaKode)}</td></tr>
            <tr><td style="color:#66737C;">Jenis Anomali</td><td><code>${escapeHtml(params.jenis)}</code></td></tr>
            <tr><td style="color:#66737C;">Keparahan</td><td style="color:#8A2C1C;font-weight:700;">${escapeHtml(params.keparahan)}</td></tr>
            <tr><td style="color:#66737C;">Waktu (UTC)</td><td><code>${escapeHtml(waktuIso)}</code></td></tr>
          </table>
          <p style="margin:20px 0 0 0;">
            <a href="${escapeHtml(detailUrl)}" style="display:inline-block;background:#1A2935;color:#F6F1E9;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:13px;font-weight:600;">
              Buka Investigasi Anomali
            </a>
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 24px;background:#EFE8DC;font-size:11px;color:#4C5A64;line-height:1.45;">
          ${escapeHtml(DISCLAIMER_HARGA_INDONESIA)}
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    to: recipients,
    subject,
    text,
    html,
    tags: {
      severity: params.keparahan,
      anomaly_type: params.jenis,
      anomaly_id: params.anomaliId,
    },
  };
}

/**
 * Mengirim notifikasi email opsional KHUSUS anomali `TINGGI` (`TBD-08`).
 * Bersifat fail-safe: kegagalan SMTP/Resend dicatat pada log tanpa menggagalkan transaksi OLTP.
 */
export async function dispatchHighSeverityAnomalyEmail(
  params: HighAnomalyEmailParams,
): Promise<EmailSendResult> {
  const adapter = params.adapter ?? getEmailNotificationAdapter();
  if (params.keparahan !== "TINGGI") {
    return {
      sent: false,
      provider: adapter.provider,
      recipients: [],
      skippedReason: "SEVERITY_NOT_HIGH",
    };
  }

  if (!adapter.isConfigured()) {
    return {
      sent: false,
      provider: adapter.provider,
      recipients: [],
      skippedReason: "NOT_CONFIGURED",
    };
  }

  const recipients = resolveHighAnomalyEmailRecipients({
    kopdesId: params.kopdesId,
    provinsiKode: params.provinsiKode,
    kabKotaKode: params.kabKotaKode,
    candidateUsernames: params.candidateUsernames,
    alertEmailTo: params.alertEmailTo,
    regionMapRaw: params.regionMapRaw,
  });

  if (recipients.length === 0) {
    logger.debug(
      { anomaliId: params.anomaliId, kopdesId: params.kopdesId },
      "Email anomali TINGGI dilewati karena tidak ada alamat email penerima terkonfigurasi",
    );
    return {
      sent: false,
      provider: adapter.provider,
      recipients: [],
      skippedReason: "NO_RECIPIENTS",
    };
  }

  try {
    const msg = buildHighSeverityAnomalyEmail(params, recipients);
    const result = await adapter.send(msg);
    logger.info(
      {
        provider: result.provider,
        anomaliId: params.anomaliId,
        jenis: params.jenis,
        recipientCount: recipients.length,
        messageId: result.messageId,
      },
      "Notifikasi email anomali TINGGI terkirim",
    );
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(
      {
        provider: adapter.provider,
        anomaliId: params.anomaliId,
        jenis: params.jenis,
        err: message,
      },
      "Gagal mengirim notifikasi email anomali TINGGI (non-fatal)",
    );
    return {
      sent: false,
      provider: adapter.provider,
      recipients,
      error: message,
    };
  }
}

const pendingEmailTasks = new Set<Promise<EmailSendResult>>();

/**
 * Menjadwalkan pengiriman email anomali `TINGGI` secara non-blocking agar tidak menahan
 * lock transaksi PostgreSQL saat koneksi SMTP/Resend berlangsung.
 */
export function scheduleHighSeverityAnomalyEmail(params: HighAnomalyEmailParams): void {
  if (params.keparahan !== "TINGGI") return;
  const adapter = params.adapter ?? getEmailNotificationAdapter();
  if (!adapter.isConfigured()) return;

  const task = dispatchHighSeverityAnomalyEmail({ ...params, adapter }).finally(() => {
    pendingEmailTasks.delete(task);
  });
  pendingEmailTasks.add(task);
}

/**
 * Menunggu seluruh pengiriman email latar belakang selesai (berguna untuk pengujian & graceful shutdown).
 */
export async function flushPendingAnomalyEmails(): Promise<EmailSendResult[]> {
  if (pendingEmailTasks.size === 0) return [];
  const snapshot = [...pendingEmailTasks];
  return Promise.all(snapshot);
}

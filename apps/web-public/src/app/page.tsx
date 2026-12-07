import { DISCLAIMER_HARGA_INDONESIA } from "@kopdes/shared/constants";
import { COLORS } from "@kopdes/ui/tokens";

export default function PublicHomePlaceholder() {
  return (
    <main
      style={{
        minHeight: "100vh",
        backgroundColor: COLORS.surfaceBg,
        color: COLORS.textPrimary,
        fontFamily: "system-ui, sans-serif",
        padding: "2rem",
      }}
    >
      <h1 style={{ color: COLORS.brandPrimary, marginBottom: "0.5rem" }}>
        Transparansi Harga — Kopdes Merah Putih
      </h1>
      <p style={{ color: COLORS.textSecondary, marginBottom: "1rem" }}>
        Scaffold Phase 0 (apps/web-public, terisolasi dari data keuangan internal). Fitur UI akan
        dibangun pada Phase 5.
      </p>
      <small style={{ color: COLORS.textSecondary }}>{DISCLAIMER_HARGA_INDONESIA}</small>
    </main>
  );
}

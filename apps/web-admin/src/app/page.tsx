import { COLORS } from "@kopdes/ui/tokens";

export default function AdminHomePlaceholder() {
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
        Panel Internal — Kopdes Merah Putih
      </h1>
      <p style={{ color: COLORS.textSecondary }}>
        Scaffold Phase 0 (apps/web-admin, terpisah dari web-public). Shell autentikasi & RBAC akan
        dibangun pada Phase 1.
      </p>
    </main>
  );
}

import { Suspense } from "react";
import { PublicHomeClient } from "../components/PublicHomeClient.tsx";

export default function PublicHomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-canvas font-mono text-xs text-muted">
          Memuat portal transparansi harga…
        </div>
      }
    >
      <PublicHomeClient />
    </Suspense>
  );
}

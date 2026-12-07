import type { ReactNode } from "react";

interface TableRegionProps {
  labelledBy: string;
  children: ReactNode;
}

/**
 * Container tabel responsif berbasis `@container` query.
 * Mempertahankan `tabIndex={0}` pada `<section>` yang scrollable agar pengguna keyboard
 * dapat menggulir tabel lebar secara konsisten (panduan Modern Web Guidance).
 */
export function TableRegion({ labelledBy, children }: TableRegionProps) {
  return (
    <section
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable table region requires keyboard focusability (WCAG / Modern Web Guidance)
      tabIndex={0}
      aria-labelledby={labelledBy}
      className="table-wrapper"
    >
      {children}
    </section>
  );
}

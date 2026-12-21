"use client";

import { Icon } from "./Icon";

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()}>
      <Icon name="printer" /> {label}
    </button>
  );
}

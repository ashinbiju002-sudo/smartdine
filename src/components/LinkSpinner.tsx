"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/** Place inside a <Link>: shows a spinner while that link's page loads, and `children` (its icon) otherwise. */
export function LinkSpinner({ children }: { children?: ReactNode }) {
  const { pending } = useLinkStatus();
  return pending ? <span className="link-spin" aria-hidden /> : children;
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Navigates to `href` when Escape is pressed (closes URL-driven drawers). */
export function CloseOnEscape({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Leave Escape to an open dialog or popover first.
      if (e.key !== "Escape" || document.querySelector("dialog[open], details.pt-pop[open]")) return;
      router.push(href, { scroll: false });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [href, router]);
  return null;
}

"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Opens the next page at its top after a server action redirects to it. Next.js 15 does this for links
 * only, so a diner who booked landed far below the ticket. Back and Forward keep the browser's restored
 * position, and links to a #section keep theirs.
 */
export function ScrollOnRedirect() {
  const pathname = usePathname();
  const shown = useRef(pathname);
  const restored = useRef<string | null>(null);

  useEffect(() => {
    const onPop = () => (restored.current = window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    const byHistory = restored.current === pathname;
    restored.current = null;
    if (!byHistory && !window.location.hash) window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);

  return null;
}

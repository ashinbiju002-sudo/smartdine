"use client";

import { useEffect, useState } from "react";

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}

/** Ticks down to the deal's expiry (taken from the database), then reports "Expired". */
export function useRemaining(expiresAt: string): number {
  const end = new Date(expiresAt).getTime();
  const [left, setLeft] = useState(() => end - Date.now());
  useEffect(() => {
    const tick = () => setLeft(end - Date.now());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [end]);
  return left;
}

export function DealCountdown({ expiresAt, className }: { expiresAt: string; className?: string }) {
  const left = useRemaining(expiresAt);
  const urgent = left > 0 && left < 30 * 60_000;
  return (
    <span className={`${className ?? ""} ${urgent ? "is-urgent" : ""} ${left <= 0 ? "is-over" : ""}`} role="timer" aria-live="off" suppressHydrationWarning>
      {left <= 0 ? "Expired" : `Ends in ${fmt(left)}`}
    </span>
  );
}

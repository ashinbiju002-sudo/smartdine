"use client";

import { useEffect, useState } from "react";

/**
 * Photo panel beside the sign-in and sign-up forms (ported from the auth-ui split layout).
 * The quote types in once, then the cursor goes away; with reduced motion it shows at once.
 */
export function AuthArt({ src, quote, caption }: { src: string; quote: string; caption: string }) {
  return (
    <div className="auth-art" aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={src} src={src} alt="" />
      <div className="auth-quote">
        <p>
          <Typewriter key={quote} text={quote} />
        </p>
        <small>{caption}</small>
      </div>
    </div>
  );
}

function Typewriter({ text, speed = 38 }: { text: string; speed?: number }) {
  const [n, setN] = useState(0);
  const [instant, setInstant] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setInstant(true);
      return;
    }
    if (n >= text.length) return;
    const t = setTimeout(() => setN((x) => x + 1), speed);
    return () => clearTimeout(t);
  }, [n, text, speed]);

  const done = instant || n >= text.length;
  return (
    <>
      {instant ? text : text.slice(0, n)}
      {done ? null : <span className="auth-cursor" />}
      {/* Untyped rest, invisible: reserves the full height so the panel does not jump while typing */}
      <span className="auth-ghost">{done ? "" : text.slice(n)}</span>
    </>
  );
}

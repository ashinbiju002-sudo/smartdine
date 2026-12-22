"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icon";

/**
 * Phones and tablets only (CSS hides it from 900px). While neither the restaurant hero nor the
 * booking section (#book) is on screen, a slim bar above the bottom navigation offers a way
 * back to booking. It adds `sd-bookbar` to <html> while shown so the AI button steps aside.
 */
export function StickyBookBar({ name, priceLabel }: { name: string; priceLabel: string }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const targets = [document.querySelector(".r-hero"), document.getElementById("book")].filter(Boolean) as Element[];
    if (!targets.length || typeof IntersectionObserver === "undefined") return;
    const visible = new Map<Element, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) visible.set(e.target, e.isIntersecting);
      setShow(![...visible.values()].some(Boolean));
    });
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("sd-bookbar", show);
    return () => document.documentElement.classList.remove("sd-bookbar");
  }, [show]);

  return (
    <div className={`book-bar${show ? " is-shown" : ""}`} aria-hidden={!show}>
      <div className="book-bar-text">
        <strong>{name}</strong>
        <small>{priceLabel}</small>
      </div>
      <a href="#book" className="btn btn-sm" tabIndex={show ? 0 : -1}>
        <Icon name="calendar" /> Book a table
      </a>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

/** Invite code with copy-link and native share. The link pre-fills the join form on /groups. */
export function GroupInvite({ code, title }: { code: string; title: string }) {
  const [copied, setCopied] = useState<"" | "code" | "link">("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), []);

  const link = () => `${window.location.origin}/groups?code=${code}`;
  async function copy(kind: "code" | "link") {
    try {
      await navigator.clipboard.writeText(kind === "code" ? code : link());
      setCopied(kind);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      window.prompt("Copy this", kind === "code" ? code : link());
    }
  }
  async function share() {
    try {
      await navigator.share({ title, text: `Join "${title}" on SmartDine with code ${code}`, url: link() });
    } catch {
      /* dismissed */
    }
  }

  return (
    <div className="gp-invite">
      <div className="gp-invite-code">
        <small>Invite code</small>
        <button type="button" className="gp-code" onClick={() => copy("code")} aria-label={`Copy invite code ${code}`}>
          {code}
          <Icon name={copied === "code" ? "check" : "copy"} />
        </button>
      </div>
      <div className="gp-invite-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy("link")}>
          <Icon name={copied === "link" ? "check" : "link"} />
          {copied === "link" ? "Link copied" : "Copy invite link"}
        </button>
        {canShare ? (
          <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={share} aria-label="Share invite">
            <Icon name="external" />
          </button>
        ) : null}
      </div>
      <span className="sr-only" aria-live="polite">
        {copied ? `${copied === "code" ? "Code" : "Link"} copied` : ""}
      </span>
    </div>
  );
}

/** Quantity with minus and plus buttons around a plain number input, so the form still posts without JS. */
export function QtyStepper({ name, label, defaultValue, price, max = 10 }: { name: string; label: string; defaultValue: number; price: number; max?: number }) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue);
  function set(v: number) {
    const next = Math.max(0, Math.min(max, v));
    setValue(next);
    const el = ref.current;
    if (el) {
      el.value = String(next);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  return (
    <div className={`gp-stepper${value > 0 ? " on" : ""}`}>
      <button type="button" onClick={() => set(value - 1)} disabled={value <= 0} aria-label={`One less ${label}`}>
        <Icon name="minus" />
      </button>
      <input
        ref={ref}
        type="number"
        inputMode="numeric"
        name={name}
        min={0}
        max={max}
        defaultValue={defaultValue}
        data-price={price}
        aria-label={`Quantity of ${label}`}
        onChange={(e) => setValue(Math.max(0, Math.min(max, Number(e.target.value) || 0)))}
      />
      <button type="button" onClick={() => set(value + 1)} disabled={value >= max} aria-label={`One more ${label}`}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

/** Live count and subtotal of the steppers in the surrounding form. */
export function ChoicesTally({ initialItems, initialTotal }: { initialItems: number; initialTotal: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [t, setT] = useState({ items: initialItems, total: initialTotal });
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const recount = () => {
      let items = 0;
      let total = 0;
      form.querySelectorAll<HTMLInputElement>("input[data-price]").forEach((i) => {
        const q = Math.max(0, Number(i.value) || 0);
        items += q;
        total += q * Number(i.dataset.price);
      });
      setT({ items, total });
    };
    form.addEventListener("input", recount);
    return () => form.removeEventListener("input", recount);
  }, []);
  return (
    <div ref={ref} className="gp-tally" aria-live="polite">
      <span>
        {t.items} dish{t.items === 1 ? "" : "es"}
      </span>
      <strong>₹{t.total.toLocaleString("en-IN")}</strong>
    </div>
  );
}

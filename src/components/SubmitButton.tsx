"use client";

import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { useFormStatus } from "react-dom";

/**
 * Submit button that shows a spinner (`.btn[aria-busy="true"]` in globals.css) while its form is sending.
 * Works in server-action forms and in plain `method="get"` search forms. In a form with several named
 * submit buttons only the one that was pressed spins; all of them are locked until the action ends.
 */
export function SubmitButton({ disabled, children, ...props }: Omit<ComponentPropsWithoutRef<"button">, "type">) {
  const { pending, data } = useFormStatus();
  const ref = useRef<HTMLButtonElement>(null);
  const [navigating, setNavigating] = useState(false);

  // React does not track GET forms: the browser loads the next page itself.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form || form.getAttribute("method")?.toLowerCase() !== "get") return;
    const start = (e: SubmitEvent) => {
      if (!e.defaultPrevented && (!e.submitter || e.submitter === ref.current)) setNavigating(true);
    };
    // Coming back with the browser's Back button can restore the page exactly as it was left.
    const reset = () => setNavigating(false);
    form.addEventListener("submit", start);
    window.addEventListener("pageshow", reset);
    return () => {
      form.removeEventListener("submit", start);
      window.removeEventListener("pageshow", reset);
    };
  }, []);

  const pressed = pending && (!props.name || data?.get(props.name) === String(props.value ?? ""));

  return (
    <button {...props} ref={ref} type="submit" disabled={disabled || pending} aria-busy={pressed || navigating || undefined}>
      {children}
    </button>
  );
}

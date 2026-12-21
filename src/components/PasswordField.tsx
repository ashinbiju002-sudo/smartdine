"use client";

import { useState } from "react";
import { Icon } from "./Icon";

/** Password input with a show/hide toggle. */
export function PasswordField({
  id,
  name,
  label,
  autoComplete,
  hint,
  minLength,
  required = true,
}: {
  id: string;
  name: string;
  label: string;
  autoComplete: string;
  hint?: string;
  minLength?: number;
  required?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="field" style={{ margin: 0 }}>
      <label htmlFor={id}>{label}</label>
      <div style={{ position: "relative" }}>
        <input
          id={id}
          name={name}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          maxLength={100}
          style={{ paddingRight: 44 }}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <button
          type="button"
          className="icon-btn"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          style={{ position: "absolute", right: 4, top: "50%", transform: "translateY(-50%)", width: 36, height: 36, border: 0, background: "transparent" }}
        >
          <Icon name={show ? "eyeOff" : "eye"} width={17} height={17} />
        </button>
      </div>
      {hint ? (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

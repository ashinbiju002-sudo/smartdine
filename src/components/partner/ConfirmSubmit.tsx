"use client";

import { useId, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Icon } from "../Icon";

/**
 * Submit button for a server-action form. With `confirm`, it first opens a modal dialog (native
 * <dialog>: focus-trapped, Escape closes) and only submits when the user confirms.
 * Shows a pending state while the action runs.
 */
export function ConfirmSubmit({
  children,
  className = "btn",
  confirm,
  title = "Are you sure?",
  confirmLabel = "Confirm",
  danger,
  disabled,
  pendingLabel = "Working…",
}: {
  children: ReactNode;
  className?: string;
  confirm?: ReactNode;
  title?: string;
  confirmLabel?: string;
  danger?: boolean;
  disabled?: boolean;
  pendingLabel?: string;
}) {
  const { pending } = useFormStatus();
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  return (
    <>
      <button
        ref={button}
        type={confirm ? "button" : "submit"}
        className={className}
        disabled={pending || disabled}
        aria-busy={pending || undefined}
        onClick={confirm ? () => dialog.current?.showModal() : undefined}
      >
        {pending ? pendingLabel : children}
      </button>
      {confirm ? (
        <dialog ref={dialog} className="pt-dialog" aria-labelledby={titleId} onClick={(e) => e.target === dialog.current && dialog.current?.close()}>
          <div className="pt-dialog-body">
            <span className={`pt-dialog-ic${danger ? " danger" : ""}`} aria-hidden>
              <Icon name={danger ? "alert" : "info"} />
            </span>
            <div>
              <h2 id={titleId}>{title}</h2>
              <p>{confirm}</p>
            </div>
          </div>
          <div className="pt-dialog-foot">
            <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()} autoFocus>
              Keep as is
            </button>
            <button
              type="button"
              className={`btn ${danger ? "btn-danger-solid" : ""}`}
              onClick={() => {
                dialog.current?.close();
                button.current?.form?.requestSubmit();
              }}
            >
              {confirmLabel}
            </button>
          </div>
        </dialog>
      ) : null}
    </>
  );
}

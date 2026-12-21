"use client";

import { useEffect, useState } from "react";
import { Icon } from "./Icon";

/**
 * Success / error notification for server-action redirects (?ok= / ?error=).
 * It removes the message from the URL so a refresh does not show it again,
 * auto-dismisses success messages, and keeps errors until closed.
 */
export function Toast({ kind, message }: { kind: "ok" | "error"; message: string }) {
  const [state, setState] = useState<"shown" | "leaving" | "gone">("shown");

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("ok") || url.searchParams.has("error")) {
      url.searchParams.delete("ok");
      url.searchParams.delete("error");
      window.history.replaceState(window.history.state, "", url.pathname + (url.search ? url.search : "") + url.hash);
    }
    if (kind === "ok") {
      const t = setTimeout(() => setState("leaving"), 5000);
      return () => clearTimeout(t);
    }
  }, [kind, message]);

  useEffect(() => {
    if (state !== "leaving") return;
    const t = setTimeout(() => setState("gone"), 250);
    return () => clearTimeout(t);
  }, [state]);

  if (state === "gone") return null;
  return (
    <div className="toast-region">
      <div className={`toast ${kind === "error" ? "error" : ""} ${state === "leaving" ? "leaving" : ""}`} role={kind === "error" ? "alert" : "status"}>
        <Icon name={kind === "error" ? "xCircle" : "checkCircle"} />
        <div className="grow">
          <strong>{kind === "error" ? "Something needs attention" : "Done"}</strong>
          {message}
        </div>
        <button type="button" onClick={() => setState("leaving")} aria-label="Dismiss notification">
          <Icon name="x" />
        </button>
      </div>
    </div>
  );
}

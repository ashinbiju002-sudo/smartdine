"use client";

import { ButtonLink } from "@/components/ButtonLink";
import { useEffect } from "react";
import { Icon } from "@/components/Icon";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Logged to the browser console for debugging; details are never rendered to users.
    console.error(error);
  }, [error]);
  return (
    <div className="empty" style={{ marginTop: 32, padding: "56px 16px" }}>
      <Icon name="alert" />
      <strong>Something went wrong loading this page</strong>
      <p style={{ margin: 0 }}>Your data has not been changed. Please try again.</p>
      {error.digest ? <small>Reference: {error.digest}</small> : null}
      <div className="row" style={{ justifyContent: "center", marginTop: 8 }}>
        <button className="btn btn-gold" onClick={() => reset()}>
          <Icon name="refresh" /> Try again
        </button>
        <ButtonLink href="/" className="btn btn-ghost">
          Go home
        </ButtonLink>
      </div>
    </div>
  );
}

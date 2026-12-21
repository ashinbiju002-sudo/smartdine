"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleFavoriteAction } from "@/app/actions/customer";
import { Icon } from "./Icon";

export function FavoriteButton({
  restaurantId,
  name,
  initial,
  withLabel,
}: {
  restaurantId: string;
  name: string;
  initial: boolean;
  withLabel?: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [optimistic, setOptimistic] = useOptimistic(saved);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setError(null);
    startTransition(async () => {
      setOptimistic(!optimistic);
      const res = await toggleFavoriteAction(restaurantId);
      if (res.needsLogin) {
        router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      if (res.error) setError(res.error);
      else {
        setSaved(res.favorite);
        if (window.location.pathname === "/favorites") router.refresh();
      }
    });
  }

  const label = optimistic ? `Remove ${name} from favourites` : `Save ${name} to favourites`;
  return (
    <>
      <button
        type="button"
        className={withLabel ? "btn btn-ghost btn-sm" : "fav-btn"}
        aria-pressed={optimistic}
        aria-label={withLabel ? undefined : label}
        title={error ?? label}
        onClick={toggle}
      >
        <Icon name="heart" style={optimistic ? { fill: "var(--ember)", color: "var(--ember)" } : undefined} />
        {withLabel ? (optimistic ? "Saved" : "Save") : null}
      </button>
      {error ? <span className="sr-only" role="alert">{error}</span> : null}
    </>
  );
}

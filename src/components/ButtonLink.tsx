import Link from "next/link";
import type { ComponentProps } from "react";
import { LinkSpinner } from "./LinkSpinner";

/** A <Link> styled as a button (`.btn`). While the next page loads, a spinner covers its label (globals.css). */
export function ButtonLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      <LinkSpinner />
      {children}
    </Link>
  );
}

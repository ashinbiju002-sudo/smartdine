import type { ReactNode } from "react";
import { getCurrentUser } from "@/lib/auth";
import { DashShell } from "@/components/DashShell";

export default async function Layout({ children }: { children: ReactNode }) {
  return <DashShell user={await getCurrentUser()}>{children}</DashShell>;
}
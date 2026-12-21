import type { ReactNode } from "react";
import { getCurrentUser } from "@/lib/auth";
import { DashShell } from "@/components/DashShell";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return <DashShell user={user && user.role === "CUSTOMER" ? user : null}>{children}</DashShell>;
}
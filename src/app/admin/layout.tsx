import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { AdminShell } from "@/components/admin/AdminShell";
// The admin console shares the partner portal's shell styles (scoped to .pt-app).
import "../partner/partner.css";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Non-admins are redirected by each page's requireAdmin(); render nothing extra for them.
  if (!user || user.role !== "ADMIN") return <>{children}</>;
  const collapsed = (await cookies()).get("pt_nav")?.value === "collapsed";
  return (
    <AdminShell user={user} collapsed={collapsed}>
      {children}
    </AdminShell>
  );
}

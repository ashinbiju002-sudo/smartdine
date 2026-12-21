import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { PartnerShell } from "@/components/partner/PartnerShell";
import "./partner.css";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  // Non-partners are redirected by each page's requirePartner(); render nothing extra for them.
  if (!user || user.role !== "PARTNER") return <>{children}</>;
  const jar = await cookies();
  const collapsed = jar.get("pt_nav")?.value === "collapsed";
  return (
    <PartnerShell user={user} collapsed={collapsed}>
      {children}
    </PartnerShell>
  );
}

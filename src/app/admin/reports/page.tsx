import Link from "next/link";
import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, sp } from "@/lib/format";
import { resolveReportAction } from "@/app/actions/admin";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Empty, Flash, PageHeader, StatusBadge } from "@/components/ui";

export const metadata = { title: "Reports · Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function AdminReportsPage({ searchParams }: Props) {
  const params = await searchParams;
  await requireUser(["ADMIN"]);
  const status = sp(params, "status") === "RESOLVED" ? "RESOLVED" : "OPEN";
  const [reports, open, resolved] = await Promise.all([
    prisma.report.findMany({
      where: { status },
      include: { reporter: { select: { name: true, email: true } }, restaurant: { select: { id: true, name: true, status: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.report.count({ where: { status: "OPEN" } }),
    prisma.report.count({ where: { status: "RESOLVED" } }),
  ]);

  return (
    <>
      <PageHeader title="Reports & complaints" subtitle="Diner reports about incorrect listing information" />
      <Flash ok={sp(params, "ok")} error={sp(params, "error")} />
      <nav className="tabs" aria-label="Report status">
        <Link href="/admin/reports" aria-current={status === "OPEN" ? "page" : undefined}>
          Open <span className="badge">{open}</span>
        </Link>
        <Link href="/admin/reports?status=RESOLVED" aria-current={status === "RESOLVED" ? "page" : undefined}>
          Resolved <span className="badge">{resolved}</span>
        </Link>
      </nav>
      {reports.length === 0 ? (
        <Empty icon="flag" title={status === "OPEN" ? "No open reports" : "Nothing resolved yet"} />
      ) : (
        <ul className="list card">
          {reports.map((rp) => (
            <li key={rp.id} className="row-between" style={{ alignItems: "flex-start" }}>
              <div className="grow">
                <div className="row-tight">
                  {rp.restaurant ? (
                    <Link href={`/restaurants/${rp.restaurant.id}`}>
                      <strong>{rp.restaurant.name}</strong>
                    </Link>
                  ) : (
                    <strong>General</strong>
                  )}
                  {rp.restaurant ? <StatusBadge status={rp.restaurant.status} /> : null}
                </div>
                <p style={{ margin: "6px 0" }}>{rp.message}</p>
                <small>
                  Reported by {rp.reporter.name} ({rp.reporter.email}) · {fmtDateTime(rp.createdAt)}
                </small>
              </div>
              <div className="row-tight">
                {rp.restaurant ? (
                  <ButtonLink className="btn btn-ghost btn-sm" href={`/admin/restaurants?q=${encodeURIComponent(rp.restaurant.name)}`}>
                    Listing actions
                  </ButtonLink>
                ) : null}
                {rp.status === "OPEN" ? (
                  <form action={resolveReportAction}>
                    <input type="hidden" name="reportId" value={rp.id} />
                    <ConfirmButton className="btn btn-sm">Mark resolved</ConfirmButton>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

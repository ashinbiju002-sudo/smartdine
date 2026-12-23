import { ButtonLink } from "@/components/ButtonLink";
import { prisma } from "@/lib/db";
import { requirePartner } from "@/lib/auth";
import { loadInterior } from "@/lib/interior/load";
import { parseInterior } from "@/lib/interior/schema";
import { InteriorDesigner } from "@/components/interior/InteriorDesigner";
import { PtHead } from "@/components/partner/ui";

export const metadata = { title: "Interior designer · Partner" };

export default async function PartnerInteriorPage() {
  const { restaurant } = await requirePartner();
  const [tables, row] = await Promise.all([
    prisma.restaurantTable.findMany({ where: { restaurantId: restaurant.id }, orderBy: [{ zone: "asc" }, { label: "asc" }] }),
    prisma.restaurantInterior.findUnique({ where: { restaurantId: restaurant.id } }),
  ]);
  const floorTables = tables.map((t) => ({ id: t.id, label: t.label, capacity: t.capacity, zone: t.zone, posX: t.posX, posY: t.posY, active: t.active, shape: t.shape, features: t.features }));
  const interior = await loadInterior(restaurant.id, floorTables, "draft");
  // Normalised JSON so the designer can tell "saved" and "published" apart from its own state.
  const norm = (json: string | null | undefined) => {
    const d = parseInterior(json);
    return d ? JSON.stringify(d) : null;
  };

  return (
    <>
      <PtHead
        title="Interior designer"
        description="Model your real dining room: walls, windows, doors, furniture, décor and lighting. Diners see it after you publish."
        actions={
          <ButtonLink href="/partner/tables" className="btn btn-ghost">
            Arrange tables
          </ButtonLink>
        }
      />
      <InteriorDesigner initial={interior.doc} savedJson={norm(row?.draft)} publishedJson={norm(row?.published)} tables={floorTables} />
    </>
  );
}

import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { sp } from "@/lib/format";
import { onboardRestaurantAction } from "@/app/actions/partner";
import { RestaurantForm } from "@/components/RestaurantForm";
import { Flash } from "@/components/ui";
import { PtHead } from "@/components/partner/ui";

export const metadata = { title: "Register your restaurant" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function OnboardingPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await requireUser(["PARTNER"]);
  const existing = await prisma.restaurant.findFirst({ where: { ownerId: user.id } });
  if (existing) redirect("/partner");
  return (
    <>
      <PtHead title="Register your restaurant" description="Submit your details for admin review. Your listing becomes visible and bookable once approved." />
      <Flash error={sp(params, "error")} />
      <RestaurantForm action={onboardRestaurantAction} submitLabel="Submit for review" />
    </>
  );
}

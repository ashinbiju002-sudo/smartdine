-- SmartDine Pro: a monthly plan for restaurants, paid by Razorpay autopay. Adds only; no existing row changes.
ALTER TABLE "Restaurant" ADD COLUMN "proUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PartnerSubscription" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'created',
    "gatewaySubscriptionId" TEXT NOT NULL,
    "currentEnd" TIMESTAMP(3),
    "cancelAtEnd" BOOLEAN NOT NULL DEFAULT false,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSubscription_gatewaySubscriptionId_key" ON "PartnerSubscription"("gatewaySubscriptionId");

-- CreateIndex
CREATE INDEX "PartnerSubscription_restaurantId_createdAt_idx" ON "PartnerSubscription"("restaurantId", "createdAt");

-- AddForeignKey
ALTER TABLE "PartnerSubscription" ADD CONSTRAINT "PartnerSubscription_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSubscription" ADD CONSTRAINT "PartnerSubscription_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep the new table out of Supabase's public API, like the existing ones.
ALTER TABLE "PartnerSubscription" ENABLE ROW LEVEL SECURITY;

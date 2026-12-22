-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "listedBeforeVerification" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PartnerApplication" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "restaurantId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "designation" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "businessType" TEXT NOT NULL DEFAULT '',
    "addressLine" TEXT NOT NULL DEFAULT '',
    "area" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT '',
    "pincode" TEXT NOT NULL DEFAULT '',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "contactPhone" TEXT NOT NULL DEFAULT '',
    "contactEmail" TEXT NOT NULL DEFAULT '',
    "cuisines" TEXT NOT NULL DEFAULT '',
    "openTime" TEXT NOT NULL DEFAULT '11:00',
    "closeTime" TEXT NOT NULL DEFAULT '23:00',
    "website" TEXT NOT NULL DEFAULT '',
    "notApplicable" TEXT NOT NULL DEFAULT '{}',
    "termsVersion" TEXT,
    "termsAcceptedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "submissions" INTEGER NOT NULL DEFAULT 0,
    "reviewerId" TEXT,
    "decisionNote" TEXT,
    "requestedKinds" TEXT NOT NULL DEFAULT '',
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerDocument" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "expiresOn" TIMESTAMP(3),
    "path" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "remindedDays" INTEGER,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "purgedAt" TIMESTAMP(3),

    CONSTRAINT "PartnerDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationEvent" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "toStatus" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantPhoto" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestaurantPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartnerApplication_ownerId_key" ON "PartnerApplication"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerApplication_restaurantId_key" ON "PartnerApplication"("restaurantId");

-- CreateIndex
CREATE INDEX "PartnerApplication_status_submittedAt_idx" ON "PartnerApplication"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "PartnerDocument_applicationId_idx" ON "PartnerDocument"("applicationId");

-- CreateIndex
CREATE INDEX "PartnerDocument_sha256_idx" ON "PartnerDocument"("sha256");

-- CreateIndex
CREATE INDEX "PartnerDocument_kind_number_idx" ON "PartnerDocument"("kind", "number");

-- CreateIndex
CREATE INDEX "PartnerDocument_expiresOn_idx" ON "PartnerDocument"("expiresOn");

-- CreateIndex
CREATE INDEX "VerificationEvent_applicationId_createdAt_idx" ON "VerificationEvent"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "ContactCode_userId_channel_createdAt_idx" ON "ContactCode"("userId", "channel", "createdAt");

-- CreateIndex
CREATE INDEX "RestaurantPhoto_restaurantId_idx" ON "RestaurantPhoto"("restaurantId");

-- AddForeignKey
ALTER TABLE "PartnerApplication" ADD CONSTRAINT "PartnerApplication_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerApplication" ADD CONSTRAINT "PartnerApplication_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerDocument" ADD CONSTRAINT "PartnerDocument_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "PartnerApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationEvent" ADD CONSTRAINT "VerificationEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "PartnerApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactCode" ADD CONSTRAINT "ContactCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantPhoto" ADD CONSTRAINT "RestaurantPhoto_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Restaurants that were approved before verification existed stay listed, but are not marked as verified.
UPDATE "Restaurant" SET "listedBeforeVerification" = true WHERE "status" = 'APPROVED';

-- A badge can only exist on a listing that is approved.
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_verified_is_approved" CHECK ("verifiedAt" IS NULL OR "status" = 'APPROVED');

-- The history cannot be rewritten, not even by the application.
CREATE FUNCTION "refuse_verification_history_change"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Verification history is append-only';
END $$;
CREATE TRIGGER "VerificationEvent_append_only" BEFORE UPDATE OR DELETE ON "VerificationEvent"
  FOR EACH ROW EXECUTE FUNCTION "refuse_verification_history_change"();

-- Keep the new tables out of Supabase's public API, like the existing ones.
ALTER TABLE "PartnerApplication" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PartnerDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VerificationEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContactCode" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantPhoto" ENABLE ROW LEVEL SECURITY;

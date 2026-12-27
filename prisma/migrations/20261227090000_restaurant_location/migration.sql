-- Exact map pin of a restaurant. Existing rows stay empty: nothing is guessed.
ALTER TABLE "Restaurant" ADD COLUMN "latitude" DOUBLE PRECISION, ADD COLUMN "longitude" DOUBLE PRECISION;

-- Both or neither, and within India (the same range the partner form accepts).
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_location_valid" CHECK (
  ("latitude" IS NULL AND "longitude" IS NULL)
  OR ("latitude" IS NOT NULL AND "longitude" IS NOT NULL AND "latitude" BETWEEN 6 AND 38 AND "longitude" BETWEEN 68 AND 98)
);

-- Pins that partners already placed while applying.
UPDATE "Restaurant" r SET "latitude" = a."latitude", "longitude" = a."longitude"
FROM "PartnerApplication" a
WHERE a."restaurantId" = r."id" AND a."latitude" BETWEEN 6 AND 38 AND a."longitude" BETWEEN 68 AND 98;

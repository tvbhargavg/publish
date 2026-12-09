-- AlterTable
ALTER TABLE "tunnels" ADD COLUMN "share_token" VARCHAR(64);

-- AlterTable
ALTER TABLE "upstream_routes" ADD COLUMN "share_token" VARCHAR(64),
ADD COLUMN "uuid" UUID;

-- Backfill existing rows cleanly without losing user data
UPDATE "upstream_routes" SET "uuid" = gen_random_uuid() WHERE "uuid" IS NULL;

-- Enforce NOT NULL and default for future inserts
ALTER TABLE "upstream_routes" ALTER COLUMN "uuid" SET DEFAULT gen_random_uuid(),
ALTER COLUMN "uuid" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "upstream_routes_uuid_key" ON "upstream_routes"("uuid");

-- CreateTable
CREATE TABLE "upstream_routes" (
    "id" SERIAL NOT NULL,
    "created_by_id" INTEGER,
    "subdomain" VARCHAR(63) NOT NULL,
    "target_url" VARCHAR(512) NOT NULL,
    "preserve_host" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "description" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "upstream_routes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "upstream_routes_subdomain_key" ON "upstream_routes"("subdomain");

-- AddForeignKey
ALTER TABLE "upstream_routes" ADD CONSTRAINT "upstream_routes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

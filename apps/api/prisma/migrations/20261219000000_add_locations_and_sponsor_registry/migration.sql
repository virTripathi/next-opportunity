-- AlterTable
ALTER TABLE "UserProfile" ADD COLUMN     "authorizedCountries" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "preferredLocationsJson" TEXT NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "SearchPreferences" ADD COLUMN     "authorizedCountries" TEXT NOT NULL DEFAULT '[]',
ADD COLUMN     "preferredLocationsJson" TEXT NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "JobScore" ADD COLUMN     "feasibilityData" TEXT;

-- CreateTable
CREATE TABLE "LocationCountry" (
    "iso2" TEXT NOT NULL,
    "iso3" TEXT,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "aliases" TEXT NOT NULL DEFAULT '[]',
    "searchTerms" TEXT NOT NULL,
    "hasPublicSponsorRegister" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "LocationCountry_pkey" PRIMARY KEY ("iso2")
);

-- CreateTable
CREATE TABLE "LocationState" (
    "id" TEXT NOT NULL,
    "countryIso2" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "searchTerms" TEXT NOT NULL,

    CONSTRAINT "LocationState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationCity" (
    "id" TEXT NOT NULL,
    "countryIso2" TEXT NOT NULL,
    "stateId" TEXT,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "population" INTEGER NOT NULL DEFAULT 0,
    "aliases" TEXT NOT NULL DEFAULT '[]',
    "searchTerms" TEXT NOT NULL,

    CONSTRAINT "LocationCity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorEntity" (
    "id" TEXT NOT NULL,
    "countryIso2" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "registryIdentifier" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL,
    "routesJson" TEXT NOT NULL DEFAULT '[]',
    "city" TEXT,
    "metaJson" TEXT NOT NULL DEFAULT '{}',
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SponsorEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsorSyncRun" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "countryIso2" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "recordsProcessed" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "SponsorSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LocationCountry_normalizedName_idx" ON "LocationCountry"("normalizedName");

-- CreateIndex
CREATE INDEX "LocationState_countryIso2_idx" ON "LocationState"("countryIso2");

-- CreateIndex
CREATE INDEX "LocationState_normalizedName_idx" ON "LocationState"("normalizedName");

-- CreateIndex
CREATE INDEX "LocationCity_countryIso2_idx" ON "LocationCity"("countryIso2");

-- CreateIndex
CREATE INDEX "LocationCity_stateId_idx" ON "LocationCity"("stateId");

-- CreateIndex
CREATE INDEX "LocationCity_normalizedName_idx" ON "LocationCity"("normalizedName");

-- CreateIndex
CREATE INDEX "LocationCity_population_idx" ON "LocationCity"("population");

-- CreateIndex
CREATE INDEX "SponsorEntity_countryIso2_normalizedName_idx" ON "SponsorEntity"("countryIso2", "normalizedName");

-- CreateIndex
CREATE INDEX "SponsorEntity_countryIso2_status_idx" ON "SponsorEntity"("countryIso2", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SponsorEntity_countryIso2_sourceId_normalizedName_registryI_key" ON "SponsorEntity"("countryIso2", "sourceId", "normalizedName", "registryIdentifier");

-- CreateIndex
CREATE INDEX "SponsorSyncRun_sourceId_startedAt_idx" ON "SponsorSyncRun"("sourceId", "startedAt");

-- AddForeignKey
ALTER TABLE "LocationState" ADD CONSTRAINT "LocationState_countryIso2_fkey" FOREIGN KEY ("countryIso2") REFERENCES "LocationCountry"("iso2") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationCity" ADD CONSTRAINT "LocationCity_countryIso2_fkey" FOREIGN KEY ("countryIso2") REFERENCES "LocationCountry"("iso2") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationCity" ADD CONSTRAINT "LocationCity_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "LocationState"("id") ON DELETE SET NULL ON UPDATE CASCADE;


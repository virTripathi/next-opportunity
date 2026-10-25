-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "sourceJobId" TEXT,
    "ownerUserId" TEXT,
    "deduplicationKey" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "applyUrl" TEXT,
    "rawSalary" TEXT,
    "company" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "workMode" TEXT,
    "employmentType" TEXT,
    "seniority" TEXT,
    "postedAt" DATETIME,
    "firstSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Job_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Job" ("canonicalUrl", "company", "createdAt", "deduplicationKey", "description", "employmentType", "firstSeenAt", "id", "lastSeenAt", "location", "postedAt", "seniority", "sourceId", "sourceJobId", "title", "updatedAt", "workMode") SELECT "canonicalUrl", "company", "createdAt", "deduplicationKey", "description", "employmentType", "firstSeenAt", "id", "lastSeenAt", "location", "postedAt", "seniority", "sourceId", "sourceJobId", "title", "updatedAt", "workMode" FROM "Job";
DROP TABLE "Job";
ALTER TABLE "new_Job" RENAME TO "Job";
CREATE UNIQUE INDEX "Job_deduplicationKey_key" ON "Job"("deduplicationKey");
CREATE INDEX "Job_sourceId_sourceJobId_idx" ON "Job"("sourceId", "sourceJobId");
CREATE INDEX "Job_deduplicationKey_idx" ON "Job"("deduplicationKey");
CREATE INDEX "Job_ownerUserId_idx" ON "Job"("ownerUserId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

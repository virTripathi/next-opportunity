-- CreateTable
CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "headline" TEXT,
    "bio" TEXT,
    "openToRelocation" BOOLEAN NOT NULL DEFAULT false,
    "relocationLocations" TEXT NOT NULL DEFAULT '[]',
    "needsVisaSponsorship" BOOLEAN NOT NULL DEFAULT false,
    "citizenship" TEXT,
    "targetWorkTypes" TEXT NOT NULL DEFAULT '[]',
    "targetWorkModes" TEXT NOT NULL DEFAULT '[]',
    "targetSeniority" TEXT NOT NULL DEFAULT '[]',
    "targetLocations" TEXT NOT NULL DEFAULT '[]',
    "targetTitles" TEXT NOT NULL DEFAULT '[]',
    "skills" TEXT NOT NULL DEFAULT '[]',
    "excludedCompanies" TEXT NOT NULL DEFAULT '[]',
    "excludedKeywords" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "UserStorageAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountIdentifier" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT true,
    "credentialsEncrypted" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserStorageAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "UserDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "targetRole" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "storageProvider" TEXT NOT NULL DEFAULT 'google_drive',
    "storageKey" TEXT NOT NULL,
    "storageLocation" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER,
    "fileHash" TEXT,
    "webViewUrl" TEXT,
    "storageMetadata" TEXT NOT NULL DEFAULT '{}',
    "extractedText" TEXT,
    "lastSyncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "UserExperience" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'job',
    "title" TEXT NOT NULL,
    "company" TEXT,
    "location" TEXT,
    "workMode" TEXT,
    "employmentType" TEXT,
    "startDate" DATETIME,
    "endDate" DATETIME,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "summary" TEXT,
    "skills" TEXT NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "projectUrl" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserExperience_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserProfile" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_SearchPreferences" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "name" TEXT NOT NULL DEFAULT 'default',
    "targetTitles" TEXT NOT NULL DEFAULT '[]',
    "skills" TEXT NOT NULL DEFAULT '[]',
    "locations" TEXT NOT NULL DEFAULT '[]',
    "workModes" TEXT NOT NULL DEFAULT '[]',
    "seniority" TEXT NOT NULL DEFAULT '[]',
    "excludedCompanies" TEXT NOT NULL DEFAULT '[]',
    "excludedKeywords" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SearchPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserProfile" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_SearchPreferences" ("createdAt", "excludedCompanies", "excludedKeywords", "id", "locations", "name", "seniority", "skills", "targetTitles", "updatedAt", "workModes") SELECT "createdAt", "excludedCompanies", "excludedKeywords", "id", "locations", "name", "seniority", "skills", "targetTitles", "updatedAt", "workModes" FROM "SearchPreferences";
DROP TABLE "SearchPreferences";
ALTER TABLE "new_SearchPreferences" RENAME TO "SearchPreferences";
CREATE INDEX "SearchPreferences_userId_idx" ON "SearchPreferences"("userId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "UserStorageAccount_userId_provider_idx" ON "UserStorageAccount"("userId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "UserStorageAccount_userId_provider_accountIdentifier_key" ON "UserStorageAccount"("userId", "provider", "accountIdentifier");

-- CreateIndex
CREATE INDEX "UserDocument_userId_type_idx" ON "UserDocument"("userId", "type");

-- CreateIndex
CREATE INDEX "UserDocument_storageProvider_storageKey_idx" ON "UserDocument"("storageProvider", "storageKey");

-- CreateIndex
CREATE INDEX "UserExperience_userId_idx" ON "UserExperience"("userId");

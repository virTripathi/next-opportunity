-- AlterTable
ALTER TABLE "JobFeedback" ADD COLUMN "domSnapshot" TEXT;

-- CreateTable
CREATE TABLE "MissedJobReport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "url" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "title" TEXT,
    "message" TEXT,
    "domSnapshot" TEXT,
    "metadata" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REPORTED',
    "prUrl" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MissedJobReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JobApplication" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SAVED',
    "appliedAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JobApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JobApplication_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_JobScore" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "userId" TEXT,
    "coarseScore" REAL,
    "score" REAL NOT NULL,
    "explanation" TEXT NOT NULL,
    "matchedSkills" TEXT NOT NULL DEFAULT '[]',
    "missingSkills" TEXT NOT NULL DEFAULT '[]',
    "verdict" TEXT,
    "suggestedFilename" TEXT,
    "reportMarkdown" TEXT,
    "reportStorageProvider" TEXT,
    "reportStorageKey" TEXT,
    "reportWebViewUrl" TEXT,
    "rankingVersion" TEXT NOT NULL,
    "scoredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobScore_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JobScore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_JobScore" ("coarseScore", "explanation", "id", "jobId", "matchedSkills", "missingSkills", "rankingVersion", "reportMarkdown", "reportStorageKey", "reportStorageProvider", "reportWebViewUrl", "score", "scoredAt", "suggestedFilename", "userId", "verdict") SELECT "coarseScore", "explanation", "id", "jobId", "matchedSkills", "missingSkills", "rankingVersion", "reportMarkdown", "reportStorageKey", "reportStorageProvider", "reportWebViewUrl", "score", "scoredAt", "suggestedFilename", "userId", "verdict" FROM "JobScore";
DROP TABLE "JobScore";
ALTER TABLE "new_JobScore" RENAME TO "JobScore";
CREATE INDEX "JobScore_jobId_idx" ON "JobScore"("jobId");
CREATE INDEX "JobScore_userId_score_idx" ON "JobScore"("userId", "score");
CREATE INDEX "JobScore_score_idx" ON "JobScore"("score");
CREATE UNIQUE INDEX "JobScore_jobId_userId_rankingVersion_key" ON "JobScore"("jobId", "userId", "rankingVersion");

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
    CONSTRAINT "SearchPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_SearchPreferences" ("createdAt", "excludedCompanies", "excludedKeywords", "id", "locations", "name", "seniority", "skills", "targetTitles", "updatedAt", "userId", "workModes") SELECT "createdAt", "excludedCompanies", "excludedKeywords", "id", "locations", "name", "seniority", "skills", "targetTitles", "updatedAt", "userId", "workModes" FROM "SearchPreferences";
DROP TABLE "SearchPreferences";
ALTER TABLE "new_SearchPreferences" RENAME TO "SearchPreferences";
CREATE INDEX "SearchPreferences_userId_idx" ON "SearchPreferences"("userId");

CREATE TABLE "new_UserDocument" (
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
    CONSTRAINT "UserDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_UserDocument" ("createdAt", "extractedText", "fileHash", "fileName", "fileSize", "id", "isPrimary", "lastSyncedAt", "mimeType", "storageKey", "storageLocation", "storageMetadata", "storageProvider", "targetRole", "title", "type", "updatedAt", "userId", "webViewUrl") SELECT "createdAt", "extractedText", "fileHash", "fileName", "fileSize", "id", "isPrimary", "lastSyncedAt", "mimeType", "storageKey", "storageLocation", "storageMetadata", "storageProvider", "targetRole", "title", "type", "updatedAt", "userId", "webViewUrl" FROM "UserDocument";
DROP TABLE "UserDocument";
ALTER TABLE "new_UserDocument" RENAME TO "UserDocument";
CREATE INDEX "UserDocument_userId_type_idx" ON "UserDocument"("userId", "type");
CREATE INDEX "UserDocument_storageProvider_storageKey_idx" ON "UserDocument"("storageProvider", "storageKey");

CREATE TABLE "new_UserExperience" (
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
    CONSTRAINT "UserExperience_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_UserExperience" ("company", "createdAt", "displayOrder", "employmentType", "endDate", "id", "isCurrent", "location", "notes", "projectUrl", "skills", "startDate", "summary", "title", "type", "updatedAt", "userId", "workMode") SELECT "company", "createdAt", "displayOrder", "employmentType", "endDate", "id", "isCurrent", "location", "notes", "projectUrl", "skills", "startDate", "summary", "title", "type", "updatedAt", "userId", "workMode" FROM "UserExperience";
DROP TABLE "UserExperience";
ALTER TABLE "new_UserExperience" RENAME TO "UserExperience";
CREATE INDEX "UserExperience_userId_idx" ON "UserExperience"("userId");

CREATE TABLE "new_UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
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
    "currentCompensation" TEXT,
    "targetCompensation" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserProfile_id_fkey" FOREIGN KEY ("id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_UserProfile" ("bio", "citizenship", "createdAt", "currentCompensation", "excludedCompanies", "excludedKeywords", "headline", "id", "name", "needsVisaSponsorship", "openToRelocation", "relocationLocations", "skills", "targetCompensation", "targetLocations", "targetSeniority", "targetTitles", "targetWorkModes", "targetWorkTypes", "updatedAt") SELECT "bio", "citizenship", "createdAt", "currentCompensation", "excludedCompanies", "excludedKeywords", "headline", "id", "name", "needsVisaSponsorship", "openToRelocation", "relocationLocations", "skills", "targetCompensation", "targetLocations", "targetSeniority", "targetTitles", "targetWorkModes", "targetWorkTypes", "updatedAt" FROM "UserProfile";
DROP TABLE "UserProfile";
ALTER TABLE "new_UserProfile" RENAME TO "UserProfile";

CREATE TABLE "new_UserStorageAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountIdentifier" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT true,
    "credentialsEncrypted" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserStorageAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_UserStorageAccount" ("accountIdentifier", "createdAt", "credentialsEncrypted", "id", "isDefault", "provider", "updatedAt", "userId") SELECT "accountIdentifier", "createdAt", "credentialsEncrypted", "id", "isDefault", "provider", "updatedAt", "userId" FROM "UserStorageAccount";
DROP TABLE "UserStorageAccount";
ALTER TABLE "new_UserStorageAccount" RENAME TO "UserStorageAccount";
CREATE INDEX "UserStorageAccount_userId_provider_idx" ON "UserStorageAccount"("userId", "provider");
CREATE UNIQUE INDEX "UserStorageAccount_userId_provider_accountIdentifier_key" ON "UserStorageAccount"("userId", "provider", "accountIdentifier");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "MissedJobReport_domain_idx" ON "MissedJobReport"("domain");

-- CreateIndex
CREATE INDEX "MissedJobReport_status_idx" ON "MissedJobReport"("status");

-- CreateIndex
CREATE INDEX "MissedJobReport_createdAt_idx" ON "MissedJobReport"("createdAt");

-- CreateIndex
CREATE INDEX "JobApplication_userId_idx" ON "JobApplication"("userId");

-- CreateIndex
CREATE INDEX "JobApplication_jobId_idx" ON "JobApplication"("jobId");

-- CreateIndex
CREATE INDEX "JobApplication_status_idx" ON "JobApplication"("status");

-- CreateIndex
CREATE UNIQUE INDEX "JobApplication_userId_jobId_key" ON "JobApplication"("userId", "jobId");


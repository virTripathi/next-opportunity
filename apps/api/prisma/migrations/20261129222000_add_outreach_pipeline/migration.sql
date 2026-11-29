-- CreateTable
CREATE TABLE "OutreachCampaign" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "jobApplicationId" TEXT NOT NULL,
    "externalJobId" TEXT,
    "searchUrlsJson" TEXT NOT NULL DEFAULT '{}',
    "genericConnectDraft" TEXT,
    "genericXDraft" TEXT,
    "batchDate" TEXT,
    "notifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "OutreachCampaign_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OutreachCampaign_jobApplicationId_fkey" FOREIGN KEY ("jobApplicationId") REFERENCES "JobApplication" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OutreachTarget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "campaignId" TEXT,
    "jobApplicationId" TEXT,
    "platform" TEXT NOT NULL,
    "profileUrl" TEXT NOT NULL,
    "externalHandle" TEXT,
    "fullName" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "headline" TEXT,
    "company" TEXT,
    "roleTitle" TEXT,
    "persona" TEXT,
    "email" TEXT,
    "status" TEXT NOT NULL DEFAULT 'APPLIED',
    "matchConfidence" TEXT NOT NULL DEFAULT 'exact',
    "connectNoteDraft" TEXT,
    "xOutreachDraft" TEXT,
    "referralDraft" TEXT,
    "gmailThreadId" TEXT,
    "lastError" TEXT,
    "connectSentAt" DATETIME,
    "connectedAt" DATETIME,
    "referralNotifiedAt" DATETIME,
    "referralSentAt" DATETIME,
    "repliedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "OutreachTarget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OutreachTarget_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "OutreachCampaign" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "OutreachTarget_jobApplicationId_fkey" FOREIGN KEY ("jobApplicationId") REFERENCES "JobApplication" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GmailProcessedMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "gmailMessageId" TEXT NOT NULL,
    "gmailThreadId" TEXT,
    "category" TEXT NOT NULL,
    "subject" TEXT,
    "sender" TEXT,
    "receivedAt" DATETIME,
    "linkedEntityId" TEXT,
    "summary" TEXT,
    "processedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GmailProcessedMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GmailSyncState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "lastMorningRunAt" DATETIME,
    "lastEveningRunAt" DATETIME,
    "lastMorningStatus" TEXT,
    "lastEveningStatus" TEXT,
    "lastMorningError" TEXT,
    "lastEveningError" TEXT,
    "lastSyncedEmailAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GmailSyncState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "OutreachCampaign_jobApplicationId_key" ON "OutreachCampaign"("jobApplicationId");

-- CreateIndex
CREATE INDEX "OutreachCampaign_userId_batchDate_idx" ON "OutreachCampaign"("userId", "batchDate");

-- CreateIndex
CREATE INDEX "OutreachTarget_userId_status_idx" ON "OutreachTarget"("userId", "status");

-- CreateIndex
CREATE INDEX "OutreachTarget_userId_normalizedName_idx" ON "OutreachTarget"("userId", "normalizedName");

-- CreateIndex
CREATE INDEX "OutreachTarget_jobApplicationId_idx" ON "OutreachTarget"("jobApplicationId");

-- CreateIndex
CREATE UNIQUE INDEX "OutreachTarget_userId_profileUrl_key" ON "OutreachTarget"("userId", "profileUrl");

-- CreateIndex
CREATE INDEX "GmailProcessedMessage_userId_category_idx" ON "GmailProcessedMessage"("userId", "category");

-- CreateIndex
CREATE INDEX "GmailProcessedMessage_gmailThreadId_idx" ON "GmailProcessedMessage"("gmailThreadId");

-- CreateIndex
CREATE UNIQUE INDEX "GmailProcessedMessage_userId_gmailMessageId_key" ON "GmailProcessedMessage"("userId", "gmailMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "GmailSyncState_userId_key" ON "GmailSyncState"("userId");

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "role" TEXT NOT NULL DEFAULT 'user',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "lastLoginIp" TEXT,
    "passwordChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "isRevoked" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" TEXT,
    "ipAddress" TEXT,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL,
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
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserStorageAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountIdentifier" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT true,
    "credentialsEncrypted" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserStorageAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserDocument" (
    "id" TEXT NOT NULL,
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
    "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserExperience" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'job',
    "title" TEXT NOT NULL,
    "company" TEXT,
    "location" TEXT,
    "workMode" TEXT,
    "employmentType" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "summary" TEXT,
    "skills" TEXT NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "projectUrl" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserExperience_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchPreferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL DEFAULT 'default',
    "targetTitles" TEXT NOT NULL DEFAULT '[]',
    "skills" TEXT NOT NULL DEFAULT '[]',
    "locations" TEXT NOT NULL DEFAULT '[]',
    "workModes" TEXT NOT NULL DEFAULT '[]',
    "seniority" TEXT NOT NULL DEFAULT '[]',
    "excludedCompanies" TEXT NOT NULL DEFAULT '[]',
    "excludedKeywords" TEXT NOT NULL DEFAULT '[]',
    "rankingWeights" TEXT NOT NULL DEFAULT '{"experience":0.4,"skills":0.3,"title":0.15,"workMode":0.1,"compensation":0.05}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchPreferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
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
    "postedAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchRun" (
    "id" TEXT NOT NULL,
    "preferencesId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "totalDiscovered" INTEGER NOT NULL DEFAULT 0,
    "totalNew" INTEGER NOT NULL DEFAULT 0,
    "totalDuplicate" INTEGER NOT NULL DEFAULT 0,
    "totalFailed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceRunResult" (
    "id" TEXT NOT NULL,
    "searchRunId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "discovered" INTEGER NOT NULL DEFAULT 0,
    "newJobs" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceRunResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobScore" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "userId" TEXT,
    "coarseScore" DOUBLE PRECISION,
    "score" DOUBLE PRECISION NOT NULL,
    "breakdown" TEXT,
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
    "scoredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobFeedback" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "feedback" TEXT NOT NULL,
    "pageMarkdown" TEXT NOT NULL,
    "domSnapshot" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MissedJobReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "url" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "title" TEXT,
    "message" TEXT,
    "domSnapshot" TEXT,
    "metadata" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REPORTED',
    "prUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MissedJobReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobApplication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SAVED',
    "appliedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachCampaign" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobApplicationId" TEXT NOT NULL,
    "externalJobId" TEXT,
    "searchUrlsJson" TEXT NOT NULL DEFAULT '{}',
    "genericConnectDraft" TEXT,
    "genericXDraft" TEXT,
    "batchDate" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachTarget" (
    "id" TEXT NOT NULL,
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
    "connectSentAt" TIMESTAMP(3),
    "connectedAt" TIMESTAMP(3),
    "referralNotifiedAt" TIMESTAMP(3),
    "referralSentAt" TIMESTAMP(3),
    "repliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NetworkConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'linkedin',
    "profileUrl" TEXT NOT NULL,
    "externalHandle" TEXT,
    "fullName" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "headline" TEXT,
    "company" TEXT,
    "normalizedCompany" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NetworkConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GmailProcessedMessage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gmailMessageId" TEXT NOT NULL,
    "gmailThreadId" TEXT,
    "category" TEXT NOT NULL,
    "subject" TEXT,
    "sender" TEXT,
    "receivedAt" TIMESTAMP(3),
    "linkedEntityId" TEXT,
    "summary" TEXT,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GmailProcessedMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GmailSyncState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastMorningRunAt" TIMESTAMP(3),
    "lastEveningRunAt" TIMESTAMP(3),
    "lastMorningStatus" TEXT,
    "lastEveningStatus" TEXT,
    "lastMorningError" TEXT,
    "lastEveningError" TEXT,
    "lastSyncedEmailAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GmailSyncState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_JobToSourceRunResult" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_JobToSourceRunResult_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- CreateIndex
CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");

-- CreateIndex
CREATE INDEX "AuthSession_userId_idx" ON "AuthSession"("userId");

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

-- CreateIndex
CREATE INDEX "SearchPreferences_userId_idx" ON "SearchPreferences"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Job_deduplicationKey_key" ON "Job"("deduplicationKey");

-- CreateIndex
CREATE INDEX "Job_sourceId_sourceJobId_idx" ON "Job"("sourceId", "sourceJobId");

-- CreateIndex
CREATE INDEX "Job_deduplicationKey_idx" ON "Job"("deduplicationKey");

-- CreateIndex
CREATE INDEX "Job_ownerUserId_idx" ON "Job"("ownerUserId");

-- CreateIndex
CREATE INDEX "SearchRun_preferencesId_idx" ON "SearchRun"("preferencesId");

-- CreateIndex
CREATE INDEX "SearchRun_status_idx" ON "SearchRun"("status");

-- CreateIndex
CREATE INDEX "SourceRunResult_searchRunId_idx" ON "SourceRunResult"("searchRunId");

-- CreateIndex
CREATE INDEX "SourceRunResult_sourceId_idx" ON "SourceRunResult"("sourceId");

-- CreateIndex
CREATE INDEX "JobScore_jobId_idx" ON "JobScore"("jobId");

-- CreateIndex
CREATE INDEX "JobScore_userId_score_idx" ON "JobScore"("userId", "score");

-- CreateIndex
CREATE INDEX "JobScore_score_idx" ON "JobScore"("score");

-- CreateIndex
CREATE UNIQUE INDEX "JobScore_jobId_userId_rankingVersion_key" ON "JobScore"("jobId", "userId", "rankingVersion");

-- CreateIndex
CREATE INDEX "JobFeedback_userId_idx" ON "JobFeedback"("userId");

-- CreateIndex
CREATE INDEX "JobFeedback_jobId_idx" ON "JobFeedback"("jobId");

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
CREATE INDEX "NetworkConnection_userId_normalizedCompany_idx" ON "NetworkConnection"("userId", "normalizedCompany");

-- CreateIndex
CREATE INDEX "NetworkConnection_userId_normalizedName_idx" ON "NetworkConnection"("userId", "normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "NetworkConnection_userId_profileUrl_key" ON "NetworkConnection"("userId", "profileUrl");

-- CreateIndex
CREATE INDEX "GmailProcessedMessage_userId_category_idx" ON "GmailProcessedMessage"("userId", "category");

-- CreateIndex
CREATE INDEX "GmailProcessedMessage_gmailThreadId_idx" ON "GmailProcessedMessage"("gmailThreadId");

-- CreateIndex
CREATE UNIQUE INDEX "GmailProcessedMessage_userId_gmailMessageId_key" ON "GmailProcessedMessage"("userId", "gmailMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "GmailSyncState_userId_key" ON "GmailSyncState"("userId");

-- CreateIndex
CREATE INDEX "_JobToSourceRunResult_B_index" ON "_JobToSourceRunResult"("B");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_id_fkey" FOREIGN KEY ("id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStorageAccount" ADD CONSTRAINT "UserStorageAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserDocument" ADD CONSTRAINT "UserDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserExperience" ADD CONSTRAINT "UserExperience_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchPreferences" ADD CONSTRAINT "SearchPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchRun" ADD CONSTRAINT "SearchRun_preferencesId_fkey" FOREIGN KEY ("preferencesId") REFERENCES "SearchPreferences"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceRunResult" ADD CONSTRAINT "SourceRunResult_searchRunId_fkey" FOREIGN KEY ("searchRunId") REFERENCES "SearchRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobScore" ADD CONSTRAINT "JobScore_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobScore" ADD CONSTRAINT "JobScore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobFeedback" ADD CONSTRAINT "JobFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobFeedback" ADD CONSTRAINT "JobFeedback_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissedJobReport" ADD CONSTRAINT "MissedJobReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobApplication" ADD CONSTRAINT "JobApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobApplication" ADD CONSTRAINT "JobApplication_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachCampaign" ADD CONSTRAINT "OutreachCampaign_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachCampaign" ADD CONSTRAINT "OutreachCampaign_jobApplicationId_fkey" FOREIGN KEY ("jobApplicationId") REFERENCES "JobApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachTarget" ADD CONSTRAINT "OutreachTarget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachTarget" ADD CONSTRAINT "OutreachTarget_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "OutreachCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachTarget" ADD CONSTRAINT "OutreachTarget_jobApplicationId_fkey" FOREIGN KEY ("jobApplicationId") REFERENCES "JobApplication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NetworkConnection" ADD CONSTRAINT "NetworkConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GmailProcessedMessage" ADD CONSTRAINT "GmailProcessedMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GmailSyncState" ADD CONSTRAINT "GmailSyncState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JobToSourceRunResult" ADD CONSTRAINT "_JobToSourceRunResult_A_fkey" FOREIGN KEY ("A") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_JobToSourceRunResult" ADD CONSTRAINT "_JobToSourceRunResult_B_fkey" FOREIGN KEY ("B") REFERENCES "SourceRunResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;


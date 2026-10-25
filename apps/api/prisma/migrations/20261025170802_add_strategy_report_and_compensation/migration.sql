-- AlterTable
ALTER TABLE "JobScore" ADD COLUMN "reportMarkdown" TEXT;
ALTER TABLE "JobScore" ADD COLUMN "reportStorageKey" TEXT;
ALTER TABLE "JobScore" ADD COLUMN "reportStorageProvider" TEXT;
ALTER TABLE "JobScore" ADD COLUMN "reportWebViewUrl" TEXT;
ALTER TABLE "JobScore" ADD COLUMN "suggestedFilename" TEXT;
ALTER TABLE "JobScore" ADD COLUMN "verdict" TEXT;

-- AlterTable
ALTER TABLE "UserProfile" ADD COLUMN "currentCompensation" TEXT;
ALTER TABLE "UserProfile" ADD COLUMN "targetCompensation" TEXT;

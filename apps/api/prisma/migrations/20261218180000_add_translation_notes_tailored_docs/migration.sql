-- CreateTable
CREATE TABLE "JobTranslation" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "targetLang" TEXT NOT NULL DEFAULT 'en',
    "sourceHash" TEXT NOT NULL,
    "detectedLang" TEXT,
    "translatedText" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobTranslation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobNote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobTailoredDocument" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "contentJson" TEXT NOT NULL,
    "contentMarkdown" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobTailoredDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobTranslation_jobId_idx" ON "JobTranslation"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "JobTranslation_jobId_targetLang_key" ON "JobTranslation"("jobId", "targetLang");

-- CreateIndex
CREATE INDEX "JobNote_userId_jobId_createdAt_idx" ON "JobNote"("userId", "jobId", "createdAt");

-- CreateIndex
CREATE INDEX "JobTailoredDocument_userId_jobId_idx" ON "JobTailoredDocument"("userId", "jobId");

-- CreateIndex
CREATE UNIQUE INDEX "JobTailoredDocument_userId_jobId_kind_language_key" ON "JobTailoredDocument"("userId", "jobId", "kind", "language");

-- AddForeignKey
ALTER TABLE "JobTranslation" ADD CONSTRAINT "JobTranslation_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobNote" ADD CONSTRAINT "JobNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobNote" ADD CONSTRAINT "JobNote_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobTailoredDocument" ADD CONSTRAINT "JobTailoredDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobTailoredDocument" ADD CONSTRAINT "JobTailoredDocument_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill existing non-empty JobApplication.notes into JobNote
INSERT INTO "JobNote" ("id", "userId", "jobId", "content", "createdAt", "updatedAt")
SELECT
    gen_random_uuid()::text,
    "userId",
    "jobId",
    btrim("notes"),
    "createdAt",
    "updatedAt"
FROM "JobApplication"
WHERE "notes" IS NOT NULL
  AND btrim("notes") <> '';

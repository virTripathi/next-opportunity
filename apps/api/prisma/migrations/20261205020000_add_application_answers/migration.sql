-- CreateTable
CREATE TABLE "ApplicationAnswer" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "normalizedQuestion" TEXT NOT NULL,
    "questionText" TEXT NOT NULL,
    "canonicalSlot" TEXT,
    "answerText" TEXT NOT NULL,
    "answerFormat" TEXT NOT NULL DEFAULT 'text',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "jobTitle" TEXT,
    "company" TEXT,
    "usageCount" INTEGER NOT NULL DEFAULT 1,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationAnswer_userId_normalizedQuestion_key" ON "ApplicationAnswer"("userId", "normalizedQuestion");

-- CreateIndex
CREATE INDEX "ApplicationAnswer_userId_updatedAt_idx" ON "ApplicationAnswer"("userId", "updatedAt");

-- AddForeignKey
ALTER TABLE "ApplicationAnswer" ADD CONSTRAINT "ApplicationAnswer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

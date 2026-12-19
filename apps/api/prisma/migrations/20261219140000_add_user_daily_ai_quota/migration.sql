-- CreateTable
CREATE TABLE "UserDailyAiQuota" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "rankingCallsUsed" INTEGER NOT NULL DEFAULT 0,
    "rankingHighMatchCount" INTEGER NOT NULL DEFAULT 0,
    "outreachCallsUsed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserDailyAiQuota_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserDailyAiQuota_dateKey_idx" ON "UserDailyAiQuota"("dateKey");

-- CreateIndex
CREATE UNIQUE INDEX "UserDailyAiQuota_userId_dateKey_key" ON "UserDailyAiQuota"("userId", "dateKey");

-- AddForeignKey
ALTER TABLE "UserDailyAiQuota" ADD CONSTRAINT "UserDailyAiQuota_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

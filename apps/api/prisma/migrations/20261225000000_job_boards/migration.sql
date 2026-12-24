-- CreateTable
CREATE TABLE "JobBoard" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "company" TEXT,
    "nextCheck" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedAt" TIMESTAMP(3),
    "missing" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,

    CONSTRAINT "JobBoard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardPosting" (
    "boardId" TEXT NOT NULL,
    "sourceJobId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3),
    "payload" JSONB NOT NULL,

    CONSTRAINT "BoardPosting_pkey" PRIMARY KEY ("boardId","sourceJobId")
);

-- CreateTable
CREATE TABLE "BoardDiscoveryRun" (
    "feed" TEXT NOT NULL,
    "nextCheck" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSuccess" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "BoardDiscoveryRun_pkey" PRIMARY KEY ("feed")
);

-- CreateIndex
CREATE INDEX "JobBoard_sourceId_nextCheck_idx" ON "JobBoard"("sourceId", "nextCheck");

-- CreateIndex
CREATE INDEX "BoardPosting_postedAt_idx" ON "BoardPosting"("postedAt");

-- AddForeignKey
ALTER TABLE "BoardPosting" ADD CONSTRAINT "BoardPosting_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "JobBoard"("id") ON DELETE CASCADE ON UPDATE CASCADE;


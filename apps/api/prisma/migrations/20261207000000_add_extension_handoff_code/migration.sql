-- CreateTable
CREATE TABLE "ExtensionHandoffCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExtensionHandoffCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExtensionHandoffCode_codeHash_key" ON "ExtensionHandoffCode"("codeHash");

-- CreateIndex
CREATE INDEX "ExtensionHandoffCode_userId_idx" ON "ExtensionHandoffCode"("userId");

-- CreateIndex
CREATE INDEX "ExtensionHandoffCode_expiresAt_idx" ON "ExtensionHandoffCode"("expiresAt");

-- AddForeignKey
ALTER TABLE "ExtensionHandoffCode" ADD CONSTRAINT "ExtensionHandoffCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

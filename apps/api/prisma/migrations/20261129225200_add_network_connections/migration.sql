-- CreateTable
CREATE TABLE "NetworkConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'linkedin',
    "profileUrl" TEXT NOT NULL,
    "externalHandle" TEXT,
    "fullName" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "headline" TEXT,
    "company" TEXT,
    "normalizedCompany" TEXT,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "NetworkConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "NetworkConnection_userId_normalizedCompany_idx" ON "NetworkConnection"("userId", "normalizedCompany");

-- CreateIndex
CREATE INDEX "NetworkConnection_userId_normalizedName_idx" ON "NetworkConnection"("userId", "normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "NetworkConnection_userId_profileUrl_key" ON "NetworkConnection"("userId", "profileUrl");

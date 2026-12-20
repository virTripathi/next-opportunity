ALTER TABLE "UserStorageAccount"
  ADD COLUMN "gmailAuthorizedAt" TIMESTAMP(3),
  ADD COLUMN "gmailAuthorizationExpiresAt" TIMESTAMP(3),
  ADD COLUMN "gmailReconnectRequired" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "GmailReminder" (
  "id" TEXT PRIMARY KEY,
  "accountId" TEXT NOT NULL REFERENCES "UserStorageAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "authorizedAt" TIMESTAMP(3) NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "provider" TEXT,
  "messageId" TEXT,
  "acceptedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "lastError" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "GmailReminder_accountId_authorizedAt_key" ON "GmailReminder"("accountId","authorizedAt");
CREATE INDEX "GmailReminder_state_dueAt_idx" ON "GmailReminder"("state","dueAt");
CREATE TABLE "OpenAiFallbackUsage" (
  "day" TEXT PRIMARY KEY,
  "attempts" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "MailSuppression" (
  "address" TEXT PRIMARY KEY,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

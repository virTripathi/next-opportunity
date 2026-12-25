ALTER TABLE "JobScore" ADD COLUMN IF NOT EXISTS "inputHash" TEXT;

CREATE TABLE IF NOT EXISTS "LlmProviderState" (
    "provider" TEXT NOT NULL,
    "cooldownUntil" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LlmProviderState_pkey" PRIMARY KEY ("provider")
);

-- Drop markdown report & file-storage columns and replace with structured JSON reportData
ALTER TABLE "JobScore"
DROP COLUMN IF EXISTS "suggestedFilename",
DROP COLUMN IF EXISTS "reportMarkdown",
DROP COLUMN IF EXISTS "reportStorageProvider",
DROP COLUMN IF EXISTS "reportStorageKey",
DROP COLUMN IF EXISTS "reportWebViewUrl",
ADD COLUMN "reportData" TEXT;

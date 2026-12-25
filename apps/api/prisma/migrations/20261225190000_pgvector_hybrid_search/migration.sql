-- Enable pgvector (Supabase supports v0.7+ with halfvec & HNSW)
CREATE EXTENSION IF NOT EXISTS vector;

-- Job hybrid search columns (halfvec(768) uses 50% less RAM/disk than vector(768))
ALTER TABLE "Job"
  ADD COLUMN IF NOT EXISTS "embedding" halfvec(768),
  ADD COLUMN IF NOT EXISTS "embeddingModel" TEXT,
  ADD COLUMN IF NOT EXISTS "embeddingHash" TEXT;

ALTER TABLE "Job"
  ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce("company", '')), 'B') ||
    setweight(to_tsvector('english', coalesce("description", '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS "Job_searchVector_idx"
  ON "Job" USING GIN ("searchVector");

CREATE INDEX IF NOT EXISTS "Job_embedding_hnsw_idx"
  ON "Job" USING hnsw ("embedding" halfvec_cosine_ops);

-- Semantic Q&A recall columns for Autofill
ALTER TABLE "ApplicationAnswer"
  ADD COLUMN IF NOT EXISTS "embedding" halfvec(768),
  ADD COLUMN IF NOT EXISTS "embeddingModel" TEXT,
  ADD COLUMN IF NOT EXISTS "embeddingHash" TEXT;

CREATE INDEX IF NOT EXISTS "ApplicationAnswer_embedding_hnsw_idx"
  ON "ApplicationAnswer" USING hnsw ("embedding" halfvec_cosine_ops);


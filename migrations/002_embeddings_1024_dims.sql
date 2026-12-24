-- Embeddings move from 1536 to 1024 dimensions so the provider is a config choice: 1024 is
-- what Cloudflare Workers AI's bge-m3 returns natively, and OpenAI's text-embedding-3-small
-- (via OpenRouter) can return it too when asked. Stored rows are only a cache of the taxonomy
-- labels, so they are cleared here and rebuilt by re-running the backfill job.
DROP INDEX IF EXISTS idx_expertise_embeddings_cosine;

TRUNCATE expertise_embeddings;

ALTER TABLE expertise_embeddings ALTER COLUMN embedding TYPE VECTOR(1024);

CREATE INDEX IF NOT EXISTS idx_expertise_embeddings_cosine
  ON expertise_embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists = 10);

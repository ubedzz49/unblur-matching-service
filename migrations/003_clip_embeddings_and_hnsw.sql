-- Answer clips are found by meaning, but only within the same subject. subject_keys holds the
-- clip's expertise type ids ("type:<uuid>") and subject names ("subject:maths"); a search
-- matches any shared key (GIN, &&) and ranks by cosine distance (HNSW).
CREATE TABLE IF NOT EXISTS clip_embeddings (
  clip_id UUID PRIMARY KEY,
  subject_keys TEXT[] NOT NULL,
  embedding VECTOR(1024) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_clip_embeddings_subjects ON clip_embeddings USING gin (subject_keys);
CREATE INDEX IF NOT EXISTS idx_clip_embeddings_hnsw ON clip_embeddings USING hnsw (embedding vector_cosine_ops);

-- ivfflat with 10 lists searches only one list by default, so on a table of a few hundred
-- rows it misses close neighbours. HNSW needs no training data and keeps recall high at
-- this size, and it stays correct as rows are added (ivfflat's lists were fixed at build time).
DROP INDEX IF EXISTS idx_expertise_embeddings_cosine;
CREATE INDEX IF NOT EXISTS idx_expertise_embeddings_hnsw ON expertise_embeddings USING hnsw (embedding vector_cosine_ops);

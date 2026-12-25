import { Pool } from "pg";

export interface ClipMatch {
  clipId: string;
  similarity: number;
}

// The search index for answer clips. Clip content lives in ai-notes-service; this only keeps
// what is needed to find one: its subject keys and the embedding of its title, summary and doubt.
export interface ClipIndex {
  upsert(clipId: string, subjectKeys: string[], embedding: number[]): Promise<void>;
  remove(clipId: string): Promise<void>;
  // closest clips sharing at least one subject key, most similar first
  search(subjectKeys: string[], embedding: number[], limit: number): Promise<ClipMatch[]>;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

// test-only
export class InMemoryClipIndex implements ClipIndex {
  private rows = new Map<string, { keys: string[]; embedding: number[] }>();

  async upsert(clipId: string, subjectKeys: string[], embedding: number[]) {
    this.rows.set(clipId, { keys: subjectKeys, embedding });
  }

  async remove(clipId: string) {
    this.rows.delete(clipId);
  }

  async search(subjectKeys: string[], embedding: number[], limit: number): Promise<ClipMatch[]> {
    const wanted = new Set(subjectKeys);
    return [...this.rows.entries()]
      .filter(([, r]) => r.keys.some((k) => wanted.has(k)))
      .map(([clipId, r]) => ({ clipId, similarity: cosine(embedding, r.embedding) }))
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);
  }
}

const vector = (e: number[]) => `[${e.join(",")}]`;

export class PostgresClipIndex implements ClipIndex {
  constructor(private readonly pool: Pool) {}

  async upsert(clipId: string, subjectKeys: string[], embedding: number[]) {
    await this.pool.query(
      `INSERT INTO clip_embeddings (clip_id, subject_keys, embedding) VALUES ($1, $2, $3)
       ON CONFLICT (clip_id) DO UPDATE SET subject_keys = $2, embedding = $3, updated_at = now()`,
      [clipId, subjectKeys, vector(embedding)],
    );
  }

  async remove(clipId: string) {
    await this.pool.query(`DELETE FROM clip_embeddings WHERE clip_id = $1`, [clipId]);
  }

  async search(subjectKeys: string[], embedding: number[], limit: number): Promise<ClipMatch[]> {
    const { rows } = await this.pool.query<{ clip_id: string; similarity: number }>(
      `SELECT clip_id, 1 - (embedding <=> $2) AS similarity
       FROM clip_embeddings
       WHERE subject_keys && $1::text[]
       ORDER BY embedding <=> $2
       LIMIT $3`,
      [subjectKeys, vector(embedding), limit],
    );
    return rows.map((r) => ({ clipId: r.clip_id, similarity: Number(r.similarity) }));
  }
}

import { EmbeddingRepository, RelatedExpertise } from "./repository.js";

const TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 2000;

// Decorator: nearest neighbours of a taxonomy level, kept in memory. Every feed load asks for the
// related levels of the reader's expertise, and the answer only changes when the taxonomy is
// re-embedded, which clears the cache here. Each instance keeps its own copy; the short TTL
// bounds how stale another instance can be.
export class CachedEmbeddingRepository implements EmbeddingRepository {
  private related = new Map<string, { value: RelatedExpertise[]; expiresAt: number }>();
  private nodes = new Map<string, { value: { expertiseTypeId: string; label: string } | null; expiresAt: number }>();

  constructor(
    private readonly inner: EmbeddingRepository,
    private readonly now: () => number = Date.now,
  ) {}

  async findRelated(expertiseLevelId: string, limit: number): Promise<RelatedExpertise[]> {
    const key = `${expertiseLevelId}:${limit}`;
    const hit = this.related.get(key);
    if (hit && hit.expiresAt > this.now()) return hit.value;
    const value = await this.inner.findRelated(expertiseLevelId, limit);
    this.remember(this.related, key, value);
    return value;
  }

  async getNode(expertiseLevelId: string) {
    const hit = this.nodes.get(expertiseLevelId);
    if (hit && hit.expiresAt > this.now()) return hit.value;
    const value = await this.inner.getNode(expertiseLevelId);
    this.remember(this.nodes, expertiseLevelId, value);
    return value;
  }

  // a fresh query vector each time, nothing to reuse
  findNearestByEmbedding(embedding: number[], limit: number) {
    return this.inner.findNearestByEmbedding(embedding, limit);
  }

  async upsert(expertiseLevelId: string, expertiseTypeId: string, label: string, embedding: number[]) {
    await this.inner.upsert(expertiseLevelId, expertiseTypeId, label, embedding);
    this.clear();
  }

  async deleteAllExcept(keepLevelIds: string[]) {
    const removed = await this.inner.deleteAllExcept(keepLevelIds);
    this.clear();
    return removed;
  }

  private remember<V>(map: Map<string, { value: V; expiresAt: number }>, key: string, value: V) {
    // oldest first: a Map keeps insertion order, so dropping the first entry bounds memory
    if (map.size >= MAX_ENTRIES) map.delete(map.keys().next().value!);
    map.set(key, { value, expiresAt: this.now() + TTL_MS });
  }

  private clear() {
    this.related.clear();
    this.nodes.clear();
  }
}

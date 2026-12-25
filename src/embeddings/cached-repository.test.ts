import { describe, expect, it, vi } from "vitest";
import { InMemoryEmbeddingRepository } from "./repository.js";
import { CachedEmbeddingRepository } from "./cached-repository.js";

describe("CachedEmbeddingRepository", () => {
  async function setup() {
    const inner = new InMemoryEmbeddingRepository();
    await inner.upsert("a", "t1", "Maths — Class 12", [1, 0]);
    await inner.upsert("b", "t1", "Maths — Class 11", [0.9, 0.1]);
    let now = 0;
    const cached = new CachedEmbeddingRepository(inner, () => now);
    const spy = vi.spyOn(inner, "findRelated");
    return { inner, cached, spy, advance: (ms: number) => (now += ms) };
  }

  it("answers repeat lookups from memory until the TTL passes", async () => {
    const { cached, spy, advance } = await setup();
    await cached.findRelated("a", 5);
    await cached.findRelated("a", 5);
    expect(spy).toHaveBeenCalledTimes(1);
    advance(11 * 60 * 1000);
    await cached.findRelated("a", 5);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("forgets everything when the taxonomy is re-embedded", async () => {
    const { cached, spy } = await setup();
    expect((await cached.findRelated("a", 5)).map((r) => r.expertiseLevelId)).toEqual(["b"]);
    await cached.upsert("c", "t1", "Maths — Class 10", [1, 0]);
    expect((await cached.findRelated("a", 5)).map((r) => r.expertiseLevelId)).toContain("c");
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

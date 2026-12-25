import { describe, expect, it } from "vitest";
import { FallbackReranker, Reranker, fallbackRerankConfigFromEnv } from "./llm-reranker.js";
import { Fallback } from "../fallback.js";
import { RelatedExpertise } from "../embeddings/repository.js";

const item = (id: string): RelatedExpertise => ({ expertiseLevelId: id, expertiseTypeId: "t", label: id, similarity: 0.5 });

describe("FallbackReranker", () => {
  it("uses the fallback model when the primary fails", async () => {
    const primary: Reranker = { rerank: async () => { throw new Error("429"); } };
    const fallback: Reranker = { rerank: async (_q, c) => [...c].reverse() };
    const r = new FallbackReranker(new Fallback(primary, fallback));
    expect((await r.rerank("q", [item("a"), item("b")], 2)).map((x) => x.expertiseLevelId)).toEqual(["b", "a"]);
  });
});

describe("fallbackRerankConfigFromEnv", () => {
  const primary = { url: "https://cf", model: "@cf/openai/gpt-oss-20b", apiKey: "k", maxTokens: 4096 };

  it("is off without a primary, a fallback URL or a fallback model", () => {
    expect(fallbackRerankConfigFromEnv(null, { LLM_FALLBACK_API_URL: "http://o", SUGGEST_RERANK_FALLBACK_MODEL: "m" })).toBeNull();
    expect(fallbackRerankConfigFromEnv(primary, { SUGGEST_RERANK_FALLBACK_MODEL: "m" })).toBeNull();
    expect(fallbackRerankConfigFromEnv(primary, { LLM_FALLBACK_API_URL: "http://o" })).toBeNull();
  });

  it("keeps the primary's token cap and defaults the key", () => {
    expect(fallbackRerankConfigFromEnv(primary, { LLM_FALLBACK_API_URL: "http://o", SUGGEST_RERANK_FALLBACK_MODEL: "qwen2.5:3b" })).toEqual({
      url: "http://o", model: "qwen2.5:3b", apiKey: "none", maxTokens: 4096,
    });
  });
});

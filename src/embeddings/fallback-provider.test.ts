import { describe, expect, it } from "vitest";
import { EmbeddingProvider } from "./provider.js";
import { FallbackEmbeddingProvider, fallbackEmbeddingsConfigFromEnv } from "./fallback-provider.js";
import { Fallback } from "../fallback.js";

class Stub implements EmbeddingProvider {
  calls = 0;
  constructor(private readonly result: number[] | Error) {}
  async embed(): Promise<number[]> {
    this.calls++;
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
}

describe("FallbackEmbeddingProvider", () => {
  it("uses the primary while it works, then the fallback when it fails", async () => {
    const primary = new Stub([1, 0]);
    const fallback = new Stub([0, 1]);
    expect(await new FallbackEmbeddingProvider(new Fallback(primary, fallback)).embed("x")).toEqual([1, 0]);
    const broken = new FallbackEmbeddingProvider(new Fallback<EmbeddingProvider>(new Stub(new Error("429")), fallback));
    expect(await broken.embed("x")).toEqual([0, 1]);
  });
});

describe("fallbackEmbeddingsConfigFromEnv", () => {
  it("is off unless a fallback URL is set", () => {
    expect(fallbackEmbeddingsConfigFromEnv({})).toBeNull();
  });

  it("reads the fallback model and defaults the key", () => {
    expect(
      fallbackEmbeddingsConfigFromEnv({ EMBEDDINGS_FALLBACK_API_URL: "http://ollama:11434/v1/embeddings", EMBEDDINGS_FALLBACK_MODEL: "bge-m3" }),
    ).toEqual({ url: "http://ollama:11434/v1/embeddings", model: "bge-m3", apiKey: "none" });
  });
});

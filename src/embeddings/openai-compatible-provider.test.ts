import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_EMBEDDINGS_MODEL,
  DEFAULT_EMBEDDINGS_URL,
  EMBEDDING_DIMENSIONS,
  OpenAICompatibleEmbeddingProvider,
  embeddingsConfigFromEnv,
} from "./openai-compatible-provider.js";

const config = { url: "https://example.test/v1/embeddings", model: "@cf/baai/bge-m3", apiKey: "test-key" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("embeddingsConfigFromEnv", () => {
  it("defaults to OpenRouter and still accepts the old OPENROUTER_API_KEY", () => {
    expect(embeddingsConfigFromEnv({ OPENROUTER_API_KEY: "k" })).toEqual({
      url: DEFAULT_EMBEDDINGS_URL,
      model: DEFAULT_EMBEDDINGS_MODEL,
      apiKey: "k",
    });
  });

  it("uses the configured provider when set, preferring EMBEDDINGS_API_KEY", () => {
    expect(
      embeddingsConfigFromEnv({
        EMBEDDINGS_API_URL: config.url,
        EMBEDDINGS_MODEL: config.model,
        EMBEDDINGS_API_KEY: "new",
        OPENROUTER_API_KEY: "old",
      }),
    ).toEqual({ ...config, apiKey: "new" });
  });

  it("throws when no key is set at all", () => {
    expect(() => embeddingsConfigFromEnv({})).toThrow("EMBEDDINGS_API_KEY is not set");
  });

  it("treats an empty key as missing", () => {
    expect(() => embeddingsConfigFromEnv({ EMBEDDINGS_API_KEY: "" })).toThrow();
  });
});

describe("OpenAICompatibleEmbeddingProvider", () => {
  it("sends model, input, dimensions and the bearer key, and returns the vector", async () => {
    const vector = new Array(EMBEDDING_DIMENSIONS).fill(0.5);
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ data: [{ embedding: vector }] }));
    const provider = new OpenAICompatibleEmbeddingProvider(config, fetchFn as unknown as typeof fetch);

    await expect(provider.embed("Mathematics — Engineering")).resolves.toEqual(vector);

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(config.url);
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(JSON.parse(init.body)).toEqual({
      model: config.model,
      input: "Mathematics — Engineering",
      dimensions: EMBEDDING_DIMENSIONS,
    });
  });

  it("rejects a vector of the wrong size instead of writing it", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ data: [{ embedding: [0.1, 0.2] }] }));
    const provider = new OpenAICompatibleEmbeddingProvider(config, fetchFn as unknown as typeof fetch);
    await expect(provider.embed("x")).rejects.toThrow("has 2 dimensions");
  });

  it("surfaces the provider's status on a failed call", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response("rate limited", { status: 429 }));
    const provider = new OpenAICompatibleEmbeddingProvider(config, fetchFn as unknown as typeof fetch);
    await expect(provider.embed("x")).rejects.toThrow("status 429");
  });

  it("fails clearly on a malformed success body", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ result: "ok" }));
    const provider = new OpenAICompatibleEmbeddingProvider(config, fetchFn as unknown as typeof fetch);
    await expect(provider.embed("x")).rejects.toThrow("no data[0].embedding");
  });
});

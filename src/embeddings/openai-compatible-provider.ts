import { EmbeddingProvider } from "./provider.js";

// Any provider that speaks the OpenAI-style POST /embeddings shape works here (OpenRouter,
// Cloudflare Workers AI, OpenAI itself). Which one is picked is purely config, so switching
// providers never needs a code change.
export const DEFAULT_EMBEDDINGS_URL = "https://openrouter.ai/api/v1/embeddings";
export const DEFAULT_EMBEDDINGS_MODEL = "openai/text-embedding-3-small";

// Must match the VECTOR(n) size of expertise_embeddings.embedding (see migrations). Every
// call asks the provider for exactly this many dimensions, and a reply of any other size is
// rejected rather than written, since pgvector would refuse it anyway with a less clear error.
export const EMBEDDING_DIMENSIONS = 1024;

export interface EmbeddingsConfig {
  url: string;
  model: string;
  apiKey: string;
}

export function embeddingsConfigFromEnv(env: NodeJS.ProcessEnv = process.env): EmbeddingsConfig {
  // OPENROUTER_API_KEY is still accepted so existing deployments keep working unchanged
  const apiKey = env.EMBEDDINGS_API_KEY || env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("EMBEDDINGS_API_KEY is not set");
  return {
    url: env.EMBEDDINGS_API_URL || DEFAULT_EMBEDDINGS_URL,
    model: env.EMBEDDINGS_MODEL || DEFAULT_EMBEDDINGS_MODEL,
    apiKey,
  };
}

export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  constructor(
    private readonly config: EmbeddingsConfig = embeddingsConfigFromEnv(),
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async embed(text: string): Promise<number[]> {
    const res = await this.fetchFn(this.config.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: this.config.model, input: text, dimensions: EMBEDDING_DIMENSIONS }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`embedding request failed with status ${res.status}: ${body.slice(0, 300)}`);
    }

    const data = (await res.json()) as { data?: { embedding?: number[] }[] };
    const embedding = data.data?.[0]?.embedding;
    if (!Array.isArray(embedding)) {
      throw new Error("embedding response had no data[0].embedding");
    }
    if (embedding.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `embedding has ${embedding.length} dimensions, expected ${EMBEDDING_DIMENSIONS} (check EMBEDDINGS_MODEL)`,
      );
    }
    return embedding;
  }
}

import { EmbeddingProvider } from "./provider.js";
import { Fallback } from "../fallback.js";
import { EmbeddingsConfig } from "./openai-compatible-provider.js";

// Tries the primary provider and, if it fails, the fallback (see ../fallback.ts). The fallback
// MUST serve the same model as the primary (e.g. bge-m3 on Cloudflare and bge-m3 on a local
// Ollama): stored taxonomy vectors come from the primary, and vectors from a different model
// aren't comparable to them.
export class FallbackEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly chain: Fallback<EmbeddingProvider>) {}

  embed(text: string): Promise<number[]> {
    return this.chain.run((p) => p.embed(text));
  }
}

// EMBEDDINGS_FALLBACK_API_URL turns the fallback on; the model defaults to the primary's name
// only if none is given, since some hosts name the same model differently ("bge-m3" vs
// "@cf/baai/bge-m3").
export function fallbackEmbeddingsConfigFromEnv(env: NodeJS.ProcessEnv = process.env): EmbeddingsConfig | null {
  const url = env.EMBEDDINGS_FALLBACK_API_URL;
  if (!url) return null;
  const model = env.EMBEDDINGS_FALLBACK_MODEL || env.EMBEDDINGS_MODEL;
  if (!model) throw new Error("EMBEDDINGS_FALLBACK_MODEL is not set");
  // local servers like Ollama ignore the key, but the header is still sent
  return { url, model, apiKey: env.EMBEDDINGS_FALLBACK_API_KEY || "none" };
}

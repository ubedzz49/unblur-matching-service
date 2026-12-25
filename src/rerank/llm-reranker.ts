import { Fallback } from "../fallback.js";
import { RelatedExpertise } from "../embeddings/repository.js";

// Embedding similarity alone matches a student's question to subject labels poorly: a label
// like "Maths — NCERT Class 12" says nothing about integration, so a question about it can
// rank Physics Class 12 higher on shared words. The embedding search still narrows ~200
// labels to a short candidate list; an LLM then picks the ones that actually fit.

export interface Reranker {
  rerank(question: string, candidates: RelatedExpertise[], limit: number): Promise<RelatedExpertise[]>;
}

export interface RerankConfig {
  url: string;
  model: string;
  apiKey: string;
  maxTokens: number;
  reasoningEffort?: string;
}

// Returns null when no model is configured, so the service keeps working on embeddings alone.
export function rerankConfigFromEnv(env: NodeJS.ProcessEnv = process.env): RerankConfig | null {
  const model = env.SUGGEST_RERANK_MODEL;
  if (!model) return null;
  const url = env.LLM_API_URL;
  const apiKey = env.LLM_API_KEY;
  if (!url || !apiKey) throw new Error("SUGGEST_RERANK_MODEL is set but LLM_API_URL or LLM_API_KEY is missing");
  const maxTokens = Number(env.SUGGEST_RERANK_MAX_TOKENS ?? 4096);
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
    throw new Error("SUGGEST_RERANK_MAX_TOKENS must be a positive integer");
  }
  return { url, model, apiKey, maxTokens, reasoningEffort: env.SUGGEST_RERANK_REASONING_EFFORT || undefined };
}

export function buildRerankPrompt(question: string, candidates: RelatedExpertise[], limit: number): string {
  const list = candidates.map((c, i) => `${i + 1}. ${c.label}`).join("\n");
  return [
    "A student posted this doubt:",
    question,
    "",
    "Candidate subject areas:",
    list,
    "",
    `Pick up to ${limit} candidates a tutor would need to know to answer this doubt, best first.`,
    "Only include candidates that clearly fit. If none fit, return an empty list.",
    'Reply with JSON only, in the form {"picks": [candidate numbers]}.',
  ].join("\n");
}

// Maps the model's reply back to candidates. Anything malformed throws, so the caller can
// fall back to plain embedding order.
export function parseRerankReply(content: string, candidates: RelatedExpertise[], limit: number): RelatedExpertise[] {
  const json = content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1);
  const picks = (JSON.parse(json) as { picks?: unknown }).picks;
  if (!Array.isArray(picks)) throw new Error("rerank reply had no picks array");

  const chosen: RelatedExpertise[] = [];
  const seen = new Set<number>();
  for (const pick of picks) {
    if (!Number.isInteger(pick) || pick < 1 || pick > candidates.length || seen.has(pick)) continue;
    seen.add(pick);
    chosen.push(candidates[pick - 1]);
    if (chosen.length === limit) break;
  }
  return chosen;
}

export class OpenAICompatibleReranker implements Reranker {
  constructor(
    private readonly config: RerankConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async rerank(question: string, candidates: RelatedExpertise[], limit: number): Promise<RelatedExpertise[]> {
    if (candidates.length === 0) return [];

    const res = await this.fetchFn(this.config.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.config.model,
        messages: [{ role: "user", content: buildRerankPrompt(question, candidates, limit) }],
        max_tokens: this.config.maxTokens,
        ...(this.config.reasoningEffort ? { reasoning_effort: this.config.reasoningEffort } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`rerank request failed with status ${res.status}: ${body.slice(0, 300)}`);
    }

    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error("rerank reply had no message content");
    return parseRerankReply(content, candidates, limit);
  }
}

// Reranks with the primary model and, if that fails, a fallback one (see ../fallback.ts).
export class FallbackReranker implements Reranker {
  constructor(private readonly chain: Fallback<Reranker>) {}

  rerank(question: string, candidates: RelatedExpertise[], limit: number): Promise<RelatedExpertise[]> {
    return this.chain.run((r) => r.rerank(question, candidates, limit));
  }
}

// SUGGEST_RERANK_FALLBACK_MODEL + LLM_FALLBACK_API_URL add a second model for reranking (e.g. a
// local Ollama), so suggestions keep their quality when the main provider's quota runs out.
export function fallbackRerankConfigFromEnv(primary: RerankConfig | null, env: NodeJS.ProcessEnv = process.env): RerankConfig | null {
  const url = env.LLM_FALLBACK_API_URL;
  const model = env.SUGGEST_RERANK_FALLBACK_MODEL;
  if (!primary || !url || !model) return null;
  return { url, model, apiKey: env.LLM_FALLBACK_API_KEY || "none", maxTokens: primary.maxTokens };
}

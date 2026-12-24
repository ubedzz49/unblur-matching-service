import { describe, expect, it, vi } from "vitest";
import { RelatedExpertise } from "../embeddings/repository.js";
import {
  OpenAICompatibleReranker,
  buildRerankPrompt,
  parseRerankReply,
  rerankConfigFromEnv,
} from "./llm-reranker.js";

function candidate(id: string, label: string): RelatedExpertise {
  return { expertiseLevelId: id, expertiseTypeId: "type", label, similarity: 0.5 };
}

const CANDIDATES = [
  candidate("physics", "Physics — CBSE Class 12"),
  candidate("power", "Power Systems — Engineering (Electrical)"),
  candidate("maths", "Maths — NCERT Class 12"),
];

describe("rerankConfigFromEnv", () => {
  it("is off when no model is set", () => {
    expect(rerankConfigFromEnv({})).toBeNull();
  });

  it("needs a URL and key once a model is set", () => {
    expect(() => rerankConfigFromEnv({ SUGGEST_RERANK_MODEL: "m" })).toThrow("LLM_API_URL or LLM_API_KEY");
  });

  it("reads the model, URL, key, token limit and reasoning effort", () => {
    expect(
      rerankConfigFromEnv({
        SUGGEST_RERANK_MODEL: "m",
        LLM_API_URL: "https://llm.example/chat",
        LLM_API_KEY: "k",
        SUGGEST_RERANK_MAX_TOKENS: "512",
        SUGGEST_RERANK_REASONING_EFFORT: "low",
      }),
    ).toEqual({ url: "https://llm.example/chat", model: "m", apiKey: "k", maxTokens: 512, reasoningEffort: "low" });
  });

  it("rejects a token limit that isn't a positive integer", () => {
    expect(() =>
      rerankConfigFromEnv({ SUGGEST_RERANK_MODEL: "m", LLM_API_URL: "u", LLM_API_KEY: "k", SUGGEST_RERANK_MAX_TOKENS: "0" }),
    ).toThrow("positive integer");
  });
});

describe("buildRerankPrompt", () => {
  it("numbers the candidates and states the limit", () => {
    const prompt = buildRerankPrompt("Title: integrate x e^x", CANDIDATES, 2);
    expect(prompt).toContain("1. Physics — CBSE Class 12");
    expect(prompt).toContain("3. Maths — NCERT Class 12");
    expect(prompt).toContain("Pick up to 2 candidates");
  });
});

describe("parseRerankReply", () => {
  it("maps picks back to candidates in the model's order", () => {
    expect(parseRerankReply('{"picks": [3, 1]}', CANDIDATES, 3).map((c) => c.expertiseLevelId)).toEqual([
      "maths",
      "physics",
    ]);
  });

  it("ignores text around the JSON, out-of-range and repeated picks, and stops at the limit", () => {
    const reply = 'Here you go: {"picks": [3, 9, 3, 0, 2, 1]}';
    expect(parseRerankReply(reply, CANDIDATES, 2).map((c) => c.expertiseLevelId)).toEqual(["maths", "power"]);
  });

  it("returns nothing when the model says nothing fits", () => {
    expect(parseRerankReply('{"picks": []}', CANDIDATES, 3)).toEqual([]);
  });

  it("throws on a reply without a picks array", () => {
    expect(() => parseRerankReply("no idea", CANDIDATES, 3)).toThrow();
    expect(() => parseRerankReply('{"choice": 1}', CANDIDATES, 3)).toThrow("no picks array");
  });
});

describe("OpenAICompatibleReranker", () => {
  const config = { url: "https://llm.example/chat", model: "m", apiKey: "k", maxTokens: 4096, reasoningEffort: "low" };

  it("sends the prompt and returns the picked candidates", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: '{"picks": [3]}' } }] }), { status: 200 }),
    );
    const reranker = new OpenAICompatibleReranker(config, fetchFn);

    const result = await reranker.rerank("Title: integrate x e^x", CANDIDATES, 2);

    expect(result.map((c) => c.expertiseLevelId)).toEqual(["maths"]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://llm.example/chat");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: "m", max_tokens: 4096, reasoning_effort: "low" });
    expect(body.messages[0].content).toContain("integrate x e^x");
    expect(init.headers.Authorization).toBe("Bearer k");
  });

  it("throws on an error status", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response("rate limited", { status: 429 }));
    const reranker = new OpenAICompatibleReranker(config, fetchFn);
    await expect(reranker.rerank("q", CANDIDATES, 2)).rejects.toThrow("status 429");
  });

  it("skips the call when there are no candidates", async () => {
    const fetchFn = vi.fn();
    const reranker = new OpenAICompatibleReranker(config, fetchFn);
    expect(await reranker.rerank("q", [], 2)).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

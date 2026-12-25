import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { InMemoryEmbeddingRepository } from "../embeddings/repository.js";
import { EmbeddingProvider } from "../embeddings/provider.js";
import { InMemoryClipIndex } from "./repository.js";

const TOKEN = "t";
const headers = { "x-internal-service-token": TOKEN };
const MATHS_JEE = "aaaaaaaa-0000-0000-0000-000000000001";
const MATHS_SCHOOL = "aaaaaaaa-0000-0000-0000-000000000002";
const ENGLISH = "aaaaaaaa-0000-0000-0000-000000000003";
const CLIP_1 = "cccccccc-0000-0000-0000-000000000001";
const CLIP_2 = "cccccccc-0000-0000-0000-000000000002";

// words map to fixed directions, so "integral" texts are close and others are far
class WordEmbeddings implements EmbeddingProvider {
  async embed(text: string) {
    const t = text.toLowerCase();
    return [t.includes("integral") ? 1 : 0, t.includes("essay") ? 1 : 0, 0.1];
  }
}

async function setup() {
  const taxonomy = new InMemoryEmbeddingRepository();
  await taxonomy.upsert(MATHS_JEE, "11111111-0000-0000-0000-000000000001", "JEE Main — Maths", [1, 0, 0]);
  await taxonomy.upsert(MATHS_SCHOOL, "11111111-0000-0000-0000-000000000002", "Mathematics — Class 11-12", [1, 0, 0]);
  await taxonomy.upsert(ENGLISH, "11111111-0000-0000-0000-000000000003", "English — Class 11-12", [0, 1, 0]);
  const app = buildApp(taxonomy, new WordEmbeddings(), TOKEN, null, new InMemoryClipIndex());
  return app;
}

describe("clip index", () => {
  it("finds a clip by meaning across types of the same subject, and not in another subject", async () => {
    const app = await setup();
    const put = await app.inject({ method: "PUT", url: `/internal/clips/${CLIP_1}`, headers, payload: { text: "why this improper integral diverges", expertiseLevelIds: [MATHS_JEE] } });
    expect(put.statusCode).toBe(200);
    expect(put.json().subjectKeys).toContain("subject:maths");
    await app.inject({ method: "PUT", url: `/internal/clips/${CLIP_2}`, headers, payload: { text: "structuring an essay", expertiseLevelIds: [ENGLISH] } });

    const maths = await app.inject({ method: "POST", url: "/internal/clips/search", headers, payload: { text: "integral does not converge", expertiseLevelIds: [MATHS_SCHOOL] } });
    expect(maths.json().matches.map((m: { clipId: string }) => m.clipId)).toEqual([CLIP_1]);

    const english = await app.inject({ method: "POST", url: "/internal/clips/search", headers, payload: { text: "integral does not converge", expertiseLevelIds: [ENGLISH] } });
    expect(english.json().matches).toEqual([]);
  });

  it("stops finding a clip once it is removed", async () => {
    const app = await setup();
    await app.inject({ method: "PUT", url: `/internal/clips/${CLIP_1}`, headers, payload: { text: "integral", expertiseLevelIds: [MATHS_JEE] } });
    await app.inject({ method: "DELETE", url: `/internal/clips/${CLIP_1}`, headers });
    const res = await app.inject({ method: "POST", url: "/internal/clips/search", headers, payload: { text: "integral", expertiseLevelIds: [MATHS_JEE] } });
    expect(res.json().matches).toEqual([]);
  });

  it("validates input and requires the internal token", async () => {
    const app = await setup();
    expect((await app.inject({ method: "PUT", url: `/internal/clips/${CLIP_1}`, headers, payload: { text: "x", expertiseLevelIds: [] } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/internal/clips/nope", headers, payload: { text: "x", expertiseLevelIds: [MATHS_JEE] } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/internal/clips/search", payload: { text: "x", expertiseLevelIds: [MATHS_JEE] } })).statusCode).toBe(401);
  });
});

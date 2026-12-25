import { FastifyInstance } from "fastify";
import { EmbeddingProvider } from "../embeddings/provider.js";
import { EmbeddingRepository } from "../embeddings/repository.js";
import { subjectsOf } from "../subjects.js";
import { ClipIndex } from "./repository.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_RESULTS = 10;
// below this a clip is about something else, even within the same subject
export const MIN_SIMILARITY = 0.55;

interface ClipBody {
  text?: unknown;
  expertiseLevelIds?: unknown;
}

function validLevelIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 20 && value.every((v) => typeof v === "string" && UUID.test(v));
}

// Internal routes ai-notes-service calls to index a published clip and to find clips that
// answer a new doubt. A clip and a doubt match only when they share a subject.
export function registerClipRoutes(
  app: FastifyInstance,
  deps: { clips: ClipIndex; embeddings: EmbeddingProvider; taxonomy: EmbeddingRepository },
) {
  // "type:<id>" for each expertise type, plus "subject:<name>" so "JEE Main - Maths" and
  // "Mathematics - Class 11-12" count as the same subject (see subjects.ts)
  async function subjectKeys(levelIds: string[]): Promise<string[]> {
    const keys = new Set<string>();
    const nodes = await Promise.all(levelIds.map((id) => deps.taxonomy.getNode(id)));
    for (const node of nodes) {
      if (!node) continue;
      keys.add(`type:${node.expertiseTypeId}`);
      for (const s of subjectsOf(node.label)) keys.add(`subject:${s}`);
    }
    return [...keys];
  }

  app.put<{ Params: { id: string }; Body: ClipBody }>("/internal/clips/:id", async (request, reply) => {
    const { text, expertiseLevelIds } = request.body ?? {};
    if (!UUID.test(request.params.id)) return reply.code(400).send({ error: "clip id must be a uuid" });
    if (typeof text !== "string" || !text.trim()) return reply.code(400).send({ error: "text is required" });
    if (!validLevelIds(expertiseLevelIds)) return reply.code(400).send({ error: "expertiseLevelIds must be 1 to 20 ids" });
    const keys = await subjectKeys(expertiseLevelIds);
    if (keys.length === 0) return reply.code(422).send({ error: "none of these subjects are known yet" });
    await deps.clips.upsert(request.params.id, keys, await deps.embeddings.embed(text.slice(0, 4000)));
    return { ok: true, subjectKeys: keys };
  });

  app.delete<{ Params: { id: string } }>("/internal/clips/:id", async (request) => {
    await deps.clips.remove(request.params.id);
    return { ok: true };
  });

  app.post<{ Body: ClipBody & { limit?: unknown } }>("/internal/clips/search", async (request, reply) => {
    const { text, expertiseLevelIds } = request.body ?? {};
    if (typeof text !== "string" || !text.trim()) return reply.code(400).send({ error: "text is required" });
    if (!validLevelIds(expertiseLevelIds)) return reply.code(400).send({ error: "expertiseLevelIds must be 1 to 20 ids" });
    const limit = Math.min(Math.max(Number(request.body?.limit) || 3, 1), MAX_RESULTS);
    const keys = await subjectKeys(expertiseLevelIds);
    if (keys.length === 0) return { matches: [] };
    const matches = await deps.clips.search(keys, await deps.embeddings.embed(text.slice(0, 4000)), limit);
    return { matches: matches.filter((m) => m.similarity >= MIN_SIMILARITY) };
  });
}

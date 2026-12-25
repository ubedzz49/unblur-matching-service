import { buildApp } from "./app.js";
import { buildDbPool } from "./db/pool.js";
import { runMigrations } from "./db/migrate.js";
import { PostgresEmbeddingRepository } from "./embeddings/postgres-repository.js";
import { PostgresClipIndex } from "./clips/repository.js";
import { CachedEmbeddingRepository } from "./embeddings/cached-repository.js";
import { OpenAICompatibleEmbeddingProvider } from "./embeddings/openai-compatible-provider.js";
import { FallbackEmbeddingProvider, fallbackEmbeddingsConfigFromEnv } from "./embeddings/fallback-provider.js";
import { EmbeddingProvider } from "./embeddings/provider.js";
import { logger } from "./logger.js";
import {
  FallbackReranker,
  OpenAICompatibleReranker,
  Reranker,
  fallbackRerankConfigFromEnv,
  rerankConfigFromEnv,
} from "./rerank/llm-reranker.js";
import { Fallback } from "./fallback.js";

const port = Number(process.env.PORT ?? 3001);

// fail closed, same philosophy as every other service's INTERNAL_SERVICE_TOKEN check -- an
// unset token would otherwise mean the new /internal/log-level route silently accepts anything
if (!process.env.INTERNAL_SERVICE_TOKEN) {
  logger.fatal("INTERNAL_SERVICE_TOKEN is not set, refusing to start");
  process.exit(1);
}

const rerankConfig = rerankConfigFromEnv();

// a second host for the same embedding model, used when the main one fails (e.g. a free daily
// quota runs out), so suggesting a subject for a new doubt keeps working
const fallbackConfig = fallbackEmbeddingsConfigFromEnv();
const logFallback = (what: string) => (err: unknown) =>
  logger.warn({ err: String(err).slice(0, 300) }, `${what} failed, using the fallback for a while`);
const embeddingProvider: EmbeddingProvider = fallbackConfig
  ? new FallbackEmbeddingProvider(
      new Fallback<EmbeddingProvider>(new OpenAICompatibleEmbeddingProvider(), new OpenAICompatibleEmbeddingProvider(fallbackConfig), logFallback("embeddings")),
    )
  : new OpenAICompatibleEmbeddingProvider();

const rerankFallbackConfig = fallbackRerankConfigFromEnv(rerankConfig);
const reranker: Reranker | null = !rerankConfig
  ? null
  : rerankFallbackConfig
    ? new FallbackReranker(
        new Fallback<Reranker>(new OpenAICompatibleReranker(rerankConfig), new OpenAICompatibleReranker(rerankFallbackConfig), logFallback("rerank")),
      )
    : new OpenAICompatibleReranker(rerankConfig);
const dbPool = buildDbPool();

runMigrations(dbPool)
  .then(() => {
    const app = buildApp(
      new CachedEmbeddingRepository(new PostgresEmbeddingRepository(dbPool)),
      embeddingProvider,
      process.env.INTERNAL_SERVICE_TOKEN,
      reranker,
      new PostgresClipIndex(dbPool),
    );
    return app.listen({ port, host: "0.0.0.0" }).then(() => app.log.info({ port }, "matching-service listening"));
  })
  .catch((err) => {
    logger.error({ err }, "matching-service failed to start");
    process.exit(1);
  });

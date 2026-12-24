import { buildApp } from "./app.js";
import { buildDbPool } from "./db/pool.js";
import { runMigrations } from "./db/migrate.js";
import { PostgresEmbeddingRepository } from "./embeddings/postgres-repository.js";
import { OpenAICompatibleEmbeddingProvider } from "./embeddings/openai-compatible-provider.js";
import { logger } from "./logger.js";
import { OpenAICompatibleReranker, rerankConfigFromEnv } from "./rerank/llm-reranker.js";

const port = Number(process.env.PORT ?? 3001);

// fail closed, same philosophy as every other service's INTERNAL_SERVICE_TOKEN check -- an
// unset token would otherwise mean the new /internal/log-level route silently accepts anything
if (!process.env.INTERNAL_SERVICE_TOKEN) {
  logger.fatal("INTERNAL_SERVICE_TOKEN is not set, refusing to start");
  process.exit(1);
}

const rerankConfig = rerankConfigFromEnv();
const dbPool = buildDbPool();

runMigrations(dbPool)
  .then(() => {
    const app = buildApp(
      new PostgresEmbeddingRepository(dbPool),
      new OpenAICompatibleEmbeddingProvider(),
      process.env.INTERNAL_SERVICE_TOKEN,
      rerankConfig ? new OpenAICompatibleReranker(rerankConfig) : null,
    );
    return app.listen({ port, host: "0.0.0.0" }).then(() => app.log.info({ port }, "matching-service listening"));
  })
  .catch((err) => {
    logger.error({ err }, "matching-service failed to start");
    process.exit(1);
  });

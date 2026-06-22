import dotenv from "dotenv";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { AiSuggestionService } from "./src/server/ai";
import { createApp } from "./src/server/app";
import { loadConfig } from "./src/server/config";
import { EventHub } from "./src/server/events";
import { ObservabilityRegistry } from "./src/server/observability";
import { BullMqMessageQueue, MemoryMessageQueue } from "./src/server/queue/messageQueue";
import { MemoryRepository } from "./src/server/repositories/memoryRepository";
import { PostgresRepository } from "./src/server/repositories/postgresRepository";

if (process.env.NODE_ENV !== "test") {
  dotenv.config();
}

const config = loadConfig();
const repo = config.isTest
  ? new MemoryRepository()
  : new PostgresRepository(config.databaseUrl!);
const events = new EventHub();
const observability = new ObservabilityRegistry();
const queue = config.isTest
  ? new MemoryMessageQueue(repo, events)
  : new BullMqMessageQueue(repo, events, config.redisUrl!);
const ai = new AiSuggestionService(config.geminiApiKey, {
  endpoint: config.secondaryAiEndpoint,
  apiKey: config.secondaryAiApiKey,
  model: config.secondaryAiModel,
});

const app = createApp({ repo, queue, events, config, ai, observability });

async function startServer() {
  await repo.init();
  await queue.reconcilePending();
  await queue.start();

  if (!config.isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(config.port, "0.0.0.0", () => {
    console.log(`[BCB Fullstack Server] running on http://0.0.0.0:${config.port}`);
  });
}

if (!config.isTest) {
  startServer().catch(error => {
    console.error("[BOOT] Failed to start server.", error);
    process.exit(1);
  });
}

const db = {
  ready: repo.init(),
  resetToDefaults: () => {
    queue.resetForTests?.();
    return repo.resetToDefaults();
  },
  getMessages: () => ("getMutableMessagesForTests" in repo ? repo.getMutableMessagesForTests?.() ?? [] : []),
};

const getQueueStatus = () => queue.getStatus();
const processQueueTick = () => ("processOneForTests" in queue ? queue.processOneForTests?.() : undefined);

export { app, db, getQueueStatus, processQueueTick, repo, queue };

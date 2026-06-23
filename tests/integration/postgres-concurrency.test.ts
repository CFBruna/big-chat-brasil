import request from "supertest";
import { Client as PGClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getBillingPeriod } from "../../src/domain/billingCycle";
import { AiSuggestionService } from "../../src/server/ai";
import { createApp } from "../../src/server/app";
import { ServerConfig } from "../../src/server/config";
import { EventHub } from "../../src/server/events";
import { ObservabilityRegistry } from "../../src/server/observability";
import { MemoryMessageQueue } from "../../src/server/queue/messageQueue";
import { PostgresRepository } from "../../src/server/repositories/postgresRepository";

const databaseUrl = process.env.DATABASE_URL || "postgresql://bcb_user:bcb_secure_password@localhost:5432/bcb_db";

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const clientId = `it-client-${suffix}`;
const conversationId = `it-convo-${suffix}`;
const documentId = `77${Date.now().toString().slice(-9)}001`;

const config: ServerConfig = {
  nodeEnv: "test",
  isTest: true,
  isProduction: false,
  port: 0,
  databaseUrl,
  redisUrl: "",
  jwtSecret: "integration-jwt-secret",
  jwtExpiresIn: "8h",
  adminToken: "integration-admin-token",
  geminiApiKey: "",
};

const createTestServer = (repo: PostgresRepository) => {
  const events = new EventHub();
  const queue = new MemoryMessageQueue(repo, events);
  const app = createApp({
    repo,
    queue,
    events,
    config,
    ai: new AiSuggestionService(),
    observability: new ObservabilityRegistry(),
  });
  return { app, queue };
};

describe("PostgreSQL billing concurrency", () => {
  const repoA = new PostgresRepository(databaseUrl);
  const repoB = new PostgresRepository(databaseUrl);
  const maintenance = new PGClient({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
  const serverA = createTestServer(repoA);
  const serverB = createTestServer(repoB);
  let maintenanceConnected = false;

  beforeAll(async () => {
    await repoA.init();
    await repoB.init();
    await maintenance.connect();
    maintenanceConnected = true;
    await maintenance.query(
      `INSERT INTO bcb_clients (id, name, document_id, document_type, balance, limit_amount, consumed, billing_period, plan_type, active)
       VALUES ($1, 'Integração Concorrente', $2, 'CNPJ', NULL, 0.50, 0.50, '2000-01', 'postpaid', true)`,
      [clientId, documentId],
    );
    await maintenance.query(
      `INSERT INTO bcb_conversations (id, client_id, recipient_id, recipient_name, recipient_phone, last_message_content, last_message_time, unread_count)
       VALUES ($1, $2, 'it-recipient', 'Cliente Final', '+5511999999999', 'Criada para integração', CURRENT_TIMESTAMP, 0)`,
      [conversationId, clientId],
    );
  });

  afterAll(async () => {
    if (maintenanceConnected) {
      await maintenance.query("DELETE FROM bcb_idempotency_keys WHERE client_id = $1", [clientId]);
      await maintenance.query(
        `DELETE FROM bcb_queue_outbox
         WHERE message_id IN (
           SELECT m.id
           FROM bcb_messages m
           JOIN bcb_conversations c ON c.id = m.conversation_id
           WHERE c.client_id = $1
         )`,
        [clientId],
      );
      await maintenance.query(
        `DELETE FROM bcb_messages
         WHERE conversation_id IN (SELECT id FROM bcb_conversations WHERE client_id = $1)`,
        [clientId],
      );
      await maintenance.query("DELETE FROM bcb_transactions WHERE client_id = $1", [clientId]);
      await maintenance.query("DELETE FROM bcb_conversations WHERE client_id = $1", [clientId]);
      await maintenance.query("DELETE FROM bcb_clients WHERE id = $1", [clientId]);
      await maintenance.end();
    }
    await serverA.queue.close();
    await serverB.queue.close();
    await repoA.close().catch(() => undefined);
    await repoB.close().catch(() => undefined);
  });

  it("allows only one concurrent monthly reset and charge for the same client", async () => {
    const login = await request(serverA.app)
      .post("/api/auth")
      .send({ documentId, documentType: "CNPJ" })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.token}` };

    const [resultA, resultB] = await Promise.all([
      request(serverA.app)
        .post("/api/messages")
        .set(auth)
        .send({ conversationId, content: "Urgente concorrente A", priority: "urgent", messageType: "whatsapp" }),
      request(serverB.app)
        .post("/api/messages")
        .set(auth)
        .send({ conversationId, content: "Urgente concorrente B", priority: "urgent", messageType: "whatsapp" }),
    ]);

    const statuses = [resultA.status, resultB.status].sort();
    expect(statuses).toEqual([201, 402]);

    const financials = await maintenance.query(
      "SELECT consumed, billing_period FROM bcb_clients WHERE id = $1",
      [clientId],
    );
    expect(Number(financials.rows[0]?.consumed)).toBe(0.5);
    expect(financials.rows[0]?.billing_period).toBe(getBillingPeriod());

    const cycleResetCount = await maintenance.query(
      "SELECT COUNT(*) FROM bcb_transactions WHERE client_id = $1 AND type = 'cycle_reset'",
      [clientId],
    );
    expect(Number(cycleResetCount.rows[0]?.count)).toBe(1);

    const debitCount = await maintenance.query(
      "SELECT COUNT(*) FROM bcb_transactions WHERE client_id = $1 AND type = 'debit'",
      [clientId],
    );
    expect(Number(debitCount.rows[0]?.count)).toBe(1);
  });
});

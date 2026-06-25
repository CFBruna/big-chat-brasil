import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.NODE_ENV = "test";

const { app, db, getQueueStatus, processQueueTick, queue } = await import("../server");

const loginToken = async (documentId = "12.345.678/0001-99", documentType: "CPF" | "CNPJ" = "CNPJ") => {
  const response = await request(app)
    .post("/api/auth")
    .send({ documentId, documentType })
    .expect(200);
  return response.body.token as string;
};

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("Big Chat Brasil API", () => {
  beforeAll(async () => {
    await db.ready;
  });

  beforeEach(() => {
    db.resetToDefaults();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("authenticates an active CNPJ client", async () => {
    const response = await request(app)
      .post("/api/auth")
      .send({ documentId: "12.345.678/0001-99", documentType: "CNPJ" })
      .expect(200);

    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.client.active).toBe(true);
  });

  it("restores the authenticated client through /api/me", async () => {
    const token = await loginToken();

    const response = await request(app)
      .get("/api/me")
      .set(authHeader(token))
      .expect(200);

    expect(response.body.id).toBe("empresa-alfa");
  });

  it("blocks inactive clients", async () => {
    const response = await request(app)
      .post("/api/auth")
      .send({ documentId: "11.111.111/0001-11", documentType: "CNPJ" })
      .expect(403);

    expect(response.body.error).toContain("desativada");
  });

  it("creates clients through the explicit admin endpoint", async () => {
    const response = await request(app)
      .post("/api/clients")
      .set({ Authorization: `Bearer ${process.env.ADMIN_TOKEN}` })
      .send({
        name: "Empresa Criada Pela API",
        documentId: "22.222.222/0001-22",
        documentType: "CNPJ",
        planType: "prepaid",
        balance: 75,
      })
      .expect(201);

    expect(response.body.id).toMatch(/^client-/);
    expect(response.body.balance).toBe(75);

    await request(app)
      .post("/api/auth")
      .send({ documentId: "22.222.222/0001-22", documentType: "CNPJ" })
      .expect(200);
  });

  it("lets admin read and update any client without breaking self-service ownership", async () => {
    const adminAuth = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

    const read = await request(app)
      .get("/api/clients/empresa-inativa")
      .set(adminAuth)
      .expect(200);
    expect(read.body.active).toBe(false);

    const updated = await request(app)
      .put("/api/clients/empresa-inativa")
      .set(adminAuth)
      .send({ name: "Solaris Eventos Reativada", active: true, planType: "postpaid", limit: 120, consumed: 10 })
      .expect(200);

    expect(updated.body.name).toBe("Solaris Eventos Reativada");
    expect(updated.body.active).toBe(true);
    expect(updated.body.planType).toBe("postpaid");
    expect(updated.body.limit).toBe(120);
    expect(updated.body.consumed).toBe(10);

    const clientToken = await loginToken();
    await request(app)
      .put("/api/clients/empresa-inativa")
      .set(authHeader(clientToken))
      .send({ name: "Tentativa indevida" })
      .expect(403);
  });

  it("filters conversations by authenticated client", async () => {
    const primaryToken = await loginToken();
    const lowBalanceToken = await loginToken("999.999.999-99", "CPF");

    const primaryCompany = await request(app)
      .get("/api/conversations")
      .set(authHeader(primaryToken))
      .expect(200);

    const lowBalanceClient = await request(app)
      .get("/api/conversations")
      .set(authHeader(lowBalanceToken))
      .expect(200);

    expect(primaryCompany.body.map((conversation: { id: string }) => conversation.id)).toEqual(["convo-1", "convo-2"]);
    expect(lowBalanceClient.body.map((conversation: { id: string }) => conversation.id)).toEqual(["convo-4"]);
  });

  it("exposes seeded message charges in the financial ledger", async () => {
    const primaryToken = await loginToken();
    const postpaidToken = await loginToken("123.456.789-00", "CPF");

    const primaryLedger = await request(app)
      .get("/api/clients/empresa-alfa/transactions")
      .set(authHeader(primaryToken))
      .expect(200);

    expect(primaryLedger.body.map((tx: { description: string }) => tx.description)).toEqual(expect.arrayContaining([
      "Envio de mensagem normal para Ana Paula Martins",
      "Envio de mensagem normal para Roberto Lima",
    ]));

    const postpaidLedger = await request(app)
      .get("/api/clients/bruna-silva/transactions")
      .set(authHeader(postpaidToken))
      .expect(200);

    expect(postpaidLedger.body.map((tx: { description: string }) => tx.description)).toContain("Envio de mensagem urgente para Fernanda Costa");
  });

  it("prevents cross-company message access", async () => {
    const token = await loginToken();
    await request(app)
      .get("/api/conversations/convo-3/messages")
      .set(authHeader(token))
      .expect(403);
  });

  it("debits prepaid balance according to priority", async () => {
    const token = await loginToken();
    const response = await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-1", content: "Mensagem urgente", priority: "urgent", messageType: "whatsapp" })
      .expect(201);

    expect(response.body.cost).toBe(0.5);
    expect(response.body.messageType).toBe("whatsapp");
    expect(response.body.currentBalance).toBe(154);
  });

  it("requires a valid SMS or WhatsApp message type", async () => {
    const token = await loginToken();
    await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-1", content: "Sem canal", priority: "normal" })
      .expect(400);

    const response = await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-1", content: "Canal SMS", priority: "normal", messageType: "sms" })
      .expect(201);

    expect(response.body.messageType).toBe("sms");
    const messages = await request(app)
      .get("/api/conversations/convo-1/messages")
      .set(authHeader(token))
      .expect(200);
    expect(messages.body.find((message: { id: string }) => message.id === response.body.id).messageType).toBe("sms");
  });

  it("requires a valid message priority", async () => {
    const token = await loginToken();

    const response = await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-1", content: "Prioridade inválida", priority: "alta", messageType: "whatsapp" })
      .expect(400);

    expect(response.body.error).toContain("Prioridade inválida");
  });

  it("replays POST /messages safely with Idempotency-Key", async () => {
    const token = await loginToken();
    const idempotencyKey = "idem-test-1";

    const first = await request(app)
      .post("/api/messages")
      .set({ ...authHeader(token), "Idempotency-Key": idempotencyKey })
      .send({ conversationId: "convo-1", content: "Mensagem idempotente", priority: "normal", messageType: "whatsapp" })
      .expect(201);

    const replay = await request(app)
      .post("/api/messages")
      .set({ ...authHeader(token), "Idempotency-Key": idempotencyKey })
      .send({ conversationId: "convo-1", content: "Mensagem idempotente", priority: "normal", messageType: "whatsapp" })
      .expect(200);

    expect(replay.body).toEqual(first.body);

    const messages = await request(app)
      .get("/api/conversations/convo-1/messages")
      .set(authHeader(token))
      .expect(200);

    expect(messages.body.filter((message: { content: string }) => message.content === "Mensagem idempotente")).toHaveLength(1);
  });

  it("rejects reused Idempotency-Key with a different payload", async () => {
    const token = await loginToken();
    const idempotencyKey = "idem-test-conflict";

    await request(app)
      .post("/api/messages")
      .set({ ...authHeader(token), "Idempotency-Key": idempotencyKey })
      .send({ conversationId: "convo-1", content: "Primeira mensagem", priority: "normal", messageType: "whatsapp" })
      .expect(201);

    await request(app)
      .post("/api/messages")
      .set({ ...authHeader(token), "Idempotency-Key": idempotencyKey })
      .send({ conversationId: "convo-1", content: "Outra mensagem", priority: "normal", messageType: "sms" })
      .expect(409);
  });

  it("returns 402 when prepaid balance is insufficient", async () => {
    const token = await loginToken("999.999.999-99", "CPF");
    await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-4", content: "1", priority: "urgent", messageType: "whatsapp" })
      .expect(201);

    await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-4", content: "2", priority: "urgent", messageType: "whatsapp" })
      .expect(201);

    await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-4", content: "3", priority: "urgent", messageType: "whatsapp" })
      .expect(402);

    const messages = await request(app)
      .get("/api/conversations/convo-4/messages")
      .set(authHeader(token))
      .expect(200);

    expect(messages.body.filter((message: { content: string }) => ["1", "2"].includes(message.content))).toHaveLength(2);
  });

  it("enforces postpaid monthly limit", async () => {
    const token = await loginToken("98.765.432/0001-11", "CNPJ");
    await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-5", content: "Normal cabe no limite", priority: "normal", messageType: "sms" })
      .expect(201);

    await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-5", content: "Urgente estoura limite", priority: "urgent", messageType: "whatsapp" })
      .expect(402);
  });

  it("resets postpaid consumption when a new billing month starts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2099-02-01T10:00:00.000Z"));

    const token = await loginToken("98.765.432/0001-11", "CNPJ");
    const balance = await request(app)
      .get("/api/clients/consumidor-no-limite/balance")
      .set(authHeader(token))
      .expect(200);

    expect(balance.body.billingPeriod).toBe("2099-02");
    expect(balance.body.consumed).toBe(0);
    expect(balance.body.remaining).toBe(50);

    await request(app)
      .post("/api/messages")
      .set(authHeader(token))
      .send({ conversationId: "convo-5", content: "Depois da virada", priority: "urgent", messageType: "whatsapp" })
      .expect(201);

    const ledger = await request(app)
      .get("/api/clients/consumidor-no-limite/transactions")
      .set(authHeader(token))
      .expect(200);

    expect(ledger.body.map((tx: { type: string }) => tx.type)).toContain("cycle_reset");
  });

  it("does not reset postpaid consumption inside the same billing month", async () => {
    const token = await loginToken("98.765.432/0001-11", "CNPJ");
    const balance = await request(app)
      .get("/api/clients/consumidor-no-limite/balance")
      .set(authHeader(token))
      .expect(200);

    expect(balance.body.consumed).toBe(49.75);
    expect(balance.body.remaining).toBe(0.25);

    const ledger = await request(app)
      .get("/api/clients/consumidor-no-limite/transactions")
      .set(authHeader(token))
      .expect(200);

    expect(ledger.body.map((tx: { type: string }) => tx.type)).not.toContain("cycle_reset");
  });

  it("does not auto-create unknown documents during login", async () => {
    await request(app)
      .post("/api/auth")
      .send({ documentId: "22.222.222/0001-22", documentType: "CNPJ" })
      .expect(404);
  });

  it("rejects invalid bearer tokens", async () => {
    await request(app)
      .get("/api/conversations")
      .set({ Authorization: "Bearer not-a-jwt" })
      .expect(401);
  });

  it("exposes health, readiness and prometheus metrics", async () => {
    await request(app).get("/api/health").expect(200);
    await request(app).get("/api/ready").expect(200);
    const metrics = await request(app).get("/api/metrics").expect(200);
    expect(metrics.text).toContain("bcb_http_requests_total");
    expect(metrics.text).toContain("bcb_queue_queued_messages");
  });

  it("exposes OpenAPI contract and Swagger UI", async () => {
    const contract = await request(app).get("/openapi.yaml").expect(200);
    expect(contract.text).toContain("title: Big Chat Brasil API");

    const docs = await request(app).get("/api/docs/").expect(200);
    expect(docs.text).toContain("Big Chat Brasil API");
    expect(docs.text).toContain("swagger-ui-bundle.js");

    const docsConfig = await request(app).get("/api/docs/swagger-ui-init.js").expect(200);
    expect(docsConfig.text).toContain("/openapi.yaml");
  });

  it("exposes queue status and processes urgent before normal", async () => {
    db.getMessages().push(
      {
        id: "normal-test",
        conversationId: "convo-1",
        content: "Normal queued",
        sentBy: { id: "empresa-alfa", type: "client" },
        timestamp: new Date(Date.now() - 1000).toISOString(),
        priority: "normal",
        messageType: "whatsapp",
        status: "queued",
        cost: 0.25,
      },
      {
        id: "urgent-test",
        conversationId: "convo-1",
        content: "Urgent queued",
        sentBy: { id: "empresa-alfa", type: "client" },
        timestamp: new Date().toISOString(),
        priority: "urgent",
        messageType: "whatsapp",
        status: "queued",
        cost: 0.5,
      }
    );

    await processQueueTick?.();

    const urgent = db.getMessages().find((message: { id: string }) => message.id === "urgent-test");
    const normal = db.getMessages().find((message: { id: string }) => message.id === "normal-test");

    expect(urgent?.status).toBe("processing");
    expect(normal?.status).toBe("queued");
    expect((await getQueueStatus()).processing).toBe(1);
  });

  it("processes an old normal message after an urgent burst to avoid starvation", async () => {
    db.getMessages().push(
      {
        id: "normal-starvation",
        conversationId: "convo-1",
        content: "Normal waiting too long",
        sentBy: { id: "empresa-alfa", type: "client" },
        timestamp: new Date(Date.now() - 1000).toISOString(),
        priority: "normal",
        messageType: "whatsapp",
        status: "queued",
        cost: 0.25,
      },
      ...[1, 2, 3, 4].map((index) => ({
        id: `urgent-burst-${index}`,
        conversationId: "convo-1",
        content: `Urgent ${index}`,
        sentBy: { id: "empresa-alfa" as const, type: "client" as const },
        timestamp: new Date(Date.now() + index).toISOString(),
        priority: "urgent" as const,
        messageType: "whatsapp" as const,
        status: "queued" as const,
        cost: 0.5,
      }))
    );

    await processQueueTick?.();
    await processQueueTick?.();
    await processQueueTick?.();
    await processQueueTick?.();

    const normal = db.getMessages().find((message: { id: string }) => message.id === "normal-starvation");
    expect(normal?.status).toBe("processing");
  });

  it("reconciles stale processing messages back to queued", async () => {
    db.getMessages().push({
      id: "stale-processing",
      conversationId: "convo-1",
      content: "Stale processing",
      sentBy: { id: "empresa-alfa", type: "client" },
      timestamp: new Date().toISOString(),
      priority: "normal",
      messageType: "whatsapp",
      status: "processing",
      cost: 0.25,
    });

    await queue.reconcilePending();

    const stale = db.getMessages().find((message: { id: string }) => message.id === "stale-processing");
    expect(stale?.status).toBe("queued");
  });
});

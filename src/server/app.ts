import express from "express";
import { randomUUID } from "crypto";
import path from "path";
import * as swaggerUi from "swagger-ui-express";
import { Client, MessagePriority, MessageType } from "../types";
import { AiSuggestionService } from "./ai";
import { AuthenticatedRequest, canAccessClient, createAuthMiddleware, signClientToken } from "./auth";
import { ServerConfig } from "./config";
import { AppError, toErrorResponse } from "./errors";
import { EventHub } from "./events";
import { createRequestLogger, ObservabilityRegistry } from "./observability";
import { MessageQueueService } from "./queue/messageQueue";
import { AppRepository, CreateClientInput, UpdateClientAdminInput } from "./repositories/types";

const generateId = (prefix: string) => `${prefix}-${randomUUID()}`;
const cleanDocument = (documentId: string) => documentId.replace(/\D/g, "");

export interface CreateAppOptions {
  repo: AppRepository;
  queue: MessageQueueService;
  events: EventHub;
  config: ServerConfig;
  ai: AiSuggestionService;
  observability: ObservabilityRegistry;
}

const assertClientActive = (client: Client | null) => {
  if (!client) throw new AppError(404, "Cliente não encontrado");
  if (!client.active) throw new AppError(403, "Sua conta de empresa está desativada ou bloqueada. Entre em contato com o suporte.");
  return client;
};

const assertClientExists = (client: Client | null) => {
  if (!client) throw new AppError(404, "Cliente não encontrado");
  return client;
};

const parseStrictAmount = (value: unknown, field: string) => {
  const amount = typeof value === "number"
    ? value
    : typeof value === "string" && /^(?:\d+|\d+\.\d+)$/.test(value.trim())
      ? Number(value.trim())
      : NaN;
  if (!Number.isFinite(amount)) throw new AppError(400, `${field} inválido.`);
  return amount;
};

const parsePositiveAmount = (value: unknown) => {
  const amount = parseStrictAmount(value, "Valor");
  if (amount <= 0) throw new AppError(400, "Valor inválido");
  return amount;
};

const parseNonNegativeAmount = (value: unknown, field: string) => {
  const amount = parseStrictAmount(value, field);
  if (amount < 0) throw new AppError(400, `${field} inválido.`);
  return amount;
};

const getIdempotencyKey = (value: unknown) => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 160) throw new AppError(400, "Idempotency-Key excede o limite de 160 caracteres.");
  return trimmed;
};

const parseMessageType = (value: unknown): MessageType => {
  if (value === "sms" || value === "whatsapp") return value;
  throw new AppError(400, "Tipo de mensagem inválido. Use sms ou whatsapp.");
};

const parseMessagePriority = (value: unknown): MessagePriority => {
  if (value === "normal" || value === "urgent") return value;
  throw new AppError(400, "Prioridade inválida. Use normal ou urgent.");
};

const validateCreateClient = (body: any): CreateClientInput => {
  const cleanedDocumentId = typeof body.documentId === "string" ? cleanDocument(body.documentId) : "";
  if (typeof body.name !== "string" || body.name.trim().length < 2) {
    throw new AppError(400, "Nome deve conter pelo menos 2 caracteres.");
  }
  if (!["CPF", "CNPJ"].includes(body.documentType) || ![11, 14].includes(cleanedDocumentId.length)) {
    throw new AppError(400, "Informe um CPF ou CNPJ válido.");
  }
  if (!["prepaid", "postpaid"].includes(body.planType)) {
    throw new AppError(400, "Tipo de plano inválido.");
  }

  const initialBalance = body.planType === "prepaid" ? Number(body.balance ?? 0) : undefined;
  const initialLimit = body.planType === "postpaid" ? Number(body.limit ?? 0) : undefined;
  if (body.planType === "prepaid" && (Number.isNaN(initialBalance) || initialBalance! < 0)) {
    throw new AppError(400, "Saldo inicial inválido.");
  }
  if (body.planType === "postpaid" && (Number.isNaN(initialLimit) || initialLimit! <= 0)) {
    throw new AppError(400, "Limite pós-pago deve ser positivo.");
  }

  return {
    name: body.name.trim(),
    documentId: cleanedDocumentId,
    documentType: body.documentType,
    planType: body.planType,
    balance: initialBalance,
    limit: initialLimit,
    active: typeof body.active === "boolean" ? body.active : true,
  };
};

const validateAdminClientUpdate = (body: any): UpdateClientAdminInput => {
  const input: UpdateClientAdminInput = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string" || body.name.trim().length < 2) throw new AppError(400, "Nome deve conter pelo menos 2 caracteres.");
    input.name = body.name.trim();
  }
  if (body.documentId !== undefined || body.documentType !== undefined) {
    const cleanedDocumentId = typeof body.documentId === "string" ? cleanDocument(body.documentId) : "";
    if (!["CPF", "CNPJ"].includes(body.documentType) || ![11, 14].includes(cleanedDocumentId.length)) {
      throw new AppError(400, "Informe um CPF ou CNPJ válido.");
    }
    input.documentId = cleanedDocumentId;
    input.documentType = body.documentType;
  }
  if (body.planType !== undefined) {
    if (!["prepaid", "postpaid"].includes(body.planType)) throw new AppError(400, "Tipo de plano inválido.");
    input.planType = body.planType;
  }
  if (body.balance !== undefined) input.balance = parseNonNegativeAmount(body.balance, "Saldo");
  if (body.limit !== undefined) input.limit = parseNonNegativeAmount(body.limit, "Limite");
  if (body.consumed !== undefined) input.consumed = parseNonNegativeAmount(body.consumed, "Consumo");
  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") throw new AppError(400, "Status ativo deve ser booleano.");
    input.active = body.active;
  }
  return input;
};

export const createApp = ({ repo, queue, events, config, ai, observability }: CreateAppOptions) => {
  const app = express();
  app.use(createRequestLogger(observability));
  app.use(express.json());

  const openApiPath = path.join(process.cwd(), "openapi.yaml");
  app.get("/openapi.yaml", (_req, res) => {
    res.type("application/yaml").sendFile(openApiPath);
  });
  app.use(
    "/api/docs",
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      customSiteTitle: "Big Chat Brasil API",
      swaggerOptions: {
        url: "/openapi.yaml",
      },
    }),
  );

  const { authenticateClient, requireAdmin } = createAuthMiddleware(repo, config);
  const isAdminRequest = (req: express.Request) => {
    const bearer = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.replace("Bearer ", "")
      : null;
    return req.headers["x-admin-token"] === config.adminToken || bearer === config.adminToken;
  };
  // isAdminRequest é usado depois da autenticação pra decidir o que o usuário pode fazer
  // (ex: editar campos extras no PUT /clients/:id). Não confundir com requireAdmin,
  // que barra a entrada. Aqui só diferencia o comportamento dentro da rota.
  const authenticateClientOrAdmin = (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => {
    if (isAdminRequest(req)) return next();
    return authenticateClient(req, res, next);
  };

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", uptimeSeconds: observability.uptimeSeconds() });
  });

  app.get("/api/ready", async (_req, res) => {
    try {
      await repo.ping();
      await queue.getStatus();
      res.json({ status: "ready" });
    } catch (error) {
      res.status(503).json({ status: "not_ready", error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/api/metrics", async (_req, res) => {
    const queueStatus = await queue.getStatus();
    const queueMetrics = [
      "# HELP bcb_queue_queued_messages Queued messages in database.",
      "# TYPE bcb_queue_queued_messages gauge",
      `bcb_queue_queued_messages ${queueStatus.queued}`,
      "# HELP bcb_queue_processing_messages Processing messages in database.",
      "# TYPE bcb_queue_processing_messages gauge",
      `bcb_queue_processing_messages ${queueStatus.processing}`,
      "# HELP bcb_queue_failed_jobs Failed queue jobs.",
      "# TYPE bcb_queue_failed_jobs gauge",
      `bcb_queue_failed_jobs ${queueStatus.failed}`,
    ].join("\n");
    res.setHeader("Content-Type", "text/plain; version=0.0.4");
    res.send(`${observability.toPrometheus()}${queueMetrics}\n`);
  });

  app.post("/api/auth", async (req, res) => {
    try {
      const { documentId, documentType } = req.body;
      const cleaned = typeof documentId === "string" ? cleanDocument(documentId) : "";
      if (!["CPF", "CNPJ"].includes(documentType) || ![11, 14].includes(cleaned.length)) {
        throw new AppError(400, "Informe um CPF ou CNPJ válido para autenticação.");
      }

      const client = assertClientActive(await repo.getClientByDocumentId(cleaned));
      res.json({ token: signClientToken(client, config), client });
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/me", authenticateClient, (req: AuthenticatedRequest, res) => {
    res.json(req.client);
  });

  app.get("/api/demo/clients", async (_req, res) => {
    res.json(await repo.listDemoClients());
  });

  app.get("/api/clients", requireAdmin, async (_req, res) => {
    res.json(await repo.listClients());
  });

  app.post("/api/clients", requireAdmin, async (req, res) => {
    try {
      const client = await repo.createClient(validateCreateClient(req.body));
      res.status(201).json(client);
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/clients/:id", authenticateClientOrAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      if (!isAdminRequest(req) && !canAccessClient(req, req.params.id!)) throw new AppError(403, "Você só pode consultar a própria empresa autenticada.");
      const client = await repo.getClientById(req.params.id!);
      res.json(isAdminRequest(req) ? assertClientExists(client) : assertClientActive(client));
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/clients/:id/balance", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      if (!canAccessClient(req, req.params.id!)) throw new AppError(403, "Você só pode consultar o próprio saldo/limite.");
      res.json(await repo.getBalance(req.params.id!));
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.put("/api/clients/:id", authenticateClientOrAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const client = isAdminRequest(req)
        ? await repo.updateClientAdmin(req.params.id!, validateAdminClientUpdate(req.body), generateId("tx"), new Date().toISOString())
        : await (async () => {
          if (!canAccessClient(req, req.params.id!)) throw new AppError(403, "Você só pode atualizar a própria empresa autenticada.");
          const { name } = req.body;
          if (typeof name !== "string" || name.trim().length < 2) throw new AppError(400, "Nome deve conter pelo menos 2 caracteres.");
          return repo.updateClientName(req.params.id!, name.trim());
        })();
      events.emit(client.id, "client.updated", client);
      res.json(client);
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.post("/api/clients/:id/recharge", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      if (!canAccessClient(req, req.params.id!)) throw new AppError(403, "Você só pode alterar fundos da própria empresa autenticada.");
      const client = await repo.rechargeClient(req.params.id!, parsePositiveAmount(req.body.amount), generateId("tx"), new Date().toISOString());
      events.emit(client.id, "client.updated", client);
      res.json(client);
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.post("/api/clients/:id/plan", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      if (!canAccessClient(req, req.params.id!)) throw new AppError(403, "Você só pode alterar o plano da própria empresa autenticada.");
      if (!["prepaid", "postpaid"].includes(req.body.planType)) throw new AppError(400, "Tipo de plano inválido");
      const rawAmount = req.body.amountArg;
      const amountArg = rawAmount === undefined || rawAmount === "" ? undefined : parsePositiveAmount(rawAmount);
      const client = await repo.changeClientPlan(req.params.id!, req.body.planType, amountArg, generateId("tx"), new Date().toISOString());
      events.emit(client.id, "client.updated", client);
      res.json(client);
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/clients/:id/transactions", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      if (!canAccessClient(req, req.params.id!)) throw new AppError(403, "Você só pode consultar o próprio ledger financeiro.");
      res.json(await repo.listTransactions(req.params.id!));
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/conversations", authenticateClient, async (req: AuthenticatedRequest, res) => {
    res.json(await repo.listConversations(req.client!.id));
  });

  app.post("/api/conversations", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      const { recipientName, recipientPhone } = req.body;
      if (!recipientName || !recipientPhone) throw new AppError(400, "Nome e telefone são campos necessários");
      const conversation = await repo.createConversation(req.client!.id, String(recipientName).trim(), String(recipientPhone).trim());
      events.emit(req.client!.id, "conversation.created", conversation);
      res.status(201).json(conversation);
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/conversations/:convoId/messages", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      const conversation = await repo.getConversationById(req.params.convoId!);
      if (!conversation) throw new AppError(404, "Conversa não encontrada");
      if (conversation.clientId !== req.client!.id) throw new AppError(403, "Conversa pertence a outra empresa.");
      res.json(await repo.listMessagesForConversation(conversation.id));
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.post("/api/messages", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      const { conversationId, content, priority, messageType } = req.body;
      if (typeof conversationId !== "string" || typeof content !== "string" || !conversationId.trim() || !content.trim()) {
        throw new AppError(400, "Campos obrigatórios: conversationId, content");
      }
      if (content.trim().length > 1000) throw new AppError(400, "Mensagem excede o limite de 1000 caracteres.");

      const selectedPriority = parseMessagePriority(priority);
      const selectedMessageType = parseMessageType(messageType);
      const timestamp = new Date().toISOString();
      const result = await repo.createChargedMessage({
        clientId: req.client!.id,
        conversationId,
        content: content.trim(),
        priority: selectedPriority,
        messageType: selectedMessageType,
        messageId: generateId("msg"),
        transactionId: generateId("tx"),
        timestamp,
        idempotencyKey: getIdempotencyKey(req.headers["idempotency-key"]),
      });

      if (!result.replayed) {
        await queue.addMessage(result.message);
        events.emit(req.client!.id, "client.updated", result.client);
        events.emit(req.client!.id, "message.created", { message: result.message, queue: await queue.getStatus() });
        events.emit(req.client!.id, "conversation.updated", result.conversation);
      } else if (["queued", "processing"].includes(result.message.status)) {
        await queue.addMessage(result.message);
      }

      res.status(result.replayed ? 200 : 201).json(result.response);
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/messages", authenticateClient, async (req: AuthenticatedRequest, res) => {
    const priority = typeof req.query.priority === "string" ? req.query.priority : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    res.json(await repo.listMessagesForClient(req.client!.id, { priority, status }));
  });

  app.get("/api/messages/:id", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      const message = await repo.getMessageById(req.params.id!);
      if (!message) throw new AppError(404, "Mensagem não encontrada");
      const conversation = await repo.getConversationById(message.conversationId);
      if (!conversation || conversation.clientId !== req.client!.id) throw new AppError(403, "Mensagem pertence a outra empresa.");
      res.json(message);
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/messages/:id/status", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      const message = await repo.getMessageById(req.params.id!);
      if (!message) throw new AppError(404, "Mensagem não encontrada");
      const conversation = await repo.getConversationById(message.conversationId);
      if (!conversation || conversation.clientId !== req.client!.id) throw new AppError(403, "Mensagem pertence a outra empresa.");
      res.json({ id: message.id, status: message.status, priority: message.priority, cost: message.cost });
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  app.get("/api/queue/status", authenticateClient, async (_req, res) => {
    res.json(await queue.getStatus());
  });

  app.get("/api/events", authenticateClient, async (req: AuthenticatedRequest, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    const unsubscribe = events.subscribe(req.client!.id, res);
    res.write("event: connected\n");
    res.write(`data: ${JSON.stringify({ clientId: req.client!.id, queue: await queue.getStatus() })}\n\n`);
    req.on("close", unsubscribe);
  });

  app.post("/api/ai/suggest", authenticateClient, async (req: AuthenticatedRequest, res) => {
    try {
      const { conversationId } = req.body;
      if (!conversationId) throw new AppError(400, "conversationId é obrigatório");
      const conversation = await repo.getConversationById(conversationId);
      if (!conversation) throw new AppError(404, "Conversa não encontrada");
      if (conversation.clientId !== req.client!.id) throw new AppError(403, "Conversa pertence a outra empresa.");

      const messages = await repo.listMessagesForConversation(conversationId);
      const chatContext = messages.slice(-5).map(message => {
        const sender = message.sentBy.type === "client" ? "Empresa/Você" : "Cliente final";
        return `${sender}: "${message.content}"`;
      }).join("\n");
      res.json({ text: await ai.suggest(chatContext) });
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      res.status(status).json(body);
    }
  });

  return app;
};

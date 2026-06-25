import { Pool, PoolClient, QueryResultRow } from "pg";
import { createHash, randomUUID } from "crypto";
import { applyMessageCharge } from "../../domain/billing";
import { getBillingPeriod } from "../../domain/billingCycle";
import { Client, Conversation, FinancialTransaction, Message, MessagePriority, MessageStatus } from "../../types";
import { seedDefaultsIfEmpty, runMigrations } from "../db/migrations";
import { AppError } from "../errors";
import { AppRepository, ChargedMessageResult, CreateClientInput, QueueSummary, UpdateClientAdminInput } from "./types";

type Queryable = Pick<Pool | PoolClient, "query">;

const generateId = (prefix: string) => `${prefix}-${randomUUID()}`;
const cleanDocument = (documentId: string) => documentId.replace(/\D/g, "");
const formatCurrency = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;
// SHA-256 do payload pra detectar reutilização da Idempotency-Key com conteúdo diferente.
// Sem isso, um cliente poderia mandar a mesma chave com outra mensagem e passar despercebido.
const hashRequest = (input: {
  clientId: string;
  conversationId: string;
  content: string;
  priority: MessagePriority;
  messageType: Message["messageType"];
}) => createHash("sha256").update(JSON.stringify(input)).digest("hex");

const mapClient = (row: QueryResultRow): Client => ({
  id: row.id,
  name: row.name,
  documentId: row.document_id,
  documentType: row.document_type,
  balance: row.balance !== null ? Number(row.balance) : undefined,
  limit: row.limit_amount !== null ? Number(row.limit_amount) : undefined,
  consumed: row.consumed !== null ? Number(row.consumed) : undefined,
  billingPeriod: row.billing_period ?? undefined,
  planType: row.plan_type,
  active: row.active,
});

const mapConversation = (row: QueryResultRow): Conversation => ({
  id: row.id,
  clientId: row.client_id,
  recipientId: row.recipient_id,
  recipientName: row.recipient_name,
  recipientPhone: row.recipient_phone,
  lastMessageContent: row.last_message_content,
  lastMessageTime: row.last_message_time ? new Date(row.last_message_time).toISOString() : new Date().toISOString(),
  unreadCount: row.unread_count,
});

const mapMessage = (row: QueryResultRow): Message => ({
  id: row.id,
  conversationId: row.conversation_id,
  content: row.content,
  sentBy: { id: row.sender_id, type: row.sender_type },
  timestamp: row.timestamp ? new Date(row.timestamp).toISOString() : new Date().toISOString(),
  priority: row.priority,
  messageType: row.message_type ?? "whatsapp",
  status: row.status,
  cost: row.cost !== null ? Number(row.cost) : 0,
});

const mapTransaction = (row: QueryResultRow): FinancialTransaction => ({
  id: row.id,
  clientId: row.client_id,
  type: row.type,
  amount: Number(row.amount),
  description: row.description || "",
  timestamp: row.timestamp ? new Date(row.timestamp).toISOString() : new Date().toISOString(),
  newBalanceOrUsage: row.new_balance_or_usage !== null ? Number(row.new_balance_or_usage) : 0,
});

export class PostgresRepository implements AppRepository {
  private readonly pool: Pool;
  private initPromise: Promise<void> | null = null;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, connectionTimeoutMillis: 5000 });
  }

  async init() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.initialize();
    return this.initPromise;
  }

  private async initialize() {
    const db = await this.pool.connect();
    try {
      await runMigrations(db);
      await seedDefaultsIfEmpty(db);
    } finally {
      db.release();
    }
  }

  async close() {
    await this.pool.end();
  }

  async ping() {
    await this.pool.query("SELECT 1");
  }

  async resetToDefaults() {
    throw new AppError(400, "Reset não é permitido no repositório PostgreSQL em runtime.");
  }

  async listClients() {
    const result = await this.pool.query("SELECT * FROM bcb_clients ORDER BY name ASC");
    return result.rows.map(mapClient);
  }

  async listDemoClients() {
    return this.listClients();
  }

  async getClientById(id: string) {
    const result = await this.pool.query("SELECT * FROM bcb_clients WHERE id = $1", [id]);
    return result.rows[0] ? mapClient(result.rows[0]) : null;
  }

  async getClientByDocumentId(documentId: string) {
    const result = await this.pool.query("SELECT * FROM bcb_clients WHERE document_id = $1", [cleanDocument(documentId)]);
    return result.rows[0] ? mapClient(result.rows[0]) : null;
  }

  async createClient(input: CreateClientInput) {
    const id = generateId("client");
    const result = await this.pool.query(
      `INSERT INTO bcb_clients (id, name, document_id, document_type, balance, limit_amount, consumed, billing_period, plan_type, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        id,
        input.name,
        cleanDocument(input.documentId),
        input.documentType,
        input.planType === "prepaid" ? input.balance ?? 0 : null,
        input.planType === "postpaid" ? input.limit ?? 0 : null,
        input.planType === "postpaid" ? 0 : null,
        input.planType === "postpaid" ? getBillingPeriod() : null,
        input.planType,
        input.active ?? true,
      ],
    ).catch(error => {
      if (error?.code === "23505") throw new AppError(409, "Já existe cliente cadastrado com este documento.");
      throw error;
    });

    const client = mapClient(result.rows[0]!);
    await this.pool.query(
      `INSERT INTO bcb_transactions (id, client_id, type, amount, description, timestamp, new_balance_or_usage)
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP, $6)`,
      [
        generateId("tx"),
        client.id,
        client.planType === "prepaid" ? "credit" : "plan_change",
        client.planType === "prepaid" ? client.balance ?? 0 : client.limit ?? 0,
        client.planType === "prepaid" ? "Cadastro administrativo com saldo inicial" : "Cadastro administrativo com limite pós-pago",
        client.planType === "prepaid" ? client.balance ?? 0 : 0,
      ],
    );
    return client;
  }

  async updateClientAdmin(clientId: string, input: UpdateClientAdminInput, transactionId: string, timestamp: string) {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const client = await this.requireClientForUpdate(clientId, db);
      const before = { ...client };

      if (input.name !== undefined) client.name = input.name;
      if (input.documentId !== undefined) client.documentId = cleanDocument(input.documentId);
      if (input.documentType !== undefined) client.documentType = input.documentType;
      if (input.active !== undefined) client.active = input.active;

      const targetPlan = input.planType ?? client.planType;
      if (targetPlan === "prepaid") {
        client.planType = "prepaid";
        client.balance = input.balance ?? (before.planType === "prepaid" ? before.balance ?? 0 : 0);
        client.limit = undefined;
        client.consumed = undefined;
        client.billingPeriod = undefined;
      } else {
        client.planType = "postpaid";
        client.limit = input.limit ?? (before.planType === "postpaid" ? before.limit ?? 0 : 200);
        client.consumed = input.consumed ?? (before.planType === "postpaid" ? before.consumed ?? 0 : 0);
        client.balance = undefined;
        client.billingPeriod = client.billingPeriod ?? getBillingPeriod(new Date(timestamp));
      }

      await this.persistClientFinancials(client, db);
      if (input.documentId !== undefined || input.documentType !== undefined) {
        await db.query(
          "UPDATE bcb_clients SET document_id = $1, document_type = $2 WHERE id = $3",
          [client.documentId, client.documentType, client.id],
        );
      }

      const financialChanged = before.planType !== client.planType
        || before.balance !== client.balance
        || before.limit !== client.limit
        || before.consumed !== client.consumed;
      if (financialChanged) {
        await this.insertTransaction(
          transactionId,
          client.id,
          "plan_change",
          client.planType === "prepaid" ? client.balance ?? 0 : client.limit ?? 0,
          "Ajuste administrativo de plano/financeiro",
          timestamp,
          client.planType === "prepaid" ? client.balance ?? 0 : client.consumed ?? 0,
          db,
        );
      }

      await db.query("COMMIT");
      return client;
    } catch (error: any) {
      await db.query("ROLLBACK");
      if (error?.code === "23505") throw new AppError(409, "Já existe cliente cadastrado com este documento.");
      throw error;
    } finally {
      db.release();
    }
  }

  async updateClientName(clientId: string, name: string) {
    const result = await this.pool.query("UPDATE bcb_clients SET name = $1 WHERE id = $2 RETURNING *", [name, clientId]);
    if (!result.rows[0]) throw new AppError(404, "Cliente não encontrado");
    return mapClient(result.rows[0]);
  }

  async getBalance(clientId: string) {
    const client = await this.normalizeBillingPeriod(clientId, new Date().toISOString());
    return {
      clientId: client.id,
      planType: client.planType,
      balance: client.balance,
      limit: client.limit,
      consumed: client.consumed,
      billingPeriod: client.billingPeriod,
      remaining: client.planType === "prepaid"
        ? client.balance ?? 0
        : Math.max(0, (client.limit ?? 0) - (client.consumed ?? 0)),
    };
  }

  async rechargeClient(clientId: string, amount: number, transactionId: string, timestamp: string) {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const client = await this.requireClientForUpdate(clientId, db);
      await this.normalizeLockedClientBillingPeriod(client, timestamp, db);
      if (client.planType === "prepaid") {
        client.balance = (client.balance ?? 0) + amount;
      } else {
        client.limit = (client.limit ?? 0) + amount;
      }
      await this.persistClientFinancials(client, db);
      await db.query(
        `INSERT INTO bcb_transactions (id, client_id, type, amount, description, timestamp, new_balance_or_usage)
         VALUES ($1, $2, 'credit', $3, $4, $5, $6)`,
        [
          transactionId,
          client.id,
          amount,
          client.planType === "prepaid" ? "Recarga via dashboard administrativo" : "Ajuste de limite de consumo pós-pago",
          timestamp,
          client.planType === "prepaid" ? client.balance ?? 0 : client.consumed ?? 0,
        ],
      );
      await db.query("COMMIT");
      return client;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }

  async changeClientPlan(clientId: string, planType: Client["planType"], amountArg: number | undefined, transactionId: string, timestamp: string) {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const client = await this.requireClientForUpdate(clientId, db);
      if (client.planType === planType) throw new AppError(400, "Cliente já está configurado com este plano");

      if (planType === "prepaid") {
        const consumed = client.consumed ?? 0;
        const initialCredit = amountArg ?? 50;
        client.planType = "prepaid";
        client.balance = initialCredit - consumed;
        client.limit = undefined;
        client.consumed = undefined;
        client.billingPeriod = undefined;
        await this.persistClientFinancials(client, db);
        await this.insertTransaction(transactionId, clientId, "plan_change", initialCredit, `Migração pós-pago -> pré-pago (compensação de consumo anterior: -${formatCurrency(consumed)})`, timestamp, client.balance, db);
      } else {
        const currentBalance = client.balance ?? 0;
        client.planType = "postpaid";
        client.limit = amountArg ?? 200;
        client.consumed = 0;
        client.billingPeriod = getBillingPeriod(new Date(timestamp));
        client.balance = undefined;
        await this.persistClientFinancials(client, db);
        await this.insertTransaction(transactionId, clientId, "plan_change", currentBalance, `Migração pré-pago -> pós-pago. Saldo revertido: ${formatCurrency(currentBalance)}`, timestamp, 0, db);
      }

      await db.query("COMMIT");
      return client;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }

  async listTransactions(clientId: string) {
    const result = await this.pool.query("SELECT * FROM bcb_transactions WHERE client_id = $1 ORDER BY timestamp DESC", [clientId]);
    return result.rows.map(mapTransaction);
  }

  async listConversations(clientId: string) {
    const result = await this.pool.query(
      `SELECT c.*,
              COALESCE(latest.content, c.last_message_content) AS computed_last_message_content,
              COALESCE(latest.timestamp, c.last_message_time) AS computed_last_message_time
       FROM bcb_conversations c
       LEFT JOIN LATERAL (
         SELECT content, timestamp
         FROM bcb_messages
         WHERE conversation_id = c.id
         ORDER BY timestamp DESC
         LIMIT 1
       ) latest ON true
       WHERE c.client_id = $1
       ORDER BY computed_last_message_time DESC`,
      [clientId],
    );
    return result.rows.map(row => ({
      ...mapConversation(row),
      lastMessageContent: row.computed_last_message_content,
      lastMessageTime: row.computed_last_message_time ? new Date(row.computed_last_message_time).toISOString() : new Date().toISOString(),
    }));
  }

  async getConversationById(id: string) {
    const result = await this.pool.query("SELECT * FROM bcb_conversations WHERE id = $1", [id]);
    return result.rows[0] ? mapConversation(result.rows[0]) : null;
  }

  async createConversation(clientId: string, recipientName: string, recipientPhone: string) {
    const result = await this.pool.query(
      `INSERT INTO bcb_conversations (id, client_id, recipient_id, recipient_name, recipient_phone, last_message_content, last_message_time, unread_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0)
       RETURNING *`,
      [generateId("convo"), clientId, generateId("recip"), recipientName, recipientPhone, "Conversa criada. Envie uma mensagem!", new Date().toISOString()],
    );
    return mapConversation(result.rows[0]!);
  }

  async listMessagesForConversation(conversationId: string) {
    await this.pool.query("UPDATE bcb_conversations SET unread_count = 0 WHERE id = $1", [conversationId]);
    const result = await this.pool.query("SELECT * FROM bcb_messages WHERE conversation_id = $1 ORDER BY timestamp ASC", [conversationId]);
    return result.rows.map(mapMessage);
  }

  async listMessagesForClient(clientId: string, filters: { priority?: string; status?: string }) {
    const params: unknown[] = [clientId];
    const conditions = ["c.client_id = $1"];
    if (filters.priority) {
      params.push(filters.priority);
      conditions.push(`m.priority = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conditions.push(`m.status = $${params.length}`);
    }
    const result = await this.pool.query(
      `SELECT m.*
       FROM bcb_messages m
       JOIN bcb_conversations c ON c.id = m.conversation_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY m.timestamp ASC`,
      params,
    );
    return result.rows.map(mapMessage);
  }

  async getMessageById(id: string) {
    const result = await this.pool.query("SELECT * FROM bcb_messages WHERE id = $1", [id]);
    return result.rows[0] ? mapMessage(result.rows[0]) : null;
  }

  async createChargedMessage(input: {
    clientId: string;
    conversationId: string;
    content: string;
    priority: MessagePriority;
    messageType: Message["messageType"];
    messageId: string;
    transactionId: string;
    timestamp: string;
    idempotencyKey?: string;
  }): Promise<ChargedMessageResult> {
    const requestHash = hashRequest({
      clientId: input.clientId,
      conversationId: input.conversationId,
      content: input.content,
      priority: input.priority,
      messageType: input.messageType,
    });

    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      if (input.idempotencyKey) {
        const existing = await db.query(
          "SELECT * FROM bcb_idempotency_keys WHERE idempotency_key = $1 FOR UPDATE",
          [input.idempotencyKey],
        );
        if (existing.rows[0]) {
          if (existing.rows[0].client_id !== input.clientId || existing.rows[0].request_hash !== requestHash) {
            throw new AppError(409, "Idempotency-Key reutilizada com payload diferente.");
          }
          const response = existing.rows[0].response_body as ChargedMessageResult["response"];
          const messageResult = await db.query("SELECT * FROM bcb_messages WHERE id = $1", [response.id]);
          const message = messageResult.rows[0] ? mapMessage(messageResult.rows[0]) : null;
          const conversationResult = message
            ? await db.query("SELECT * FROM bcb_conversations WHERE id = $1", [message.conversationId])
            : await db.query("SELECT * FROM bcb_conversations WHERE id = $1", [input.conversationId]);
          const conversation = conversationResult.rows[0] ? mapConversation(conversationResult.rows[0]) : await this.requireConversation(input.conversationId, db);
          const client = await this.requireClient(input.clientId, db);
          await db.query("COMMIT");
          return {
            client,
            conversation,
            message: message ?? {
              id: response.id,
              conversationId: input.conversationId,
              content: input.content,
              sentBy: { id: input.clientId, type: "client" },
              timestamp: response.timestamp,
              priority: input.priority,
              messageType: response.messageType ?? input.messageType,
              status: response.status,
              cost: response.cost,
            },
            transaction: {
              id: input.transactionId,
              clientId: input.clientId,
              type: "debit",
              amount: response.cost,
              description: "Replay idempotente",
              timestamp: response.timestamp,
              newBalanceOrUsage: response.currentBalance,
            },
            currentBalance: response.currentBalance,
            cost: response.cost,
            response,
            replayed: true,
          };
        }
      }

      // Trava o cliente antes da conversa, sempre nessa ordem pra não arriscar deadlock
      // se dois requests tentarem travar os dois na ordem inversa ao mesmo tempo.
      const client = await this.requireClientForUpdate(input.clientId, db);
      // Primeira movimentação financeira do mês novo: zera o consumo e registra
      // a virada dentro da mesma transação que vai processar o débito.
      // Assim reset e cobrança são atômicos, ou os dois acontecem, ou nenhum.
      await this.normalizeLockedClientBillingPeriod(client, input.timestamp, db);
      const conversation = await this.requireConversationForUpdate(input.conversationId, db);
      if (conversation.clientId !== client.id) throw new AppError(403, "Conversa pertence a outra empresa.");

      const charge = applyMessageCharge(client, input.priority, input.transactionId, input.timestamp);
      if ("status" in charge) throw new AppError(charge.status, charge.error, charge.details);

      await this.persistClientFinancials(client, db);
      await this.insertTransaction(
        charge.transaction.id,
        charge.transaction.clientId,
        charge.transaction.type,
        charge.transaction.amount,
        charge.transaction.description,
        charge.transaction.timestamp,
        charge.transaction.newBalanceOrUsage,
        db,
      );

      const messageResult = await db.query(
        `INSERT INTO bcb_messages (id, conversation_id, content, sender_id, sender_type, timestamp, priority, message_type, status, cost)
         VALUES ($1, $2, $3, $4, 'client', $5, $6, $7, 'queued', $8)
         RETURNING *`,
        [input.messageId, input.conversationId, input.content, client.id, input.timestamp, input.priority, input.messageType, charge.cost],
      );

      const conversationResult = await db.query(
        `UPDATE bcb_conversations
         SET last_message_content = $1, last_message_time = $2
         WHERE id = $3
         RETURNING *`,
        [input.content, input.timestamp, input.conversationId],
      );

      // Grava no outbox dentro da mesma transação da mensagem.
      // Se o Redis cair depois do COMMIT, a mensagem não some:
      // o startup reenfileira tudo que ainda estiver como 'pending'.
      await db.query(
        `INSERT INTO bcb_queue_outbox (id, message_id, status)
         VALUES ($1, $2, 'pending')`,
        [`outbox-${input.messageId}`, input.messageId],
      );

      const response = {
        id: input.messageId,
        status: "queued" as MessageStatus,
        timestamp: input.timestamp,
        messageType: input.messageType,
        estimatedDelivery: new Date(new Date(input.timestamp).getTime() + 4500).toISOString(),
        cost: charge.cost,
        currentBalance: charge.currentBalance,
      };

      if (input.idempotencyKey) {
        await db.query(
          `INSERT INTO bcb_idempotency_keys (idempotency_key, client_id, request_hash, response_body)
           VALUES ($1, $2, $3, $4)`,
          [input.idempotencyKey, input.clientId, requestHash, response],
        );
      }

      await db.query("COMMIT");
      return {
        client,
        conversation: mapConversation(conversationResult.rows[0]!),
        message: mapMessage(messageResult.rows[0]!),
        transaction: charge.transaction,
        currentBalance: charge.currentBalance,
        cost: charge.cost,
        response,
        replayed: false,
      };
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }

  async listPendingOutbox(limit = 100) {
    const result = await this.pool.query(
      `SELECT m.*
       FROM bcb_queue_outbox o
       JOIN bcb_messages m ON m.id = o.message_id
       WHERE o.status IN ('pending', 'failed')
       ORDER BY o.created_at ASC
       LIMIT $1`,
      [limit],
    );
    return result.rows.map(mapMessage);
  }

  async markOutboxEnqueued(messageId: string) {
    await this.pool.query(
      `UPDATE bcb_queue_outbox
       SET status = 'enqueued', attempts = attempts + 1, last_error = NULL, updated_at = CURRENT_TIMESTAMP
       WHERE message_id = $1`,
      [messageId],
    );
  }

  async markOutboxFailed(messageId: string, error: string) {
    await this.pool.query(
      `UPDATE bcb_queue_outbox
       SET status = 'failed', attempts = attempts + 1, last_error = $2, updated_at = CURRENT_TIMESTAMP
       WHERE message_id = $1`,
      [messageId, error.slice(0, 2000)],
    );
  }

  async updateMessageStatus(messageId: string, status: MessageStatus) {
    const result = await this.pool.query("UPDATE bcb_messages SET status = $1 WHERE id = $2 RETURNING *", [status, messageId]);
    if (!result.rows[0]) throw new AppError(404, "Mensagem não encontrada");
    return mapMessage(result.rows[0]);
  }

  async listMessagesByStatus(statuses: MessageStatus[]) {
    const result = await this.pool.query("SELECT * FROM bcb_messages WHERE status = ANY($1) ORDER BY timestamp ASC", [statuses]);
    return result.rows.map(mapMessage);
  }

  async getQueueSummary(): Promise<QueueSummary> {
    const result = await this.pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status = 'queued') AS queued,
        COUNT(*) FILTER (WHERE status = 'processing') AS processing,
        COUNT(*) FILTER (WHERE status = 'queued' AND priority = 'urgent') AS urgent_queued,
        COUNT(*) FILTER (WHERE status = 'queued' AND priority = 'normal') AS normal_queued
      FROM bcb_messages
    `);
    const row = result.rows[0]!;
    return {
      queued: Number(row.queued),
      processing: Number(row.processing),
      urgentQueued: Number(row.urgent_queued),
      normalQueued: Number(row.normal_queued),
    };
  }

  private async requireClient(clientId: string, db: Queryable = this.pool) {
    const result = await db.query("SELECT * FROM bcb_clients WHERE id = $1", [clientId]);
    if (!result.rows[0]) throw new AppError(404, "Cliente não encontrado");
    return mapClient(result.rows[0]);
  }

  private async requireClientForUpdate(clientId: string, db: Queryable = this.pool) {
    // FOR UPDATE trava a linha no banco até fechar a transação.
    // Sem isso, dois requests chegando ao mesmo tempo leem o mesmo saldo
    // e os dois conseguem debitar, o clássico double-spend.
    const result = await db.query("SELECT * FROM bcb_clients WHERE id = $1 FOR UPDATE", [clientId]);
    if (!result.rows[0]) throw new AppError(404, "Cliente não encontrado");
    return mapClient(result.rows[0]);
  }

  private async requireConversationForUpdate(conversationId: string, db: Queryable = this.pool) {
    const result = await db.query("SELECT * FROM bcb_conversations WHERE id = $1 FOR UPDATE", [conversationId]);
    if (!result.rows[0]) throw new AppError(404, "Conversa não encontrada");
    return mapConversation(result.rows[0]);
  }

  private async requireConversation(conversationId: string, db: Queryable = this.pool) {
    const result = await db.query("SELECT * FROM bcb_conversations WHERE id = $1", [conversationId]);
    if (!result.rows[0]) throw new AppError(404, "Conversa não encontrada");
    return mapConversation(result.rows[0]);
  }

  private async normalizeBillingPeriod(clientId: string, timestamp: string) {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const client = await this.requireClientForUpdate(clientId, db);
      await this.normalizeLockedClientBillingPeriod(client, timestamp, db);
      await db.query("COMMIT");
      return client;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }

  private async normalizeLockedClientBillingPeriod(client: Client, timestamp: string, db: Queryable = this.pool) {
    if (client.planType !== "postpaid") return;

    const currentPeriod = getBillingPeriod(new Date(timestamp));
    // Se o período salvo já é o atual, nada a fazer.
    if (client.billingPeriod === currentPeriod) return;

    // Primeira movimentação financeira do mês novo: zera o consumo e registra
    // a virada dentro da mesma transação que vai processar o débito.
    // Assim reset e cobrança são atômicos, ou os dois acontecem, ou nenhum.
    const previousPeriod = client.billingPeriod ?? "sem-periodo";
    const previousConsumed = client.consumed ?? 0;
    client.consumed = 0;
    client.billingPeriod = currentPeriod;
    await this.persistClientFinancials(client, db);
    await this.insertTransaction(
      generateId("tx"),
      client.id,
      "cycle_reset",
      0,
      `Fechamento automático do ciclo ${previousPeriod}. Consumo anterior: ${formatCurrency(previousConsumed)}.`,
      timestamp,
      0,
      db,
    );
  }

  private async persistClientFinancials(client: Client, db: Queryable = this.pool) {
    await db.query(
      `UPDATE bcb_clients
       SET name = $2, balance = $3, limit_amount = $4, consumed = $5, billing_period = $6, plan_type = $7, active = $8
       WHERE id = $1`,
      [client.id, client.name, client.balance ?? null, client.limit ?? null, client.consumed ?? null, client.billingPeriod ?? null, client.planType, client.active],
    );
  }

  private async insertTransaction(
    id: string,
    clientId: string,
    type: FinancialTransaction["type"],
    amount: number,
    description: string,
    timestamp: string,
    newBalanceOrUsage: number,
    db: Queryable = this.pool,
  ) {
    await db.query(
      `INSERT INTO bcb_transactions (id, client_id, type, amount, description, timestamp, new_balance_or_usage)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, clientId, type, amount, description, timestamp, newBalanceOrUsage],
    );
  }
}

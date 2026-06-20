import { applyMessageCharge } from "../../domain/billing";
import { getBillingPeriod } from "../../domain/billingCycle";
import { Client, Conversation, FinancialTransaction, Message, MessageStatus } from "../../types";
import { createHash } from "crypto";
import { cloneDefaultState } from "../data/defaults";
import { AppError } from "../errors";
import { AppRepository, ChargedMessageResult, CreateClientInput, QueueSummary, UpdateClientAdminInput } from "./types";

const generateId = (prefix: string) => `${prefix}-${Math.random().toString(36).substring(2, 11)}`;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const cleanDocument = (documentId: string) => documentId.replace(/\D/g, "");
const hashRequest = (input: unknown) => createHash("sha256").update(JSON.stringify(input)).digest("hex");
const formatCurrency = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;

export class MemoryRepository implements AppRepository {
  private state = cloneDefaultState();
  private idempotency = new Map<string, { clientId: string; requestHash: string; response: ChargedMessageResult["response"] }>();
  private outbox = new Map<string, { messageId: string; status: "pending" | "enqueued" | "failed"; attempts: number; lastError?: string }>();

  async init() {}
  async close() {}
  async ping() {}

  async resetToDefaults() {
    this.state = cloneDefaultState();
    this.idempotency.clear();
    this.outbox.clear();
  }

  async listClients() {
    return clone(this.state.clients);
  }

  async listDemoClients() {
    return this.listClients();
  }

  async getClientById(id: string) {
    return clone(this.state.clients.find(client => client.id === id) ?? null);
  }

  async getClientByDocumentId(documentId: string) {
    const cleaned = cleanDocument(documentId);
    return clone(this.state.clients.find(client => cleanDocument(client.documentId) === cleaned) ?? null);
  }

  async createClient(input: CreateClientInput) {
    if (await this.getClientByDocumentId(input.documentId)) {
      throw new AppError(409, "Já existe cliente cadastrado com este documento.");
    }

    const client: Client = {
      id: generateId("client"),
      name: input.name,
      documentId: cleanDocument(input.documentId),
      documentType: input.documentType,
      planType: input.planType,
      balance: input.planType === "prepaid" ? input.balance ?? 0 : undefined,
      limit: input.planType === "postpaid" ? input.limit ?? 0 : undefined,
      consumed: input.planType === "postpaid" ? 0 : undefined,
      billingPeriod: input.planType === "postpaid" ? getBillingPeriod() : undefined,
      active: input.active ?? true,
    };
    this.state.clients.push(client);
    this.state.transactions.push({
      id: generateId("tx"),
      clientId: client.id,
      type: client.planType === "prepaid" ? "credit" : "plan_change",
      amount: client.planType === "prepaid" ? client.balance ?? 0 : client.limit ?? 0,
      description: client.planType === "prepaid" ? "Cadastro administrativo com saldo inicial" : "Cadastro administrativo com limite pós-pago",
      timestamp: new Date().toISOString(),
      newBalanceOrUsage: client.planType === "prepaid" ? client.balance ?? 0 : 0,
    });
    return clone(client);
  }

  async updateClientAdmin(clientId: string, input: UpdateClientAdminInput, transactionId: string, timestamp: string) {
    const client = this.requireClient(clientId);
    const beforePlan = client.planType;
    const beforeBalance = client.balance;
    const beforeLimit = client.limit;
    const beforeConsumed = client.consumed;

    if (input.documentId && this.state.clients.some(candidate => candidate.id !== clientId && cleanDocument(candidate.documentId) === cleanDocument(input.documentId!))) {
      throw new AppError(409, "Já existe cliente cadastrado com este documento.");
    }

    if (input.name !== undefined) client.name = input.name;
    if (input.documentId !== undefined) client.documentId = cleanDocument(input.documentId);
    if (input.documentType !== undefined) client.documentType = input.documentType;
    if (input.active !== undefined) client.active = input.active;

    const targetPlan = input.planType ?? client.planType;
    if (targetPlan === "prepaid") {
      client.planType = "prepaid";
      client.balance = input.balance ?? (beforePlan === "prepaid" ? beforeBalance ?? 0 : 0);
      client.limit = undefined;
      client.consumed = undefined;
      client.billingPeriod = undefined;
    } else {
      client.planType = "postpaid";
      client.limit = input.limit ?? (beforePlan === "postpaid" ? beforeLimit ?? 0 : 200);
      client.consumed = input.consumed ?? (beforePlan === "postpaid" ? beforeConsumed ?? 0 : 0);
      client.balance = undefined;
      client.billingPeriod = client.billingPeriod ?? getBillingPeriod(new Date(timestamp));
    }

    const financialChanged = beforePlan !== client.planType || beforeBalance !== client.balance || beforeLimit !== client.limit || beforeConsumed !== client.consumed;
    if (financialChanged) {
      this.state.transactions.push({
        id: transactionId,
        clientId,
        type: "plan_change",
        amount: client.planType === "prepaid" ? client.balance ?? 0 : client.limit ?? 0,
        description: "Ajuste administrativo de plano/financeiro",
        timestamp,
        newBalanceOrUsage: client.planType === "prepaid" ? client.balance ?? 0 : client.consumed ?? 0,
      });
    }

    return clone(client);
  }

  async updateClientName(clientId: string, name: string) {
    const client = this.requireClient(clientId);
    client.name = name;
    return clone(client);
  }

  async getBalance(clientId: string) {
    const client = this.normalizeClientBillingPeriod(this.requireClient(clientId), new Date().toISOString());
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
    const client = this.normalizeClientBillingPeriod(this.requireClient(clientId), timestamp);
    if (client.planType === "prepaid") {
      client.balance = (client.balance ?? 0) + amount;
    } else {
      client.limit = (client.limit ?? 0) + amount;
    }
    this.state.transactions.push({
      id: transactionId,
      clientId: client.id,
      type: "credit",
      amount,
      description: client.planType === "prepaid" ? "Recarga via dashboard administrativo" : "Ajuste de limite de consumo pós-pago",
      timestamp,
      newBalanceOrUsage: client.planType === "prepaid" ? client.balance ?? 0 : client.consumed ?? 0,
    });
    return clone(client);
  }

  async changeClientPlan(clientId: string, planType: Client["planType"], amountArg: number | undefined, transactionId: string, timestamp: string) {
    const client = this.requireClient(clientId);
    if (client.planType === planType) {
      throw new AppError(400, "Cliente já está configurado com este plano");
    }

    if (planType === "prepaid") {
      const consumed = client.consumed ?? 0;
      const initialCredit = amountArg ?? 50;
      client.planType = "prepaid";
      client.balance = initialCredit - consumed;
      client.limit = undefined;
      client.consumed = undefined;
      client.billingPeriod = undefined;
      this.state.transactions.push({
        id: transactionId,
        clientId,
        type: "plan_change",
        amount: initialCredit,
        description: `Migração pós-pago -> pré-pago (compensação de consumo anterior: -${formatCurrency(consumed)})`,
        timestamp,
        newBalanceOrUsage: client.balance,
      });
    } else {
      const currentBalance = client.balance ?? 0;
      client.planType = "postpaid";
      client.limit = amountArg ?? 200;
      client.consumed = 0;
      client.billingPeriod = getBillingPeriod(new Date(timestamp));
      client.balance = undefined;
      this.state.transactions.push({
        id: transactionId,
        clientId,
        type: "plan_change",
        amount: currentBalance,
        description: `Migração pré-pago -> pós-pago. Saldo revertido: ${formatCurrency(currentBalance)}`,
        timestamp,
        newBalanceOrUsage: 0,
      });
    }
    return clone(client);
  }

  async listTransactions(clientId: string) {
    return clone(this.state.transactions
      .filter(transaction => transaction.clientId === clientId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
  }

  async listConversations(clientId: string) {
    return clone(this.state.conversations
      .filter(conversation => conversation.clientId === clientId)
      .map(conversation => this.withLatestMessage(conversation)));
  }

  async getConversationById(id: string) {
    return clone(this.state.conversations.find(conversation => conversation.id === id) ?? null);
  }

  async createConversation(clientId: string, recipientName: string, recipientPhone: string) {
    const conversation: Conversation = {
      id: generateId("convo"),
      clientId,
      recipientId: generateId("recip"),
      recipientName,
      recipientPhone,
      lastMessageContent: "Conversa criada. Envie uma mensagem!",
      lastMessageTime: new Date().toISOString(),
      unreadCount: 0,
    };
    this.state.conversations.push(conversation);
    return clone(conversation);
  }

  async listMessagesForConversation(conversationId: string) {
    const conversation = this.requireConversation(conversationId);
    if (conversation.unreadCount > 0) conversation.unreadCount = 0;
    return clone(this.state.messages.filter(message => message.conversationId === conversationId));
  }

  async listMessagesForClient(clientId: string, filters: { priority?: string; status?: string }) {
    const conversationIds = new Set(this.state.conversations.filter(c => c.clientId === clientId).map(c => c.id));
    return clone(this.state.messages
      .filter(message => conversationIds.has(message.conversationId))
      .filter(message => !filters.priority || message.priority === filters.priority)
      .filter(message => !filters.status || message.status === filters.status));
  }

  async getMessageById(id: string) {
    return clone(this.state.messages.find(message => message.id === id) ?? null);
  }

  async createChargedMessage(input: {
    clientId: string;
    conversationId: string;
    content: string;
    priority: Message["priority"];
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
    if (input.idempotencyKey) {
      const existing = this.idempotency.get(input.idempotencyKey);
      if (existing) {
        if (existing.clientId !== input.clientId || existing.requestHash !== requestHash) {
          throw new AppError(409, "Idempotency-Key reutilizada com payload diferente.");
        }
        const message = this.state.messages.find(candidate => candidate.id === existing.response.id);
        const conversation = message ? this.state.conversations.find(candidate => candidate.id === message.conversationId) : null;
        const client = this.requireClient(input.clientId);
        return {
          client: clone(client),
          conversation: clone(conversation ?? this.requireConversation(input.conversationId)),
          message: clone(message ?? this.requireMessage(existing.response.id)),
          transaction: clone(this.state.transactions.find(tx => tx.clientId === input.clientId) ?? {
            id: input.transactionId,
            clientId: input.clientId,
            type: "debit",
            amount: existing.response.cost,
            description: "Replay idempotente",
            timestamp: existing.response.timestamp,
            newBalanceOrUsage: existing.response.currentBalance,
          }),
          currentBalance: existing.response.currentBalance,
          cost: existing.response.cost,
          response: existing.response,
          replayed: true,
        };
      }
    }

    const client = this.requireClient(input.clientId);
    this.normalizeClientBillingPeriod(client, input.timestamp);
    const conversation = this.requireConversation(input.conversationId);
    if (conversation.clientId !== client.id) throw new AppError(403, "Conversa pertence a outra empresa.");

    const charge = applyMessageCharge(client, input.priority, input.transactionId, input.timestamp);
    if ("status" in charge) throw new AppError(charge.status, charge.error, charge.details);

    const message: Message = {
      id: input.messageId,
      conversationId: input.conversationId,
      content: input.content,
      sentBy: { id: client.id, type: "client" },
      timestamp: input.timestamp,
      priority: input.priority,
      messageType: input.messageType,
      status: "queued",
      cost: charge.cost,
    };
    conversation.lastMessageContent = message.content;
    conversation.lastMessageTime = message.timestamp;
    this.state.transactions.push(charge.transaction);
    this.state.messages.push(message);
    this.outbox.set(message.id, { messageId: message.id, status: "pending", attempts: 0 });

    const response = {
      id: message.id,
      status: message.status,
      timestamp: message.timestamp,
      messageType: message.messageType,
      estimatedDelivery: new Date(new Date(input.timestamp).getTime() + 4500).toISOString(),
      cost: charge.cost,
      currentBalance: charge.currentBalance,
    };
    if (input.idempotencyKey) {
      this.idempotency.set(input.idempotencyKey, { clientId: input.clientId, requestHash, response });
    }

    return {
      client: clone(client),
      conversation: clone(conversation),
      message: clone(message),
      transaction: clone(charge.transaction),
      currentBalance: charge.currentBalance,
      cost: charge.cost,
      response,
      replayed: false,
    };
  }

  async listPendingOutbox(limit = 100) {
    const pendingIds = [...this.outbox.values()]
      .filter(entry => entry.status === "pending" || entry.status === "failed")
      .slice(0, limit)
      .map(entry => entry.messageId);
    return clone(this.state.messages.filter(message => pendingIds.includes(message.id)));
  }

  async markOutboxEnqueued(messageId: string) {
    const entry = this.outbox.get(messageId);
    if (entry) this.outbox.set(messageId, { ...entry, status: "enqueued", attempts: entry.attempts + 1, lastError: undefined });
  }

  async markOutboxFailed(messageId: string, error: string) {
    const entry = this.outbox.get(messageId);
    if (entry) this.outbox.set(messageId, { ...entry, status: "failed", attempts: entry.attempts + 1, lastError: error });
  }

  async updateMessageStatus(messageId: string, status: MessageStatus) {
    const message = this.state.messages.find(candidate => candidate.id === messageId);
    if (!message) throw new AppError(404, "Mensagem não encontrada");
    message.status = status;
    return clone(message);
  }

  async listMessagesByStatus(statuses: MessageStatus[]) {
    return clone(this.state.messages.filter(message => statuses.includes(message.status)));
  }

  async getQueueSummary(): Promise<QueueSummary> {
    const queued = this.state.messages.filter(message => message.status === "queued");
    return {
      queued: queued.length,
      processing: this.state.messages.filter(message => message.status === "processing").length,
      urgentQueued: queued.filter(message => message.priority === "urgent").length,
      normalQueued: queued.filter(message => message.priority === "normal").length,
    };
  }

  getMutableMessagesForTests() {
    return this.state.messages;
  }

  private requireClient(clientId: string) {
    const client = this.state.clients.find(candidate => candidate.id === clientId);
    if (!client) throw new AppError(404, "Cliente não encontrado");
    return client;
  }

  private requireConversation(conversationId: string) {
    const conversation = this.state.conversations.find(candidate => candidate.id === conversationId);
    if (!conversation) throw new AppError(404, "Conversa não encontrada");
    return conversation;
  }

  private requireMessage(messageId: string) {
    const message = this.state.messages.find(candidate => candidate.id === messageId);
    if (!message) throw new AppError(404, "Mensagem não encontrada");
    return message;
  }

  private normalizeClientBillingPeriod(client: Client, timestamp: string) {
    if (client.planType !== "postpaid") return client;

    const currentPeriod = getBillingPeriod(new Date(timestamp));
    if (client.billingPeriod === currentPeriod) return client;

    const previousPeriod = client.billingPeriod ?? "sem-periodo";
    const previousConsumed = client.consumed ?? 0;
    client.consumed = 0;
    client.billingPeriod = currentPeriod;
    this.state.transactions.push({
      id: generateId("tx"),
      clientId: client.id,
      type: "cycle_reset",
      amount: 0,
      description: `Fechamento automático do ciclo ${previousPeriod}. Consumo anterior: ${formatCurrency(previousConsumed)}.`,
      timestamp,
      newBalanceOrUsage: 0,
    });
    return client;
  }

  private withLatestMessage(conversation: Conversation) {
    const latest = this.state.messages
      .filter(message => message.conversationId === conversation.id)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0];
    return latest
      ? { ...conversation, lastMessageContent: latest.content, lastMessageTime: latest.timestamp }
      : conversation;
  }
}

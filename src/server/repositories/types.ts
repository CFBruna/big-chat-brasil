import { Client, Conversation, FinancialTransaction, Message, MessagePriority, MessageStatus, MessageType } from "../../types";

export interface CreateClientInput {
  name: string;
  documentId: string;
  documentType: "CPF" | "CNPJ";
  planType: "prepaid" | "postpaid";
  balance?: number;
  limit?: number;
  active?: boolean;
}

export interface UpdateClientAdminInput {
  name?: string;
  documentId?: string;
  documentType?: "CPF" | "CNPJ";
  planType?: "prepaid" | "postpaid";
  balance?: number;
  limit?: number;
  consumed?: number;
  active?: boolean;
}

export interface ChargedMessageResult {
  client: Client;
  conversation: Conversation;
  message: Message;
  transaction: FinancialTransaction;
  currentBalance: number;
  cost: number;
  response: {
    id: string;
    status: Message["status"];
    timestamp: string;
    messageType: MessageType;
    estimatedDelivery: string;
    cost: number;
    currentBalance: number;
  };
  replayed: boolean;
}

export interface QueueSummary {
  queued: number;
  processing: number;
  urgentQueued: number;
  normalQueued: number;
}

export interface AppRepository {
  init(): Promise<void>;
  close(): Promise<void>;
  resetToDefaults(): Promise<void>;
  listClients(): Promise<Client[]>;
  listDemoClients(): Promise<Client[]>;
  getClientById(id: string): Promise<Client | null>;
  getClientByDocumentId(documentId: string): Promise<Client | null>;
  ping(): Promise<void>;
  createClient(input: CreateClientInput): Promise<Client>;
  updateClientAdmin(clientId: string, input: UpdateClientAdminInput, transactionId: string, timestamp: string): Promise<Client>;
  updateClientName(clientId: string, name: string): Promise<Client>;
  getBalance(clientId: string): Promise<{
    clientId: string;
    planType: Client["planType"];
    balance?: number;
    limit?: number;
    consumed?: number;
    billingPeriod?: string;
    remaining: number;
  }>;
  rechargeClient(clientId: string, amount: number, transactionId: string, timestamp: string): Promise<Client>;
  changeClientPlan(clientId: string, planType: Client["planType"], amountArg: number | undefined, transactionId: string, timestamp: string): Promise<Client>;
  listTransactions(clientId: string): Promise<FinancialTransaction[]>;
  listConversations(clientId: string): Promise<Conversation[]>;
  getConversationById(id: string): Promise<Conversation | null>;
  createConversation(clientId: string, recipientName: string, recipientPhone: string): Promise<Conversation>;
  listMessagesForConversation(conversationId: string): Promise<Message[]>;
  listMessagesForClient(clientId: string, filters: { priority?: string; status?: string }): Promise<Message[]>;
  getMessageById(id: string): Promise<Message | null>;
  createChargedMessage(input: {
    clientId: string;
    conversationId: string;
    content: string;
    priority: MessagePriority;
    messageType: MessageType;
    messageId: string;
    transactionId: string;
    timestamp: string;
    idempotencyKey?: string;
  }): Promise<ChargedMessageResult>;
  listPendingOutbox(limit?: number): Promise<Message[]>;
  markOutboxEnqueued(messageId: string): Promise<void>;
  markOutboxFailed(messageId: string, error: string): Promise<void>;
  updateMessageStatus(messageId: string, status: MessageStatus): Promise<Message>;
  listMessagesByStatus(statuses: MessageStatus[]): Promise<Message[]>;
  getQueueSummary(): Promise<QueueSummary>;
  getMutableMessagesForTests?(): Message[];
}

import { Queue, Worker } from "bullmq";
import { selectNextQueuedMessage } from "../../domain/queue";
import { Message, MessageStatus } from "../../types";
import { EventHub } from "../events";
import { AppRepository } from "../repositories/types";

const QUEUE_NAME = "bcb-message-delivery";
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export interface QueueStatus {
  queued: number;
  processing: number;
  urgentQueued: number;
  normalQueued: number;
  processed: number;
  failed: number;
  lastProcessedAt: string | null;
  waiting?: number;
  active?: number;
  completed?: number;
  delayed?: number;
  retried?: number;
}

export interface MessageQueueService {
  start(): Promise<void>;
  close(): Promise<void>;
  addMessage(message: Message): Promise<void>;
  reconcilePending(): Promise<void>;
  getStatus(): Promise<QueueStatus>;
  processOneForTests?(): Promise<void>;
  resetForTests?(): void;
}

export class BullMqMessageQueue implements MessageQueueService {
  private readonly queue: Queue;
  private worker: Worker | null = null;
  private processed = 0;
  private failed = 0;
  private lastProcessedAt: string | null = null;
  private consecutiveUrgent = 0;
  private readonly connection: {
    host: string;
    port: number;
    username?: string;
    password?: string;
    maxRetriesPerRequest: null;
  };

  constructor(
    private readonly repo: AppRepository,
    private readonly events: EventHub,
    redisUrl: string,
  ) {
    const parsed = new URL(redisUrl);
    this.connection = {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      username: parsed.username || undefined,
      password: parsed.password || undefined,
      maxRetriesPerRequest: null,
    };
    this.queue = new Queue(QUEUE_NAME, { connection: this.connection });
  }

  async start() {
    this.worker = new Worker(
      QUEUE_NAME,
      async job => {
        try {
          const processed = await this.processNextQueuedMessage();
          if (processed) {
            this.processed += 1;
            this.lastProcessedAt = new Date().toISOString();
          }
        } catch (error) {
          const messageId = job.data.messageId as string | undefined;
          if (messageId && job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
            await this.markFailed(messageId);
            this.failed += 1;
          }
          throw error;
        }
      },
      {
        connection: this.connection,
        concurrency: 1,
      },
    );
  }

  async close() {
    await this.worker?.close();
    await this.queue.close();
  }

  async addMessage(message: Message) {
    try {
      await this.queue.add(
        "deliver-message",
        { messageId: message.id },
        {
          jobId: message.id,
          // Todos os jobs entram com a mesma prioridade no BullMQ.
          // A ordem real de processamento é decidida por selectNextQueuedMessage no domínio.
          // O BullMQ aqui serve só pra dispatch assíncrono, retry e backoff.
          priority: 3,
          attempts: 3,
          backoff: { type: "exponential", delay: 500 },
          removeOnComplete: 500,
          removeOnFail: 500,
        },
      );
      await this.repo.markOutboxEnqueued(message.id);
    } catch (error) {
      await this.repo.markOutboxFailed(message.id, error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  async reconcilePending() {
    const outboxPending = await this.repo.listPendingOutbox();
    for (const message of outboxPending) {
      await this.addMessage(message);
    }

    const pending = await this.repo.listMessagesByStatus(["processing"]);
    for (const message of pending) {
      await this.repo.updateMessageStatus(message.id, "queued");
      await this.addMessage({ ...message, status: "queued" });
    }
  }

  async getStatus() {
    const summary = await this.repo.getQueueSummary();
    const counts = await this.queue.getJobCounts("waiting", "active", "completed", "failed", "delayed", "prioritized");
    return {
      ...summary,
      processed: this.processed + (counts.completed ?? 0),
      failed: this.failed + (counts.failed ?? 0),
      lastProcessedAt: this.lastProcessedAt,
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      completed: counts.completed ?? 0,
      delayed: counts.delayed ?? 0,
      retried: counts.delayed ?? 0,
    };
  }

  resetForTests() {}

  private async processNextQueuedMessage() {
    // Busca as mensagens em fila e deixa o domínio escolher qual processar.
    // consecutiveUrgent fica em memória do worker. Funciona bem com um único processo.
    // Se escalar pra múltiplos workers, vai precisar mover esse estado pra algum lugar
    // compartilhado (Redis ou banco) pra o controle de burst funcionar de verdade.
    const queued = await this.repo.listMessagesByStatus(["queued"]);
    const selection = selectNextQueuedMessage(queued, this.consecutiveUrgent);
    if (!selection.message) return false;

    this.consecutiveUrgent = selection.consecutiveUrgent;
    await this.processMessage(selection.message.id);

    // Agenda novo tick enquanto houver mensagens pendentes.
    if ((await this.repo.listMessagesByStatus(["queued"])).length > 0) {
      await this.queue.add(
        "deliver-message",
        { messageId: selection.message.id, dispatch: true },
        {
          jobId: `dispatch-${selection.message.id}-${Date.now()}`,
          priority: 3,
          attempts: 3,
          backoff: { type: "exponential", delay: 500 },
          removeOnComplete: 500,
          removeOnFail: 500,
        },
      );
    }

    return true;
  }

  private async processMessage(messageId: string) {
    const message = await this.repo.updateMessageStatus(messageId, "processing");
    this.emitStatus(message, "processing");
    await wait(1000);

    const sent = await this.repo.updateMessageStatus(messageId, "sent");
    this.emitStatus(sent, "sent");
    await wait(1500);

    const delivered = await this.repo.updateMessageStatus(messageId, "delivered");
    this.emitStatus(delivered, "delivered");
    await wait(2000);

    const read = await this.repo.updateMessageStatus(messageId, "read");
    this.emitStatus(read, "read");
  }

  private async markFailed(messageId: string) {
    const failed = await this.repo.updateMessageStatus(messageId, "failed");
    this.emitStatus(failed, "failed");
  }

  private emitStatus(message: Message, status: MessageStatus) {
    void this.repo.getConversationById(message.conversationId).then(conversation => {
      if (!conversation) return;
      this.events.emit(conversation.clientId, "message.status.updated", {
        messageId: message.id,
        conversationId: message.conversationId,
        status,
      });
      if (status === "sent") this.events.emit(conversation.clientId, "conversation.updated", conversation);
    });
  }
}

export class MemoryMessageQueue implements MessageQueueService {
  private processed = 0;
  private failed = 0;
  private lastProcessedAt: string | null = null;
  private consecutiveUrgent = 0;

  constructor(private readonly repo: AppRepository, private readonly events: EventHub) {}

  async start() {}
  async close() {}

  async addMessage(_message: Message) {}

  async reconcilePending() {
    const outboxPending = await this.repo.listPendingOutbox();
    for (const message of outboxPending) {
      await this.repo.markOutboxEnqueued(message.id);
    }

    const processing = await this.repo.listMessagesByStatus(["processing"]);
    for (const message of processing) {
      await this.repo.updateMessageStatus(message.id, "queued");
    }
  }

  async getStatus() {
    return {
      ...(await this.repo.getQueueSummary()),
      processed: this.processed,
      failed: this.failed,
      lastProcessedAt: this.lastProcessedAt,
    };
  }

  async processOneForTests() {
    const queued = await this.repo.listMessagesByStatus(["queued"]);
    const selection = selectNextQueuedMessage(queued, this.consecutiveUrgent);
    const next = selection.message;
    if (!next) return;
    this.consecutiveUrgent = selection.consecutiveUrgent;
    const message = await this.repo.updateMessageStatus(next.id, "processing");
    this.processed += 1;
    this.lastProcessedAt = new Date().toISOString();
    const conversation = await this.repo.getConversationById(message.conversationId);
    if (conversation) {
      this.events.emit(conversation.clientId, "message.status.updated", {
        messageId: message.id,
        conversationId: message.conversationId,
        status: "processing",
      });
    }
  }

  resetForTests() {
    this.processed = 0;
    this.failed = 0;
    this.lastProcessedAt = null;
    this.consecutiveUrgent = 0;
  }
}

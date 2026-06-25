import { PoolClient } from "pg";
import { DEFAULT_CLIENTS, DEFAULT_CONVERSATIONS, DEFAULT_MESSAGES, DEFAULT_TRANSACTIONS } from "../data/defaults";

type MigrationClient = Pick<PoolClient, "query">;

const migrations = [
  {
    id: "001_initial_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS bcb_clients (
        id VARCHAR(50) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        document_id VARCHAR(50) NOT NULL UNIQUE,
        document_type VARCHAR(20) NOT NULL,
        balance NUMERIC(12, 2),
        limit_amount NUMERIC(12, 2),
        consumed NUMERIC(12, 2),
        billing_period VARCHAR(7),
        plan_type VARCHAR(50) NOT NULL,
        active BOOLEAN NOT NULL DEFAULT true
      );

      CREATE TABLE IF NOT EXISTS bcb_conversations (
        id VARCHAR(50) PRIMARY KEY,
        client_id VARCHAR(50) NOT NULL REFERENCES bcb_clients(id),
        recipient_id VARCHAR(50) NOT NULL,
        recipient_name VARCHAR(255) NOT NULL,
        recipient_phone VARCHAR(50) NOT NULL,
        last_message_content TEXT,
        last_message_time TIMESTAMP WITH TIME ZONE,
        unread_count INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS bcb_messages (
        id VARCHAR(50) PRIMARY KEY,
        conversation_id VARCHAR(50) NOT NULL REFERENCES bcb_conversations(id),
        content TEXT NOT NULL,
        sender_id VARCHAR(50) NOT NULL,
        sender_type VARCHAR(50) NOT NULL,
        timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        priority VARCHAR(50) NOT NULL,
        message_type VARCHAR(20) NOT NULL DEFAULT 'whatsapp',
        status VARCHAR(50) NOT NULL,
        cost NUMERIC(10, 2) DEFAULT 0.00
      );

      CREATE TABLE IF NOT EXISTS bcb_transactions (
        id VARCHAR(50) PRIMARY KEY,
        client_id VARCHAR(50) NOT NULL REFERENCES bcb_clients(id),
        type VARCHAR(50) NOT NULL,
        amount NUMERIC(12, 2) NOT NULL,
        description TEXT,
        timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        new_balance_or_usage NUMERIC(12, 2)
      );

      CREATE INDEX IF NOT EXISTS idx_bcb_conversations_client_id ON bcb_conversations(client_id);
      CREATE INDEX IF NOT EXISTS idx_bcb_messages_conversation_id ON bcb_messages(conversation_id);
      CREATE INDEX IF NOT EXISTS idx_bcb_messages_status_priority ON bcb_messages(status, priority);
      CREATE INDEX IF NOT EXISTS idx_bcb_transactions_client_id ON bcb_transactions(client_id);
    `,
  },
  {
    id: "002_idempotency_and_outbox",
    sql: `
      CREATE TABLE IF NOT EXISTS bcb_idempotency_keys (
        idempotency_key VARCHAR(160) PRIMARY KEY,
        client_id VARCHAR(50) NOT NULL REFERENCES bcb_clients(id),
        request_hash VARCHAR(128) NOT NULL,
        response_body JSONB NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS bcb_queue_outbox (
        id VARCHAR(80) PRIMARY KEY,
        message_id VARCHAR(50) NOT NULL UNIQUE REFERENCES bcb_messages(id),
        status VARCHAR(30) NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_bcb_queue_outbox_status ON bcb_queue_outbox(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_bcb_idempotency_client_id ON bcb_idempotency_keys(client_id);
    `,
  },
  {
    id: "003_normalize_portuguese_labels",
    sql: `
      UPDATE bcb_clients
      SET name = CASE id
        WHEN 'empresa-alfa' THEN 'Clínica Horizonte S/A'
        WHEN 'bruna-silva' THEN 'Bruna Silva Consultoria'
        WHEN 'cliente-saldo-baixo' THEN 'João Pereira Serviços'
        WHEN 'consumidor-no-limite' THEN 'Logística Ponto Sul Ltda'
        WHEN 'empresa-inativa' THEN 'Solaris Eventos Ltda'
        ELSE name
      END
      WHERE id IN ('empresa-alfa', 'bruna-silva', 'cliente-saldo-baixo', 'consumidor-no-limite', 'empresa-inativa');

      UPDATE bcb_conversations
      SET recipient_name = CASE id
        WHEN 'convo-1' THEN 'Ana Paula Martins'
        WHEN 'convo-2' THEN 'Roberto Lima'
        WHEN 'convo-3' THEN 'Fernanda Costa (campanha ativa)'
        WHEN 'convo-4' THEN 'Patrícia Nunes'
        WHEN 'convo-5' THEN 'Equipe Expedição Centro'
        ELSE recipient_name
      END
      WHERE id IN ('convo-1', 'convo-2', 'convo-3', 'convo-4', 'convo-5');

      UPDATE bcb_transactions
      SET description = CASE description
        WHEN 'Envio de Mensagem Normal' THEN 'Envio de mensagem normal'
        WHEN 'Envio de Mensagem Urgente' THEN 'Envio de mensagem urgente'
        WHEN 'Aumento de Limite Pós-Pago' THEN 'Aumento de limite pós-pago'
        WHEN 'Carga Inicial de Creditos' THEN 'Carga inicial de créditos'
        WHEN 'Ativacao Plano Pos-Pago' THEN 'Ativação do plano pós-pago'
        WHEN 'Recarga via Dashboard Administracao' THEN 'Recarga via dashboard administrativo'
        WHEN 'Cadastro administrativo com limite pos-pago' THEN 'Cadastro administrativo com limite pós-pago'
        ELSE description
      END
      WHERE description IN (
        'Envio de Mensagem Normal',
        'Envio de Mensagem Urgente',
        'Aumento de Limite Pós-Pago',
        'Carga Inicial de Creditos',
        'Ativacao Plano Pos-Pago',
        'Recarga via Dashboard Administracao',
        'Cadastro administrativo com limite pos-pago'
      );
    `,
  },
  {
    id: "004_message_type_and_billing_period",
    sql: `
      ALTER TABLE bcb_clients
      ADD COLUMN IF NOT EXISTS billing_period VARCHAR(7);

      ALTER TABLE bcb_messages
      ADD COLUMN IF NOT EXISTS message_type VARCHAR(20) NOT NULL DEFAULT 'whatsapp';

      UPDATE bcb_clients
      SET billing_period = TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM')
      WHERE plan_type = 'postpaid' AND billing_period IS NULL;

      UPDATE bcb_clients
      SET billing_period = NULL
      WHERE plan_type = 'prepaid';
    `,
  },
];

export const runMigrations = async (client: MigrationClient) => {
  await client.query(`
    CREATE TABLE IF NOT EXISTS bcb_schema_migrations (
      id VARCHAR(100) PRIMARY KEY,
      applied_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  for (const migration of migrations) {
    const existing = await client.query("SELECT id FROM bcb_schema_migrations WHERE id = $1", [migration.id]);
    if (existing.rowCount === 0) {
      await client.query("BEGIN");
      try {
        await client.query(migration.sql);
        await client.query("INSERT INTO bcb_schema_migrations (id) VALUES ($1)", [migration.id]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  }
};

export const seedDefaultsIfEmpty = async (client: MigrationClient) => {
  const result = await client.query("SELECT COUNT(*) FROM bcb_clients");
  if (Number(result.rows[0]?.count ?? 0) > 0) return;

  await client.query("BEGIN");
  try {
    for (const item of DEFAULT_CLIENTS) {
      await client.query(
        `INSERT INTO bcb_clients (id, name, document_id, document_type, balance, limit_amount, consumed, billing_period, plan_type, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [item.id, item.name, item.documentId, item.documentType, item.balance ?? null, item.limit ?? null, item.consumed ?? null, item.billingPeriod ?? null, item.planType, item.active],
      );
    }

    for (const item of DEFAULT_CONVERSATIONS) {
      await client.query(
        `INSERT INTO bcb_conversations (id, client_id, recipient_id, recipient_name, recipient_phone, last_message_content, last_message_time, unread_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [item.id, item.clientId, item.recipientId, item.recipientName, item.recipientPhone, item.lastMessageContent, item.lastMessageTime, item.unreadCount],
      );
    }

    for (const item of DEFAULT_MESSAGES) {
      await client.query(
        `INSERT INTO bcb_messages (id, conversation_id, content, sender_id, sender_type, timestamp, priority, message_type, status, cost)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [item.id, item.conversationId, item.content, item.sentBy.id, item.sentBy.type, item.timestamp, item.priority, item.messageType, item.status, item.cost],
      );
    }

    for (const item of DEFAULT_TRANSACTIONS) {
      await client.query(
        `INSERT INTO bcb_transactions (id, client_id, type, amount, description, timestamp, new_balance_or_usage)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [item.id, item.clientId, item.type, item.amount, item.description, item.timestamp, item.newBalanceOrUsage],
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
};

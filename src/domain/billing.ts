import { Client, FinancialTransaction, MessagePriority } from "../types";

// Preço por prioridade. O canal (SMS/WhatsApp) não afeta o custo;
// a classificação existe para roteamento e exibição, não para precificação.
export const MESSAGE_COST_BY_PRIORITY: Record<MessagePriority, number> = {
  normal: 0.25,
  urgent: 0.5,
};

const formatCurrency = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;

export interface ChargeRejected {
  status: 402;
  error: string;
  details: string;
}

export interface AppliedCharge {
  cost: number;
  currentBalance: number;
  transaction: FinancialTransaction;
}

export const getMessageCost = (priority: MessagePriority) => MESSAGE_COST_BY_PRIORITY[priority];

/**
 * Aplica o custo da mensagem no cliente e retorna o resultado.
 *
 * Devolve um erro 402 se o saldo ou limite não cobrir o custo.
 *
 * Muta o `client` diretamente — intencional: o repositório já travou
 * o registro com FOR UPDATE e vai persistir o estado logo depois.
 */
export const applyMessageCharge = (
  client: Client,
  priority: MessagePriority,
  transactionId: string,
  timestamp: string,
): AppliedCharge | ChargeRejected => {
  const cost = getMessageCost(priority);
  const priorityLabel = priority === "urgent" ? "urgente" : "normal";

  if (client.planType === "prepaid") {
    const balance = client.balance || 0;
    if (balance < cost) {
      return {
        status: 402,
        error: "Saldo insuficiente",
        details: `Mensagem ${priorityLabel} custa ${formatCurrency(cost)}, seu saldo atual é ${formatCurrency(balance)}. Faça uma nova recarga de saldo no painel financeiro para prosseguir.`,
      };
    }

    client.balance = balance - cost;
    return {
      cost,
      currentBalance: client.balance,
      transaction: {
        id: transactionId,
        clientId: client.id,
        type: "debit",
        amount: cost,
        description: `Envio de mensagem ${priorityLabel}`,
        timestamp,
        newBalanceOrUsage: client.balance,
      },
    };
  }

  const limit = client.limit || 0;
  const consumed = client.consumed || 0;
  if (consumed + cost > limit) {
    return {
      status: 402,
      error: "Limite de consumo excedido",
      details: `Mensagem ${priorityLabel} custa ${formatCurrency(cost)}. Seu plano pós-pago consumiu ${formatCurrency(consumed)} de um limite máximo de ${formatCurrency(limit)}. Aumente seu limite no painel financeiro ou mude de plano.`,
    };
  }

  client.consumed = consumed + cost;
  return {
    cost,
    currentBalance: client.consumed,
    transaction: {
      id: transactionId,
      clientId: client.id,
      type: "debit",
      amount: cost,
      description: `Envio de mensagem ${priorityLabel}`,
      timestamp,
      newBalanceOrUsage: client.consumed,
    },
  };
};

export interface Client {
  id: string;
  name: string;
  documentId: string;
  documentType: 'CPF' | 'CNPJ';
  balance?: number;
  limit?: number;
  consumed?: number;
  billingPeriod?: string;
  planType: 'prepaid' | 'postpaid';
  active: boolean;
}

export interface Conversation {
  id: string;
  clientId: string;
  recipientId: string;
  recipientName: string;
  recipientPhone: string;
  lastMessageContent: string;
  lastMessageTime: string;
  unreadCount: number;
}

export type MessageStatus = 'queued' | 'processing' | 'sent' | 'delivered' | 'read' | 'failed';
export type MessagePriority = 'normal' | 'urgent';
export type MessageType = 'sms' | 'whatsapp';

export interface Message {
  id: string;
  conversationId: string;
  content: string;
  sentBy: {
    id: string;
    type: 'client' | 'user';
  };
  timestamp: string;
  priority: MessagePriority;
  messageType: MessageType;
  status: MessageStatus;
  cost: number;
}

export interface FinancialTransaction {
  id: string;
  clientId: string;
  type: 'credit' | 'debit' | 'refund' | 'plan_change' | 'cycle_reset';
  amount: number;
  description: string;
  timestamp: string;
  newBalanceOrUsage: number;
}

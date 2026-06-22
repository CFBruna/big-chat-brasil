import { AlertCircle, ArrowLeft, ArrowRight, BadgeInfo, Loader2, ShieldAlert, Sparkles } from "lucide-react";
import { FormEvent, ReactNode, RefObject } from "react";
import { Client, Conversation, Message, MessagePriority, MessageType } from "../../types";
import { MessageBubble } from "./MessageBubble";
import { MessageComposer } from "./MessageComposer";

interface ConversationCostStats {
  normal: { count: number; total: number };
  urgent: { count: number; total: number };
  total: number;
}

interface ChatThreadPanelProps {
  client: Client;
  activeConversation: Conversation;
  availableLimit: number;
  errorChat: string | null;
  syncUnavailable: boolean;
  loadingMessages: boolean;
  filteredMessages: Message[];
  messages: Message[];
  aiSuggestion: string | null;
  suggestingAI: boolean;
  inputText: string;
  setInputText: (value: string) => void;
  sendingMessage: boolean;
  priority: MessagePriority;
  setPriority: (priority: MessagePriority) => void;
  messageType: MessageType;
  setMessageType: (messageType: MessageType) => void;
  messageSearchQuery: string;
  setMessageSearchQuery: (value: string) => void;
  showConversationCosts: boolean;
  setShowConversationCosts: (value: boolean) => void;
  conversationCostStats: ConversationCostStats;
  messagesContainerRef: RefObject<HTMLDivElement | null>;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  formatCurrency: (value: number) => string;
  getStatusIcon: (status: Message["status"]) => ReactNode;
  onBackToList: () => void;
  onOpenFinance: () => void;
  onRequestAISuggestion: () => void;
  onUseSuggestion: () => void;
  onDismissSuggestion: () => void;
  onSendMessage: (event: FormEvent) => void;
}

export function ChatThreadPanel({
  client,
  activeConversation,
  availableLimit,
  errorChat,
  syncUnavailable,
  loadingMessages,
  filteredMessages,
  messages,
  aiSuggestion,
  suggestingAI,
  inputText,
  setInputText,
  sendingMessage,
  priority,
  setPriority,
  messageType,
  setMessageType,
  messageSearchQuery,
  setMessageSearchQuery,
  showConversationCosts,
  setShowConversationCosts,
  conversationCostStats,
  messagesContainerRef,
  messagesEndRef,
  formatCurrency,
  getStatusIcon,
  onBackToList,
  onOpenFinance,
  onRequestAISuggestion,
  onUseSuggestion,
  onDismissSuggestion,
  onSendMessage,
}: ChatThreadPanelProps) {
  return (
    <>
      <div className="p-3 sm:p-4 bg-white border-b border-slate-200 flex justify-between items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onBackToList}
          className="lg:hidden p-2 rounded-xl bg-slate-100 text-slate-700 border border-slate-200"
          aria-label="Voltar para lista de conversas"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="space-y-0.5 min-w-0 flex-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
            Canal especial de suporte ativo
          </span>
          <h4 className="font-bold text-slate-800 text-sm truncate">
            {activeConversation.recipientName}
          </h4>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right text-xs shrink-0 hidden sm:block">
            <span className="text-slate-400 block text-[9px] uppercase font-bold">
              {client.planType === "prepaid" ? "Saldo para envios" : "Limite para envios"}
            </span>
            <p className="font-mono font-bold text-slate-800">
              {client.planType === "prepaid"
                ? formatCurrency(client.balance || 0)
                : `Limite disponível: ${formatCurrency(availableLimit)}`}
            </p>
          </div>
        </div>
      </div>

      {errorChat && (
        <div className="bg-rose-50 border-b border-rose-100 p-3.5 text-xs text-rose-800 flex items-start gap-2.5">
          <ShieldAlert className="h-4.5 w-4.5 text-rose-600 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-bold">{errorChat}</p>
            <p className="text-[11px] text-rose-700/90">
              Seu saldo/limite não cobre as tarifas impostas pela operadora para despachar a fila. Adicione créditos ou configure uma tolerância maior de consumo corporativo.
            </p>
          </div>
          <button
            onClick={onOpenFinance}
            className="text-xs bg-rose-600 hover:bg-slate-905 text-white font-bold px-2.5 sm:px-3 py-1 rounded-lg shrink-0 flex items-center gap-1"
          >
            <span className="hidden sm:inline">Recarregar</span>
            <span className="sm:hidden">Saldo</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      )}

      {syncUnavailable && (
        <div className="bg-amber-50 border-b border-amber-100 p-3 text-xs text-amber-800 flex items-start gap-2.5">
          <AlertCircle className="h-4.5 w-4.5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">Conexão com a API temporariamente indisponível.</p>
            <p className="text-[11px] text-amber-700/90">
              O painel vai tentar sincronizar novamente com intervalo progressivo. Verifique se o servidor está rodando em `localhost:3000`.
            </p>
          </div>
        </div>
      )}

      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4 overscroll-contain">
        {loadingMessages ? (
          <div className="flex flex-col items-center justify-center h-full text-slate-400">
            <Loader2 className="h-8 w-8 animate-spin text-slate-350 mb-2" />
            <span className="text-xs">Sincronizando histórico...</span>
          </div>
        ) : filteredMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center max-w-sm mx-auto space-y-2 text-slate-400">
            <BadgeInfo className="h-8 w-8 stroke-[1.5]" />
            <p className="text-xs font-semibold">Tópico inicializado sem mensagens</p>
            <p className="text-[11px]">Seja o primeiro a enviar! Digite algo no rodapé e escolha a prioridade para disparar as tarifas do gateway.</p>
          </div>
        ) : (
          filteredMessages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              statusIcon={getStatusIcon(message.status)}
              formatCurrency={formatCurrency}
            />
          ))
        )}

        {aiSuggestion && (
          <div className="flex flex-col items-start max-w-full sm:max-w-[85%] border-l-2 border-teal-500 bg-white shadow-md rounded-r-xl p-4 space-y-2 animate-fade-in">
            <div className="flex items-center gap-1 text-teal-600 font-bold text-[11px] uppercase tracking-wide">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Copiloto de resposta inteligente (Gemini)</span>
            </div>
            <blockquote className="text-xs text-slate-700 italic leading-relaxed">
              "{aiSuggestion}"
            </blockquote>
            <div className="flex gap-2">
              <button
                onClick={onUseSuggestion}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-[10px] cursor-pointer"
              >
                Usar rascunho
              </button>
              <button
                onClick={onDismissSuggestion}
                className="px-2.5 py-1.5 text-slate-400 hover:text-slate-650 rounded-lg text-[10px] font-medium"
              >
                Descartar rascunho
              </button>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <MessageComposer
        inputText={inputText}
        setInputText={setInputText}
        sendingMessage={sendingMessage}
        onSubmit={onSendMessage}
        priority={priority}
        setPriority={setPriority}
        messageType={messageType}
        setMessageType={setMessageType}
        suggestingAI={suggestingAI}
        messagesLength={messages.length}
        onRequestAISuggestion={onRequestAISuggestion}
        messageSearchQuery={messageSearchQuery}
        setMessageSearchQuery={setMessageSearchQuery}
        showConversationCosts={showConversationCosts}
        setShowConversationCosts={setShowConversationCosts}
        conversationCostStats={conversationCostStats}
        formatCurrency={formatCurrency}
      />
    </>
  );
}

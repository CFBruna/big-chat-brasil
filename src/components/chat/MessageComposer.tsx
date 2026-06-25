import { Coins, Loader2, Search, Send, Sparkles } from "lucide-react";
import { FormEvent } from "react";
import { MessagePriority, MessageType } from "../../types";

interface ConversationCostStats {
  normal: { count: number; total: number };
  urgent: { count: number; total: number };
  total: number;
}

interface MessageComposerProps {
  inputText: string;
  setInputText: (value: string) => void;
  sendingMessage: boolean;
  onSubmit: (event: FormEvent) => void;
  priority: MessagePriority;
  setPriority: (priority: MessagePriority) => void;
  messageType: MessageType;
  setMessageType: (messageType: MessageType) => void;
  suggestingAI: boolean;
  messagesLength: number;
  onRequestAISuggestion: () => void;
  messageSearchQuery: string;
  setMessageSearchQuery: (value: string) => void;
  showConversationCosts: boolean;
  setShowConversationCosts: (value: boolean) => void;
  conversationCostStats: ConversationCostStats;
  formatCurrency: (value: number) => string;
}

export function MessageComposer({
  inputText,
  setInputText,
  sendingMessage,
  onSubmit,
  priority,
  setPriority,
  messageType,
  setMessageType,
  suggestingAI,
  messagesLength,
  onRequestAISuggestion,
  messageSearchQuery,
  setMessageSearchQuery,
  showConversationCosts,
  setShowConversationCosts,
  conversationCostStats,
  formatCurrency,
}: MessageComposerProps) {
  return (
    <>
      <div className="px-3 sm:px-4 py-2 bg-slate-100 flex flex-col xl:flex-row gap-2 xl:items-center xl:justify-between border-t border-slate-200 text-xs shrink-0 select-none">
        <div className="flex gap-1.5 items-center min-w-0">
          <button
            type="button"
            onClick={onRequestAISuggestion}
            disabled={suggestingAI || messagesLength === 0}
            className="inline-flex items-center gap-1.5 bg-gradient-to-r from-teal-500 to-indigo-600 hover:from-teal-600 hover:to-indigo-700 text-white rounded-lg px-3 py-1 text-[10px] font-semibold transition-all cursor-pointer disabled:opacity-50 shrink-0"
            title="Gera uma resposta inteligente usando IA baseada no contexto do chat."
          >
            {suggestingAI ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Analisando histórico...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Sugerir resposta com IA</span>
              </>
            )}
          </button>
          <span className="text-[10px] text-slate-400 italic hidden sm:inline">
            * Inspirado em GPTMaker.ai
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <div className="relative min-w-0 sm:min-w-[220px]">
            <span className="absolute left-2.5 top-2 text-slate-400">
              <Search className="h-3.5 w-3.5" />
            </span>
            <input
              type="text"
              placeholder="Buscar nesta conversa..."
              value={messageSearchQuery}
              onChange={(event) => setMessageSearchQuery(event.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-[10px] focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
          </div>

          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1 overflow-x-auto">
            <span className="text-[10px] text-slate-400 font-semibold mr-1 shrink-0">Canal:</span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="message-type-radio"
                value="whatsapp"
                checked={messageType === "whatsapp"}
                onChange={() => setMessageType("whatsapp")}
                className="accent-emerald-600 h-3 w-3"
              />
              <span className="text-[10px] text-slate-600">WhatsApp</span>
            </label>
            <span className="text-slate-300 mx-1">|</span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="message-type-radio"
                value="sms"
                checked={messageType === "sms"}
                onChange={() => setMessageType("sms")}
                className="accent-slate-900 h-3 w-3"
              />
              <span className="text-[10px] text-slate-600">SMS</span>
            </label>
          </div>

          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1 overflow-x-auto">
            <span className="text-[10px] text-slate-400 font-semibold mr-1 shrink-0">Prioridade:</span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="priority-radio"
                value="normal"
                checked={priority === "normal"}
                onChange={() => setPriority("normal")}
                className="accent-slate-900 h-3 w-3"
              />
              <span className="text-[10px] text-slate-600" title="Custo de R$ 0,25. Processamento padrão">Normal (R$ 0,25)</span>
            </label>
            <span className="text-slate-300 mx-1">|</span>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="priority-radio"
                value="urgent"
                checked={priority === "urgent"}
                onChange={() => setPriority("urgent")}
                className="accent-rose-600 h-3 w-3"
              />
              <span className="text-[10px] font-bold text-rose-600" title="Custo de R$ 0,50. Prioridade imediata com anti-starvation">Urgente (R$ 0,50)</span>
            </label>
          </div>
        </div>
      </div>

      <div className="p-3 sm:p-4 bg-white border-t border-slate-200 shrink-0">
        <form onSubmit={onSubmit} className="flex gap-2.5">
          <input
            type="text"
            value={inputText}
            onChange={(event) => setInputText(event.target.value)}
            placeholder="Escreva sua resposta de suporte empresarial..."
            disabled={sendingMessage}
            className="min-w-0 flex-1 px-3 sm:px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 transition-all font-sans"
          />
          <button
            type="submit"
            disabled={sendingMessage || !inputText.trim()}
            className="px-3 sm:px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white rounded-xl font-bold text-xs transition-all flex items-center gap-1 cursor-pointer shadow-sm shrink-0"
          >
            {sendingMessage ? (
              <Loader2 className="h-4 w-4 animate-spin text-white" />
            ) : (
              <>
                <span className="hidden sm:inline">Enviar</span>
                <Send className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </form>

        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowConversationCosts(!showConversationCosts)}
            className="w-full flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-white hover:border-slate-300 transition-all"
          >
            <span className="flex items-center gap-2">
              <Coins className="h-3.5 w-3.5 text-orange-500" />
              Consumo desta conversa
            </span>
            <span className="font-mono text-slate-900">{formatCurrency(conversationCostStats.total)}</span>
          </button>

          {showConversationCosts && (
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-[11px] shadow-xs">
              <div className="rounded-lg bg-slate-50 p-2">
                <span className="block text-slate-400 font-bold uppercase tracking-wider">Normais</span>
                <strong className="block text-slate-800 font-mono mt-1">{conversationCostStats.normal.count} msg</strong>
                <span className="block text-slate-600 font-mono">{formatCurrency(conversationCostStats.normal.total)}</span>
              </div>
              <div className="rounded-lg bg-rose-50 p-2">
                <span className="block text-rose-600 font-bold uppercase tracking-wider">Urgentes</span>
                <strong className="block text-rose-700 font-mono mt-1">{conversationCostStats.urgent.count} msg</strong>
                <span className="block text-rose-700 font-mono">{formatCurrency(conversationCostStats.urgent.total)}</span>
              </div>
              <div className="rounded-lg bg-slate-900 p-2 text-white">
                <span className="block text-slate-300 font-bold uppercase tracking-wider">Total</span>
                <strong className="block font-mono mt-1">{conversationCostStats.normal.count + conversationCostStats.urgent.count} msg</strong>
                <span className="block font-mono">{formatCurrency(conversationCostStats.total)}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

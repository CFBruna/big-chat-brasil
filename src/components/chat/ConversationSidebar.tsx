import {
  Building2,
  Coins,
  CreditCard,
  Inbox,
  Loader2,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  UserPlus,
} from "lucide-react";
import { Client, Conversation } from "../../types";
import FinancePanel from "../FinancePanel";
import { ConversationItem } from "./ConversationItem";

interface ConversationSidebarProps {
  client: Client;
  token: string;
  activeView: "chat" | "finance";
  conversations: Conversation[];
  selectedConversation: Conversation | null;
  loadingConversations: boolean;
  conversationSearchQuery: string;
  setConversationSearchQuery: (value: string) => void;
  showMobileFinance: boolean;
  showChatThread: boolean;
  refreshingClient: boolean;
  clientRefreshFeedback: { type: "success" | "error"; text: string } | null;
  availableLimit: number;
  formatCurrency: (value: number) => string;
  formatDoc: (doc: string) => string;
  onSelectConversation: (conversation: Conversation) => void;
  onOpenConversationList: () => void;
  onOpenFinance: () => void;
  onOpenAddModal: () => void;
  onRefreshClientClick: () => void;
  onRefreshClient: () => Promise<boolean> | boolean | void;
  onClientUpdate: (updated: Client) => void;
  onLogout?: () => void;
}

export function ConversationSidebar({
  client,
  token,
  activeView,
  conversations,
  selectedConversation,
  loadingConversations,
  conversationSearchQuery,
  setConversationSearchQuery,
  showMobileFinance,
  showChatThread,
  refreshingClient,
  clientRefreshFeedback,
  availableLimit,
  formatCurrency,
  formatDoc,
  onSelectConversation,
  onOpenConversationList,
  onOpenFinance,
  onOpenAddModal,
  onRefreshClientClick,
  onRefreshClient,
  onClientUpdate,
  onLogout,
}: ConversationSidebarProps) {
  const sortedAndFiltered = [...conversations]
    .filter(convo =>
      convo.recipientName.toLowerCase().includes(conversationSearchQuery.toLowerCase()) ||
      convo.recipientPhone.includes(conversationSearchQuery)
    )
    .sort((a, b) => new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime());

  return (
    <div className={`lg:col-auto border-r border-slate-200 flex-col bg-slate-50 lg:h-full ${showMobileFinance ? "h-auto min-h-svh lg:min-h-0" : "h-svh min-h-[520px] lg:min-h-0"} ${showChatThread ? "hidden lg:flex" : "flex"}`}>
      <div className="px-4 pt-5 pb-3 bg-slate-50 border-b border-slate-200 space-y-4">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-slate-900 text-white flex items-center justify-center shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-black text-slate-900 leading-tight tracking-tight">
                Big Chat Brasil
              </h1>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                Central de atendimento
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 px-3 py-3 shadow-sm space-y-2">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-4 min-w-0">
                <p className="text-xs font-black text-slate-800 truncate min-w-0">
                  {client.name}
                </p>
                <span className="text-[10px] bg-slate-900 text-white font-black px-2 py-1 rounded-lg uppercase tracking-wide shrink-0 whitespace-nowrap">
                  {client.planType === "prepaid" ? "Pré-pago" : "Pós-pago"}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 font-mono truncate">
                {client.documentType}: {formatDoc(client.documentId)}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm px-3 py-3 flex flex-wrap items-center gap-3">
          <Coins className="h-4.5 w-4.5 text-orange-500 shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block">
              {client.planType === "prepaid" ? "Saldo disponível" : "Limite disponível"}
            </span>
            <span className="font-mono font-black text-xs text-slate-900 tracking-tight">
              {client.planType === "prepaid"
                ? formatCurrency(client.balance || 0)
                : formatCurrency(availableLimit)}
            </span>
          </div>
          <button
            onClick={onRefreshClientClick}
            disabled={refreshingClient}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-50 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            title={refreshingClient ? "Atualizando saldo..." : "Sincronizar saldo agora"}
            aria-label={refreshingClient ? "Atualizando saldo" : "Sincronizar saldo agora"}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingClient ? "animate-spin" : ""}`} />
          </button>
          {clientRefreshFeedback && (
            <div
              className={`basis-full pl-7 -mt-1 text-[10px] font-semibold ${
                clientRefreshFeedback.type === "success" ? "text-emerald-600" : "text-amber-600"
              }`}
            >
              {clientRefreshFeedback.text}
            </div>
          )}
        </div>

        <nav className="space-y-1">
          <button
            type="button"
            onClick={onOpenConversationList}
            className={`w-full h-9 rounded-lg px-3 text-xs font-black uppercase tracking-wide flex items-center gap-2 transition-all ${
              activeView === "chat"
                ? "bg-slate-900 text-white"
                : "text-slate-700 hover:bg-white"
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            Conversas
          </button>
          <button
            type="button"
            onClick={onOpenFinance}
            className={`w-full h-9 rounded-lg px-3 text-xs font-black uppercase tracking-wide flex items-center gap-2 transition-all ${
              activeView === "finance"
                ? "bg-slate-900 text-white"
                : "text-slate-700 hover:bg-white"
            }`}
          >
            <CreditCard className="h-4 w-4" />
            Financeiro e plano
          </button>
        </nav>
      </div>

      {showMobileFinance ? (
        <>
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-3">
            <div className="flex justify-between items-center gap-2">
              <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                <span>Financeiro e plano</span>
              </h3>
              <button
                type="button"
                onClick={onRefreshClient}
                className="inline-flex items-center gap-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[10px] font-bold cursor-pointer transition-all shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Atualizar</span>
              </button>
            </div>
          </div>

          <div className="p-3 bg-slate-50">
            <FinancePanel client={client} token={token} onClientUpdate={onClientUpdate} />
          </div>
        </>
      ) : (
        <>
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-3">
            <div className="flex justify-between items-center gap-2">
              <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <Inbox className="h-3.5 w-3.5 text-slate-400" />
                <span>Canais ativos ({conversations.length})</span>
              </h3>
              <button
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-1 bg-emerald-400 hover:bg-emerald-500 text-slate-950 rounded-lg px-2.5 py-1.5 text-[10px] font-bold cursor-pointer transition-all shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Novo canal</span>
              </button>
            </div>

            <div className="relative">
              <span className="absolute left-3 top-2.5 text-slate-400">
                <Search className="h-4 w-4" />
              </span>
              <input
                type="text"
                placeholder="Buscar contatos ou telefone..."
                value={conversationSearchQuery}
                onChange={(event) => setConversationSearchQuery(event.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 p-3 bg-slate-50">
            {loadingConversations ? (
              <div className="flex justify-center items-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
              </div>
            ) : conversations.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs px-4">
                Nenhuma conversa ativa encontrada. Crie um canal com um novo cliente final acima!
              </div>
            ) : sortedAndFiltered.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs px-4">
                Nenhum contato coincide com a busca.
              </div>
            ) : (
              sortedAndFiltered.map((convo) => (
                <ConversationItem
                  key={convo.id}
                  conversation={convo}
                  selected={selectedConversation?.id === convo.id}
                  onSelect={onSelectConversation}
                />
              ))
            )}
          </div>
        </>
      )}

      <div className="bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
        <div className="p-3.5 space-y-2 border-b border-slate-200">
          <div className="flex justify-between font-semibold">
            <span>Fila de envios (FIFO):</span>
            <span className="text-emerald-600 flex items-center gap-1 font-mono">
              <span className="h-2 w-2 bg-emerald-400 rounded-full animate-pulse" />
              Ativa
            </span>
          </div>
          <p className="text-[10px] text-slate-400 leading-relaxed leading-normal">
            * Contatos com prioridade <span className="font-black text-rose-600">Urgente</span> ganham prioridade imediata na fila.
          </p>
        </div>
        <div className="px-3.5 py-3 flex items-center justify-between gap-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <span className="h-2 w-2 bg-emerald-400 rounded-full" />
            Canal seguro
          </span>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-slate-900 hover:bg-slate-900 hover:text-white transition-all"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

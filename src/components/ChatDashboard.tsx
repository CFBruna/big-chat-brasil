import React, { useState, useEffect, useRef } from "react";
import { Client, Conversation, Message, MessagePriority, MessageType } from "../types";
import FinancePanel from "./FinancePanel";
import { ChatThreadPanel } from "./chat/ChatThreadPanel";
import { ConversationSidebar } from "./chat/ConversationSidebar";
import { NewConversationModal } from "./chat/NewConversationModal";
import { 
  MessageSquare, Check, CheckCheck, 
  Loader2, AlertTriangle, Clock
} from "lucide-react";

interface ChatDashboardProps {
  client: Client;
  token: string;
  activeView: "chat" | "finance";
  onNavigateToChat: () => void;
  onNavigateToFinance: () => void;
  onRefreshClient: () => Promise<boolean> | boolean | void;
  onClientUpdate: (updated: Client) => void;
  onLogout?: () => void;
}

const FEEDBACK_DURATION_MS = 5000;

export default function ChatDashboard({
  client,
  token,
  activeView,
  onNavigateToChat,
  onNavigateToFinance,
  onRefreshClient,
  onClientUpdate,
  onLogout,
}: ChatDashboardProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationSearchQuery, setConversationSearchQuery] = useState("");
  const [messageSearchQuery, setMessageSearchQuery] = useState("");
  const [inputText, setInputText] = useState("");
  const [priority, setPriority] = useState<MessagePriority>("normal");
  const [messageType, setMessageType] = useState<MessageType>("whatsapp");
  const [showConversationCosts, setShowConversationCosts] = useState(false);
  
  // New conversation modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newRecipientName, setNewRecipientName] = useState("");
  const [newRecipientPhone, setNewRecipientPhone] = useState("");
  const [addModalError, setAddModalError] = useState<string | null>(null);
  const [loadingAddModal, setLoadingAddModal] = useState(false);

  // States
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [errorChat, setErrorChat] = useState<string | null>(null);
  const [syncUnavailable, setSyncUnavailable] = useState(false);
  const [suggestingAI, setSuggestingAI] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [refreshingClient, setRefreshingClient] = useState(false);
  const [clientRefreshFeedback, setClientRefreshFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const pendingIdempotencyKeysRef = useRef<Map<string, string>>(new Map());
  const [isDesktop, setIsDesktop] = useState(false);

  const createIdempotencyKey = () => {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
    return `${Date.now()}-${pendingIdempotencyKeysRef.current.size}`;
  };

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    const updateLayout = () => setIsDesktop(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, []);

  useEffect(() => {
    if (!errorChat) return;

    const timeoutId = setTimeout(() => setErrorChat(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [errorChat]);

  useEffect(() => {
    if (!addModalError) return;

    const timeoutId = setTimeout(() => setAddModalError(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [addModalError]);

  useEffect(() => {
    if (!syncUnavailable) return;

    const timeoutId = setTimeout(() => setSyncUnavailable(false), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [syncUnavailable]);

  useEffect(() => {
    if (!clientRefreshFeedback) return;

    const timeoutId = setTimeout(() => setClientRefreshFeedback(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [clientRefreshFeedback]);

  // Load conversations
  const fetchConversations = async (silent = false) => {
    try {
      if (!silent) setLoadingConversations(true);
      const res = await fetch("/api/conversations", {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSyncUnavailable(false);
        setConversations(data);
        // Desktop opens the first thread immediately; mobile starts from the conversation list.
        if (isDesktop && data.length > 0 && !selectedConversation) {
          setSelectedConversation(data[0]);
        }
      }
    } catch {
      setSyncUnavailable(true);
    } finally {
      if (!silent) setLoadingConversations(false);
    }
  };

  // Load messages for chosen conversation
  const fetchMessages = async (convoId: string, silent = false) => {
    try {
      if (!silent) setLoadingMessages(true);
      const res = await fetch(`/api/conversations/${convoId}/messages`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSyncUnavailable(false);
        setMessages(data);
      }
    } catch {
      setSyncUnavailable(true);
    } finally {
      if (!silent) setLoadingMessages(false);
    }
  };

  // Initial load
  useEffect(() => {
    fetchConversations();
  }, [token, isDesktop]);

  // Synchronize unreadCount locally when a conversation is active to clear the badge instantly
  useEffect(() => {
    if (selectedConversation) {
      setConversations(prev => 
        prev.map(c => c.id === selectedConversation.id ? { ...c, unreadCount: 0 } : c)
      );
    }
  }, [selectedConversation?.id]);

  // Polling for conversations list in background to keep sidebar previews and badges updated
  useEffect(() => {
    if (!token) return;
    
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let consecutiveFailures = 0;

    const scheduleNextSync = () => {
      if (cancelled) return;
      const nextDelay = consecutiveFailures > 0
        ? Math.min(30000, 5000 * consecutiveFailures)
        : 3000;
      timeoutId = setTimeout(syncConvos, nextDelay);
    };

    const syncConvos = async () => {
      if (document.visibilityState === "hidden") {
        scheduleNextSync();
        return;
      }

      try {
        const res = await fetch("/api/conversations", {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          consecutiveFailures = 0;
          setSyncUnavailable(false);
          setConversations(prev => {
            return data.map((convo: any) => {
              if (selectedConversation && convo.id === selectedConversation.id) {
                return { ...convo, unreadCount: 0 };
              }
              return convo;
            });
          });
        } else {
          consecutiveFailures += 1;
          setSyncUnavailable(true);
        }
      } catch {
        consecutiveFailures += 1;
        setSyncUnavailable(true);
      } finally {
        scheduleNextSync();
      }
    };

    timeoutId = setTimeout(syncConvos, 3000);
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [token, selectedConversation?.id]);

  // Server-Sent Events update local state directly; avoid refetch loops that look like page reloads.
  useEffect(() => {
    if (!token) return;

    const events = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);

    const handleMessageCreated = (event: Event) => {
      const payload = JSON.parse((event as MessageEvent).data) as { message?: Message };
      if (payload.message && payload.message.conversationId === selectedConversation?.id) {
        setMessages((current) => {
          if (current.some((message) => message.id === payload.message!.id)) return current;
          return [...current, payload.message!];
        });
      }
      fetchConversations(true);
    };

    const handleMessageStatusUpdated = (event: Event) => {
      const payload = JSON.parse((event as MessageEvent).data) as {
        messageId?: string;
        conversationId?: string;
        status?: Message["status"];
      };
      if (payload.conversationId !== selectedConversation?.id || !payload.messageId || !payload.status) return;
      setMessages((current) =>
        current.map((message) =>
          message.id === payload.messageId ? { ...message, status: payload.status! } : message
        )
      );
    };

    events.addEventListener("message.status.updated", handleMessageStatusUpdated);
    events.addEventListener("message.created", handleMessageCreated);
    events.addEventListener("conversation.created", () => fetchConversations(true));
    events.addEventListener("conversation.updated", () => fetchConversations(true));
    events.onerror = () => {
      events.close();
    };

    return () => events.close();
  }, [token, selectedConversation?.id]);

  // Fetch messages when conversation changes
  useEffect(() => {
    if (selectedConversation) {
      fetchMessages(selectedConversation.id);
      setErrorChat(null);
      setAiSuggestion(null);
      setShowConversationCosts(false);
      setMessageSearchQuery("");
    }
  }, [selectedConversation?.id]);

  // Keep chat autoscroll scoped to the message pane, never to the full page.
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    requestAnimationFrame(() => {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    });
  }, [selectedConversation?.id, messages.length, aiSuggestion]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConversation || !inputText.trim() || sendingMessage) return;

    setSendingMessage(true);
    setErrorChat(null);
    setAiSuggestion(null);

    let pendingPayloadKey: string | null = null;
    let releaseIdempotencyKey = false;

    try {
      const sentContent = inputText.trim();
      const sentPriority = priority;
      const sentMessageType = messageType;
      const sentConversationId = selectedConversation.id;
      const messagePayload = {
        conversationId: sentConversationId,
        content: sentContent,
        priority: sentPriority,
        messageType: sentMessageType
      };
      const payloadKey = JSON.stringify(messagePayload);
      pendingPayloadKey = payloadKey;
      const idempotencyKey = pendingIdempotencyKeysRef.current.get(payloadKey) ?? createIdempotencyKey();
      pendingIdempotencyKeysRef.current.set(payloadKey, idempotencyKey);

      const response = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey
        },
        body: JSON.stringify(messagePayload)
      });

      const data = await response.json();
      if (!response.ok) {
        releaseIdempotencyKey = response.status >= 400 && response.status < 500;
        if (response.status === 402) {
          // Blocked due to financial credits limit
          throw new Error(`[Bloqueio Financeiro] ${data.details || data.error}`);
        }
        throw new Error(data.error || "Houve uma falha ao tentar entregar o SMS.");
      }
      releaseIdempotencyKey = true;

      setInputText("");
      setMessages((current) => {
        if (current.some((message) => message.id === data.id)) return current;
        return [
          ...current,
          {
            id: data.id,
            conversationId: sentConversationId,
            content: sentContent,
            sentBy: { id: client.id, type: "client" },
            timestamp: data.timestamp,
            priority: sentPriority,
            messageType: data.messageType ?? sentMessageType,
            status: data.status,
            cost: data.cost,
          },
        ];
      });
      onClientUpdate({
        ...client,
        balance: client.planType === "prepaid" ? data.currentBalance : client.balance,
        consumed: client.planType === "postpaid" ? data.currentBalance : client.consumed,
      });
      fetchConversations(true);
    } catch (err: any) {
      setErrorChat(err.message || "Erro de rede ao despachar mensagem.");
    } finally {
      if (pendingPayloadKey && releaseIdempotencyKey) pendingIdempotencyKeysRef.current.delete(pendingPayloadKey);
      setSendingMessage(false);
    }
  };

  // AI Copilot response suggestion simulator/call to Gemini
  const handleRequestAISuggestion = async () => {
    if (!selectedConversation) return;

    setSuggestingAI(true);
    setErrorChat(null);
    setAiSuggestion(null);

    try {
      const response = await fetch("/api/ai/suggest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ conversationId: selectedConversation.id })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Erro ao gerar recomendação.");
      }

      setAiSuggestion(data.text);
    } catch (err: any) {
      setErrorChat("Falha ao se comunicar com o copiloto de IA: " + err.message);
    } finally {
      setSuggestingAI(false);
    }
  };

  // Inject AI suggestion directly into input field
  const useSuggestion = () => {
    if (aiSuggestion) {
      setInputText(aiSuggestion);
      setAiSuggestion(null);
    }
  };

  // Handle adding a new conversation contact
  const handleAddNewContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRecipientName.trim() || !newRecipientPhone.trim()) {
      setAddModalError("Por favor, preencha todos os campos.");
      return;
    }

    setLoadingAddModal(true);
    setAddModalError(null);

    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          recipientName: newRecipientName,
          recipientPhone: newRecipientPhone
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro de servidor ao agendar contato.");
      }

      // Add to list, select it and close modal
      setConversations((prev) => [data, ...prev]);
      setSelectedConversation(data);
      setShowAddModal(false);
      setNewRecipientName("");
      setNewRecipientPhone("");
    } catch (err: any) {
      setAddModalError(err.message || "Erro inesperado.");
    } finally {
      setLoadingAddModal(false);
    }
  };

  const getStatusIcon = (status: Message["status"]) => {
    switch (status) {
      case "queued":
        return <Clock className="h-3.5 w-3.5 text-slate-400 animate-pulse" />;
      case "processing":
        return <Loader2 className="h-3.5 w-3.5 text-indigo-500 animate-spin" />;
      case "sent":
        return <Check className="h-3.5 w-3.5 text-slate-400" />;
      case "delivered":
        return <CheckCheck className="h-3.5 w-3.5 text-slate-500" />;
      case "read":
        return <CheckCheck className="h-3.5 w-3.5 text-emerald-500" />;
      default:
        return <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />;
    }
  };

  // Search inside messages historically
  const filteredMessages = messages.filter((m) =>
    m.content.toLowerCase().includes(messageSearchQuery.toLowerCase())
  );

  const conversationCostStats = messages
    .filter((message) => message.sentBy.type === "client" && message.cost > 0)
    .reduce(
      (acc, message) => {
        if (message.priority === "urgent") {
          acc.urgent.count += 1;
          acc.urgent.total += message.cost;
        } else {
          acc.normal.count += 1;
          acc.normal.total += message.cost;
        }
        acc.total += message.cost;
        return acc;
      },
      {
        normal: { count: 0, total: 0 },
        urgent: { count: 0, total: 0 },
        total: 0,
      }
  );

  const formatCurrency = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;
  const availableLimit = Math.max(0, (client.limit || 0) - (client.consumed || 0));

  const formatDoc = (doc: string) => {
    if (doc.length === 11) {
      return doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    }
    if (doc.length === 14) {
      return doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
    }
    return doc;
  };

  const handleSelectConversation = (conversation: Conversation) => {
    setSelectedConversation(conversation);
    if (activeView !== "chat") {
      onNavigateToChat();
    }
  };

  const handleOpenConversationList = () => {
    setSelectedConversation(null);
    onNavigateToChat();
  };

  const handleOpenFinance = () => {
    setSelectedConversation(null);
    onNavigateToFinance();
  };

  const handleRefreshClientClick = async () => {
    if (refreshingClient) return;

    setRefreshingClient(true);
    setClientRefreshFeedback(null);
    try {
      const refreshed = await onRefreshClient();
      setClientRefreshFeedback(
        refreshed === false
          ? { type: "error", text: "Não foi possível atualizar agora." }
          : { type: "success", text: "Saldo atualizado agora." }
      );
    } catch {
      setClientRefreshFeedback({ type: "error", text: "Não foi possível atualizar agora." });
    } finally {
      setRefreshingClient(false);
    }
  };

  const activeConversation = activeView === "chat" ? selectedConversation : null;
  const showChatThread = Boolean(activeConversation);
  const showMobileFinance = activeView === "finance" && !isDesktop;
  const showDesktopFinance = activeView === "finance" && isDesktop;

  return (
    <div id="chat-dashboard-container" className={`grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)] bg-white shadow-sm min-h-svh lg:min-h-0 lg:h-svh lg:w-full lg:max-w-[1880px] lg:border-x lg:border-slate-200 lg:shadow-xl ${showMobileFinance ? "overflow-visible lg:overflow-hidden" : "overflow-hidden"}`}>
      
      <ConversationSidebar
        client={client}
        token={token}
        activeView={activeView}
        conversations={conversations}
        selectedConversation={selectedConversation}
        loadingConversations={loadingConversations}
        conversationSearchQuery={conversationSearchQuery}
        setConversationSearchQuery={setConversationSearchQuery}
        showMobileFinance={showMobileFinance}
        showChatThread={showChatThread}
        refreshingClient={refreshingClient}
        clientRefreshFeedback={clientRefreshFeedback}
        availableLimit={availableLimit}
        formatCurrency={formatCurrency}
        formatDoc={formatDoc}
        onSelectConversation={handleSelectConversation}
        onOpenConversationList={handleOpenConversationList}
        onOpenFinance={handleOpenFinance}
        onOpenAddModal={() => setShowAddModal(true)}
        onRefreshClientClick={handleRefreshClientClick}
        onRefreshClient={onRefreshClient}
        onClientUpdate={onClientUpdate}
        onLogout={onLogout}
      />

      {/* RIGHT COLUMN: Active Panel */}
      <div className={`lg:col-auto flex-col h-svh min-h-[520px] lg:min-h-0 lg:h-full bg-slate-50 ${showDesktopFinance || showChatThread ? "flex" : "hidden lg:flex"}`}>
        {showDesktopFinance ? (
          <div className="h-full overflow-y-auto p-3 sm:p-5 lg:p-6">
            <FinancePanel client={client} token={token} onClientUpdate={onClientUpdate} />
          </div>
        ) : showChatThread ? (
          <ChatThreadPanel
            client={client}
            activeConversation={activeConversation!}
            availableLimit={availableLimit}
            errorChat={errorChat}
            syncUnavailable={syncUnavailable}
            loadingMessages={loadingMessages}
            filteredMessages={filteredMessages}
            messages={messages}
            aiSuggestion={aiSuggestion}
            suggestingAI={suggestingAI}
            inputText={inputText}
            setInputText={setInputText}
            sendingMessage={sendingMessage}
            priority={priority}
            setPriority={setPriority}
            messageType={messageType}
            setMessageType={setMessageType}
            messageSearchQuery={messageSearchQuery}
            setMessageSearchQuery={setMessageSearchQuery}
            showConversationCosts={showConversationCosts}
            setShowConversationCosts={setShowConversationCosts}
            conversationCostStats={conversationCostStats}
            messagesContainerRef={messagesContainerRef}
            messagesEndRef={messagesEndRef}
            formatCurrency={formatCurrency}
            getStatusIcon={getStatusIcon}
            onBackToList={() => setSelectedConversation(null)}
            onOpenFinance={handleOpenFinance}
            onRequestAISuggestion={handleRequestAISuggestion}
            onUseSuggestion={useSuggestion}
            onDismissSuggestion={() => setAiSuggestion(null)}
            onSendMessage={handleSendMessage}
          />
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-slate-400 p-8 text-center bg-white space-y-4">
            <MessageSquare className="h-12 w-12 text-slate-300 stroke-[1.25]" />
            <div>
              <h3 className="font-bold text-slate-800 text-sm">Selecione uma conversa</h3>
              <p className="text-xs text-slate-500 max-w-xs mx-auto mt-1">
                Escolha um canal de cliente no menu lateral esquerdo para carregar o histórico de suporte ou inicie um novo canal.
              </p>
            </div>
            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2 bg-slate-950 hover:bg-slate-850 text-white rounded-xl text-xs font-bold transition-all shadow-sm"
            >
              Iniciar chat com novo destinatário
            </button>
          </div>
        )}
      </div>

      {showAddModal && (
        <NewConversationModal
          recipientName={newRecipientName}
          setRecipientName={setNewRecipientName}
          recipientPhone={newRecipientPhone}
          setRecipientPhone={setNewRecipientPhone}
          error={addModalError}
          loading={loadingAddModal}
          onSubmit={handleAddNewContact}
          onClose={() => setShowAddModal(false)}
        />
      )}

    </div>
  );
}

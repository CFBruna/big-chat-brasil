// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ChatDashboard from "../src/components/ChatDashboard";
import FinancePanel from "../src/components/FinancePanel";
import LoginScreen from "../src/components/LoginScreen";
import { NewConversationModal } from "../src/components/chat/NewConversationModal";
import { Client, Conversation, FinancialTransaction } from "../src/types";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const primaryClient: Client = {
  id: "empresa-alfa",
  name: "Clínica Horizonte S/A",
  documentId: "12345678000199",
  documentType: "CNPJ",
  balance: 154.5,
  planType: "prepaid",
  active: true,
};

const mockBrowserLayout = () => {
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
};

class MockEventSource {
  onerror: (() => void) | null = null;

  constructor(public readonly url: string) {}

  addEventListener = vi.fn();
  close = vi.fn();
}

describe("LoginScreen", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("loads demo accounts and authenticates through quick switch", async () => {
    const onLoginSuccess = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([primaryClient]))
      .mockResolvedValueOnce(jsonResponse({ token: primaryClient.id, client: primaryClient }));
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginScreen onLoginSuccess={onLoginSuccess} />);

    fireEvent.click(await screen.findByRole("button", { name: /Clínica Horizonte/i }));

    await waitFor(() => {
      expect(onLoginSuccess).toHaveBeenCalledWith(primaryClient.id, primaryClient);
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/demo/clients");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("shows validation feedback before manual login without document", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse([])));

    render(<LoginScreen onLoginSuccess={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /^Entrar$/i }));

    expect(screen.getByText("Por favor, preencha o documento.")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.queryByText("Por favor, preencha o documento.")).not.toBeInTheDocument();
  });
});

describe("FinancePanel", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders ledger entries and submits prepaid recharge", async () => {
    const onClientUpdate = vi.fn();
    const transactions: FinancialTransaction[] = [
      {
        id: "tx-test",
        clientId: primaryClient.id,
        type: "debit",
        amount: 0.25,
        description: "Envio de mensagem normal",
        timestamp: new Date("2026-06-22T12:00:00.000Z").toISOString(),
        newBalanceOrUsage: 154.25,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.endsWith("/transactions")) return jsonResponse(transactions);
        if (url.endsWith("/recharge") && init?.method === "POST") {
          return jsonResponse({ ...primaryClient, balance: 204.5 });
        }
        return jsonResponse({ error: "not found" }, 404);
      }),
    );

    render(<FinancePanel client={primaryClient} token={primaryClient.id} onClientUpdate={onClientUpdate} />);

    expect(await screen.findByText("Envio de mensagem normal")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("50,00"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: /Efetuar recarga/i }));

    await waitFor(() => {
      expect(onClientUpdate).toHaveBeenCalledWith(expect.objectContaining({ balance: 204.5 }));
    });
    expect(await screen.findByText("Sucesso! R$ 50,00 adicionados ao seu saldo.")).toBeInTheDocument();
  });

  it("refreshes the ledger immediately after increasing a postpaid limit", async () => {
    const postpaidClient: Client = {
      ...primaryClient,
      id: "postpaid-client",
      planType: "postpaid",
      balance: undefined,
      consumed: 20,
      limit: 100,
    };
    const onClientUpdate = vi.fn();
    let transactionCalls = 0;
    const limitIncreaseTransaction: FinancialTransaction = {
      id: "tx-limit",
      clientId: postpaidClient.id,
      type: "credit",
      amount: 50,
      description: "Aumento de limite pós-pago",
      timestamp: new Date("2026-06-22T12:10:00.000Z").toISOString(),
      newBalanceOrUsage: 150,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.endsWith("/transactions")) {
          transactionCalls += 1;
          return jsonResponse(transactionCalls === 1 ? [] : [limitIncreaseTransaction]);
        }
        if (url.endsWith("/recharge") && init?.method === "POST") {
          return jsonResponse({ ...postpaidClient, limit: 150 });
        }
        return jsonResponse({ error: "not found" }, 404);
      }),
    );

    render(<FinancePanel client={postpaidClient} token="jwt-token" onClientUpdate={onClientUpdate} />);

    expect(await screen.findByText("Nenhuma transação financeira registrada para este cliente.")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("50,00"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: /Aumentar limite/i }));

    await waitFor(() => {
      expect(onClientUpdate).toHaveBeenCalledWith(expect.objectContaining({ limit: 150 }));
    });
    expect(await screen.findByText("Aumento de limite pós-pago")).toBeInTheDocument();
    expect(transactionCalls).toBeGreaterThanOrEqual(2);
  });
});

describe("ChatDashboard", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sends an Idempotency-Key header when posting a message", async () => {
    mockBrowserLayout();
    vi.stubGlobal("EventSource", MockEventSource);

    const conversation: Conversation = {
      id: "convo-1",
      clientId: primaryClient.id,
      recipientId: "recipient-1",
      recipientName: "Maria Souza",
      recipientPhone: "(11) 99999-0000",
      lastMessageContent: "Olá",
      lastMessageTime: new Date("2026-06-22T12:00:00.000Z").toISOString(),
      unreadCount: 0,
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/conversations") return jsonResponse([conversation]);
      if (url === "/api/conversations/convo-1/messages") return jsonResponse([]);
      if (url === "/api/messages" && init?.method === "POST") {
        return jsonResponse(
          {
            id: "msg-1",
            timestamp: new Date("2026-06-22T12:01:00.000Z").toISOString(),
            status: "queued",
            cost: 0.25,
            currentBalance: 154.25,
          },
          201,
        );
      }
      return jsonResponse({ error: "not found" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ChatDashboard
        client={primaryClient}
        token="jwt-token"
        activeView="chat"
        onNavigateToChat={vi.fn()}
        onNavigateToFinance={vi.fn()}
        onRefreshClient={vi.fn()}
        onClientUpdate={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /Maria Souza/i }));
    const input = await screen.findByPlaceholderText("Escreva sua resposta de suporte empresarial...");

    fireEvent.change(input, { target: { value: "Mensagem com cobrança" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/messages",
        expect.objectContaining({ method: "POST" }),
      );
    });

    const postCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/messages" && init?.method === "POST");
    expect(postCall?.[1]?.headers).toEqual(
      expect.objectContaining({
        Authorization: "Bearer jwt-token",
        "Content-Type": "application/json",
        "Idempotency-Key": expect.any(String),
      }),
    );
  });

  it("swaps the mobile sidebar body between finance and conversations", async () => {
    mockBrowserLayout();
    vi.stubGlobal("EventSource", MockEventSource);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse([])));

    const onNavigateToChat = vi.fn();

    render(
      <ChatDashboard
        client={primaryClient}
        token="jwt-token"
        activeView="finance"
        onNavigateToChat={onNavigateToChat}
        onNavigateToFinance={vi.fn()}
        onRefreshClient={vi.fn()}
        onClientUpdate={vi.fn()}
      />,
    );

    expect(await screen.findByText("Plano atual")).toBeInTheDocument();
    expect(screen.queryByText(/Canais ativos/i)).not.toBeInTheDocument();

    const conversationButtons = await screen.findAllByRole("button", { name: /Conversas/i });
    const mobileConversationButton = conversationButtons.at(-1);

    expect(mobileConversationButton).toBeDefined();
    fireEvent.click(mobileConversationButton!);

    expect(onNavigateToChat).toHaveBeenCalledOnce();
  });
});

describe("NewConversationModal", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const defaultProps = {
    recipientName: "",
    setRecipientName: vi.fn(),
    recipientPhone: "",
    setRecipientPhone: vi.fn(),
    error: null,
    loading: false,
    onSubmit: vi.fn(),
    onClose: vi.fn(),
  };

  it("renders the name and phone fields and the submit button", () => {
    render(<NewConversationModal {...defaultProps} />);

    expect(screen.getByPlaceholderText("Ex: Ana Paula Martins")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Ex: (44) 99876-5432")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar canal/i })).toBeInTheDocument();
  });

  it("calls onClose when the close button or cancel button is clicked", () => {
    const onClose = vi.fn();
    render(<NewConversationModal {...defaultProps} onClose={onClose} />);

    fireEvent.click(screen.getByText("✕"));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Cancelar/i }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("displays the error message when the error prop is set", () => {
    render(<NewConversationModal {...defaultProps} error="Nome e telefone são campos necessários" />);

    expect(screen.getByText("Nome e telefone são campos necessários")).toBeInTheDocument();
  });

  it("disables the submit button and shows loading text when loading is true", () => {
    render(<NewConversationModal {...defaultProps} loading={true} />);

    const submitButton = screen.getByRole("button", { name: /Sincronizando.../i });
    expect(submitButton).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Confirmar canal/i })).not.toBeInTheDocument();
  });
});

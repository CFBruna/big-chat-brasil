import React, { useState, useEffect } from "react";
import { Client } from "../types";
import { Building2, User, Key, KeyRound, ArrowRight, Loader2, CreditCard, Layers } from "lucide-react";

interface LoginScreenProps {
  onLoginSuccess: (token: string, client: Client) => void;
}

const FEEDBACK_DURATION_MS = 5000;
const formatCurrency = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;

export default function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const [documentId, setDocumentId] = useState("");
  const [documentType, setDocumentType] = useState<"CPF" | "CNPJ">("CNPJ");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [presetClients, setPresetClients] = useState<Client[]>([]);

  // Fetch preset clients for quick login helper
  useEffect(() => {
    fetch("/api/demo/clients")
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setPresetClients(data);
        }
      })
      .catch((err) => console.error("Erro ao listar contas de teste:", err));
  }, []);

  useEffect(() => {
    if (!error) return;

    const timeoutId = setTimeout(() => setError(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [error]);

  const handleManualLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!documentId.trim()) {
      setError("Por favor, preencha o documento.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId, documentType }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Ocorreu um erro no login.");
      }

      onLoginSuccess(data.token, data.client);
    } catch (err: any) {
      setError(err.message || "Não foi possível conectar ao servidor.");
    } finally {
      setLoading(false);
    }
  };

  const handlePresetClick = async (client: Client) => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: client.documentId, documentType: client.documentType }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Erro ao conectar conta de teste.");
      }

      onLoginSuccess(data.token, data.client);
    } catch (err: any) {
      setError(err.message || "Não foi possível autenticar a conta de teste.");
    } finally {
      setLoading(false);
    }
  };

  const getBadgeClass = (client: Client) => {
    if (!client.active) return "bg-rose-50 text-rose-700 border-rose-200";
    if (client.planType === "prepaid") return "bg-emerald-50 text-emerald-700 border-emerald-200";
    return "bg-indigo-50 text-indigo-700 border-indigo-200";
  };

  const formatDoc = (doc: string) => {
    if (doc.length === 11) {
      return doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    }
    if (doc.length === 14) {
      return doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
    }
    return doc;
  };

  const truncateName = (name: string) => {
    return name.length > 18 ? `${name.slice(0, 18)}...` : name;
  };

  return (
    <div id="login-screen-root" className="min-h-svh bg-slate-50 flex flex-col items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-5xl bg-white rounded-2xl shadow-xl border border-slate-100 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        
        {/* Lef-Hand Presentation Branding */}
        <div className="lg:col-span-5 bg-gradient-to-br from-slate-900 via-slate-850 to-slate-950 p-5 sm:p-8 text-white flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-3 mt-4">
              <span className="h-10 w-10 rounded-2xl bg-white/10 border border-white/10 text-white flex items-center justify-center shrink-0">
                <Building2 className="h-5 w-5" />
              </span>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white font-sans">
                Big Chat Brasil
              </h1>
            </div>
            <p className="text-slate-300 text-sm leading-relaxed">
              Plataforma para centralizar a comunicação entre empresas e clientes, com fila inteligente, priorização de mensagens e controle financeiro transparente.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-4 sm:gap-3 lg:gap-6 my-6 lg:my-0">
            <div className="flex gap-3 items-start">
              <span className="p-2 rounded-lg bg-white/10 text-emerald-400">
                <Layers className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-semibold text-sm text-slate-100">Fila com priorização real</h3>
                <p className="text-xs text-slate-400">Fila FIFO com prioridade imediata para mensagens urgentes.</p>
              </div>
            </div>

            <div className="flex gap-3 items-start">
              <span className="p-2 rounded-lg bg-white/10 text-indigo-400">
                <CreditCard className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-semibold text-sm text-slate-100">Cobrança pré-paga e pós-paga</h3>
                <p className="text-xs text-slate-400">Validação de saldo e extrato financeiro auditável com tarifas por prioridade.</p>
              </div>
            </div>

            <div className="flex gap-3 items-start">
              <span className="p-2 rounded-lg bg-white/10 text-teal-400">
                <KeyRound className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-semibold text-sm text-slate-100">Sugestões de respostas com IA</h3>
                <p className="text-xs text-slate-400">Análise do histórico de mensagens para sugerir respostas personalizadas.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right-Hand Form & Quick Selection Presets */}
        <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-center space-y-6 sm:space-y-8 bg-white">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-800 tracking-tight">Acesse seu painel</h2>
            <p className="text-slate-500 text-sm mt-1">Informe um CPF ou CNPJ cadastrado para acessar o painel.</p>
          </div>

          {error && (
            <div className="p-4 bg-rose-50 text-rose-700 border border-rose-100 rounded-xl text-sm flex gap-2 items-center">
              <Key className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleManualLogin} className="space-y-4">
            <div className="flex gap-2 sm:gap-3 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setDocumentType("CNPJ")}
                  className={`flex-1 py-2 px-1 text-[11px] sm:text-xs font-medium rounded-lg transition-all ${
                  documentType === "CNPJ" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                CNPJ (pessoa jurídica)
              </button>
              <button
                type="button"
                onClick={() => setDocumentType("CPF")}
                  className={`flex-1 py-2 px-1 text-[11px] sm:text-xs font-medium rounded-lg transition-all ${
                  documentType === "CPF" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                CPF (pessoa física)
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 block">Número do documento</label>
              <div className="relative">
                <span className="absolute left-3.5 top-3.5 text-slate-400">
                  {documentType === "CNPJ" ? <Building2 className="h-5 w-5" /> : <User className="h-5 w-5" />}
                </span>
                <input
                  type="text"
                  placeholder={documentType === "CNPJ" ? "00.000.000/0001-00" : "000.000.000-00"}
                  value={documentId}
                  onChange={(e) => setDocumentId(e.target.value)}
                  className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900 transition-all text-slate-800 font-mono"
                  disabled={loading}
                />
              </div>
            </div>

            <button
              id="btn-login-submit"
              type="submit"
              className="w-full flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-medium py-3 px-4 rounded-xl transition-all cursor-pointer text-sm shadow-sm"
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin text-white" />
              ) : (
                <>
                  <span>Entrar</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Demo account switcher */}
          <div className="pt-6 border-t border-slate-100">
            <h4 className="text-xs font-bold text-slate-500 tracking-wider uppercase mb-3">
              Acesso rápido - contas de demonstração para testes
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 max-h-[42svh] lg:max-h-none overflow-y-auto pr-1 sm:pr-0">
              {presetClients.map((client) => {
                const planLabel = client.planType === "prepaid" ? "Pré-pago" : "Pós-pago";
                const resourceLabel =
                  client.planType === "prepaid"
                    ? `Saldo: ${formatCurrency(client.balance || 0)}`
                    : `Limite disponível: ${formatCurrency(Math.max(0, (client.limit || 0) - (client.consumed || 0)))}`;

                return (
                  <button
                    key={client.id}
                    onClick={() => handlePresetClick(client)}
                    className="flex flex-col items-start p-3 bg-slate-50 border border-slate-200 hover:border-slate-400 hover:bg-slate-100 rounded-xl text-left transition-all cursor-pointer disabled:opacity-55 group"
                    disabled={loading}
                  >
                    <div className="flex justify-between items-center w-full">
                      <span className="font-semibold text-xs text-slate-800 group-hover:text-slate-955 truncate pr-2 shrink min-w-0" title={client.name}>
                        {truncateName(client.name)}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded-md text-[10px] uppercase font-bold tracking-tight border shrink-0 whitespace-nowrap ${getBadgeClass(client)}`}>
                        {planLabel}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-1 font-semibold">{resourceLabel}</div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      Doc: {formatDoc(client.documentId)}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400 leading-normal mt-3 italic">
              * Documentos não cadastrados retornam erro. Cadastre novas empresas pelo endpoint administrativo documentado no README.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

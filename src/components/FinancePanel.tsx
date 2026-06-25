import React, { useState, useEffect } from "react";
import { Client, FinancialTransaction } from "../types";
import { CreditCard, PlusCircle, ArrowLeftRight, Check, History, Landmark, Settings2, AlertCircle, Loader2 } from "lucide-react";
import { TransactionItem } from "./finance/TransactionItem";

interface FinancePanelProps {
  client: Client;
  token: string;
  onClientUpdate: (updated: Client) => void;
}

const FEEDBACK_DURATION_MS = 5000;
const formatCurrency = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;

export default function FinancePanel({ client, token, onClientUpdate }: FinancePanelProps) {
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [rechargeAmount, setRechargeAmount] = useState("");
  const [planAmountInput, setPlanAmountInput] = useState("");
  const [pendingPlanChange, setPendingPlanChange] = useState<{ targetPlan: 'prepaid' | 'postpaid'; amountVal: number } | null>(null);
  const [loadingRecharge, setLoadingRecharge] = useState(false);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [loadingTransactions, setLoadingTransactions] = useState(false);
  const [errorFinance, setErrorFinance] = useState<string | null>(null);
  const [transactionLoadError, setTransactionLoadError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchTransactions = async (showFeedback = false) => {
    if (showFeedback) {
      setLoadingTransactions(true);
      setTransactionLoadError(null);
      setSuccessMsg(null);
    }

    try {
      const response = await fetch(`/api/clients/${client.id}/transactions`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        const data = await response.json();
        setTransactions(data);
        setTransactionLoadError(null);
        if (showFeedback) setSuccessMsg("Extrato atualizado agora.");
      } else {
        setTransactionLoadError("Não foi possível carregar o extrato financeiro agora.");
      }
    } catch {
      setTransactionLoadError("API indisponível. Verifique se o servidor está rodando em localhost:3000.");
    } finally {
      if (showFeedback) setLoadingTransactions(false);
    }
  };

  useEffect(() => {
    fetchTransactions();
  }, [client.id, client.balance, client.consumed, client.limit, client.planType]);

  useEffect(() => {
    if (!successMsg) return;

    const timeoutId = setTimeout(() => setSuccessMsg(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [successMsg]);

  useEffect(() => {
    if (!errorFinance) return;

    const timeoutId = setTimeout(() => setErrorFinance(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [errorFinance]);

  useEffect(() => {
    if (!transactionLoadError) return;

    const timeoutId = setTimeout(() => setTransactionLoadError(null), FEEDBACK_DURATION_MS);
    return () => clearTimeout(timeoutId);
  }, [transactionLoadError]);

  const handleRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorFinance(null);
    setSuccessMsg(null);

    const val = parseFloat(rechargeAmount);
    if (isNaN(val) || val <= 0) {
      setErrorFinance("Insira um valor positivo válido.");
      return;
    }

    setLoadingRecharge(true);
    try {
      const response = await fetch(`/api/clients/${client.id}/recharge`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ amount: val }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Ocorreu um erro ao abastecer fundos.");
      }

      onClientUpdate(data);
      await fetchTransactions();
      setRechargeAmount("");
      setSuccessMsg(
        client.planType === "prepaid"
          ? `Sucesso! ${formatCurrency(val)} adicionados ao seu saldo.`
          : `Sucesso! Limite do plano pós-pago aumentado em ${formatCurrency(val)}.`
      );
    } catch (err: any) {
      setErrorFinance(err.message || "Erro de conexão com o servidor.");
    } finally {
      setLoadingRecharge(false);
    }
  };

  const requestPlanChange = (targetPlan: 'prepaid' | 'postpaid') => {
    setErrorFinance(null);
    setSuccessMsg(null);

    const val = parseFloat(planAmountInput);
    const amountVal = isNaN(val) || val <= 0 ? (targetPlan === "prepaid" ? 50 : 200) : val;
    setPendingPlanChange({ targetPlan, amountVal });
  };

  const handlePlanChange = async () => {
    if (!pendingPlanChange) return;

    const { targetPlan, amountVal } = pendingPlanChange;

    setLoadingPlan(true);
    try {
      const response = await fetch(`/api/clients/${client.id}/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planType: targetPlan, amountArg: amountVal }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Ocorreu um erro ao migrar de plano.");
      }

      onClientUpdate(data);
      await fetchTransactions();
      setPlanAmountInput("");
      setPendingPlanChange(null);
      setSuccessMsg(`Sucesso! Seu plano foi migrado para ${targetPlan === "prepaid" ? "pré-pago" : "pós-pago"}.`);
    } catch (err: any) {
      setErrorFinance(err.message || "Erro de conexão.");
    } finally {
      setLoadingPlan(false);
    }
  };

  const planChangeExplanation = pendingPlanChange?.targetPlan === "postpaid"
    ? `Você vai migrar do plano pré-pago para pós-pago com limite mensal de ${formatCurrency(pendingPlanChange.amountVal)}. O saldo pré-pago atual de ${formatCurrency(client.balance || 0)} será encerrado nesta simulação e registrado no histórico financeiro como saldo revertido. O consumo pós-pago começa em R$ 0,00.`
    : pendingPlanChange?.targetPlan === "prepaid"
      ? `Você vai migrar do plano pós-pago para pré-pago com crédito inicial de ${formatCurrency(pendingPlanChange.amountVal)}. O consumo pós-pago atual de ${formatCurrency(client.consumed || 0)} será compensado contra esse crédito inicial. O novo saldo será aproximadamente ${formatCurrency(pendingPlanChange.amountVal - (client.consumed || 0))}.`
      : "";
  const availableLimit = Math.max(0, (client.limit || 0) - (client.consumed || 0));
  const usagePercentage = ((client.consumed || 0) / (client.limit || 1)) * 100;

  return (
    <div id="finance-panel-root" className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
      
      {/* Left Column: Plan Control Cards */}
      <div className="lg:col-span-5 space-y-4 sm:space-y-6">
        
        {/* Status Card */}
        <div style={{ backgroundColor: "#18294c" }} className="text-white rounded-2xl p-4 sm:p-6 border border-slate-800 shadow-lg relative overflow-hidden">
          <div className="absolute right-0 top-0 w-24 h-24 bg-gradient-to-br from-emerald-500/10 to-transparent rounded-full blur-2xl" />
          
          <div className="flex justify-between items-start gap-3 mb-4">
            <div>
              <span className="text-xs uppercase font-bold tracking-wider text-slate-400">Plano atual</span>
              <h3 className="text-lg sm:text-xl font-bold tracking-tight mt-0.5">
                {client.planType === "prepaid" ? "Pré-pago especial" : "Pós-pago corporativo"}
              </h3>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 uppercase">
              Ativo
            </span>
          </div>

          <div className="mt-6 flex flex-col justify-end">
            {client.planType === "prepaid" ? (
              <div>
                <span className="text-xs text-slate-400">Saldo disponível</span>
                <p className="text-2xl sm:text-3xl font-mono font-bold text-slate-50">
                  {formatCurrency(client.balance || 0)}
                </p>
                <div className="text-xs text-slate-400 mt-2">
                  Tarifas: R$ 0,25 por mensagem normal • R$ 0,50 por mensagem urgente
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <span className="text-xs text-slate-400">Limite disponível</span>
                  <p className="text-2xl sm:text-3xl font-mono font-bold text-slate-50">
                    {formatCurrency(availableLimit)}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400">Consumo acumulado</span>
                    <p className="font-mono font-bold text-slate-200">
                      {formatCurrency(client.consumed || 0)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-400">Limite mensal</span>
                    <p className="font-mono font-bold text-slate-200">
                      {formatCurrency(client.limit || 0)}
                    </p>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-slate-850 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-emerald-400 h-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, usagePercentage)}%`
                    }}
                  />
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-1 text-[10px] text-slate-400 font-mono">
                  <span>Disponível: {formatCurrency(availableLimit)}</span>
                  <span>{usagePercentage.toFixed(1)}% usado</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Action Panel: Refuel Funds */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <PlusCircle className="h-5 w-5 text-slate-700" />
            <h4 className="font-bold text-slate-800 text-sm">Abastecer fundos ou alterar limite</h4>
          </div>
          <p className="text-xs text-slate-500">
            {client.planType === "prepaid"
              ? "Para o plano pré-pago, realize uma nova recarga de créditos para enviar campanhas e mensagens livres."
              : "No plano pós-pago corporativo, aumente o seu teto mensal permitido de consumo para não interromper os envios."}
          </p>

          <form onSubmit={handleRecharge} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <span className="absolute left-3 top-2.5 text-slate-400 text-sm font-mono font-medium">R$</span>
              <input
                type="number"
                step="0.01"
                placeholder="50,00"
                value={rechargeAmount}
                onChange={(e) => setRechargeAmount(e.target.value)}
                className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={loadingRecharge}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold tracking-wide transition-all cursor-pointer shadow-sm shrink-0"
            >
              {loadingRecharge ? "Carregando..." : client.planType === "prepaid" ? "Efetuar recarga" : "Aumentar limite"}
            </button>
          </form>
        </div>

        {/* Action Panel: Plan Switch */}
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <ArrowLeftRight className="h-5 w-5 text-slate-700" />
            <h4 className="font-bold text-slate-800 text-sm">Transição e mudança de plano</h4>
          </div>
          <p className="text-xs text-slate-400 leading-normal">
            Faça a migração do plano de maneira instantânea. Nós cuidamos do fechamento financeiro e da transição de saldos residuais.
          </p>

          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-500 block mb-1">
                Crédito inicial ou novo limite para migração (R$)
              </label>
              <input
                type="number"
                placeholder="Ex: 50.00"
                value={planAmountInput}
                onChange={(e) => setPlanAmountInput(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono"
              />
            </div>

            {client.planType === "prepaid" ? (
              <button
                type="button"
                onClick={() => requestPlanChange("postpaid")}
                disabled={loadingPlan}
                className="w-full py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 hover:border-indigo-300 rounded-xl text-xs font-semibold transition-all cursor-pointer"
              >
                {loadingPlan ? "Migrando..." : "Migrar para pós-pago (garantia de envio)"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => requestPlanChange("prepaid")}
                disabled={loadingPlan}
                className="w-full py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 hover:border-emerald-300 rounded-xl text-xs font-semibold transition-all cursor-pointer"
              >
                {loadingPlan ? "Migrando..." : "Migrar para pré-pago (controle absoluto)"}
              </button>
            )}
          </div>
        </div>

      </div>

      {/* Right Column: Transaction History / Audit Logs */}
      <div className="lg:col-span-7 bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm flex flex-col min-h-[520px]">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-4">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-slate-700" />
            <h3 className="font-bold text-slate-800 text-sm">Histórico financeiro e auditoria (ledger)</h3>
          </div>
          <button
            onClick={() => fetchTransactions(true)}
            disabled={loadingTransactions}
            className="inline-flex items-center gap-1.5 text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-600 px-2.5 py-1 rounded-lg font-medium transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loadingTransactions && <Loader2 className="h-3 w-3 animate-spin" />}
            {loadingTransactions ? "Atualizando..." : "Atualizar extrato"}
          </button>
        </div>

        {errorFinance && (
          <div className="mb-4 p-3 bg-rose-50 text-rose-700 border border-rose-100 rounded-xl text-xs flex gap-2 items-center">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorFinance}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-xl text-xs flex gap-2 items-center">
            <Check className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {transactionLoadError && (
          <div className="mb-4 p-3 bg-amber-50 text-amber-700 border border-amber-100 rounded-xl text-xs flex gap-2 items-center">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{transactionLoadError}</span>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto max-h-[58svh] lg:max-h-[440px] pr-1 sm:pr-2 space-y-3">
          {transactions.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-slate-400 border border-dashed border-slate-200 rounded-xl">
              <Landmark className="h-8 w-8 text-slate-300 stroke-[1.5] mb-2" />
              <p className="text-xs">Nenhuma transação financeira registrada para este cliente.</p>
            </div>
          ) : (
            transactions.map((tx) => (
              <TransactionItem key={tx.id} client={client} transaction={tx} formatCurrency={formatCurrency} />
            ))
          )}
        </div>
        
        <div className="mt-auto pt-4 border-t border-slate-100 bg-slate-50 -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 px-4 sm:px-6 py-4 text-[11px] text-slate-500 flex items-start gap-1 rounded-b-2xl shrink-0">
          <AlertCircle className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
          <span>
            Cada envio de suporte desconta de forma irrevogável segundo a criticidade: canais normais custam R$ 0,25 e canais prioritários custam R$ 0,50. O histórico auditável garante integridade em conformidade com as regras de negócio da plataforma.
          </span>
        </div>
      </div>

      {pendingPlanChange && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <span className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 shrink-0">
                <AlertCircle className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  Confirmar troca para {pendingPlanChange.targetPlan === "prepaid" ? "pré-pago" : "pós-pago"}?
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {planChangeExplanation}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-500 leading-relaxed">
              Essa ação gera um registro no extrato financeiro e altera as regras de cobrança das próximas mensagens. Mensagens já enviadas permanecem no histórico.
            </div>

            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingPlanChange(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-all"
                disabled={loadingPlan}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handlePlanChange}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all disabled:opacity-50"
                disabled={loadingPlan}
              >
                {loadingPlan ? "Migrando..." : "Confirmar migração"}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

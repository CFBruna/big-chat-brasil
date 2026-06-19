import { Client, FinancialTransaction } from "../types";

interface FinancePanelProps {
  client: Client;
  transactions?: FinancialTransaction[];
}

export default function FinancePanel({ client, transactions = [] }: FinancePanelProps) {
  const available = client.planType === "prepaid" ? client.balance ?? 0 : (client.limit ?? 0) - (client.consumed ?? 0);
  return (
    <section className="rounded-3xl bg-white p-6 shadow-sm">
      <p className="text-sm font-semibold uppercase tracking-[0.25em] text-emerald-700">Financeiro</p>
      <h2 className="mt-2 text-2xl font-black text-slate-950">R$ {available.toFixed(2)}</h2>
      <p className="mt-1 text-slate-500">{transactions.length} movimentações registradas.</p>
    </section>
  );
}

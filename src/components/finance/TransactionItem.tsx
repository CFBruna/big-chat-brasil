import { Client, FinancialTransaction } from "../../types";

interface TransactionItemProps {
  client: Client;
  transaction: FinancialTransaction;
  formatCurrency: (value: number) => string;
}

export function TransactionItem({ client, transaction, formatCurrency }: TransactionItemProps) {
  const isPositive = transaction.type === "credit" || (transaction.type === "plan_change" && transaction.amount > 0);
  const isNeutral = transaction.amount === 0;
  const postpaidAvailableAfterTransaction = Math.max(0, (client.limit || 0) - transaction.newBalanceOrUsage);

  return (
    <div className="p-3 bg-slate-50 hover:bg-slate-100 border border-slate-100 rounded-xl flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 text-xs transition-all tracking-tight">
      <div className="space-y-1 sm:pr-4 min-w-0 w-full">
        <div className="font-semibold text-slate-800">{transaction.description}</div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 font-mono">
          <span>{new Date(transaction.timestamp).toLocaleString()}</span>
          <span>•</span>
          <span className="font-semibold uppercase text-slate-500">ID: {transaction.id}</span>
        </div>
      </div>

      <div className="text-left sm:text-right shrink-0 w-full sm:w-auto">
        <p className={`font-mono font-bold text-sm ${isNeutral ? "text-slate-500" : isPositive ? "text-emerald-600" : "text-rose-600"}`}>
          {isNeutral ? "" : isPositive ? "+" : "-"} {formatCurrency(transaction.amount)}
        </p>
        <p className="text-[10px] text-slate-500 font-mono">
          {client.planType === "prepaid" ? "Novo saldo:" : "Limite disponível:"}{" "}
          {formatCurrency(client.planType === "prepaid" ? transaction.newBalanceOrUsage : postpaidAvailableAfterTransaction)}
        </p>
      </div>
    </div>
  );
}

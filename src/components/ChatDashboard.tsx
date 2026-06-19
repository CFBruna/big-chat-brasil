import { Client } from "../types";
import FinancePanel from "./FinancePanel";

interface ChatDashboardProps {
  client: Client;
  onLogout?: () => void;
}

export default function ChatDashboard({ client, onLogout }: ChatDashboardProps) {
  return (
    <section className="mx-auto min-h-screen max-w-6xl p-6">
      <header className="flex items-center justify-between rounded-3xl bg-white p-6 shadow-sm">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.25em] text-emerald-700">Chat</p>
          <h1 className="text-3xl font-black text-slate-950">{client.name}</h1>
        </div>
        <button className="rounded-xl border px-4 py-2" onClick={onLogout}>Sair</button>
      </header>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="rounded-3xl bg-white p-8 text-slate-600 shadow-sm">Nenhuma conversa carregada ainda.</div>
        <FinancePanel client={client} />
      </div>
    </section>
  );
}

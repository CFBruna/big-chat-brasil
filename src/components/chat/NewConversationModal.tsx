import { Check, HelpCircle, Phone, UserPlus } from "lucide-react";
import { FormEvent } from "react";

interface NewConversationModalProps {
  recipientName: string;
  setRecipientName: (value: string) => void;
  recipientPhone: string;
  setRecipientPhone: (value: string) => void;
  error: string | null;
  loading: boolean;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
}

export function NewConversationModal({
  recipientName,
  setRecipientName,
  recipientPhone,
  setRecipientPhone,
  error,
  loading,
  onSubmit,
  onClose,
}: NewConversationModalProps) {
  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4 backdrop-blur-2xs">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl p-6 border border-slate-100 space-y-4 animate-scale-up">
        <div className="flex justify-between items-center pb-2 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wide">
            <UserPlus className="h-4 w-4 text-emerald-500" />
            <span>Adicionar novo cliente</span>
          </h3>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 text-sm font-bold"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 text-rose-700 border border-rose-100 rounded-xl text-xs">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Nome do cliente final</label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-slate-400">
                <Check className="h-4 w-4" />
              </span>
              <input
                type="text"
                placeholder="Ex: Ana Paula Martins"
                value={recipientName}
                onChange={(event) => setRecipientName(event.target.value)}
                required
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-205 rounded-xl text-xs focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Telefone para contato</label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-slate-400">
                <Phone className="h-4 w-4" />
              </span>
              <input
                type="text"
                placeholder="Ex: (44) 99876-5432"
                value={recipientPhone}
                onChange={(event) => setRecipientPhone(event.target.value)}
                required
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-205 rounded-xl text-xs focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="bg-slate-50 p-3 rounded-xl flex items-start gap-1 text-[11px] text-slate-500">
            <HelpCircle className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Ao cadastrar o cliente, a conversa é imediatamente sincronizada no backend. Você poderá disparar mensagens cobrando as devidas taxas do seu saldo empresarial registrado.
            </span>
          </div>

          <div className="flex gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 text-slate-750 hover:bg-slate-200 rounded-xl text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-slate-900 text-white hover:bg-slate-800 rounded-xl text-xs font-semibold shrink-0"
            >
              {loading ? "Sincronizando..." : "Confirmar canal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

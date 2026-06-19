import { Client } from "../types";

interface LoginScreenProps {
  onLoginSuccess: (token: string, client: Client) => void;
}

const demoClient: Client = {
  id: "empresa-alfa",
  name: "Clínica Horizonte S/A",
  documentId: "12345678000199",
  documentType: "CNPJ",
  balance: 154.5,
  planType: "prepaid",
  active: true,
};

export default function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  return (
    <section className="mx-auto flex min-h-screen max-w-xl flex-col justify-center p-8">
      <p className="text-sm font-semibold uppercase tracking-[0.3em] text-emerald-700">Big Chat Brasil</p>
      <h1 className="mt-3 text-4xl font-black text-slate-950">Atendimento empresarial em um só lugar</h1>
      <button className="mt-8 rounded-2xl bg-emerald-700 px-5 py-3 font-bold text-white" onClick={() => onLoginSuccess("demo-token", demoClient)}>
        Entrar com conta demo
      </button>
    </section>
  );
}

import { useState } from "react";
import LoginScreen from "./components/LoginScreen";
import { Client } from "./types";

export default function App() {
  const [client, setClient] = useState<Client | null>(null);

  if (!client) {
    return <LoginScreen onLoginSuccess={(_token, loggedClient) => setClient(loggedClient)} />;
  }

  return (
    <main className="min-h-screen bg-slate-100 p-8 text-slate-900">
      <h1 className="text-3xl font-bold">Olá, {client.name}</h1>
      <p className="mt-2 text-slate-600">Dashboard em construção.</p>
    </main>
  );
}

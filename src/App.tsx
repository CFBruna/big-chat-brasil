import { useState } from "react";
import LoginScreen from "./components/LoginScreen";
import ChatDashboard from "./components/ChatDashboard";
import { Client } from "./types";

export default function App() {
  const [client, setClient] = useState<Client | null>(null);

  if (!client) {
    return <LoginScreen onLoginSuccess={(_token, loggedClient) => setClient(loggedClient)} />;
  }

  return <ChatDashboard client={client} onLogout={() => setClient(null)} />;
}

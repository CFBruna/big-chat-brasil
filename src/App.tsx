import React, { useState, useEffect } from "react";
import { Client } from "./types";
import LoginScreen from "./components/LoginScreen";
import ChatDashboard from "./components/ChatDashboard";

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem("bcb_token"));
  const [client, setClient] = useState<Client | null>(null);
  const [activeTab, setActiveTab] = useState<"chat" | "finance">("chat");
  const [loadingClient, setLoadingClient] = useState(false);

  // Load client metadata if token existed
  const fetchClientProfile = async (currentToken: string) => {
    try {
      setLoadingClient(true);
      const res = await fetch("/api/me", {
        headers: { Authorization: `Bearer ${currentToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setClient(data);
      } else {
        // Token was invalid / database reset
        handleLogout();
      }
    } catch (err) {
      console.error("Erro ao reconstruir ambiente do cliente:", err);
    } finally {
      setLoadingClient(false);
    }
  };

  useEffect(() => {
    const savedToken = localStorage.getItem("bcb_token");
    if (savedToken) {
      fetchClientProfile(savedToken);
    }
  }, [token]);

  const handleLoginSuccess = (newToken: string, loggedInClient: Client) => {
    localStorage.setItem("bcb_token", newToken);
    setToken(newToken);
    setClient(loggedInClient);
    setActiveTab("chat"); // Default go to main chat screen
  };

  const handleLogout = () => {
    localStorage.removeItem("bcb_token");
    setToken(null);
    setClient(null);
  };

  // Sync client credentials when an action happens in child nodes
  const handleRefreshClient = async () => {
    if (!token) return false;
    try {
      const res = await fetch("/api/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setClient(data);
        return true;
      }
      handleLogout();
      return false;
    } catch (err) {
      console.error("Erro sincronizando saldo do cliente:", err);
      return false;
    }
  };

  if (!token || !client) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div id="app-root" className="min-h-screen bg-slate-100 font-sans antialiased text-slate-800 overflow-x-hidden lg:flex lg:justify-center lg:px-4 2xl:px-6">
      <ChatDashboard
        client={client}
        token={token}
        activeView={activeTab}
        onNavigateToChat={() => setActiveTab("chat")}
        onNavigateToFinance={() => setActiveTab("finance")}
        onRefreshClient={handleRefreshClient}
        onClientUpdate={(updated) => setClient(updated)}
        onLogout={handleLogout}
      />
    </div>
  );
}

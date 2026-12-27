import React, { createContext, useContext, useEffect, useState } from "react";
import { apiRequest } from "../lib/api";

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: "user" | "admin";
  totpEnabled: boolean;
  consentGivenAt: string | null;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  setSession: (user: User, token: string) => void;
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    const token = localStorage.getItem("verid_token");
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest<{ user: User }>("/api/v1/auth/me");
      setUser(data.user);
    } catch {
      localStorage.removeItem("verid_token");
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshUser();
  }, []);

  const setSession = (u: User, token: string) => {
    localStorage.setItem("verid_token", token);
    setUser(u);
  };

  const logout = () => {
    localStorage.removeItem("verid_token");
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, setSession, refreshUser, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

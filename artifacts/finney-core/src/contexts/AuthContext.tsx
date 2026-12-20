import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "../lib/api";

export interface User {
  id: string;
  username: string;
  role: string;
}

interface AuthContextType {
  user: User | null;
  login: (user: User) => void;
  logout: () => Promise<void>;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    // Clean up any legacy JWT stored in localStorage prior to HttpOnly cookie migration
    try {
      localStorage.removeItem("finney_token");
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    const checkAuth = async () => {
      try {
        const data = await apiFetch<{ user: User }>("/auth/me");
        if (!cancelled) {
          setUser(data.user);
        }
      } catch (err) {
        if (!cancelled) {
          // Only treat explicit 401 as unauthenticated; keep transient 5xx/offline errors non-destructive
          if (err instanceof ApiError && err.status === 401) {
            setUser(null);
          } else {
            console.warn("Auth check encountered transient error:", err);
            setUser(null);
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    checkAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(
    (userData: User) => {
      // Always wipe cached React Query data before switching user sessions
      queryClient.clear();
      try {
        localStorage.removeItem("finney_token");
      } catch {
        // ignore
      }
      setUser(userData);
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      // Clear local state even if the network request fails
    } finally {
      try {
        localStorage.removeItem("finney_token");
      } catch {
        // ignore
      }
      queryClient.clear();
      setUser(null);
    }
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, login, logout, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}

import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import type { User } from "@shared/schema";
import { queryClient } from "./queryClient";
import { buildApiUrl } from "./api-config";
import { identifyRevenueCat, logoutRevenueCat } from "./revenuecat";

export type ActiveRole = "MANAGER" | "MEMBER" | null;

interface AuthContextType {
  user: User | null;
  setUser: (user: User | null, token?: string) => void;
  isAuthenticated: boolean;
  isLoading: boolean;
  logout: () => void;
  refreshUser: () => Promise<void>;
  activeRole: ActiveRole;
  setActiveRole: (role: ActiveRole) => void;
  needsRoleSelection: boolean;
  setNeedsRoleSelection: (needs: boolean) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("cc_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeRole, setActiveRoleState] = useState<ActiveRole>(null);
  const [needsRoleSelection, setNeedsRoleSelection] = useState(false);

  useEffect(() => {
    const initAuth = async () => {
      const storedUser = localStorage.getItem("cc_user");
      const storedToken = localStorage.getItem("cc_token");
      const storedRole = localStorage.getItem("cc_active_role") as ActiveRole;

      if (storedUser && storedToken) {
        try {
          const parsedUser = JSON.parse(storedUser);
          setUser(parsedUser);
          if (storedRole) {
            setActiveRoleState(storedRole);
          }

          prefetchUserData();
          try {
            const response = await fetch(buildApiUrl("/api/users/me"), {
              headers: getAuthHeaders()
            });
            if (response.ok) {
              const freshUser = await response.json();
              setUser(freshUser);
              localStorage.setItem("cc_user", JSON.stringify(freshUser));
            } else if (response.status === 401 || response.status === 404) {
              // The stored token is dead (e.g. the server's JWT secret rotated on a
              // deploy) or the account no longer exists. Trusting the stale
              // localStorage user here is what stranded people on Choose-a-plan with
              // a dead session. Clear it so the app falls back to the login screen.
              setUser(null);
              localStorage.removeItem("cc_user");
              localStorage.removeItem("cc_token");
              localStorage.removeItem("cc_active_role");
              setActiveRoleState(null);
              queryClient.clear();
            }
            // Any other status (5xx, offline) is transient: keep the stored session
            // and try again on the next launch rather than logging the user out.
          } catch {
            // Network error — keep the stored session; do not log the user out.
          }
        } catch {
          localStorage.removeItem("cc_user");
          localStorage.removeItem("cc_token");
          localStorage.removeItem("cc_active_role");
        }
      }
      setIsLoading(false);
    };

    initAuth();
  }, []);

  // Keep RevenueCat's identity in step with our auth. Configures on first need,
  // links the store account to our user id on login/restore, detaches on logout.
  useEffect(() => {
    if (user?.id) {
      identifyRevenueCat(user.id);
    } else {
      logoutRevenueCat();
    }
  }, [user?.id]);

  const prefetchUserData = () => {
    const headers = getAuthHeaders();

    // Throw rather than cache an error body. These routes answer 401 when the
    // session is dead, and `r.json()` on that resolves happily to an error
    // object, which would then sit in the cache where a list is expected and
    // blow up the first `.map` that touches it. Throwing leaves the cache empty
    // so the page's own query runs and handles the 401 properly.
    const fetchJson = async (path: string) => {
      const res = await fetch(buildApiUrl(path), { headers });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    };

    for (const path of [
      "/api/connections",
      "/api/invites/pending",
      "/api/connections/sent",
      "/api/feed",
    ]) {
      queryClient.prefetchQuery({
        queryKey: [path],
        queryFn: () => fetchJson(path),
        staleTime: 30000,
      });
    }
  };

  const handleSetUser = (newUser: User | null, token?: string) => {
    setUser(newUser);
    if (newUser) {
      localStorage.setItem("cc_user", JSON.stringify(newUser));
      if (token) {
        localStorage.setItem("cc_token", token);
      }
      prefetchUserData();
    } else {
      localStorage.removeItem("cc_user");
      localStorage.removeItem("cc_token");
      localStorage.removeItem("cc_active_role");
      setActiveRoleState(null);
    }
  };

  const handleSetActiveRole = (role: ActiveRole) => {
    setActiveRoleState(role);
    if (role) {
      localStorage.setItem("cc_active_role", role);
    } else {
      localStorage.removeItem("cc_active_role");
    }
  };

  const logout = () => {
    setUser(null);
    setActiveRoleState(null);
    setNeedsRoleSelection(false);
    localStorage.removeItem("cc_user");
    localStorage.removeItem("cc_token");
    localStorage.removeItem("cc_active_role");
  };

  const refreshUser = async () => {
    if (!user) return;
    try {
      const response = await fetch(buildApiUrl("/api/users/me"), {
        headers: getAuthHeaders()
      });
      if (response.ok) {
        const freshUser = await response.json();
        setUser(freshUser);
        localStorage.setItem("cc_user", JSON.stringify(freshUser));
      }
    } catch {
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser: handleSetUser,
        isAuthenticated: !!user,
        isLoading,
        logout,
        refreshUser,
        activeRole,
        setActiveRole: handleSetActiveRole,
        needsRoleSelection,
        setNeedsRoleSelection,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

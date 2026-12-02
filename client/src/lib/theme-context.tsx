import { createContext, useContext, useState, useEffect, type ReactNode } from "react";

// V1: Support System, Light, Dark (spec section 10.1)
type ThemeMode = "system" | "light" | "dark";
type ResolvedTheme = "light" | "dark";

interface ThemeContextType {
  themeMode: ThemeMode;
  theme: ResolvedTheme; // The actual applied theme
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void; // Legacy support
  setTheme: (theme: ResolvedTheme) => void; // Legacy support
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function getSystemTheme(): ResolvedTheme {
  if (typeof window !== "undefined") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light"; // Fallback to Light for readability
}

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") {
    return getSystemTheme();
  }
  return mode;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [adminDefaultTheme, setAdminDefaultTheme] = useState<ThemeMode>("system");
  const [isInitialized, setIsInitialized] = useState(false);
  
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("cc_theme_mode") as ThemeMode;
      if (stored && ["system", "light", "dark"].includes(stored)) return stored;
      // Will be updated once admin default is fetched
      return "system";
    }
    return "system";
  });

  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => resolveTheme(themeMode));

  // Fetch admin-configured default theme on mount
  useEffect(() => {
    const fetchDefaultTheme = async () => {
      try {
        const res = await fetch("/api/system/default-theme");
        if (res.ok) {
          const data = await res.json();
          const defaultTheme = data.defaultTheme as ThemeMode;
          if (["system", "light", "dark"].includes(defaultTheme)) {
            setAdminDefaultTheme(defaultTheme);
            
            // Only apply admin default if user hasn't set their own preference
            const userPref = localStorage.getItem("cc_theme_mode");
            if (!userPref) {
              setThemeModeState(defaultTheme);
            }
          }
        }
      } catch (error) {
        console.error("Failed to fetch default theme:", error);
      } finally {
        setIsInitialized(true);
      }
    };
    
    fetchDefaultTheme();
  }, []);

  // Apply theme to document and update resolved theme when mode changes
  useEffect(() => {
    const applyTheme = () => {
      const theme = resolveTheme(themeMode);
      setResolvedTheme(theme);
      const root = document.documentElement;
      if (theme === "dark") {
        root.classList.add("dark");
      } else {
        root.classList.remove("dark");
      }
    };

    applyTheme();
    localStorage.setItem("cc_theme_mode", themeMode);

    // Listen for system theme changes when in system mode
    if (themeMode === "system") {
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      const handleChange = () => applyTheme();
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
  }, [themeMode]);

  const setThemeMode = (mode: ThemeMode) => {
    setThemeModeState(mode);
  };

  // Legacy support: toggle between light and dark
  const toggleTheme = () => {
    setThemeModeState((prev) => {
      if (prev === "light") return "dark";
      if (prev === "dark") return "light";
      // If system, toggle to opposite of current resolved theme
      return resolvedTheme === "light" ? "dark" : "light";
    });
  };

  // Legacy support: set specific theme
  const setTheme = (newTheme: ResolvedTheme) => {
    setThemeModeState(newTheme);
  };

  return (
    <ThemeContext.Provider value={{ 
      themeMode, 
      theme: resolvedTheme, 
      setThemeMode, 
      toggleTheme, 
      setTheme 
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}

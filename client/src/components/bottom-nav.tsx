import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { CircleCheck, Activity, UserRound, Settings } from "lucide-react";

// V1 Navigation: Check-In, Feed, Connections, Settings
const navItems = [
  { href: "/check-in", icon: CircleCheck, label: "Check-In", testId: "nav-checkin" },
  { href: "/feed", icon: Activity, label: "Feed", testId: "nav-feed" },
  { href: "/connections", icon: UserRound, label: "Connections", testId: "nav-connections" },
  { href: "/settings", icon: Settings, label: "Settings", testId: "nav-settings" },
];

export function BottomNav() {
  const [location] = useLocation();

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-background border-t border-border safe-area-bottom z-50">
      <div className="flex justify-around items-center h-16 max-w-md mx-auto px-2">
        {navItems.map((item) => {
          const isActive = location === item.href;
          const Icon = item.icon;
          
          return (
            <Link
              key={item.href}
              href={item.href}
              data-testid={item.testId}
              className={cn(
                "flex flex-col items-center justify-center gap-1 px-3 py-2 rounded-lg transition-colors min-w-[64px]",
                isActive
                  ? "text-primary"
                  : "text-muted-foreground hover-elevate active-elevate-2"
              )}
            >
              <Icon
                className={cn("w-6 h-6", isActive && "fill-primary/20")}
                strokeWidth={isActive ? 2.5 : 2}
              />
              <span className={cn("text-xs whitespace-nowrap", isActive ? "font-medium" : "font-normal")}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

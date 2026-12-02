import { cn } from "@/lib/utils";
import { Smile, Meh, Frown } from "lucide-react";
import type { CheckInStatus } from "@shared/schema";

interface StatusBadgeProps {
  status: CheckInStatus;
  size?: "sm" | "md" | "lg";
  showLabel?: boolean;
}

const statusConfig = {
  GREEN: {
    icon: Smile,
    bgClass: "bg-checkin-green",
    label: "Great",
  },
  AMBER: {
    icon: Meh,
    bgClass: "bg-checkin-amber",
    label: "OK",
  },
  RED: {
    icon: Frown,
    bgClass: "bg-checkin-red",
    label: "Need Support",
  },
};

const sizeConfig = {
  sm: { container: "w-5 h-5", icon: "w-4 h-4" },
  md: { container: "w-7 h-7", icon: "w-5 h-5" },
  lg: { container: "w-9 h-9", icon: "w-6 h-6" },
};

export function StatusBadge({ status, size = "md", showLabel = false }: StatusBadgeProps) {
  const config = statusConfig[status];
  const sizes = sizeConfig[size];
  const Icon = config.icon;

  return (
    <div className="flex items-center gap-2">
      <div
        className={cn(
          "rounded-full flex items-center justify-center",
          config.bgClass,
          sizes.container
        )}
        aria-label={config.label}
      >
        <Icon className={cn(sizes.icon, "text-black")} strokeWidth={2} />
      </div>
      {showLabel && (
        <span className="text-sm text-muted-foreground">{config.label}</span>
      )}
    </div>
  );
}

import { cn } from "@/lib/utils";
import { Smile, Meh, Frown } from "lucide-react";
import type { CheckInStatus } from "@shared/schema";

interface CheckInButtonProps {
  status: CheckInStatus;
  label: string;
  description: string;
  isSelected: boolean;
  onClick: () => void;
  disabled?: boolean;
}

const statusConfig = {
  GREEN: {
    icon: Smile,
    iconBgClass: "bg-checkin-green/15",
    iconTextClass: "text-checkin-green",
    ringClass: "ring-checkin-green",
  },
  AMBER: {
    icon: Meh,
    iconBgClass: "bg-checkin-amber/15",
    iconTextClass: "text-checkin-amber",
    ringClass: "ring-checkin-amber",
  },
  RED: {
    icon: Frown,
    iconBgClass: "bg-checkin-red/15",
    iconTextClass: "text-checkin-red",
    ringClass: "ring-checkin-red",
  },
};

export function CheckInButton({
  status,
  label,
  description,
  isSelected,
  onClick,
  disabled,
}: CheckInButtonProps) {
  const config = statusConfig[status];
  const Icon = config.icon;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={`button-checkin-${status.toLowerCase()}`}
      className={cn(
        "w-full min-h-24 rounded-2xl p-5 transition-all duration-150 ease-out",
        "flex items-center gap-4 bg-card border border-card-border shadow-sm",
        "focus:outline-none focus:ring-2 focus:ring-offset-2",
        config.ringClass,
        isSelected && "ring-2 ring-offset-2 scale-[1.02] bg-secondary",
        disabled && "opacity-50 cursor-not-allowed",
        !disabled && "active:scale-[0.98] hover-elevate"
      )}
    >
      <div
        className={cn(
          "flex-shrink-0 w-14 h-14 rounded-2xl flex items-center justify-center transition-transform",
          config.iconBgClass,
          config.iconTextClass
        )}
      >
        <Icon className="w-7 h-7" strokeWidth={2} />
      </div>
      <div className="text-left">
        <div className="text-base font-headline font-bold text-foreground">{label}</div>
        <div className="text-sm text-muted-foreground">{description}</div>
      </div>
    </button>
  );
}

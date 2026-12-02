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
    bgClass: "bg-checkin-green",
    textClass: "text-checkin-green-foreground",
    borderClass: "border-checkin-green",
    ringClass: "ring-checkin-green",
  },
  AMBER: {
    icon: Meh,
    bgClass: "bg-checkin-amber",
    textClass: "text-checkin-amber-foreground",
    borderClass: "border-checkin-amber",
    ringClass: "ring-checkin-amber",
  },
  RED: {
    icon: Frown,
    bgClass: "bg-checkin-red",
    textClass: "text-checkin-red-foreground",
    borderClass: "border-checkin-red",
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
        "w-full min-h-24 rounded-2xl p-6 transition-all duration-150 ease-out",
        "flex items-center gap-4",
        "focus:outline-none focus:ring-2 focus:ring-offset-2",
        config.bgClass,
        config.textClass,
        config.ringClass,
        isSelected && "ring-4 ring-offset-2 scale-[1.02]",
        disabled && "opacity-50 cursor-not-allowed",
        !disabled && "active:scale-[0.98]"
      )}
    >
      <div className="flex-shrink-0 w-12 h-12 rounded-full bg-white/30 flex items-center justify-center">
        <Icon className="w-10 h-10 text-black" strokeWidth={2} />
      </div>
      <div className="text-left">
        <div className="text-xl font-semibold">{label}</div>
        <div className="text-sm opacity-90">{description}</div>
      </div>
    </button>
  );
}

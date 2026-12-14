import type { LucideIcon } from "lucide-react";

interface HudIconBadgeProps {
  icon: LucideIcon;
  tone?: "violet" | "blue" | "emerald" | "amber" | "rose";
  size?: "sm" | "md";
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<HudIconBadgeProps["tone"]>, string> = {
  violet:
    "border-violet-400/30 bg-gradient-to-br from-violet-500/25 via-indigo-500/15 to-blue-500/20 text-violet-300 shadow-[0_0_20px_-6px_rgba(139,92,246,0.55)]",
  blue:
    "border-blue-400/30 bg-gradient-to-br from-blue-500/25 via-cyan-500/15 to-indigo-500/20 text-blue-300 shadow-[0_0_20px_-6px_rgba(59,130,246,0.55)]",
  emerald:
    "border-emerald-400/30 bg-gradient-to-br from-emerald-500/25 via-teal-500/15 to-cyan-500/20 text-emerald-300 shadow-[0_0_20px_-6px_rgba(16,185,129,0.45)]",
  amber:
    "border-amber-400/30 bg-gradient-to-br from-amber-500/25 via-orange-500/15 to-rose-500/20 text-amber-300 shadow-[0_0_20px_-6px_rgba(245,158,11,0.45)]",
  rose:
    "border-rose-400/30 bg-gradient-to-br from-rose-500/25 via-pink-500/15 to-violet-500/20 text-rose-300 shadow-[0_0_20px_-6px_rgba(244,63,94,0.45)]",
};

export function HudIconBadge({
  icon: Icon,
  tone = "violet",
  size = "md",
  className = "",
}: HudIconBadgeProps) {
  const sizing = size === "sm" ? "h-8 w-8 rounded-xl" : "h-9 w-9 rounded-xl";
  const iconSize = size === "sm" ? "h-4 w-4" : "h-[18px] w-[18px]";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border ${sizing} ${TONE_CLASSES[tone]} ${className}`}
    >
      <Icon className={iconSize} />
    </span>
  );
}

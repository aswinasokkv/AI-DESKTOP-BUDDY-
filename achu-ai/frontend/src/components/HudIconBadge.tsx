import type { LucideIcon } from "lucide-react";

interface HudIconBadgeProps {
  icon: LucideIcon;
  tone?: "violet" | "blue" | "emerald" | "amber" | "rose";
  size?: "sm" | "md";
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<HudIconBadgeProps["tone"]>, string> = {
  violet:
    "border-purple-300/20 bg-purple-400/15 text-[#DFC5FE]",
  blue:
    "border-white/[0.1] bg-white/[0.06] text-zinc-200",
  emerald:
    "border-emerald-400/25 bg-emerald-500/15 text-emerald-300",
  amber:
    "border-amber-400/25 bg-amber-500/15 text-amber-300",
  rose:
    "border-rose-400/25 bg-rose-500/15 text-rose-300",
};

export function HudIconBadge({
  icon: Icon,
  tone = "violet",
  size = "md",
  className = "",
}: HudIconBadgeProps) {
  const sizing = size === "sm" ? "h-8 w-8 rounded-full" : "h-10 w-10 rounded-full";
  const iconSize = size === "sm" ? "h-4 w-4" : "h-[18px] w-[18px]";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border ${sizing} ${TONE_CLASSES[tone]} ${className}`}
    >
      <Icon className={iconSize} />
    </span>
  );
}

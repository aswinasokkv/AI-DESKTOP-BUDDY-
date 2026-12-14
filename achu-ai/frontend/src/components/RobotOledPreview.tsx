import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import type { RobotMood, RobotState } from "../types";

gsap.registerPlugin(useGSAP);

interface RobotOledPreviewProps {
  mood: RobotMood;
  state: RobotState;
  online: boolean;
  size?: "hero" | "compact";
}

export function RobotOledPreview({
  mood,
  state,
  online,
  size = "compact",
}: RobotOledPreviewProps) {
  const effectiveMood: RobotMood = online ? mood : "IDLE";
  const scopeRef = useRef<HTMLDivElement | null>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.to(".oled-aura-ring", {
          scale: 1.05,
          opacity: 0.8,
          duration: 2.4,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
      });
    },
    { scope: scopeRef },
  );

  const outerSize = size === "hero" ? "h-36 w-36" : "h-32 w-32";

  return (
    <div ref={scopeRef} className="relative flex flex-col items-center justify-center">
      <div className={`relative flex items-center justify-center ${outerSize}`}>
        <div className="oled-aura-ring pointer-events-none absolute inset-0 rounded-full bg-purple-400/20 blur-xl" />

        <div className="relative z-10 flex h-24 w-36 flex-col items-center justify-center rounded-2xl border border-purple-200/20 bg-[#0A090F]/95 px-3 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <div className="flex items-center justify-center gap-4">
            {effectiveMood === "ERROR" ? (
              <>
                <span className="font-mono text-lg font-bold text-rose-400">X</span>
                <span className="font-mono text-lg font-bold text-rose-400">X</span>
              </>
            ) : effectiveMood === "SLEEPY" ? (
              <>
                <div className="h-1 w-6 rounded-full bg-[#DFC5FE]/70" />
                <div className="h-1 w-6 rounded-full bg-[#DFC5FE]/70" />
              </>
            ) : effectiveMood === "HAPPY" ? (
              <>
                <div className="h-3 w-6 rounded-t-full border-t-[3px] border-[#DFC5FE]" />
                <div className="h-3 w-6 rounded-t-full border-t-[3px] border-[#DFC5FE]" />
              </>
            ) : effectiveMood === "THINKING" ? (
              <>
                <div className="h-5 w-5 animate-pulse rounded-lg bg-[#C4A7E7]" />
                <div className="h-3 w-5 rounded-lg bg-purple-200/80" />
              </>
            ) : effectiveMood === "LISTENING" ? (
              <>
                <div className="h-6 w-5 rounded-full bg-[#DFC5FE] ring-2 ring-purple-400/50" />
                <div className="h-6 w-5 rounded-full bg-[#DFC5FE] ring-2 ring-purple-400/50" />
              </>
            ) : (
              <>
                <div className="h-5 w-5 rounded-full bg-[#DFC5FE]" />
                <div className="h-5 w-5 rounded-full bg-[#DFC5FE]" />
              </>
            )}
          </div>

          <div className="mt-2.5 flex h-2.5 items-center justify-center gap-1">
            {effectiveMood === "SPEAKING" ? (
              <>
                <span className="h-2 w-0.5 animate-pulse rounded-full bg-[#DFC5FE]" />
                <span className="h-3 w-0.5 animate-pulse rounded-full bg-purple-300" />
                <span className="h-2 w-0.5 animate-pulse rounded-full bg-[#DFC5FE]" />
              </>
            ) : (
              <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-zinc-400">
                {online ? state : "0x3C · READY"}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

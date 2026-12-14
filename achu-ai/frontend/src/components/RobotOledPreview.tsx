import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import type { RobotMood, RobotState } from "../types";

gsap.registerPlugin(useGSAP);

interface RobotOledPreviewProps {
  mood: RobotMood;
  state: RobotState;
  online: boolean;
}

export function RobotOledPreview({ mood, state, online }: RobotOledPreviewProps) {
  const effectiveMood: RobotMood = online ? mood : "SLEEPY";
  const reticleRef = useRef<HTMLDivElement | null>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.to(".hud-reticle-spin", {
          rotation: 360,
          duration: 28,
          repeat: -1,
          ease: "none",
          transformOrigin: "50% 50%",
        });
        gsap.to(".hud-reticle-reverse", {
          rotation: -360,
          duration: 18,
          repeat: -1,
          ease: "none",
          transformOrigin: "50% 50%",
        });
      });
    },
    { scope: reticleRef },
  );

  return (
    <div ref={reticleRef} className="relative flex flex-col items-center justify-center py-1">
      <div className="mb-3 flex w-full items-center justify-between">
        <span className="hud-kicker">HUD Reticle Core</span>
        <span className="rounded-full border border-violet-400/35 bg-violet-500/15 px-2.5 py-0.5 font-mono text-[11px] text-violet-200">
          {effectiveMood}
        </span>
      </div>

      {/* Concentric HUD Reticle Ring wrapping the 128x64 OLED */}
      <div className="relative flex h-44 w-full max-w-[290px] items-center justify-center">
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="hud-reticle-spin h-44 w-44 rounded-full border border-violet-500/30 shadow-[0_0_40px_-10px_rgba(139,92,246,0.45)]" />
          <div className="hud-reticle-reverse absolute h-36 w-36 rounded-full border border-dashed border-blue-400/30" />
          <div className="absolute h-px w-full bg-gradient-to-r from-transparent via-violet-500/35 to-transparent" />
          <div className="absolute h-full w-px bg-gradient-to-b from-transparent via-blue-500/35 to-transparent" />
        </div>

        {/* Central 128x64 OLED Display */}
        <div className="relative z-10 flex aspect-[2/1] w-[214px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-violet-400/40 bg-[#050711]/95 p-3 shadow-[0_0_28px_-6px_rgba(99,102,241,0.55)]">
          <div className="flex items-center justify-center gap-6">
            {effectiveMood === "ERROR" ? (
              <>
                <span className="font-mono text-2xl font-bold text-rose-400">X</span>
                <span className="font-mono text-2xl font-bold text-rose-400">X</span>
              </>
            ) : effectiveMood === "SLEEPY" ? (
              <>
                <div className="h-1.5 w-8 rounded-full bg-sky-300/75" />
                <div className="h-1.5 w-8 rounded-full bg-sky-300/75" />
              </>
            ) : effectiveMood === "HAPPY" ? (
              <>
                <div className="h-4 w-8 rounded-t-full border-t-4 border-violet-300" />
                <div className="h-4 w-8 rounded-t-full border-t-4 border-violet-300" />
              </>
            ) : effectiveMood === "THINKING" ? (
              <>
                <div className="h-6 w-7 animate-pulse rounded-lg bg-violet-400" />
                <div className="h-3.5 w-7 rounded-lg bg-sky-300" />
              </>
            ) : effectiveMood === "LISTENING" ? (
              <>
                <div className="h-8 w-7 rounded-xl bg-sky-300 ring-2 ring-blue-400/70" />
                <div className="h-8 w-7 rounded-xl bg-sky-300 ring-2 ring-blue-400/70" />
              </>
            ) : (
              <>
                <div className="h-7 w-7 rounded-xl bg-sky-300" />
                <div className="h-7 w-7 rounded-xl bg-sky-300" />
              </>
            )}
          </div>

          <div className="mt-3 flex h-3.5 items-center justify-center gap-1.5">
            {effectiveMood === "SPEAKING" ? (
              <>
                <span className="h-2.5 w-1 animate-pulse rounded-full bg-sky-300" />
                <span className="h-3.5 w-1 animate-pulse rounded-full bg-blue-400" />
                <span className="h-2 w-1 animate-pulse rounded-full bg-sky-300" />
                <span className="h-3.5 w-1 animate-pulse rounded-full bg-violet-400" />
                <span className="h-2 w-1 animate-pulse rounded-full bg-sky-300" />
              </>
            ) : effectiveMood === "LISTENING" ? (
              <span className="font-mono text-[10px] tracking-widest text-sky-300">
                LISTENING...
              </span>
            ) : effectiveMood === "THINKING" ? (
              <span className="font-mono text-[10px] tracking-widest text-violet-300">
                THINKING...
              </span>
            ) : (
              <div className="h-1 w-8 rounded-full bg-sky-300/60" />
            )}
          </div>

          <div className="absolute bottom-1 left-2.5 right-2.5 flex items-center justify-between font-mono text-[9px] text-sky-300/60">
            <span>I2C 0x3C</span>
            <span>{online ? state.toUpperCase() : "STANDBY"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

import type { RobotMood, RobotState } from "../types";

interface RobotOledPreviewProps {
  mood: RobotMood;
  state: RobotState;
  online: boolean;
}

export function RobotOledPreview({ mood, state, online }: RobotOledPreviewProps) {
  const effectiveMood: RobotMood = online ? mood : "SLEEPY";

  return (
    <div className="glass-subpanel p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
          SSD1306 OLED (128x64)
        </span>
        <span className="rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 font-mono text-xs text-blue-300">
          {effectiveMood}
        </span>
      </div>

      {/* Simulated 128x64 monochrome cyan/white OLED frame */}
      <div className="relative mx-auto flex aspect-[2/1] w-full max-w-[320px] flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-zinc-700 bg-[#050814] p-4 shadow-inner">
        <div className="flex items-center justify-center gap-8">
          {effectiveMood === "ERROR" ? (
            <>
              <span className="font-mono text-3xl font-bold text-rose-400">X</span>
              <span className="font-mono text-3xl font-bold text-rose-400">X</span>
            </>
          ) : effectiveMood === "SLEEPY" ? (
            <>
              <div className="h-1.5 w-10 rounded-full bg-sky-300/70" />
              <div className="h-1.5 w-10 rounded-full bg-sky-300/70" />
            </>
          ) : effectiveMood === "HAPPY" ? (
            <>
              <div className="h-5 w-10 rounded-t-full border-t-4 border-sky-300" />
              <div className="h-5 w-10 rounded-t-full border-t-4 border-sky-300" />
            </>
          ) : effectiveMood === "THINKING" ? (
            <>
              <div className="h-7 w-9 animate-pulse rounded-lg bg-violet-400" />
              <div className="h-4 w-9 rounded-lg bg-sky-300" />
            </>
          ) : effectiveMood === "LISTENING" ? (
            <>
              <div className="h-10 w-9 rounded-xl bg-sky-300 ring-2 ring-blue-400/60" />
              <div className="h-10 w-9 rounded-xl bg-sky-300 ring-2 ring-blue-400/60" />
            </>
          ) : (
            <>
              <div className="h-8 w-8 rounded-xl bg-sky-300" />
              <div className="h-8 w-8 rounded-xl bg-sky-300" />
            </>
          )}
        </div>

        {/* Mouth / status indicator */}
        <div className="mt-4 flex h-4 items-center justify-center gap-1.5">
          {effectiveMood === "SPEAKING" ? (
            <>
              <span className="h-3 w-1.5 animate-pulse rounded-full bg-sky-300" />
              <span className="h-4 w-1.5 animate-pulse rounded-full bg-blue-400" />
              <span className="h-2.5 w-1.5 animate-pulse rounded-full bg-sky-300" />
              <span className="h-4 w-1.5 animate-pulse rounded-full bg-violet-400" />
              <span className="h-2 w-1.5 animate-pulse rounded-full bg-sky-300" />
            </>
          ) : effectiveMood === "LISTENING" ? (
            <span className="font-mono text-[11px] tracking-widest text-sky-300">
              MIC LISTENING...
            </span>
          ) : effectiveMood === "THINKING" ? (
            <span className="font-mono text-[11px] tracking-widest text-violet-300">
              CLOUD THINKING...
            </span>
          ) : (
            <div className="h-1 w-10 rounded-full bg-sky-300/60" />
          )}
        </div>

        <div className="absolute bottom-1.5 left-3 right-3 flex items-center justify-between font-mono text-[10px] text-sky-300/60">
          <span>I2C 0x3C</span>
          <span>{online ? state.toUpperCase() : "OFFLINE"}</span>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import type {
  DeskbotDance,
  DeskbotExtra,
  DeskbotFace,
  RobotMood,
  RobotState,
} from "../types";

gsap.registerPlugin(useGSAP);

interface RobotOledPreviewProps {
  mood: RobotMood;
  state: RobotState;
  online: boolean;
  face?: DeskbotFace;
  extra?: DeskbotExtra;
  dance?: DeskbotDance;
  size?: "hero" | "compact";
  showRobotBody?: boolean;
}

function moodToDefaultFace(mood: RobotMood, state: RobotState, online: boolean): DeskbotFace {
  if (!online && mood === "IDLE") return "happy";
  if (state === "listening" || mood === "LISTENING") return "listening";
  if (state === "thinking" || mood === "THINKING") return "thinking";
  if (state === "speaking" || mood === "SPEAKING") return "speaking";
  if (state === "error" || mood === "ERROR") return "error";
  const lower = mood.toLowerCase();
  const known: DeskbotFace[] = [
    "neutral",
    "happy",
    "sad",
    "angry",
    "surprised",
    "sleepy",
    "love",
    "wink",
    "curious",
    "hearts",
    "stars",
    "laughing",
    "crying",
    "dizzy",
    "squint",
    "eyeroll",
    "glitch",
  ];
  return known.includes(lower as DeskbotFace) ? (lower as DeskbotFace) : "neutral";
}

function colorForFace(face: DeskbotFace): string {
  switch (face) {
    case "angry":
    case "error":
      return "#FB7185";
    case "love":
    case "hearts":
      return "#F472B6";
    case "stars":
    case "thinking":
      return "#FDE047";
    case "sad":
    case "crying":
      return "#60A5FA";
    case "listening":
      return "#4ADE80";
    case "speaking":
      return "#38BDF8";
    case "sleepy":
    case "dizzy":
      return "#DFC5FE";
    default:
      return "#7CFCC4";
  }
}

export function RobotOledPreview({
  mood,
  state,
  online,
  face,
  extra = "none",
  dance = "stop",
  size = "compact",
  showRobotBody = false,
}: RobotOledPreviewProps) {
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (dance === "stop" && extra === "none" && state !== "speaking" && face !== "dizzy" && face !== "crying") {
      return;
    }
    const id = window.setInterval(() => setTick((t) => (t + 1) % 24), 260);
    return () => window.clearInterval(id);
  }, [dance, extra, state, face]);

  const surpriseFaces: DeskbotFace[] = [
    "happy",
    "stars",
    "love",
    "wink",
    "laughing",
    "surprised",
    "glitch",
    "curious",
  ];

  const baseFace = face || moodToDefaultFace(mood, state, online);
  const effectiveFace: DeskbotFace =
    dance === "robo_boogie" || dance === "happy_bounce"
      ? "happy"
      : dance === "moon_sway"
      ? "wink"
      : dance === "surprise_me"
      ? surpriseFaces[Math.floor(tick / 3) % surpriseFaces.length]
      : baseFace;

  const effectiveExtra: DeskbotExtra =
    dance === "robo_boogie" || dance === "moon_sway"
      ? "notes"
      : dance === "happy_bounce"
      ? "blush"
      : extra;

  const boogieColors = ["#38BDF8", "#F472B6", "#7CFCC4", "#FDE047"];
  const eyeColor =
    dance === "robo_boogie"
      ? boogieColors[tick % boogieColors.length]
      : dance === "moon_sway"
      ? "#DFC5FE"
      : colorForFace(effectiveFace);

  let dx = 0;
  let dy = 0;
  if (dance === "robo_boogie") {
    dx = tick % 2 === 0 ? -9 : 9;
    dy = tick % 4 < 2 ? -8 : 6;
  } else if (dance === "happy_bounce") {
    dy = tick % 2 === 0 ? -10 : 8;
  } else if (dance === "moon_sway") {
    const sway = [-14, -7, 0, 14, 7, 0];
    dx = sway[tick % sway.length];
  } else if (dance === "surprise_me") {
    dy = tick % 2 === 0 ? -6 : 6;
  }

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.to(".tft-aura-ring", {
          scale: 1.06,
          opacity: 0.78,
          duration: 2.4,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        });
      });
    },
    { scope: scopeRef },
  );

  const circleDims = size === "hero" ? "h-52 w-52 sm:h-56 sm:w-56" : "h-32 w-32";
  const bob = tick % 2 === 0 ? 0 : -4;

  const renderEyes = () => {
    const lx = 80;
    const rx = 160;
    const ey = 114;

    switch (effectiveFace) {
      case "happy":
        return (
          <>
            <rect x={lx - 28} y={ey - 16} width="56" height="32" rx="14" fill={eyeColor} />
            <rect x={rx - 28} y={ey - 16} width="56" height="32" rx="14" fill={eyeColor} />
            <circle cx={lx} cy={ey + 25} r="26" fill="#06070B" />
            <circle cx={rx} cy={ey + 25} r="26" fill="#06070B" />
          </>
        );
      case "sad":
        return (
          <>
            <rect x={lx - 24} y={ey - 10} width="48" height="26" rx="10" fill={eyeColor} />
            <rect x={rx - 24} y={ey - 10} width="48" height="26" rx="10" fill={eyeColor} />
            <polygon points={`${lx - 28},${ey - 18} ${lx + 28},${ey - 18} ${lx - 28},${ey + 2}`} fill="#06070B" />
            <polygon points={`${rx - 28},${ey - 18} ${rx + 28},${ey - 18} ${rx + 28},${ey + 2}`} fill="#06070B" />
            <path d="M 102 174 Q 120 158 138 174" stroke={eyeColor} strokeWidth="5" fill="none" strokeLinecap="round" />
          </>
        );
      case "angry":
        return (
          <>
            <rect x={lx - 24} y={ey - 12} width="48" height="28" rx="7" fill={eyeColor} />
            <rect x={rx - 24} y={ey - 12} width="48" height="28" rx="7" fill={eyeColor} />
            <polygon points={`${lx - 28},${ey - 18} ${lx + 28},${ey - 18} ${lx + 28},${ey + 4}`} fill="#06070B" />
            <polygon points={`${rx - 28},${ey - 18} ${rx + 28},${ey - 18} ${rx - 28},${ey + 4}`} fill="#06070B" />
            <line x1="100" y1="170" x2="140" y2="170" stroke={eyeColor} strokeWidth="5" strokeLinecap="round" />
          </>
        );
      case "surprised":
        return (
          <>
            <circle cx={lx} cy={ey} r="26" fill={eyeColor} />
            <circle cx={rx} cy={ey} r="26" fill={eyeColor} />
            <circle cx={lx} cy={ey} r="11" fill="#06070B" />
            <circle cx={rx} cy={ey} r="11" fill="#06070B" />
            <circle cx="120" cy="166" r="10" stroke={eyeColor} strokeWidth="4.5" fill="none" />
          </>
        );
      case "sleepy":
        return (
          <>
            <rect x={lx - 26} y={ey - 3} width="52" height="9" rx="4.5" fill={eyeColor} />
            <rect x={rx - 26} y={ey - 3} width="52" height="9" rx="4.5" fill={eyeColor} />
          </>
        );
      case "love":
      case "hearts":
        return (
          <>
            <path
              d="M80 132 C80 132 54 114 54 98 C54 88 62 82 71 82 C76 82 79 85 80 88 C81 85 84 82 89 82 C98 82 106 88 106 98 C106 114 80 132 80 132 Z"
              fill={eyeColor}
            />
            <path
              d="M160 132 C160 132 134 114 134 98 C134 88 142 82 151 82 C156 82 159 85 160 88 C161 85 164 82 169 82 C178 82 186 88 186 98 C186 114 160 132 160 132 Z"
              fill={eyeColor}
            />
            {effectiveFace === "love" && (
              <>
                <rect x="46" y="144" width="24" height="10" rx="5" fill="#FB7185" opacity="0.7" />
                <rect x="170" y="144" width="24" height="10" rx="5" fill="#FB7185" opacity="0.7" />
              </>
            )}
          </>
        );
      case "wink":
        return (
          <>
            <rect x={lx - 24} y={ey - 18} width="48" height="36" rx="13" fill={eyeColor} />
            <rect x={rx - 26} y={ey - 10} width="52" height="22" rx="11" fill={eyeColor} />
            <circle cx={rx} cy={ey + 18} r="22" fill="#06070B" />
          </>
        );
      case "curious":
        return (
          <>
            <rect x={lx - 26} y={ey - 22} width="52" height="42" rx="15" fill={eyeColor} />
            <rect x={rx - 20} y={ey - 8} width="40" height="24" rx="10" fill={eyeColor} />
          </>
        );
      case "stars":
        return (
          <>
            <polygon points="80,86 88,106 108,114 88,122 80,142 72,122 52,114 72,106" fill={eyeColor} />
            <polygon points="160,86 168,106 188,114 168,122 160,142 152,122 132,114 152,106" fill={eyeColor} />
          </>
        );
      case "laughing":
        return (
          <>
            <polyline points="60,120 80,100 100,120" stroke={eyeColor} strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <polyline points="140,120 160,100 180,120" stroke={eyeColor} strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M 96 154 L 144 154 A 24 22 0 0 1 96 154 Z" fill={eyeColor} />
          </>
        );
      case "crying":
        return (
          <>
            <rect x={lx - 22} y={ey - 12} width="44" height="24" rx="10" fill={eyeColor} />
            <rect x={rx - 22} y={ey - 12} width="44" height="24" rx="10" fill={eyeColor} />
            <rect x={lx - 6} y={ey + 14} width="12" height={32 + (tick % 2) * 8} rx="6" fill="#38BDF8" />
            <rect x={rx - 6} y={ey + 14} width="12" height={32 + ((tick + 1) % 2) * 8} rx="6" fill="#38BDF8" />
          </>
        );
      case "dizzy": {
        const ox = tick % 2 === 0 ? 5 : -5;
        return (
          <>
            <circle cx={lx} cy={ey} r="24" stroke={eyeColor} strokeWidth="5" fill="none" />
            <circle cx={lx + ox} cy={ey} r="13" stroke={eyeColor} strokeWidth="4" fill="none" />
            <circle cx={lx - ox} cy={ey} r="5" fill={eyeColor} />
            <circle cx={rx} cy={ey} r="24" stroke={eyeColor} strokeWidth="5" fill="none" />
            <circle cx={rx - ox} cy={ey} r="13" stroke={eyeColor} strokeWidth="4" fill="none" />
            <circle cx={rx + ox} cy={ey} r="5" fill={eyeColor} />
          </>
        );
      }
      case "squint":
        return (
          <>
            <polyline points="62,98 94,114 62,130" stroke={eyeColor} strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <polyline points="178,98 146,114 178,130" stroke={eyeColor} strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case "eyeroll":
        return (
          <>
            <circle cx={lx} cy={ey} r="24" fill={eyeColor} />
            <circle cx={rx} cy={ey} r="24" fill={eyeColor} />
            <circle cx={lx} cy={ey - 11} r="10" fill="#06070B" />
            <circle cx={rx} cy={ey - 11} r="10" fill="#06070B" />
          </>
        );
      case "glitch":
        return (
          <>
            <rect x="54" y="98" width="48" height="11" fill="#38BDF8" />
            <rect x="64" y="110" width="50" height="10" fill="#F472B6" />
            <rect x="56" y="122" width="44" height="10" fill="#FB7185" />
            <rect x="140" y="98" width="48" height="11" fill="#F472B6" />
            <rect x="132" y="110" width="50" height="10" fill="#38BDF8" />
            <rect x="142" y="122" width="44" height="10" fill="#7CFCC4" />
          </>
        );
      case "listening":
        return (
          <>
            <circle cx={lx} cy={ey} r="26" fill={eyeColor} />
            <circle cx={rx} cy={ey} r="26" fill={eyeColor} />
            <circle cx={lx} cy={ey} r="10" fill="#06070B" />
            <circle cx={rx} cy={ey} r="10" fill="#06070B" />
          </>
        );
      case "thinking":
        return (
          <>
            <rect x={lx - 22} y={ey - 12} width="44" height="24" rx="10" fill={eyeColor} />
            <rect x={rx - 20} y={ey - 6} width="40" height="16" rx="8" fill={eyeColor} />
            <circle cx="104" cy="166" r="4" fill={eyeColor} />
            <circle cx="120" cy="166" r="5" fill={eyeColor} />
            <circle cx="136" cy="166" r="4" fill={eyeColor} />
          </>
        );
      case "speaking": {
        const bh = 10 + ((tick * 7) % 16);
        return (
          <>
            <rect x={lx - 24} y={ey - 18} width="48" height="36" rx="13" fill={eyeColor} />
            <rect x={rx - 24} y={ey - 18} width="48" height="36" rx="13" fill={eyeColor} />
            <rect x="100" y={166 - bh / 2} width="40" height={bh} rx="6" fill={eyeColor} />
          </>
        );
      }
      case "error":
        return (
          <>
            <line x1="64" y1="98" x2="96" y2="130" stroke={eyeColor} strokeWidth="7" strokeLinecap="round" />
            <line x1="96" y1="98" x2="64" y2="130" stroke={eyeColor} strokeWidth="7" strokeLinecap="round" />
            <line x1="144" y1="98" x2="176" y2="130" stroke={eyeColor} strokeWidth="7" strokeLinecap="round" />
            <line x1="176" y1="98" x2="144" y2="130" stroke={eyeColor} strokeWidth="7" strokeLinecap="round" />
          </>
        );
      case "neutral":
      default:
        return (
          <>
            <rect x={lx - 24} y={ey - 18} width="48" height="36" rx="13" fill={eyeColor} />
            <rect x={rx - 24} y={ey - 18} width="48" height="36" rx="13" fill={eyeColor} />
          </>
        );
    }
  };

  const renderExtras = () => {
    switch (effectiveExtra) {
      case "hearts":
        return (
          <g fill="#F472B6">
            <path d={`M52 ${72 + bob} C52 ${72 + bob} 40 ${62 + bob} 40 ${54 + bob} C40 ${49 + bob} 44 ${46 + bob} 48 ${46 + bob} C50 ${46 + bob} 51 ${48 + bob} 52 ${49 + bob} C53 ${48 + bob} 54 ${46 + bob} 56 ${46 + bob} C60 ${46 + bob} 64 ${49 + bob} 64 ${54 + bob} C64 ${62 + bob} 52 ${72 + bob} 52 ${72 + bob} Z`} />
            <path d={`M188 ${68 - bob} C188 ${68 - bob} 174 ${56 - bob} 174 ${48 - bob} C174 ${42 - bob} 178 ${38 - bob} 183 ${38 - bob} C186 ${38 - bob} 187 ${40 - bob} 188 ${42 - bob} C189 ${40 - bob} 190 ${38 - bob} 193 ${38 - bob} C198 ${38 - bob} 202 ${42 - bob} 202 ${48 - bob} C202 ${56 - bob} 188 ${68 - bob} 188 ${68 - bob} Z`} />
          </g>
        );
      case "question":
        return (
          <text x="174" y={68 + bob} fill="#FDE047" fontSize="30" fontWeight="800" fontFamily="monospace">
            ?
          </text>
        );
      case "exclaim":
        return (
          <text x="180" y={68 + bob} fill="#FB7185" fontSize="30" fontWeight="800" fontFamily="monospace">
            !
          </text>
        );
      case "sweat":
        return (
          <path
            d={`M184 ${46 + bob} Q196 ${66 + bob} 184 ${78 + bob} Q172 ${66 + bob} 184 ${46 + bob} Z`}
            fill="#38BDF8"
          />
        );
      case "zzz":
        return (
          <g fill="#DFC5FE" fontFamily="monospace" fontWeight="800">
            <text x="158" y={72 + bob} fontSize="18">z</text>
            <text x="174" y={58 - bob} fontSize="26">Z</text>
          </g>
        );
      case "notes":
        return (
          <g fill="#38BDF8" fontSize="24" fontWeight="700">
            <text x="44" y={70 + bob}>♪</text>
            <text x="176" y={64 - bob} fill="#DFC5FE">♫</text>
          </g>
        );
      case "blush":
        return (
          <g fill="#FB7185" opacity="0.65">
            <rect x="44" y="142" width="28" height="12" rx="6" />
            <rect x="168" y="142" width="28" height="12" rx="6" />
          </g>
        );
      default:
        return null;
    }
  };

  return (
    <div ref={scopeRef} className="relative flex flex-col items-center justify-center">
      <div className={`relative flex items-center justify-center ${circleDims}`}>
        <div
          className="tft-aura-ring pointer-events-none absolute inset-1 rounded-full blur-2xl"
          style={{ backgroundColor: `${eyeColor}2E` }}
        />

        {/* Circular GC9A01A 240x240 TFT Display Bezel */}
        <div className="relative z-10 h-full w-full rounded-full border-[5px] border-white/[0.14] bg-[#06070B] p-1.5 shadow-[inset_0_2px_12px_rgba(255,255,255,0.08),0_20px_50px_-14px_rgba(0,0,0,0.95)]">
          <svg
            viewBox="0 0 240 240"
            className="h-full w-full rounded-full bg-[#06070B]"
            aria-label={`Ultron GC9A01A screen showing ${effectiveFace} face`}
          >
            <defs>
              <filter id="ultronEyeGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="4.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <circle cx="120" cy="120" r="118" fill="#06070B" />
            <g transform={`translate(${dx}, ${dy})`} filter="url(#ultronEyeGlow)">
              {renderEyes()}
            </g>
            {renderExtras()}

            {/* Subtle top glass reflection */}
            <path
              d="M 48 56 A 92 92 0 0 1 192 56"
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>

      {showRobotBody && (
        <div className="mt-3 flex flex-col items-center">
          <div className="h-5 w-16 rounded-t-xl border border-white/[0.1] bg-gradient-to-b from-zinc-700/60 to-zinc-900/80" />
          <div className="flex h-12 w-24 items-center justify-center rounded-2xl border border-white/[0.1] bg-gradient-to-b from-zinc-800/80 to-zinc-950/90 shadow-lg">
            <span
              className="h-2.5 w-2.5 rounded-full shadow-[0_0_12px_currentColor]"
              style={{ backgroundColor: online ? eyeColor : "#71717A", color: eyeColor }}
            />
          </div>
          <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-400">
            GC9A01A 240×240 · {effectiveFace}
          </p>
        </div>
      )}
    </div>
  );
}

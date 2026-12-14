import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import type { LucideIcon } from "lucide-react";

gsap.registerPlugin(useGSAP);

interface AnimatedIconProps {
  icon: LucideIcon;
  className?: string;
  mode?: "float" | "pulse" | "spin" | "tilt";
}

export function AnimatedIcon({
  icon: Icon,
  className = "h-4 w-4",
  mode = "float",
}: AnimatedIconProps) {
  const wrapRef = useRef<HTMLSpanElement | null>(null);

  const { contextSafe } = useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        if (mode === "spin") {
          gsap.to(".anim-svg-target", {
            rotation: 360,
            duration: 10,
            repeat: -1,
            ease: "none",
            transformOrigin: "50% 50%",
          });
        } else if (mode === "pulse") {
          gsap.to(".anim-svg-target", {
            scale: 1.14,
            opacity: 0.85,
            duration: 1.6,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
          });
        } else if (mode === "tilt") {
          gsap.to(".anim-svg-target", {
            rotation: 8,
            duration: 1.8,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
            transformOrigin: "50% 50%",
          });
        } else {
          gsap.to(".anim-svg-target", {
            y: -2,
            duration: 1.9,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
          });
        }
      });
    },
    { scope: wrapRef },
  );

  const handleEnter = contextSafe(() => {
    gsap.fromTo(
      ".anim-svg-target",
      { scale: 1 },
      { scale: 1.2, duration: 0.25, yoyo: true, repeat: 1, ease: "power2.out" },
    );
  });

  return (
    <span
      ref={wrapRef}
      onMouseEnter={handleEnter}
      className="inline-flex shrink-0 items-center justify-center"
    >
      <Icon className={`anim-svg-target ${className}`} />
    </span>
  );
}

import { useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

interface AnimatedTextProps {
  text: string;
  as?: "h1" | "h2" | "h3" | "p" | "span";
  mode?: "words" | "chars";
  className?: string;
  delay?: number;
  stagger?: number;
}

export function AnimatedText({
  text,
  as: Tag = "h2",
  mode = "words",
  className = "",
  delay = 0,
  stagger,
}: AnimatedTextProps) {
  const rootRef = useRef<HTMLElement | null>(null);
  const tokens =
    mode === "chars" ? Array.from(text) : text.split(/(\s+)/);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          ".gsap-token",
          { opacity: 0, y: mode === "chars" ? 8 : 10 },
          {
            opacity: 1,
            y: 0,
            duration: 0.38,
            delay,
            stagger: stagger ?? (mode === "chars" ? 0.015 : 0.035),
            ease: "power2.out",
            overwrite: "auto",
            clearProps: "opacity,transform",
          },
        );
      });
    },
    { scope: rootRef, dependencies: [text, mode, delay, stagger], revertOnUpdate: true },
  );

  return (
    <Tag ref={rootRef as never} className={className} aria-label={text}>
      {tokens.map((token, idx) => {
        if (/^\s+$/.test(token)) {
          return <span key={`ws-${idx}`}>{token}</span>;
        }
        return (
          <span
            key={`tk-${idx}-${token}`}
            className="gsap-token inline-block will-change-transform"
          >
            {token === " " ? "\u00A0" : token}
          </span>
        );
      })}
    </Tag>
  );
}

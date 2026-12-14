import type { RefObject } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

export function useSectionMotion(
  scopeRef: RefObject<HTMLElement | null>,
  dependencies: unknown[] = [],
) {
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const cards = gsap.utils.toArray<HTMLElement>(".hud-card", scopeRef.current);
        if (cards.length > 0) {
          gsap.from(cards, {
            autoAlpha: 0,
            y: 16,
            scale: 0.985,
            duration: 0.48,
            stagger: 0.055,
            ease: "power3.out",
            clearProps: "transform",
          });
        }

        const bars = gsap.utils.toArray<HTMLElement>(".hud-bar", scopeRef.current);
        if (bars.length > 0) {
          gsap.from(bars, {
            scaleX: 0,
            transformOrigin: "left center",
            duration: 0.65,
            stagger: 0.06,
            delay: 0.14,
            ease: "power2.out",
            clearProps: "transform",
          });
        }
      });
    },
    { scope: scopeRef, dependencies },
  );
}

import type { RefObject } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

export function useSectionMotion(
  scopeRef: RefObject<HTMLElement | null>,
  readyOrDeps: boolean | unknown[] = true,
) {
  const isReady = typeof readyOrDeps === "boolean" ? readyOrDeps : true;
  const deps = Array.isArray(readyOrDeps) ? readyOrDeps : [readyOrDeps];

  useGSAP(
    () => {
      if (!isReady || !scopeRef.current) return;
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const cards = gsap.utils.toArray<HTMLElement>(".hud-card", scopeRef.current);
        if (cards.length > 0) {
          gsap.fromTo(
            cards,
            { opacity: 0, y: 12, scale: 0.99 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.42,
              stagger: 0.04,
              ease: "power2.out",
              overwrite: "auto",
              clearProps: "opacity,transform",
            },
          );
        }

        const bars = gsap.utils.toArray<HTMLElement>(".hud-bar", scopeRef.current);
        if (bars.length > 0) {
          gsap.fromTo(
            bars,
            { scaleX: 0, transformOrigin: "left center" },
            {
              scaleX: 1,
              duration: 0.6,
              stagger: 0.05,
              delay: 0.12,
              ease: "power2.out",
              overwrite: "auto",
              clearProps: "transform",
            },
          );
        }

        const icons = gsap.utils.toArray<HTMLElement>(".hud-icon-ambient", scopeRef.current);
        if (icons.length > 0) {
          gsap.to(icons, {
            y: -2.5,
            scale: 1.06,
            duration: 2.0,
            stagger: 0.18,
            repeat: -1,
            yoyo: true,
            ease: "sine.inOut",
          });
        }

        const spinIcons = gsap.utils.toArray<HTMLElement>(".hud-icon-spin", scopeRef.current);
        if (spinIcons.length > 0) {
          gsap.to(spinIcons, {
            rotation: 360,
            duration: 14,
            repeat: -1,
            ease: "none",
            transformOrigin: "50% 50%",
          });
        }
      });
    },
    { scope: scopeRef, dependencies: deps, revertOnUpdate: true },
  );
}

import Lenis from "lenis";

type WindowWithLenis = Window & {
  __siteLenis?: Lenis;
};

export function initLenis() {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isTouch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  if (reduceMotion || isTouch || (window as WindowWithLenis).__siteLenis) return;

  (window as WindowWithLenis).__siteLenis = new Lenis({
    lerp: 0.12,
    smoothWheel: true,
    autoRaf: true,
  });
}

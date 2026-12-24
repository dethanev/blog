import { initThemeToggle } from "./theme";

const CONFETTI_COLORS = ["#ff5c8a", "#fcec52", "#b8e14a", "#7b61ff", "#2de2e6"];

type LenisHandle = {
  scrollTo: (target: number) => void;
};

let motionLibs: Promise<typeof import("gsap")> | null = null;

function loadMotionLibs() {
  motionLibs ??= import("gsap");
  return motionLibs;
}

function getActiveLenis() {
  return (window as Window & { __siteLenis?: LenisHandle | null }).__siteLenis ?? null;
}

export async function spawnConfetti(x: number, y: number, count = 8) {
  const { gsap } = await loadMotionLibs();
  const layer = ensureLayer();
  for (let i = 0; i < count; i++) {
    const piece = document.createElement("div");
    const size = 8 + Math.random() * 8;
    piece.style.cssText = `
      position: fixed;
      left: ${x}px;
      top: ${y}px;
      width: ${size}px;
      height: ${size}px;
      background: ${CONFETTI_COLORS[i % CONFETTI_COLORS.length]};
      border: 2px solid var(--ink);
      pointer-events: none;
      z-index: 9998;
    `;
    layer.appendChild(piece);

    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.6;
    const distance = 60 + Math.random() * 80;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 40;

    gsap.to(piece, {
      x: dx,
      y: dy,
      rotation: Math.random() * 720 - 360,
      opacity: 0,
      duration: 0.9,
      ease: "power2.out",
      onComplete: () => piece.remove(),
    });
  }
}

let layerEl: HTMLDivElement | null = null;
function ensureLayer() {
  if (layerEl && document.body.contains(layerEl)) return layerEl;
  layerEl = document.createElement("div");
  layerEl.setAttribute("aria-hidden", "true");
  layerEl.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9998;";
  document.body.appendChild(layerEl);
  return layerEl;
}

let cleanupScrollProgress: (() => void) | null = null;

function initScrollProgress() {
  const bar = document.querySelector<HTMLElement>("[data-scroll-progress]");
  if (!bar || bar.dataset.scrollProgressBound === "1") return;
  bar.dataset.scrollProgressBound = "1";
  cleanupScrollProgress?.();

  const updateState = () => {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollableHeight > 0 ? Math.min(window.scrollY / scrollableHeight, 1) : 0;
    bar.style.transform = `scaleX(${progress})`;
  };

  window.addEventListener("scroll", updateState, { passive: true });
  window.addEventListener("resize", updateState, { passive: true });
  cleanupScrollProgress = () => {
    window.removeEventListener("scroll", updateState);
    window.removeEventListener("resize", updateState);
  };
  updateState();
}

// Fills the rail beside a post while its text passes the middle of the screen.
function initReadingProgress() {
  const bar = document.querySelector<HTMLElement>("[data-reading-progress]");
  const content = document.querySelector<HTMLElement>(".prose-body");
  if (!bar || !content) return;

  const updateState = () => {
    const rect = content.getBoundingClientRect();
    const progress = (window.innerHeight / 2 - rect.top) / rect.height;
    bar.style.transform = `scaleY(${Math.min(Math.max(progress, 0), 1)})`;
  };
  window.addEventListener("scroll", updateState, { passive: true });
  window.addEventListener("resize", updateState, { passive: true });
  updateState();
}

function initClap() {
  const storageKey = "dethanev:claps:v1";
  const readClaps = (): Record<string, number> => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}");
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  };

  document.querySelectorAll<HTMLElement>("[data-clap]").forEach((btn) => {
    if (btn.dataset.clapBound === "1") return;
    btn.dataset.clapBound = "1";

    const counter = btn.querySelector<HTMLElement>("[data-clap-count]");
    const postId = btn.dataset.clapPostId;
    if (!postId) return;
    const claps = readClaps();
    let count = typeof claps[postId] === "number" ? claps[postId] : 0;
    if (counter) counter.textContent = String(count);

    btn.addEventListener("click", () => {
      void (async () => {
        const { gsap } = await loadMotionLibs();
        count += 1;
        claps[postId] = count;
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(claps));
        } catch {
          // Keep the in-memory count when storage is unavailable.
        }
        if (counter) counter.textContent = String(count);

        gsap.fromTo(
          btn,
          { scale: 1, x: 0, y: 0 },
          {
            keyframes: [
              { scale: 0.92, x: 2, y: 2, duration: 0.08 },
              { scale: 1, x: 0, y: 0, duration: 0.18, ease: "back.out(3)" },
            ],
          }
        );

        const rect = btn.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + 6;
        await spawnConfetti(cx, cy, 5);

      })();
    });
  });
}

function initTagFilter() {
  const filters = document.querySelectorAll<HTMLElement>("[data-category-filter]");
  if (filters.length === 0) return;
  const cards = document.querySelectorAll<HTMLElement>("[data-post-tags]");
  const count = document.querySelector<HTMLElement>("[data-filter-count]");
  const allowed = new Set(Array.from(filters, (filter) => filter.dataset.categoryFilter ?? "all"));

  const applyFilter = (target: string) => {
    filters.forEach((filter) => {
      const active = filter.dataset.categoryFilter === target;
      filter.classList.toggle("is-active", active);
      filter.setAttribute("aria-pressed", String(active));
    });

    let visibleCount = 0;
    cards.forEach((card) => {
      const visible = target === "all" || card.dataset.postCategory === target;
      card.hidden = !visible;
      if (visible) visibleCount += 1;
    });
    if (count) count.textContent = String(visibleCount);
  };

  const targetFromURL = () => {
    const url = new URL(window.location.href);
    const target = url.searchParams.get("category") ?? "all";
    if (allowed.has(target)) return target;
    url.searchParams.delete("category");
    window.history.replaceState({}, "", url);
    return "all";
  };

  filters.forEach((filter) => {
    if (filter.dataset.filterBound === "1") return;
    filter.dataset.filterBound = "1";
    filter.addEventListener("click", () => {
      const target = filter.dataset.categoryFilter ?? "all";
      const url = new URL(window.location.href);
      if (target === "all") url.searchParams.delete("category");
      else url.searchParams.set("category", target);
      window.history.pushState({}, "", url);
      applyFilter(target);
    });
  });

  window.addEventListener("popstate", () => applyFilter(targetFromURL()));
  applyFilter(targetFromURL());
}

let cleanupBackToTop: (() => void) | null = null;

function initBackToTop() {
  const button = document.querySelector<HTMLButtonElement>("[data-back-to-top]");
  if (!button || button.dataset.backToTopBound === "1") return;
  button.dataset.backToTopBound = "1";
  cleanupBackToTop?.();

  const updateState = () => {
    const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = scrollableHeight > 0 ? Math.min(window.scrollY / scrollableHeight, 1) : 0;
    const isMobile = window.matchMedia("(max-width: 720px)").matches;

    button.style.setProperty("--scroll-progress", String(progress));
    button.classList.toggle("is-visible", isMobile ? progress >= 0.2 : window.scrollY > 160);
  };
  window.addEventListener("scroll", updateState, { passive: true });
  window.addEventListener("resize", updateState, { passive: true });
  cleanupBackToTop = () => {
    window.removeEventListener("scroll", updateState);
    window.removeEventListener("resize", updateState);
  };
  updateState();

  button.addEventListener("click", () => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const activeLenis = getActiveLenis();

    if (!reduceMotion) {
      button.classList.remove("is-jumping");
      requestAnimationFrame(() => button.classList.add("is-jumping"));
      button.addEventListener("animationend", () => button.classList.remove("is-jumping"), { once: true });
    }

    if (activeLenis && !reduceMotion) {
      activeLenis.scrollTo(0);
    } else {
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    }
  });
}

// Adds a language tag and a copy button to Shiki code blocks in posts.
function initCodeCopy() {
  document.querySelectorAll<HTMLPreElement>(".prose-body pre.astro-code").forEach((pre) => {
    if (pre.parentElement?.classList.contains("code-block")) return;

    const wrap = document.createElement("div");
    wrap.className = "code-block";
    pre.replaceWith(wrap);
    wrap.append(pre);

    const lang = pre.dataset.language;
    if (lang && !["text", "plaintext", "txt"].includes(lang)) {
      const tag = document.createElement("span");
      tag.className = "code-lang";
      tag.textContent = lang;
      wrap.append(tag);
    }

    if (!navigator.clipboard) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.textContent = "複製";
    button.setAttribute("aria-live", "polite");
    let reset: number | undefined;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pre.querySelector("code")?.innerText ?? pre.innerText);
        button.textContent = "已複製";
        button.dataset.state = "done";
      } catch {
        button.textContent = "複製失敗";
      }
      window.clearTimeout(reset);
      reset = window.setTimeout(() => {
        button.textContent = "複製";
        delete button.dataset.state;
      }, 1800);
    });
    wrap.append(button);
  });
}

export function initInteractions() {
  initScrollProgress();
  initReadingProgress();
  initThemeToggle();
  initClap();
  initBackToTop();
  initTagFilter();
  initCodeCopy();
}

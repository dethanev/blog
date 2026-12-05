// Pointer-driven "alive" layer: light source, magnetic elements and glyph
// push physics on big titles. Vanilla rAF + CSS vars so it runs as soon as
// the page loads without pulling GSAP in early. One loop, which sleeps once
// every spring has settled and the pointer is still.

type Spring = { x: number; y: number; vx: number; vy: number; r: number; vr: number };
type Point = { x: number; y: number };
type PushGroup = {
  el: HTMLElement;
  // glyph: letters of a title (transform). item: clickable boxes such as tags
  // (translate/rotate, so their own hover transform keeps working).
  mode: "glyph" | "item";
  glyphs: HTMLElement[];
  sizes: { w: number; h: number }[];
  springs: Spring[];
  homes: Point[]; // glyph centres relative to el, without physics offsets
  radius: number;
  force: number;
  visible: boolean;
  dirty: boolean;
};

const SCRAMBLE_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ#$%&*+=?!<>/";
const LIGHT_INTERVAL = 160;
const PUSH_SELECTOR = "[data-push], [data-hero-title]";
// CJK characters stand alone so titles can still wrap between them; Latin
// runs stay in one nowrap word so they never break mid-word.
const CJK = "\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F";
const TOKEN = new RegExp(`[${CJK}]|[^\\s${CJK}]+|\\s+`, "g");

function spring(): Spring {
  return { x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0 };
}

// Damped spring step; returns true while still moving.
function step(s: Spring, tx: number, ty: number, tr: number, k = 0.14, damp = 0.72) {
  s.vx = (s.vx + (tx - s.x) * k) * damp;
  s.vy = (s.vy + (ty - s.y) * k) * damp;
  s.vr = (s.vr + (tr - s.r) * k) * damp;
  s.x += s.vx;
  s.y += s.vy;
  s.r += s.vr;
  return (
    Math.abs(s.vx) + Math.abs(s.vy) + Math.abs(s.vr) > 0.01 ||
    Math.abs(tx - s.x) + Math.abs(ty - s.y) + Math.abs(tr - s.r) > 0.05
  );
}

const varCache = new WeakMap<HTMLElement, Map<string, string>>();
function setVar(el: HTMLElement, name: string, value: string) {
  let cache = varCache.get(el);
  if (!cache) varCache.set(el, (cache = new Map()));
  if (cache.get(name) === value) return;
  cache.set(name, value);
  el.style.setProperty(name, value);
}

// Wrap every visible character of el in its own span. Screen readers get the
// original text once through an sr-only copy; the glyph spans are hidden.
function splitGlyphs(el: HTMLElement): HTMLElement[] {
  const existing = el.querySelectorAll<HTMLElement>("[data-ch]");
  if (existing.length > 0) return Array.from(existing);

  const label = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);

  for (const node of nodes) {
    const frag = document.createDocumentFragment();
    for (const token of node.data.match(TOKEN) ?? []) {
      if (/^\s+$/.test(token)) {
        frag.append(" ");
        continue;
      }
      const word = document.createElement("span");
      word.className = "push-word";
      word.setAttribute("aria-hidden", "true");
      for (const c of token) {
        const ch = document.createElement("span");
        ch.className = "push-ch";
        ch.dataset.ch = "";
        ch.textContent = c;
        word.append(ch);
      }
      frag.append(word);
    }
    node.replaceWith(frag);
  }

  const sr = document.createElement("span");
  sr.className = "sr-only";
  sr.textContent = label;
  el.append(sr);
  return Array.from(el.querySelectorAll<HTMLElement>("[data-ch]"));
}

function initScramble() {
  const titles = document.querySelectorAll<HTMLElement>("[data-scramble]");
  if (titles.length === 0) return;

  const run = (el: HTMLElement) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) =>
        n.parentElement?.closest(".sr-only") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    const nodes: { node: Text; text: string; offset: number }[] = [];
    let total = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (!node.data.trim()) continue;
      nodes.push({ node, text: node.data, offset: total });
      total += node.data.length;
    }
    // Split titles already expose their text through an sr-only copy.
    const needsLabel = !el.hasAttribute("aria-label") && !el.querySelector(".sr-only");
    if (needsLabel) el.setAttribute("aria-label", el.textContent?.trim() ?? "");

    const start = performance.now();
    const duration = 700;
    const frame = (now: number) => {
      const p = Math.min((now - start) / duration, 1);
      const settled = Math.floor(total * p);
      for (const { node, text, offset } of nodes) {
        let out = "";
        for (let i = 0; i < text.length; i++) {
          const c = text[i];
          out +=
            offset + i < settled || !/[A-Za-z0-9]/.test(c)
              ? c
              : SCRAMBLE_GLYPHS[(Math.random() * SCRAMBLE_GLYPHS.length) | 0];
        }
        if (node.data !== out) node.data = out;
      }
      if (p < 1) {
        requestAnimationFrame(frame);
        return;
      }
      if (needsLabel) el.removeAttribute("aria-label");
      el.dispatchEvent(new Event("alive:settled", { bubbles: true }));
    };
    requestAnimationFrame(frame);
  };

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        io.unobserve(entry.target);
        run(entry.target as HTMLElement);
      }
    },
    { rootMargin: "0px 0px -15% 0px" },
  );
  titles.forEach((el) => io.observe(el));
}

function createPushGroups(): PushGroup[] {
  const make = (el: HTMLElement, mode: PushGroup["mode"], glyphs: HTMLElement[]): PushGroup => ({
    el,
    mode,
    glyphs,
    sizes: [],
    springs: glyphs.map(spring),
    homes: [],
    radius: 120,
    force: 30,
    visible: false,
    dirty: true,
  });
  const glyphGroups = Array.from(document.querySelectorAll<HTMLElement>(PUSH_SELECTOR)).map((el) =>
    make(el, "glyph", splitGlyphs(el)),
  );
  // [data-push-items="selector"]: matching descendants are shoved as whole boxes.
  const itemGroups = Array.from(document.querySelectorAll<HTMLElement>("[data-push-items]")).map((el) =>
    make(el, "item", Array.from(el.querySelectorAll<HTMLElement>(el.dataset.pushItems || ":scope > *"))),
  );
  return [...glyphGroups, ...itemGroups];
}

// Measure glyph centres from their rects minus the spring offset; transforms
// scale and rotate around the centre, so the centre is all that moves.
function measureGroup(g: PushGroup, box: DOMRect) {
  let height = 0;
  g.sizes = [];
  g.homes = g.glyphs.map((glyph, i) => {
    const r = glyph.getBoundingClientRect();
    height += r.height;
    g.sizes.push({ w: r.width, h: r.height });
    return {
      x: r.left + r.width / 2 - g.springs[i].x - box.left,
      y: r.top + r.height / 2 - g.springs[i].y - box.top,
    };
  });
  const size = g.glyphs.length ? height / g.glyphs.length : 40;
  if (g.mode === "item") {
    g.radius = 150;
    g.force = 30;
  } else {
    g.radius = Math.max(90, Math.min(170, size * 1.5));
    g.force = Math.max(14, Math.min(40, size * 0.38));
  }
  g.dirty = false;
}

function initPointerLayer() {
  const root = document.documentElement;
  const hero = document.querySelector<HTMLElement>("[data-hero]");
  const shapes = hero ? Array.from(hero.querySelectorAll<HTMLElement>("[data-depth]")) : [];
  const shapeSprings = shapes.map(spring);
  const groups = createPushGroups();

  let px = window.innerWidth / 2;
  let py = window.innerHeight / 2;
  let pointerInside = false;
  let lastMove = 0;
  let raf = 0;
  let lightAt = 0;

  const markDirty = () => groups.forEach((g) => (g.dirty = true));
  window.addEventListener("resize", markDirty, { passive: true });
  document.fonts?.ready.then(markDirty).catch(() => {});
  // Entrance animations and scrambles move glyphs; remeasure afterwards.
  groups.forEach((g) => {
    g.el.addEventListener("animationend", () => (g.dirty = true));
    g.el.addEventListener("alive:settled", () => (g.dirty = true));
  });
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const g = groups.find((x) => x.el === entry.target);
      if (!g) continue;
      g.visible = entry.isIntersecting;
      if (g.visible) g.dirty = true;
    }
  });
  groups.forEach((g) => io.observe(g.el));

  // Magnetic targets: only elements under or just left by the pointer are
  // simulated, so the loop never measures the whole page.
  // Cards lean gently toward the pointer like a post card; small controls
  // (stickers, buttons, links) get a stronger pull.
  const CARD_SELECTOR = [
    ".post-card",
    ".lab-card",
    ".project-card",
    ".category-card",
    ".h-card",
    ".h-end",
    ".cta-inner",
    ".stack-item",
    ".live-card",
    ".more-card",
    ".nav-card",
    ".wakatime-card",
    ".certification-card",
    ".mos-card",
    ".now .card",
    "[data-magnetic-card]",
  ].join(", ");
  const MAGNET_SELECTOR = `[data-sticker], .cta, .lab-link, .see-all, .filter-btn, [data-magnetic], ${CARD_SELECTOR}`;
  const magnets = new Map<HTMLElement, { s: Spring; hot: boolean; card: boolean }>();

  const onOver = (e: PointerEvent) => {
    const target = e.target as Element | null;
    if (!target) return;
    const el = target.closest<HTMLElement>(MAGNET_SELECTOR);
    magnets.forEach((m, node) => {
      if (node !== el) m.hot = false;
    });
    if (el) {
      const card = el.matches(CARD_SELECTOR);
      const m = magnets.get(el) ?? { s: spring(), hot: true, card };
      m.hot = true;
      magnets.set(el, m);
    }
    wake();
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    px = e.clientX;
    py = e.clientY;
    pointerInside = true;
    lastMove = performance.now();
    wake();
  };

  const onLeave = () => {
    pointerInside = false;
    magnets.forEach((m) => (m.hot = false));
    wake();
  };

  const tick = (now: number) => {
    raf = 0;
    let moving = now - lastMove < 120;

    // Read every rect first, then write: keeps it to one layout per frame.
    const rects = new Map<HTMLElement, DOMRect>();
    if (pointerInside) magnets.forEach((m, el) => m.hot && rects.set(el, el.getBoundingClientRect()));
    const hr = hero?.getBoundingClientRect();
    const boxes = new Map<PushGroup, DOMRect>();
    for (const g of groups) {
      if (!g.visible) continue;
      const box = g.el.getBoundingClientRect();
      if (g.dirty) measureGroup(g, box);
      boxes.set(g, box);
    }

    // Light source: shadows lean away from the pointer. Root vars restyle the
    // whole page, so write them a few times a second and let the box-shadow
    // transitions glide between steps.
    const w = window.innerWidth;
    const h = window.innerHeight;
    const tlx = pointerInside ? 1 + (0.5 - px / w) * 1.3 : 1;
    const tly = pointerInside ? 1 + (0.5 - py / h) * 1.3 : 1;
    if (now - lightAt >= LIGHT_INTERVAL) {
      lightAt = now;
      setVar(root, "--sx", tlx.toFixed(1));
      setVar(root, "--sy", tly.toFixed(1));
    } else if (varCache.get(root)?.get("--sx") !== tlx.toFixed(1) || varCache.get(root)?.get("--sy") !== tly.toFixed(1)) {
      moving = true;
    }

    // Magnets.
    magnets.forEach((m, el) => {
      let tx = 0;
      let ty = 0;
      let tr = 0;
      const rect = rects.get(el);
      if (m.hot && rect) {
        const dx = px - (rect.left + rect.width / 2);
        const dy = py - (rect.top + rect.height / 2);
        const pull = m.card ? 0.04 : 0.22;
        const max = m.card ? 8 : 12;
        tx = Math.max(-max, Math.min(max, dx * pull));
        ty = Math.max(-max, Math.min(max, dy * pull));
        tr = m.card ? (dx / rect.width) * 2.4 : (dx / rect.width) * 6;
      }
      const live = step(m.s, tx, ty, tr, 0.16, 0.7);
      el.style.translate = `${m.s.x.toFixed(2)}px ${m.s.y.toFixed(2)}px`;
      el.style.rotate = `${m.s.r.toFixed(2)}deg`;
      if (live) moving = true;
      else if (!m.hot) {
        el.style.translate = "";
        el.style.rotate = "";
        magnets.delete(el);
      }
    });

    // Glyph push: letters near the pointer get shoved aside and wobble back.
    boxes.forEach((box, g) => {
      const near =
        pointerInside &&
        px > box.left - g.radius &&
        px < box.right + g.radius &&
        py > box.top - g.radius &&
        py < box.bottom + g.radius;
      const lx = px - box.left;
      const ly = py - box.top;
      g.glyphs.forEach((glyph, i) => {
        const s = g.springs[i];
        const home = g.homes[i];
        let tx = 0;
        let ty = 0;
        let tr = 0;
        const size = g.sizes[i];
        // The box under the pointer (judged by its resting place, so it can't
        // slide away and flicker) stays put and leans in: always clickable.
        const under =
          g.mode === "item" &&
          near &&
          home &&
          size &&
          Math.abs(lx - home.x) <= size.w / 2 + 4 &&
          Math.abs(ly - home.y) <= size.h / 2 + 4;
        if (under) {
          tx = (lx - home.x) * 0.12;
          ty = (ly - home.y) * 0.12;
        } else if (near && home) {
          const dx = home.x - lx;
          const dy = home.y - ly;
          const d = Math.hypot(dx, dy) || 1;
          if (d < g.radius) {
            // Ease off at the very centre, where the push direction flips and
            // would otherwise make the letter under the pointer jump.
            const f = (1 - d / g.radius) ** 2 * g.force * Math.min(1, d / (g.radius * 0.15));
            tx = (dx / d) * f;
            ty = (dy / d) * f;
            tr = (dx / d) * f * 0.3;
          }
        }
        const atRest = !s.x && !s.y && !s.r && !tx && !ty && !tr;
        if (atRest) return;
        if (step(s, tx, ty, tr, 0.12, 0.78)) moving = true;
        else if (!tx && !ty && !tr) {
          s.x = s.y = s.r = s.vx = s.vy = s.vr = 0;
          if (g.mode === "item") {
            glyph.style.translate = "";
            glyph.style.rotate = "";
          } else glyph.style.transform = "";
          return;
        }
        if (g.mode === "item") {
          glyph.style.translate = `${s.x.toFixed(2)}px ${s.y.toFixed(2)}px`;
          glyph.style.rotate = `${(s.r * 0.4).toFixed(2)}deg`;
          return;
        }
        const squash = 1 - Math.min(Math.abs(s.vy) * 0.012, 0.18);
        glyph.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) rotate(${s.r.toFixed(2)}deg) scale(${(2 - squash).toFixed(3)}, ${squash.toFixed(3)})`;
      });
    });

    // Hero: stars parallax, grid glows under the pointer.
    if (hero && hr) {
      const inHero = pointerInside && py >= hr.top && py <= hr.bottom && hr.bottom > 0;
      setVar(hero, "--mx", `${(px - hr.left).toFixed(0)}px`);
      setVar(hero, "--my", `${(py - hr.top).toFixed(0)}px`);
      setVar(hero, "--glow", inHero ? "1" : "0");

      const nx = pointerInside ? px / w - 0.5 : 0;
      const ny = pointerInside ? py / h - 0.5 : 0;
      shapes.forEach((el, i) => {
        const depth = Number(el.dataset.depth ?? 0.5);
        const s = shapeSprings[i];
        if (step(s, -nx * 70 * depth, -ny * 50 * depth, 0, 0.06, 0.82)) moving = true;
        el.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0)`;
      });
    }

    if (moving) raf = requestAnimationFrame(tick);
  };

  const wake = () => {
    if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerover", onOver, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  // Titles scroll (or the hero pins) under a still pointer.
  window.addEventListener("scroll", wake, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  });
}

export function initAlive() {
  const root = document.documentElement;
  if (root.dataset.aliveBound === "1") return;
  root.dataset.aliveBound = "1";
  if (!root.classList.contains("m-ready")) return;

  // Split before scrambling so the scramble walks the final glyph nodes.
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    root.classList.add("alive-pointer");
    initPointerLayer();
  }
  initScramble();
}

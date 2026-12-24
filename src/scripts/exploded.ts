import { drawLetter, type Point } from "~/lib/letterforms";

// About page: the D as an exploded view from a workshop manual. Scrolling takes
// out the screws, lifts the four layers apart, stops at each one and puts the
// block back together. Parallel projection on a 2D canvas, drawn bottom to top.
//
// The letter lies flat: x and y are its own plane, z points up.

type Pose = {
  yaw: number; // degrees around z
  tilt: number; // degrees; 90 looks straight down on the letter
  gap: number; // air between layers
  room: number; // extra air above and below the layer in focus
  zoom: number;
  focus: number; // layer in the middle of the picture, 0 is the top one
  drain: number; // how far the other layers lose their colour
  screws: number; // 0 screwed in, 1 all the way out
};

const LAYERS = 4;
const THICK = 15;
const SCREWS: Point[] = [[15.5, 11.5], [15.5, 84.5], [76, 12], [76, 84]];
const WIDE = 100;
const HIGH = 96;
const letter = drawLetter("D", HIGH, 22);
const centred = (ring: Point[]) => ring.map(([x, y]): Point => [x - WIDE / 2, y - HIGH / 2]);
const outer = centred(letter.outer);
const hole = centred(letter.hole!);
const screws = centred(SCREWS);

const whole: Pose = { yaw: -24, tilt: 56, gap: 0, room: 0, zoom: 1, focus: 1.5, drain: 0, screws: 0 };
const apart: Pose = { yaw: -38, tilt: 33, gap: 26, room: 0, zoom: 0.65, focus: 1.22, drain: 0, screws: 1 };
const poses: Pose[] = [
  whole,
  apart,
  ...Array.from({ length: LAYERS }, (_, i): Pose => ({
    ...apart,
    yaw: -38 - 90 * (i + 1),
    tilt: 38,
    room: 14,
    zoom: 0.86,
    focus: i,
    drain: 1,
  })),
  // Back together, after one full turn.
  { ...whole, yaw: whole.yaw - 360 },
];

const clamp = (v: number, from: number, to: number) => Math.min(to, Math.max(from, v));
const smooth = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

type Rgb = [number, number, number];
const parse = (hex: string): Rgb => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
};
const blend = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => mix(v, b[i], t)) as Rgb;
const css = (c: Rgb) => `rgb(${c.map(Math.round).join()})`;

export function initExploded() {
  const track = document.querySelector<HTMLElement>("[data-parts-track]");
  const canvas = track?.querySelector<HTMLCanvasElement>("[data-parts-canvas]");
  const spot = track?.querySelector<HTMLElement>("[data-parts-spot]");
  const ctx = canvas?.getContext("2d");
  if (!track || !canvas || !spot || !ctx) return;

  const scenes = Array.from(track.querySelectorAll<HTMLElement>("[data-scene]"));
  const last = scenes.length - 1;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  let size = { w: 0, h: 0, x: 0, y: 0, bottom: 0, unit: 1, copyEnd: 0, wide: true };
  let paint = { layers: [] as Rgb[], ink: [0, 0, 0] as Rgb, bg: [0, 0, 0] as Rgb, line: "", metal: [0, 0, 0] as Rgb };
  let progress = 0;
  let onScreen = true;
  let raf = 0;
  let before = 0;
  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  const spin = { angle: 0, held: false, x: 0 };

  function readColors() {
    const style = getComputedStyle(track!);
    const get = (name: string) => parse(style.getPropertyValue(name).trim());
    paint = {
      layers: ["--accent-pink", "--accent-yellow", "--accent-cyan", "--accent-violet"].map(get),
      ink: get("--color-ink"),
      bg: get("--bg"),
      line: css(get("--ink")),
      metal: [214, 210, 202],
    };
  }

  function scrolled() {
    const box = track!.getBoundingClientRect();
    const room = box.height - window.innerHeight;
    const at = room > 0 ? clamp(-box.top / room, 0, 1) * last : 0;
    return reduced.matches ? Math.round(at) : at;
  }

  function draw() {
    const c = ctx!;
    const from = Math.min(Math.floor(progress), last - 1);
    const t = smooth(0.16, 0.84, progress - from);
    const a = poses[from];
    const b = poses[from + 1];
    const at = (key: keyof Pose) => mix(a[key], b[key], t);

    const yaw = ((at("yaw") + look.x * 9 + spin.angle) * Math.PI) / 180;
    const tilt = ((at("tilt") - look.y * 5) * Math.PI) / 180;
    const [cos, sin, down, up] = [Math.cos(yaw), Math.sin(yaw), Math.sin(tilt), Math.cos(tilt)];
    const unit = size.unit * at("zoom") * (size.wide ? 1 : mix(1, 0.82, at("drain")));
    const gap = at("gap");
    const focus = at("focus");
    const out = at("screws");

    // Bottom of every layer, 0 being the top one.
    const near = (i: number) => clamp(1 - Math.abs(i - focus), 0, 1) * at("drain");
    const floor: number[] = [];
    let z = 0;
    for (let i = LAYERS - 1; i >= 0; i--) {
      floor[i] = z;
      z += THICK + gap + at("room") * Math.max(near(i), i ? near(i - 1) : 0);
    }
    const whereZ = (i: number) => {
      const low = clamp(Math.floor(i), 0, LAYERS - 2);
      return mix(floor[low], floor[low + 1], i - low) + THICK / 2;
    };
    const eyeZ = whereZ(focus);

    // With the words below the block, its lowest corner stays above them.
    const lowest = (Math.max(...outer.map(([x, y]) => x * sin + y * cos)) * down + eyeZ * up) * unit;
    const midY = size.wide ? size.y : Math.min(size.y, size.bottom - lowest);

    const px = (x: number, y: number) => size.x + (x * cos - y * sin) * unit;
    const py = (x: number, y: number, h: number) => midY + ((x * sin + y * cos) * down - (h - eyeZ) * up) * unit;
    const trace = (ring: Point[], h: number) => {
      ring.forEach(([x, y], i) => (i ? c.lineTo(px(x, y), py(x, y, h)) : c.moveTo(px(x, y), py(x, y, h))));
      c.closePath();
    };

    c.clearRect(0, 0, size.w, size.h);
    c.lineJoin = c.lineCap = "round";
    const stroke = clamp(size.unit * 0.62, 1.6, 3.6);

    for (let i = LAYERS - 1; i >= 0; i--) {
      const faded = at("drain") * 0.8 * (1 - clamp(1 - Math.abs(i - focus), 0, 1));
      const face = blend(paint.layers[i], paint.bg, faded);
      const ink = blend(paint.ink, paint.bg, faded * 0.85);
      const low = floor[i];
      const high = low + THICK;

      // Sides: only the pieces turned towards the viewer, the hole's first.
      const sides = (ring: Point[], sign: number) => {
        const n = ring.length;
        const seen = ring.map(([x, y], k) => {
          const [nx, ny] = ring[(k + 1) % n];
          // Rings run clockwise on screen, so (dy, -dx) points outwards.
          const [ox, oy] = [(ny - y) * sign, (x - nx) * sign];
          const length = Math.hypot(ox, oy) || 1;
          return { front: (ox * sin + oy * cos) / length, side: (ox * cos - oy * sin) / length };
        });
        ring.forEach(([x, y], k) => {
          if (seen[k].front <= 0) return;
          const [nx, ny] = ring[(k + 1) % n];
          c.fillStyle = c.strokeStyle = css(blend(face, ink, 0.2 + 0.16 * (1 + seen[k].side) + (sign < 0 ? 0.1 : 0)));
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(px(x, y), py(x, y, high));
          c.lineTo(px(nx, ny), py(nx, ny, high));
          c.lineTo(px(nx, ny), py(nx, ny, low));
          c.lineTo(px(x, y), py(x, y, low));
          c.closePath();
          c.fill();
          c.stroke();
        });
        c.strokeStyle = css(ink);
        c.lineWidth = stroke;
        c.beginPath();
        ring.forEach(([x, y], k) => {
          const prev = seen[(k + n - 1) % n];
          const [nx, ny] = ring[(k + 1) % n];
          if (seen[k].front > 0) {
            c.moveTo(px(x, y), py(x, y, low));
            c.lineTo(px(nx, ny), py(nx, ny, low));
          }
          // Upright edges: where the outline turns away, and on hard corners.
          const turn = Math.abs(prev.front - seen[k].front) + Math.abs(prev.side - seen[k].side);
          if (prev.front > 0 !== seen[k].front > 0 || (seen[k].front > 0 && turn > 0.7)) {
            c.moveTo(px(x, y), py(x, y, low));
            c.lineTo(px(x, y), py(x, y, high));
          }
        });
        c.stroke();
      };
      sides(hole, -1);
      sides(outer, 1);

      c.beginPath();
      trace(outer, high);
      trace(hole, high);
      c.fillStyle = css(face);
      c.fill("evenodd");
      c.strokeStyle = css(ink);
      c.lineWidth = stroke;
      c.stroke();

      // Everything printed on the layer lies in its plane.
      const show = smooth(4, 16, i ? gap : 99);
      if (show > 0) {
        c.save();
        c.globalAlpha = show;
        c.transform(cos * unit, sin * down * unit, -sin * unit, cos * down * unit, size.x, midY - (high - eyeZ) * up * unit);
        c.translate(-WIDE / 2, -HIGH / 2);
        c.fillStyle = c.strokeStyle = css(ink);
        c.lineWidth = 1.5;
        if (i || out) prints[i](c, css(blend(paint.bg, face, faded)), i ? 1 : out);
        for (const [x, y] of SCREWS) {
          c.beginPath();
          c.arc(x, y, 3.4, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
      }

      // Assembly lines up to the next layer; the top ones carry the screws.
      const next = i ? floor[i - 1] : high + (gap + 16) * out;
      if (next - high > 1) {
        c.strokeStyle = paint.line;
        c.globalAlpha = 1 - 0.55 * at("drain");
        c.lineWidth = Math.max(1.2, stroke * 0.55);
        c.setLineDash([size.unit * 2, size.unit * 1.8]);
        c.beginPath();
        for (const [x, y] of screws) {
          c.moveTo(px(x, y), py(x, y, high));
          c.lineTo(px(x, y), py(x, y, next));
        }
        c.stroke();
        c.setLineDash([]);
        c.globalAlpha = 1;
      }
    }

    // Screws, turning as they come out. Farther ones first.
    const top = floor[0] + THICK;
    const rise = (gap + 16) * out;
    const pale = at("drain") * 0.8 * (1 - clamp(1 - focus, 0, 1));
    const steel = blend(paint.metal, paint.bg, pale);
    const ink = blend(paint.ink, paint.bg, pale * 0.85);
    [...screws]
      .sort((p, q) => p[0] * sin + p[1] * cos - (q[0] * sin + q[1] * cos))
      .forEach(([x, y]) => {
        const base = top + rise;
        const flat = down * unit;
        const cx = px(x, y);
        // A tube, given its radius and where it starts and ends.
        const tube = (r: number, lo: number, hi: number, fill: Rgb) => {
          c.beginPath();
          c.ellipse(cx, py(x, y, lo), r * unit, r * flat, 0, 0, Math.PI);
          c.lineTo(cx - r * unit, py(x, y, hi));
          c.ellipse(cx, py(x, y, hi), r * unit, r * flat, 0, Math.PI, 0, true);
          c.closePath();
          c.fillStyle = css(fill);
          c.fill();
          c.stroke();
        };
        c.strokeStyle = css(ink);
        c.lineWidth = stroke * 0.8;
        const shaft = Math.min(12, rise);
        if (shaft > 0.5) {
          tube(2.3, base - shaft, base, blend(steel, ink, 0.25));
          c.lineWidth = stroke * 0.5;
          for (let h = base - shaft + 2; h < base - 1; h += 2.4) {
            c.beginPath();
            c.ellipse(cx, py(x, y, h), 2.3 * unit, 2.3 * flat, 0, 0, Math.PI);
            c.stroke();
          }
          c.lineWidth = stroke * 0.8;
        }
        tube(5, base, base + 3.6, blend(steel, ink, 0.22));
        c.beginPath();
        c.ellipse(cx, py(x, y, base + 3.6), 5 * unit, 5 * flat, 0, 0, Math.PI * 2);
        c.fillStyle = css(steel);
        c.fill();
        c.stroke();
        // Hex socket.
        c.beginPath();
        for (let k = 0; k < 6; k++) {
          const angle = (k * Math.PI) / 3 - out * Math.PI * 3;
          const [hx, hy] = [x + Math.cos(angle) * 2.5, y + Math.sin(angle) * 2.5];
          c.lineTo(px(hx, hy), py(hx, hy, base + 3.6));
        }
        c.closePath();
        c.fillStyle = css(ink);
        c.fill();
      });

    // A leader line from the text to the layer it is about.
    const lead = Math.max(0, 1 - Math.abs(progress - Math.round(progress)) / 0.3);
    const scene = Math.round(progress);
    if (size.wide && lead > 0 && scene > 1 && scene < last) {
      const leftmost = Math.min(...outer.map(([x, y]) => px(x, y)));
      const end = leftmost - size.unit * 2;
      const start = size.copyEnd;
      if (end - start > 24) {
        c.strokeStyle = c.fillStyle = paint.line;
        c.lineWidth = stroke;
        c.beginPath();
        c.moveTo(start, size.y);
        c.lineTo(mix(start, end, smooth(0, 1, lead)), size.y);
        c.stroke();
        c.beginPath();
        c.arc(mix(start, end, smooth(0, 1, lead)), size.y, stroke * 2, 0, Math.PI * 2);
        c.fill();
      }
    }

    scenes.forEach((el, i) => {
      const away = progress - i;
      const seen = 1 - smooth(0.2, 0.44, Math.abs(away));
      el.style.opacity = seen.toFixed(3);
      el.style.pointerEvents = seen > 0.5 ? "auto" : "none";
      el.style.transform = `translateY(${(-away * 90).toFixed(1)}px)`;
    });
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min((now - before) / 1000 || 0.016, 0.05);
    before = now;
    let moving = false;

    const target = scrolled();
    progress += (target - progress) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 13));
    if (Math.abs(target - progress) > 0.0004) moving = true;
    else progress = target;

    const follow = 1 - Math.exp(-dt * 6);
    look.x += (look.tx - look.x) * follow;
    look.y += (look.ty - look.y) * follow;
    if (Math.hypot(look.tx - look.x, look.ty - look.y) > 0.002) moving = true;

    if (!spin.held && spin.angle) {
      // Let go: back to the nearest full turn.
      const home = Math.round(spin.angle / 360) * 360;
      spin.angle += (home - spin.angle) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 5));
      if (Math.abs(home - spin.angle) > 0.05) moving = true;
      else spin.angle = 0;
    }

    draw();
    if (moving) wake();
    // The words have moved without a scroll event, so the mascot looks again.
    else document.dispatchEvent(new Event("scene-settled"));
  }

  function wake() {
    if (!raf && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function measure() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas!.clientWidth;
    const h = canvas!.clientHeight;
    canvas!.width = Math.round(w * dpr);
    canvas!.height = Math.round(h * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    const copy = scenes[1].firstElementChild as HTMLElement;
    size = {
      w,
      h,
      x: spot!.offsetLeft + spot!.offsetWidth / 2,
      y: spot!.offsetTop + spot!.offsetHeight / 2,
      bottom: spot!.offsetTop + spot!.offsetHeight,
      unit: Math.min(spot!.offsetWidth / 132, spot!.offsetHeight / 140),
      copyEnd: scenes[1].offsetLeft + copy.offsetLeft + copy.offsetWidth + 20,
      wide: spot!.offsetLeft > copy.offsetWidth / 2,
    };
    draw();
    wake();
  }

  window.addEventListener("scroll", wake, { passive: true });
  document.addEventListener("visibilitychange", wake);
  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse" || reduced.matches) return;
      look.tx = (e.clientX / window.innerWidth) * 2 - 1;
      look.ty = (e.clientY / window.innerHeight) * 2 - 1;
      wake();
    },
    { passive: true },
  );

  // Grab the block to look at it from any side.
  spot.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    spot.setPointerCapture(e.pointerId);
    spin.held = true;
    spin.x = e.clientX;
  });
  spot.addEventListener("pointermove", (e) => {
    if (!spin.held) return;
    // The near side follows the hand.
    spin.angle -= (e.clientX - spin.x) * 0.5;
    spin.x = e.clientX;
    wake();
  });
  for (const type of ["pointerup", "pointercancel"]) {
    spot.addEventListener(type, () => {
      spin.held = false;
      wake();
    });
  }

  // Tabbing to a link brings its scene up.
  track.addEventListener("focusin", (e) => {
    const i = scenes.findIndex((scene) => scene.contains(e.target as Node));
    if (i < 0 || i === Math.round(scrolled())) return;
    const box = track.getBoundingClientRect();
    const top = window.scrollY + box.top + ((box.height - window.innerHeight) * i) / last;
    window.scrollTo({ top, behavior: "instant" });
  });

  new MutationObserver(() => {
    readColors();
    draw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  new ResizeObserver(measure).observe(track);
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    before = performance.now();
    wake();
  }).observe(track);

  readColors();
  progress = scrolled();
  measure();
}

// What is printed on each layer, in the letter's own 100 x 96 units.
const prints: ((c: CanvasRenderingContext2D, light: string, open: number) => void)[] = [
  // Front end: a browser window.
  (c, light, open) => {
    c.globalAlpha *= open;
    box(c, 26, 7, 42, 9, light);
    for (const y of [26, 41, 56]) box(c, 7, y, 17, 10, y === 41 ? c.strokeStyle : light);
    box(c, 26, 80, 42, 9, light);
    box(c, 76, 34, 15, 28, light);
  },
  // Back end: traces between chips.
  (c, light) => {
    c.beginPath();
    for (const o of [-4, 0, 4]) {
      c.moveTo(15.5 + o, 22);
      c.lineTo(15.5 + o, 74);
      c.moveTo(24, 11.5 + o * 0.8);
      c.lineTo(67, 11.5 + o * 0.8);
      c.moveTo(24, 84.5 + o * 0.8);
      c.lineTo(67, 84.5 + o * 0.8);
      c.moveTo(84.5 + o, 26);
      c.lineTo(84.5 + o, 70);
    }
    c.stroke();
    box(c, 7.5, 38, 16, 20, light);
    box(c, 77, 38, 15, 20, light);
    box(c, 39, 6, 14, 11, light);
    box(c, 39, 79, 14, 11, light);
  },
  // Data: tables.
  (c, light) => {
    grid(c, 7, 24, 17, 48, 2, 8, light);
    grid(c, 26, 5, 42, 13, 7, 2, light);
    grid(c, 26, 78, 42, 13, 7, 2, light);
    grid(c, 76, 30, 16, 36, 2, 6, light);
  },
  // Deployment: server racks with status lights.
  (c, light) => {
    for (let y = 24; y < 72; y += 8) rack(c, 7, y, 17, light);
    for (let y = 30; y < 66; y += 8) rack(c, 76, y, 16, light);
    for (const y of [5, 13, 77, 85]) rack(c, 27, y, 40, light);
  },
];

function box(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string | CanvasGradient | CanvasPattern) {
  c.beginPath();
  c.roundRect(x, y, w, h, 1.6);
  const ink = c.fillStyle;
  c.fillStyle = fill;
  c.fill();
  c.fillStyle = ink;
  c.stroke();
}

function grid(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cols: number, rows: number, light: string) {
  box(c, x, y, w, h, light);
  c.beginPath();
  for (let i = 1; i < cols; i++) {
    c.moveTo(x + (w * i) / cols, y);
    c.lineTo(x + (w * i) / cols, y + h);
  }
  for (let i = 1; i < rows; i++) {
    c.moveTo(x, y + (h * i) / rows);
    c.lineTo(x + w, y + (h * i) / rows);
  }
  c.stroke();
}

function rack(c: CanvasRenderingContext2D, x: number, y: number, w: number, light: string) {
  box(c, x, y, w, 6, light);
  c.beginPath();
  c.arc(x + 3.4, y + 3, 1.2, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.moveTo(x + 7.5, y + 3);
  c.lineTo(x + w - 3, y + 3);
  c.stroke();
}

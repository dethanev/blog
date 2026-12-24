import { blend, clamp, createView, drawLayer, drawScrew, LAYERS, mix, outer, readPaint, screws, smooth, THICK } from "./dblock";

// About page: the D as an exploded view from a workshop manual. Scrolling takes
// out the screws, lifts the four layers apart, stops at each one and puts the
// block back together. Drawn from the bottom layer to the top one.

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
  let paint = readPaint(track);
  let progress = 0;
  let onScreen = true;
  let raf = 0;
  let before = 0;
  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  const spin = { angle: 0, held: false, x: 0 };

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
    const place = (x: number, y: number) =>
      createView(at("yaw") + look.x * 9 + spin.angle, at("tilt") - look.y * 5, unit, x, y, eyeZ);
    const flat = place(0, 0);
    const lowest = Math.max(...outer.map(([x, y]) => flat.py(x, y, 0)));
    const view = place(size.x, size.wide ? size.y : Math.min(size.y, size.bottom - lowest));
    const { cos, sin, px, py } = view;

    c.clearRect(0, 0, size.w, size.h);
    c.lineJoin = c.lineCap = "round";
    const stroke = clamp(size.unit * 0.62, 1.6, 3.6);

    for (let i = LAYERS - 1; i >= 0; i--) {
      const faded = at("drain") * 0.8 * (1 - clamp(1 - Math.abs(i - focus), 0, 1));
      const face = blend(paint.layers[i], paint.bg, faded);
      const ink = blend(paint.ink, paint.bg, faded * 0.85);
      const low = floor[i];
      const high = low + THICK;

      drawLayer(c, view, i, low, {
        face,
        ink,
        light: blend(paint.bg, face, faded),
        stroke,
        show: smooth(4, 16, i ? gap : 99),
        print: i ? 1 : out,
      });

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
      .forEach((at) => drawScrew(c, view, at, top + rise, rise, out, { steel, ink, stroke }));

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
    paint = readPaint(track);
    draw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  new ResizeObserver(measure).observe(track);
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    before = performance.now();
    wake();
  }).observe(track);

  progress = scrolled();
  measure();
}

import {
  blend, clamp, createView, css, drawLayer, drawScrew, hole, LAYERS, mix, outer, readPaint, screws, THICK, trace, type View,
} from "./dblock";

// 404 page: the D falls apart and the visitor puts it back together. Layers go
// in in any order and slide into their own place; then every screw takes a tap.
// The button does the next step for anyone who would rather not drag.

type Piece = {
  x: number; // place on the canvas when it lies loose, as shares of the play area
  y: number;
  yaw: number;
  placed: boolean;
  view: View;
  now: { x: number; y: number; z: number; yaw: number };
};

const TILT = 54;
const YAW = -24;
const HOVER = 24; // how far a screw waits above its hole
// Scattered around the middle, the top layer first. They stay clear of the
// mascot's corner at the bottom right.
const LOOSE = [
  { x: 0.8, y: 0.2, yaw: 18 },
  { x: 0.2, y: 0.84, yaw: -62 },
  { x: 0.2, y: 0.18, yaw: -150 },
  { x: 0.74, y: 0.84, yaw: 64 },
];

export function initRepair() {
  const host = document.querySelector<HTMLElement>("[data-repair]");
  const canvas = host?.querySelector("canvas");
  const status = host?.querySelector<HTMLElement>("[data-repair-status]");
  const button = host?.querySelector<HTMLButtonElement>("[data-repair-next]");
  const spot = host?.querySelector<HTMLElement>("[data-repair-spot]");
  const c = canvas?.getContext("2d");
  if (!host || !canvas || !status || !button || !spot || !c) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let paint = readPaint(host);
  let area = { x: 0, y: 0, w: 1, h: 1, unit: 1 };
  let raf = 0;
  let before = 0;

  const pieces: Piece[] = LOOSE.map((home, i) => ({
    ...home,
    placed: true,
    view: createView(YAW, TILT, 1, 0, 0, 0),
    now: { x: 0, y: 0, z: (LAYERS - 1 - i) * THICK, yaw: YAW },
  }));
  // `out` is 1 while the screw waits and 0 once it is in.
  const bolts = screws.map((at) => ({ at, out: 0, target: 0 }));
  const hop = { z: 0, velocity: 0, turn: 0 };
  let held: { piece: Piece; dx: number; dy: number; moved: number; id: number } | null = null;

  const allPlaced = () => pieces.every((piece) => piece.placed);
  const waiting = () => bolts.filter((bolt) => bolt.target === 1);
  const done = () => allPlaced() && !waiting().length;
  const centre = () => ({ x: area.x + area.w / 2, y: area.y + area.h / 2 + 14 * area.unit });
  const nearCentre = ({ now }: Piece) => Math.hypot(now.x - centre().x, now.y - centre().y) < 78 * area.unit;

  function tell() {
    const left = pieces.filter((piece) => !piece.placed).length;
    const loose = waiting().length;
    status!.textContent = left
      ? left === LAYERS
        ? "D 散成四層了，把它們拖回中間。"
        : `還有 ${left} 層。`
      : loose
        ? loose === bolts.length
          ? "再把四顆螺絲鎖上，點一下就好。"
          : `還有 ${loose} 顆螺絲。`
        : "修好了。";
    button!.textContent = left ? "幫我放一層" : loose ? "幫我鎖一顆" : "再拆一次";
  }

  function scatter() {
    pieces.forEach((piece, i) => Object.assign(piece, LOOSE[i], { placed: false }));
    bolts.forEach((bolt) => Object.assign(bolt, { out: 1, target: 1 }));
    hop.turn = 0;
    tell();
    wake();
  }

  function place(piece: Piece) {
    piece.placed = true;
    tell();
    wake();
  }

  function screwIn(bolt = waiting()[0]) {
    if (!bolt) return;
    bolt.target = 0;
    tell();
    wake();
  }

  /** Where every piece wants to be. */
  function target(piece: Piece, i: number) {
    if (held?.piece === piece) return { x: piece.now.x, y: piece.now.y, z: 16, yaw: YAW };
    if (!piece.placed) return { x: area.x + piece.x * area.w, y: area.y + piece.y * area.h, z: 0, yaw: piece.yaw };
    let z = 0;
    for (let k = LAYERS - 1; k > i; k--) if (pieces[k].placed) z += THICK + (arriving(pieces[k]) ? 16 : 0);
    return { ...centre(), z: z + (arriving(piece) && z ? 8 : 0), yaw: YAW };
  }
  // Layers above keep out of the way until a newcomer is nearly in line.
  const arriving = ({ now }: Piece) => Math.hypot(now.x - centre().x, now.y - centre().y) > 5 * area.unit;

  function draw() {
    c!.clearRect(0, 0, canvas!.clientWidth, canvas!.clientHeight);
    c!.lineJoin = c!.lineCap = "round";
    const { unit } = area;
    const stroke = clamp(unit * 0.62, 1.6, 3.2);
    const middle = centre();

    // The place where the D belongs.
    const ground = createView(YAW, TILT, unit, middle.x, middle.y, 0);
    c!.beginPath();
    trace(c!, ground, outer, 0);
    trace(c!, ground, hole, 0);
    if (held && nearCentre(held.piece)) {
      c!.fillStyle = css(blend(paint.layers[pieces.indexOf(held.piece)], paint.bg, 0.45));
      c!.fill("evenodd");
    }
    c!.strokeStyle = paint.line;
    c!.lineWidth = stroke;
    c!.setLineDash([unit * 3.4, unit * 3]);
    c!.stroke();
    c!.setLineDash([]);

    pieces.forEach((piece) => {
      const { x, y, yaw } = piece.now;
      piece.view = createView(yaw + (piece.placed ? hop.turn : 0), TILT, unit, x, y, 0);
    });
    const layer = (piece: Piece) => {
      const i = pieces.indexOf(piece);
      const face = paint.layers[i];
      const low = piece.now.z + (piece.placed ? hop.z : 0);
      if (piece === held?.piece) {
        c!.save();
        c!.globalAlpha = 0.22;
        c!.fillStyle = css(paint.ink);
        c!.beginPath();
        trace(c!, piece.view, outer, 0);
        trace(c!, piece.view, hole, 0);
        c!.fill("evenodd");
        c!.restore();
      }
      drawLayer(c!, piece.view, i, low, {
        face,
        ink: paint.ink,
        light: paint.bg,
        stroke,
        show: 1,
        // The cover closes over the print as the screws go in.
        print: i ? 1 : bolts.reduce((sum, bolt) => sum + bolt.out, 0) / bolts.length,
      });
    };
    pieces
      .filter((piece) => !piece.placed && piece !== held?.piece)
      .sort((p, q) => p.now.y - q.now.y)
      .forEach(layer);
    [...pieces].reverse().filter((piece) => piece.placed).forEach(layer);

    if (allPlaced() && !pieces.some(arriving)) {
      const { view, now } = pieces[0];
      const top = now.z + THICK + hop.z;
      const look = { steel: paint.metal, ink: paint.ink, stroke };
      c!.strokeStyle = paint.line;
      c!.lineWidth = Math.max(1.2, stroke * 0.55);
      c!.setLineDash([unit * 2, unit * 1.8]);
      c!.beginPath();
      for (const { at: [x, y], out } of bolts) {
        if (out < 0.05) continue;
        c!.moveTo(view.px(x, y), view.py(x, y, top));
        c!.lineTo(view.px(x, y), view.py(x, y, top + HOVER * out));
      }
      c!.stroke();
      c!.setLineDash([]);
      [...bolts]
        .sort((p, q) => p.at[0] * view.sin + p.at[1] * view.cos - (q.at[0] * view.sin + q.at[1] * view.cos))
        .forEach(({ at, out }) => drawScrew(c!, view, at, top + HOVER * out, HOVER * out, out, look));
    }
    if (held) layer(held.piece);
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min((now - before) / 1000 || 0.016, 0.05);
    before = now;
    let moving = false;
    const ease = (rate: number) => (reduced.matches ? 1 : 1 - Math.exp(-dt * rate));

    pieces.forEach((piece, i) => {
      const goal = target(piece, i);
      const at = piece.now;
      at.x = mix(at.x, goal.x, ease(9));
      at.y = mix(at.y, goal.y, ease(9));
      at.z = mix(at.z, goal.z, ease(13));
      at.yaw = mix(at.yaw, goal.yaw, ease(9));
      if (Math.hypot(at.x - goal.x, at.y - goal.y) + Math.abs(at.z - goal.z) + Math.abs(at.yaw - goal.yaw) > 0.05) moving = true;
      else Object.assign(at, goal);
    });

    const wasOpen = bolts.some((bolt) => bolt.out > 0);
    for (const bolt of bolts) {
      bolt.out = mix(bolt.out, bolt.target, ease(8));
      if (Math.abs(bolt.out - bolt.target) > 0.004) moving = true;
      else bolt.out = bolt.target;
    }
    // The last screw is in: one hop with a full turn.
    if (wasOpen && done() && bolts.every((bolt) => !bolt.out) && !reduced.matches) {
      hop.velocity = 250;
      hop.turn = 360;
    }
    if (hop.velocity || hop.z) {
      hop.velocity -= 900 * dt;
      hop.z += hop.velocity * dt;
      if (hop.z <= 0) hop.z = hop.velocity = 0;
    }
    if (hop.turn) {
      hop.turn = mix(hop.turn, 0, ease(6));
      if (hop.turn < 0.1) hop.turn = 0;
    }
    if (hop.z || hop.velocity || hop.turn) moving = true;

    draw();
    if (moving) wake();
  }
  function wake() {
    if (!raf && !document.hidden) {
      raf = requestAnimationFrame(frame);
    }
  }

  function measure() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas!.width = Math.round(canvas!.clientWidth * dpr);
    canvas!.height = Math.round(canvas!.clientHeight * dpr);
    c!.setTransform(dpr, 0, 0, dpr, 0, 0);
    const first = area.w === 1;
    area = {
      x: spot!.offsetLeft,
      y: spot!.offsetTop,
      w: spot!.offsetWidth,
      h: spot!.offsetHeight,
      unit: Math.min(spot!.offsetWidth / 350, spot!.offsetHeight / 345, 2),
    };
    // Resting pieces keep their place; only the first picture starts whole.
    pieces.forEach((piece, i) => {
      if (first || piece !== held?.piece) Object.assign(piece.now, target(piece, i), first ? centre() : {});
    });
    draw();
  }

  const point = (e: PointerEvent | Touch) => {
    const box = canvas!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  /** Whether a point on the canvas falls on a layer; the hole counts too. */
  function covers({ view, now }: Piece, at: { x: number; y: number }) {
    const a = (at.x - view.x) / view.unit;
    const b = ((at.y - view.y) / view.unit + (now.z + THICK / 2) * view.up) / view.down;
    return Math.abs(a * view.cos + b * view.sin) < 54 && Math.abs(b * view.cos - a * view.sin) < 54;
  }
  function grabbed(at: { x: number; y: number }) {
    return pieces
      .filter((piece) => !piece.placed && covers(piece, at))
      .sort((p, q) => Math.hypot(p.now.x - at.x, p.now.y - at.y) - Math.hypot(q.now.x - at.x, q.now.y - at.y))[0];
  }
  function boltAt(at: { x: number; y: number }) {
    if (!allPlaced() || !waiting().length) return undefined;
    const { view, now } = pieces[0];
    const reach = ({ at: [x, y], out }: (typeof bolts)[number]) =>
      Math.hypot(view.px(x, y) - at.x, view.py(x, y, now.z + THICK + HOVER * out) - at.y);
    const nearest = waiting().sort((p, q) => reach(p) - reach(q))[0];
    return reach(nearest) < 40 || pieces.some((piece) => covers(piece, at)) ? nearest : undefined;
  }

  // A finger on a layer drags it; anywhere else it scrolls the page.
  canvas.addEventListener("touchstart", (e) => grabbed(point(e.touches[0])) && e.preventDefault(), { passive: false });
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || held) return;
    const at = point(e);
    const piece = grabbed(at);
    if (!piece) {
      const bolt = boltAt(at);
      if (bolt) screwIn(bolt);
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    held = { piece, dx: piece.now.x - at.x, dy: piece.now.y - at.y, moved: 0, id: e.pointerId };
    canvas.style.cursor = "grabbing";
    wake();
  });
  canvas.addEventListener("pointermove", (e) => {
    const at = point(e);
    if (!held) {
      canvas.style.cursor = grabbed(at) ? "grab" : boltAt(at) ? "pointer" : "";
      return;
    }
    if (e.pointerId !== held.id) return;
    const { now } = held.piece;
    const x = clamp(at.x + held.dx, 0, canvas.clientWidth);
    const y = clamp(at.y + held.dy, 0, canvas.clientHeight);
    held.moved += Math.hypot(x - now.x, y - now.y);
    now.x = x;
    now.y = y;
    wake();
  });
  for (const type of ["pointerup", "pointercancel"] as const) {
    canvas.addEventListener(type, (e) => {
      if (!held || e.pointerId !== held.id) return;
      const { piece, moved } = held;
      held = null;
      canvas.style.cursor = "";
      // A plain tap sends the layer home as well.
      if (type === "pointerup" && (moved < 6 || nearCentre(piece))) return place(piece);
      piece.x = clamp((piece.now.x - area.x) / area.w, 0.12, 0.88);
      piece.y = clamp((piece.now.y - area.y) / area.h, 0.1, 0.9);
      wake();
    });
  }

  button.addEventListener("click", () => {
    if (done()) return scatter();
    const next = [...pieces].reverse().find((piece) => !piece.placed);
    if (next) place(next);
    else screwIn();
  });

  document.addEventListener("visibilitychange", wake);
  new ResizeObserver(measure).observe(host);
  new MutationObserver(() => {
    paint = readPaint(host);
    draw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  measure();
  button.hidden = false;
  tell();
  // It arrives whole, so everyone has seen what to build.
  if (reduced.matches) scatter();
  else window.setTimeout(scatter, 650);
}

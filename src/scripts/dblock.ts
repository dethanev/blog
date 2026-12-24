import { drawLetter, type Point } from "~/lib/letterforms";

// The D as a block of four layers held by four screws, drawn in parallel
// projection on a 2D canvas. The about page takes it apart, the 404 page lets
// the visitor put it back together.
//
// The letter lies flat: x and y are its own plane, z points up.

export const LAYERS = 4;
export const THICK = 15;
const SCREWS: Point[] = [[15.5, 11.5], [15.5, 84.5], [76, 12], [76, 84]];
const WIDE = 100;
const HIGH = 96;
const letter = drawLetter("D", HIGH, 22);
const centred = (ring: Point[]) => ring.map(([x, y]): Point => [x - WIDE / 2, y - HIGH / 2]);
export const outer = centred(letter.outer);
export const hole = centred(letter.hole!);
export const screws = centred(SCREWS);

export const clamp = (v: number, from: number, to: number) => Math.min(to, Math.max(from, v));
export const smooth = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export type Rgb = [number, number, number];
const parse = (hex: string): Rgb => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
};
export const blend = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => mix(v, b[i], t)) as Rgb;
export const css = (c: Rgb) => `rgb(${c.map(Math.round).join()})`;

export function readPaint(host: HTMLElement) {
  const style = getComputedStyle(host);
  const get = (name: string) => parse(style.getPropertyValue(name).trim());
  return {
    layers: ["--accent-pink", "--accent-yellow", "--accent-cyan", "--accent-violet"].map(get),
    ink: get("--color-ink"),
    bg: get("--bg"),
    line: css(get("--ink")),
    metal: [214, 210, 202] as Rgb,
  };
}

/** Where the letter stands: angles in degrees, `x`/`y` on the canvas for its centre at height `eye`. */
export function createView(yaw: number, tilt: number, unit: number, x: number, y: number, eye: number) {
  const [a, b] = [(yaw * Math.PI) / 180, (tilt * Math.PI) / 180];
  const [cos, sin, down, up] = [Math.cos(a), Math.sin(a), Math.sin(b), Math.cos(b)];
  return {
    cos,
    sin,
    down,
    up,
    unit,
    x,
    y,
    eye,
    px: (lx: number, ly: number) => x + (lx * cos - ly * sin) * unit,
    py: (lx: number, ly: number, h: number) => y + ((lx * sin + ly * cos) * down - (h - eye) * up) * unit,
  };
}
export type View = ReturnType<typeof createView>;

/** Adds the letter's outline at height `h` to the current path. */
export function trace(c: CanvasRenderingContext2D, { px, py }: View, ring: Point[], h: number) {
  ring.forEach(([x, y], i) => (i ? c.lineTo(px(x, y), py(x, y, h)) : c.moveTo(px(x, y), py(x, y, h))));
  c.closePath();
}

type LayerLook = {
  face: Rgb;
  ink: Rgb;
  light: Rgb; // boxes in the print
  stroke: number;
  show: number; // opacity of the print and the screw holes
  print: number; // 0 leaves the print out; only the top layer goes in between
};

export function drawLayer(c: CanvasRenderingContext2D, view: View, i: number, low: number, look: LayerLook) {
  const { cos, sin, down, up, unit, px, py } = view;
  const { face, ink, light, stroke, show, print } = look;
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
  trace(c, view, outer, high);
  trace(c, view, hole, high);
  c.fillStyle = css(face);
  c.fill("evenodd");
  c.strokeStyle = css(ink);
  c.lineWidth = stroke;
  c.stroke();

  // Everything printed on the layer lies in its plane.
  if (show > 0) {
    c.save();
    c.globalAlpha = show;
    c.transform(cos * unit, sin * down * unit, -sin * unit, cos * down * unit, view.x, view.y - (high - view.eye) * up * unit);
    c.translate(-WIDE / 2, -HIGH / 2);
    c.fillStyle = c.strokeStyle = css(ink);
    c.lineWidth = 1.5;
    if (print) prints[i](c, css(light), print);
    for (const [x, y] of SCREWS) {
      c.beginPath();
      c.arc(x, y, 3.4, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
}

/** One screw. `base` is the underside of its head, `out` runs from 0 (screwed in) to 1. */
export function drawScrew(
  c: CanvasRenderingContext2D,
  { px, py, unit, down }: View,
  [x, y]: Point,
  base: number,
  rise: number,
  out: number,
  { steel, ink, stroke }: { steel: Rgb; ink: Rgb; stroke: number },
) {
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

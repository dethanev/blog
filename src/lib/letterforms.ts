// Block lettering for the home hero. Letters are drawn from a width, a height
// and fixed stroke weights, so they can grow taller without distorting.

export type Point = [number, number];
export type Glyph = { outer: Point[]; hole?: Point[] };
export type PlacedGlyph = Glyph & { x: number; y: number; w: number; h: number };
export type NameLayout = { width: number; height: number; glyphs: PlacedGlyph[] };

const NAME = "DETHANEV";
const W = 100;
const GAP = 8;
const STEM = 31;

function arc(cx: number, cy: number, r: number, from: number, to: number, steps: number): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
}

/** Rectangle whose right-hand corners are rounded: the outside and inside of a D. */
function bowl(x0: number, y0: number, x1: number, y1: number, r: number, steps: number): Point[] {
  return [
    [x0, y0],
    ...arc(x1 - r, y0 + r, r, -Math.PI / 2, 0, steps),
    ...arc(x1 - r, y1 - r, r, 0, Math.PI / 2, steps),
    [x0, y1],
  ];
}

/** `steps` is the number of straight pieces in a rounded corner. */
export function drawLetter(letter: string, h: number, steps = 8): Glyph {
  const t = STEM;
  const b = Math.min(29, h * 0.24);
  const mid = h / 2;
  switch (letter) {
    case "D":
      return { outer: bowl(0, 0, W, h, 38, steps), hole: bowl(t, b, W - t, h - b, 12, steps) };
    case "E":
      return {
        outer: [
          [0, 0], [W, 0], [W, b], [t, b], [t, mid - b / 2], [W - 8, mid - b / 2],
          [W - 8, mid + b / 2], [t, mid + b / 2], [t, h - b], [W, h - b], [W, h], [0, h],
        ],
      };
    case "T":
      return {
        outer: [
          [0, 0], [W, 0], [W, b], [W / 2 + t / 2, b], [W / 2 + t / 2, h],
          [W / 2 - t / 2, h], [W / 2 - t / 2, b], [0, b],
        ],
      };
    case "H":
      return {
        outer: [
          [0, 0], [t, 0], [t, mid - b / 2], [W - t, mid - b / 2], [W - t, 0], [W, 0],
          [W, h], [W - t, h], [W - t, mid + b / 2], [t, mid + b / 2], [t, h], [0, h],
        ],
      };
    case "A": {
      const lean = 25; // how far the legs spread from top to bottom
      const leg = (y: number) => lean * (1 - y / h) + t + 2; // inner edge of the left leg
      const bar = h * 0.62;
      const peak = h * (1 - (W / 2 - t - 2) / lean); // where the inner edges would meet
      return {
        outer: [
          [lean, 0], [W - lean, 0], [W, h], [W - leg(h), h], [W - leg(bar + b), bar + b],
          [leg(bar + b), bar + b], [leg(h), h], [0, h],
        ],
        hole: [
          [W / 2 - 3, Math.max(peak, b)], [W / 2 + 3, Math.max(peak, b)],
          [W - leg(bar), bar], [leg(bar), bar],
        ],
      };
    }
    case "N":
      return {
        outer: [
          [0, 0], [t + 4, 0], [W - t, h * 0.56], [W - t, 0], [W, 0],
          [W, h], [W - t - 4, h], [t, h * 0.44], [t, h], [0, h],
        ],
      };
    case "V":
      return {
        outer: [
          [0, 0], [t + 3, 0], [W / 2, h * 0.64], [W - t - 3, 0], [W, 0], [W - 27, h], [27, h],
        ],
      };
    default:
      throw new Error(`No letterform for ${letter}`);
  }
}

function layout(columns: number, h: number): NameLayout {
  const rows = NAME.length / columns;
  return {
    width: columns * W + (columns - 1) * GAP,
    height: rows * h + (rows - 1) * GAP,
    glyphs: [...NAME].map((letter, i) => ({
      ...drawLetter(letter, h),
      x: (i % columns) * (W + GAP),
      y: Math.floor(i / columns) * (h + GAP),
      w: W,
      h,
    })),
  };
}

/** Air around the footer name for the depth of its blocks. */
export const NAME_ROOM = 36;

export const NAME_LAYOUTS = {
  /** One line, for landscape screens. */
  row: layout(8, 245),
  /** Two letters per line, for portrait screens. */
  stack: layout(2, 96),
  /** One low line that closes every page. */
  footer: layout(8, 170),
};

export function toPathData({ glyphs }: NameLayout): string {
  const ring = (points: Point[], x: number, y: number) =>
    `M${points.map(([px, py]) => `${(px + x).toFixed(1)} ${(py + y).toFixed(1)}`).join("L")}Z`;
  return glyphs
    .map((g) => ring(g.outer, g.x, g.y) + (g.hole ? ring(g.hole, g.x, g.y) : ""))
    .join("");
}

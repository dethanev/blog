import { NAME_LAYOUTS, type Point } from "~/lib/letterforms";

// Home hero: DETHANEV as solid blocks standing on a wall, drawn in one-point
// perspective on a 2D canvas. The vanishing point follows the pointer. Scrolling
// flies the camera through the hole of the D, which is cut out of the canvas so
// the real page behind it shows through. There the quote rises as the same kind
// of blocks, standing exactly where its HTML tiles are laid out.
//
// Depth is measured from the resting letter fronts (0) back to the wall (wallZ).
// A point's scale is focal / (focal + depth - camera).

type Wall = {
  a: Point;
  b: Point;
  nx: number;
  ny: number;
  mx: number;
  my: number;
  /** The wall starts / ends on a hard corner, which gets an ink edge. */
  edgeA: boolean;
  edgeB: boolean;
  /** Lines the hole of the D that the camera flies through. */
  tunnel: boolean;
};
type Block = {
  rings: Point[][];
  walls: Wall[];
  box: { x0: number; y0: number; x1: number; y1: number };
  lift: number;
  velocity: number;
  /** Seconds until the block rises out of the wall. */
  delay: number;
};
/** A block of the quote: one character, in the position it has once the camera has landed. */
type Tile = Block & { char: string; font: string; size: number; centre: Point; ring: Point[]; loose: boolean };

const WALL_PIECE = 36;
const SMOOTH_TURN = 0.5; // radians; gentler turns belong to a curve
const RINGS = 7;
const FLIGHT_END = 0.68; // share of the scroll spent flying; the rest holds
const LOOSE_TILT = 0.1; // radians the loose block hangs at
const PIVOT = 0.15; // its one screw, as a share of the block in from the corner

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const smooth = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function buildWalls(ring: Point[], solidInside: boolean, tunnel: boolean): Wall[] {
  let area = 0;
  ring.forEach(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    area += x * ny - nx * y;
  });
  // Normals must point away from the solid.
  const side = area > 0 === solidInside ? 1 : -1;
  const angle = (i: number) => {
    const [x0, y0] = ring[(i + ring.length) % ring.length];
    const [x1, y1] = ring[(i + 1) % ring.length];
    return Math.atan2(y1 - y0, x1 - x0);
  };
  const isCorner = (i: number) => {
    const turn = Math.abs(angle(i) - angle(i - 1));
    return Math.min(turn, Math.PI * 2 - turn) > SMOOTH_TURN;
  };

  return ring.flatMap((from, i) => {
    const to = ring[(i + 1) % ring.length];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy) || 1;
    // Short pieces keep the painter's sort right on long walls.
    const pieces = Math.ceil(length / WALL_PIECE);
    return Array.from({ length: pieces }, (_, k): Wall => {
      const a: Point = [from[0] + (dx * k) / pieces, from[1] + (dy * k) / pieces];
      const b: Point = [from[0] + (dx * (k + 1)) / pieces, from[1] + (dy * (k + 1)) / pieces];
      return {
        a,
        b,
        nx: (dy / length) * side,
        ny: (-dx / length) * side,
        mx: (a[0] + b[0]) / 2,
        my: (a[1] + b[1]) / 2,
        edgeA: k === 0 && isCorner(i),
        edgeB: k === pieces - 1 && isCorner((i + 1) % ring.length),
        tunnel,
      };
    });
  });
}

export function initHero() {
  const root = document.documentElement;
  const hero = document.querySelector<HTMLElement>("[data-hero]");
  const canvas = hero?.querySelector<HTMLCanvasElement>("[data-hero-canvas]");
  const beyond = hero?.querySelector<HTMLElement>("[data-hero-beyond]");
  const beyondText = beyond?.firstElementChild as HTMLElement | null | undefined;
  const cue = hero?.querySelector<HTMLElement>("[data-hero-cue]");
  const ctx = canvas?.getContext("2d");
  if (!hero || !canvas || !beyond || !beyondText || !ctx || !root.classList.contains("m-ready")) return;

  let width = 0;
  let height = 0;
  let unit = 1;
  let focal = 1;
  let wallZ = 1;
  let blocks: Block[] = [];
  let portal: Point[] = [];
  let portalCentre: Point = [0, 0];
  let tiles: Tile[] = [];
  let tileDepth = 0;
  let quoteUp = false;
  let arrived = false;
  const swing = { angle: 0, velocity: 0, delay: 0 };
  let colors = { wall: "", front: "", side: "", under: "", ink: "", grid: "", screw: "" };

  const pointer = { x: 0, y: 0, inside: false };
  const eye = { x: 0, y: 0 };
  let progress = 0;
  let hovered = -1;
  let hoveredTile = -1;
  let onScreen = true;
  let raf = 0;
  let last = 0;
  let clock = 0;

  function readColors() {
    const css = getComputedStyle(hero!);
    const get = (name: string) => css.getPropertyValue(name).trim();
    colors = {
      wall: get("--bg"),
      front: get("--block-front"),
      side: get("--block-side"),
      under: get("--block-under"),
      ink: get("--color-ink"),
      grid: get("--ink"),
      screw: get("--color-bg"),
    };
  }

  function measure() {
    const layout = window.matchMedia("(min-aspect-ratio: 1/1)").matches ? NAME_LAYOUTS.row : NAME_LAYOUTS.stack;
    const svg = Array.from(hero!.querySelectorAll<SVGElement>("[data-hero-name]")).find(
      (el) => el.getBoundingClientRect().width > 0,
    );
    if (!svg) return;
    width = canvas!.clientWidth;
    height = canvas!.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas!.width = Math.round(width * dpr);
    canvas!.height = Math.round(height * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

    const stage = canvas!.getBoundingClientRect();
    const name = svg.getBoundingClientRect();
    unit = Math.min(name.width / layout.width, name.height / layout.height);
    const left = name.left - stage.left + (name.width - layout.width * unit) / 2;
    const top = name.top - stage.top + (name.height - layout.height * unit) / 2;
    focal = Math.max(width, height) * 0.8;
    wallZ = focal * 0.34;

    const old = blocks;
    blocks = layout.glyphs.map((glyph, i) => {
      const x = left + glyph.x * unit;
      const y = top + glyph.y * unit;
      const place = (points: Point[]) => points.map(([px, py]): Point => [x + px * unit, y + py * unit]);
      const rings = [place(glyph.outer), ...(glyph.hole ? [place(glyph.hole)] : [])];
      return {
        rings,
        walls: rings.flatMap((ring, r) => buildWalls(ring, r === 0, i === 0 && r === 1)),
        box: { x0: x, y0: y, x1: x + glyph.w * unit, y1: y + glyph.h * unit },
        lift: old[i]?.lift ?? -wallZ,
        velocity: old[i]?.velocity ?? 0,
        delay: old[i]?.delay ?? 0.1 + i * 0.07,
      };
    });
    portal = blocks[0].rings[1];
    const xs = portal.map((p) => p[0]);
    const ys = portal.map((p) => p[1]);
    portalCentre = [
      (Math.min(...xs) + Math.max(...xs)) / 2,
      (Math.min(...ys) + Math.max(...ys)) / 2,
    ];
    measureQuote(stage);
  }

  function measureQuote(stage: DOMRect) {
    beyond!.style.transform = "none";
    const old = tiles;
    tiles = Array.from(hero!.querySelectorAll<HTMLElement>("[data-tile]"), (el, i) => {
      const box = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      // From the place on the landed page to the place in front of the D.
      const x = box.left - stage.left + portalCentre[0] - width / 2;
      const y = box.top - stage.top + portalCentre[1] - height / 2;
      const [x1, y1] = [x + box.width, y + box.height];
      const ring: Point[] = [[x, y], [x1, y], [x1, y1], [x, y1]];
      return {
        rings: [ring],
        ring,
        walls: buildWalls(ring, true, false),
        box: { x0: x, y0: y, x1, y1 },
        centre: [(x + x1) / 2, (y + y1) / 2],
        size: box.width,
        char: el.textContent!.trim(),
        font: `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
        loose: el.dataset.tile === "loose",
        lift: old[i] ? (old[i].lift / tileDepth) * width * 0.075 : -width * 0.075,
        velocity: 0,
        delay: old[i]?.delay ?? 0,
      };
    });
    tileDepth = width * 0.075;
  }

  /** Turns the loose block around its screw. */
  function hang(tile: Tile) {
    const px = tile.box.x0 + tile.size * PIVOT;
    const py = tile.box.y0 + tile.size * PIVOT;
    const [cos, sin] = [Math.cos(swing.angle), Math.sin(swing.angle)];
    const turn = ([x, y]: Point): Point => [px + (x - px) * cos - (y - py) * sin, py + (x - px) * sin + (y - py) * cos];
    const ring = tile.ring.map(turn);
    tile.rings = [ring];
    tile.walls = buildWalls(ring, true, false);
    tile.centre = turn([(tile.box.x0 + tile.box.x1) / 2, (tile.box.y0 + tile.box.y1) / 2]);
  }

  function scrollProgress() {
    const box = hero!.getBoundingClientRect();
    const room = box.height - window.innerHeight;
    return room > 0 ? clamp01(-box.top / room) : 0;
  }

  function draw() {
    const c = ctx!;
    const flight = clamp01(progress / FLIGHT_END);
    const camera = (focal + wallZ) * Math.pow(flight, 1.35);
    const near = focal * 0.02;

    // Once landed the vanishing point follows the pointer again, around the middle.
    const landed = smooth(0.92, 1, flight) * 0.8;
    const vx = mix(eye.x, portalCentre[0], smooth(0, 0.4, flight)) + (eye.x - width / 2) * landed;
    const vy = mix(eye.y, portalCentre[1], smooth(0, 0.4, flight)) + (eye.y - height / 2) * landed;
    const centring = smooth(0.05, 0.7, flight);
    const ox = vx + (width / 2 - portalCentre[0]) * centring;
    const oy = vy + (height / 2 - portalCentre[1]) * centring;
    const scaleAt = (z: number) => focal / Math.max(near, focal + z - camera);

    // The section beyond the wall sits deeper still and reaches full size on arrival.
    const depth = focal * 0.9;
    const away = depth + focal + wallZ - camera;
    const s = depth / away;
    const bx = ox + (portalCentre[0] - vx) * s - width / 2;
    const by = oy + (portalCentre[1] - vy) * s - height / 2;
    beyond!.style.transform = flight >= 1 ? "none" : `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0) scale(${s.toFixed(4)})`;
    // Hand clicks over once the page behind is what fills the screen.
    beyond!.inert = flight < 0.9;
    if (arrived !== flight >= 1) {
      arrived = flight >= 1;
      document.dispatchEvent(new Event("scene-settled")); // the mascot checks what it covers
    }
    canvas!.style.pointerEvents = flight < 0.9 ? "" : "none";
    // At rest the hole is plain colour; words show up once the flight begins.
    beyondText!.style.opacity = String(smooth(0.05, 0.3, flight));
    if (cue) cue.style.opacity = String(1 - smooth(0, 0.12, flight));

    c.clearRect(0, 0, width, height);

    const trace = (ring: Point[], k: number) => {
      ring.forEach(([x, y], i) => {
        const px = ox + (x - vx) * k;
        const py = oy + (y - vy) * k;
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      });
      c.closePath();
    };

    // A line across a wall piece. It runs past the joints between pieces, where
    // the next piece would otherwise nick it.
    const across = (w: Wall, k: number) => {
      const dx = (w.b[0] - w.a[0]) * k;
      const dy = (w.b[1] - w.a[1]) * k;
      const reach = c.lineWidth / Math.hypot(dx, dy);
      const ra = w.edgeA ? 0 : reach;
      const rb = w.edgeB ? 0 : reach;
      c.moveTo(ox + (w.a[0] - vx) * k - dx * ra, oy + (w.a[1] - vy) * k - dy * ra);
      c.lineTo(ox + (w.b[0] - vx) * k + dx * rb, oy + (w.b[1] - vy) * k + dy * rb);
    };

    // `base` is the depth the blocks stand on, `limit` the nearest depth in view.
    const paint = <B extends Block>(
      blocks: B[],
      base: number,
      limit: number,
      line: number,
      scaleAt: (z: number) => number,
      label?: (block: B, k: number) => void,
    ) => {
      // Walls turned toward the eye, farthest from the vanishing point first:
      // a wall nearer to it always hides the ones behind.
      const visible = blocks.flatMap((block) =>
        block.walls
          .filter((w) => (vx - w.mx) * w.nx + (vy - w.my) * w.ny > 0)
          .map((w) => ({ w, block, d: Math.hypot(w.mx - vx, w.my - vy) })),
      );
      visible.sort((p, q) => q.d - p.d);

      // Fronts can stand at different depths, so paint slab by slab from the wall
      // outward: every wall inside the slab, then the fronts that close it.
      const levels = [...new Set(blocks.map((b) => Math.round(-b.lift)))].sort((p, q) => q - p);
      let back = base;
      c.lineJoin = "round";
      c.lineCap = "round";
      for (const level of levels) {
        const front = Math.max(level, limit);
        if (front < back) {
          const k0 = scaleAt(front);
          const k1 = scaleAt(back);
          for (const { w, block } of visible) {
            if (Math.round(-block.lift) > level) continue;
            const ax0 = ox + (w.a[0] - vx) * k0;
            const ay0 = oy + (w.a[1] - vy) * k0;
            const bx0 = ox + (w.b[0] - vx) * k0;
            const by0 = oy + (w.b[1] - vy) * k0;
            const ax1 = ox + (w.a[0] - vx) * k1;
            const ay1 = oy + (w.a[1] - vy) * k1;
            const bx1 = ox + (w.b[0] - vx) * k1;
            const by1 = oy + (w.b[1] - vy) * k1;
            const tone = Math.abs(w.ny) > Math.abs(w.nx) ? colors.under : colors.side;
            c.fillStyle = tone;
            c.strokeStyle = tone;
            c.lineWidth = 1;
            c.beginPath();
            c.moveTo(ax0, ay0);
            c.lineTo(bx0, by0);
            c.lineTo(bx1, by1);
            c.lineTo(ax1, ay1);
            c.closePath();
            c.fill();
            c.stroke();

            c.strokeStyle = colors.ink;
            c.lineWidth = line * Math.min(k1, 3);
            c.beginPath();
            if (w.edgeA) {
              c.moveTo(ax0, ay0);
              c.lineTo(ax1, ay1);
            }
            if (w.edgeB) {
              c.moveTo(bx0, by0);
              c.lineTo(bx1, by1);
            }
            if (back === base) {
              across(w, k1);
            }
            c.stroke();

            // Rings down the tunnel, so the flight through it has speed.
            if (w.tunnel) {
              c.strokeStyle = tone === colors.side ? colors.ink : colors.side;
              for (let ring = 1; ring < RINGS; ring++) {
                const z = (base * ring) / RINGS;
                if (z <= front || z >= back) continue;
                const k = scaleAt(z);
                c.lineWidth = Math.min(k, 6);
                c.beginPath();
                across(w, k);
                c.stroke();
              }
            }
          }
        }
        if (level > limit) {
          const k = scaleAt(level);
          c.fillStyle = colors.front;
          c.strokeStyle = colors.ink;
          c.lineWidth = line * Math.min(k, 3);
          for (const block of blocks) {
            if (Math.round(-block.lift) !== level) continue;
            c.beginPath();
            block.rings.forEach((ring) => trace(ring, k));
            c.fill("evenodd");
            c.stroke();
            label?.(block, k);
          }
        }
        back = Math.min(back, front);
      }
    };

    const print = (tile: Tile, k: number) => {
      c.save();
      c.translate(ox + (tile.centre[0] - vx) * k, oy + (tile.centre[1] - vy) * k);
      c.scale(k, k);
      if (tile.loose) c.rotate(swing.angle);
      c.fillStyle = colors.ink;
      c.font = tile.font;
      c.textAlign = "center";
      c.textBaseline = "alphabetic";
      const ink = c.measureText("\u570b"); // a character that fills its square
      c.fillText(tile.char, 0, (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2);
      if (tile.loose) {
        const at = tile.size * (PIVOT - 0.5);
        const r = tile.size * 0.055;
        c.lineWidth = Math.max(1.5, r * 0.4);
        c.strokeStyle = colors.ink;
        c.fillStyle = colors.screw;
        c.beginPath();
        c.arc(at, at, r, 0, Math.PI * 2);
        c.fill();
        c.stroke();
        c.beginPath();
        c.moveTo(at - r * 0.5, at - r * 0.5);
        c.lineTo(at + r * 0.5, at + r * 0.5);
        c.stroke();
      }
      c.restore();
    };
    const up = tiles.filter((tile) => tile.lift > -tileDepth);
    if (up.length) paint(up, tileDepth, near - away, clamp(tiles[0].size * 0.018, 2, 3.5), (z) => depth / Math.max(near, away + z), print);
    if (flight >= 1) return;

    // Wall, its grid, and the hole that opens onto the page behind.
    const wallScale = scaleAt(wallZ);
    c.save();
    c.beginPath();
    c.rect(0, 0, width, height);
    trace(portal, wallScale);
    c.clip("evenodd");
    c.fillStyle = colors.wall;
    c.fillRect(0, 0, width, height);
    c.strokeStyle = colors.grid;
    c.lineWidth = 1;
    c.beginPath();
    const cell = 64 * wallScale;
    for (let x = ox - Math.ceil(ox / cell) * cell; x < width; x += cell) {
      c.moveTo(x, 0);
      c.lineTo(x, height);
    }
    for (let y = oy - Math.ceil(oy / cell) * cell; y < height; y += cell) {
      c.moveTo(0, y);
      c.lineTo(width, y);
    }
    c.globalAlpha = 0.1;
    c.stroke();
    c.globalAlpha = 1;
    c.restore();
    paint(blocks, wallZ, camera - focal + near, Math.max(2, 2.4 * unit), scaleAt);
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min((now - last) / 1000 || 0.016, 0.05);
    last = now;
    clock += dt;
    let moving = false;

    const target = scrollProgress();
    progress += (target - progress) * (1 - Math.exp(-dt * 16));
    if (Math.abs(target - progress) > 0.0002) moving = true;
    else progress = target;

    // Without a mouse the eye drifts in front of the D, so its way through shows.
    const drift = Math.min(width, height) * 0.12;
    const centre = progress < FLIGHT_END * 0.5 ? portalCentre : [width / 2, height / 2];
    const ex = pointer.inside ? pointer.x : centre[0] + drift * Math.sin(clock * 0.5);
    const ey = pointer.inside ? pointer.y : centre[1] + drift * Math.cos(clock * 0.37);
    const follow = 1 - Math.exp(-dt * (pointer.inside ? 7 : 2.5));
    eye.x += (ex - eye.x) * follow;
    eye.y += (ey - eye.y) * follow;
    if (!pointer.inside || Math.hypot(ex - eye.x, ey - eye.y) > 0.3) moving = true;

    const spring = (block: Block, rest: number, base: number) => {
      if (block.delay > 0) {
        block.delay -= dt;
        moving = true;
        return;
      }
      block.velocity += (rest - block.lift) * 170 * dt;
      block.velocity *= Math.exp(-dt * 15);
      block.lift = Math.max(-base, block.lift + block.velocity * dt);
      if (Math.abs(rest - block.lift) + Math.abs(block.velocity) * 0.05 > 0.3) moving = true;
      else {
        block.lift = rest;
        block.velocity = 0;
      }
    };
    blocks.forEach((block, i) => spring(block, i === hovered && progress < 0.05 ? wallZ * 0.42 : 0, wallZ));

    // The quote rises in reading order on landing and sinks again on the way back.
    const flight = progress / FLIGHT_END;
    if (!quoteUp && flight > 0.93) {
      quoteUp = true;
      tiles.forEach((tile, i) => (tile.delay = i * 0.035));
      swing.delay = tiles.length * 0.035 + 0.35;
    } else if (quoteUp && flight < 0.8) {
      quoteUp = false;
      swing.angle = swing.velocity = 0;
    }
    tiles.forEach((tile, i) => spring(tile, !quoteUp ? -tileDepth : i === hoveredTile ? tileDepth * 0.35 : tile.loose && swing.delay <= 0 ? tileDepth * 0.2 : 0, tileDepth));
    if (quoteUp) {
      if (swing.delay > 0) {
        swing.delay -= dt;
        moving = true;
      } else {
        swing.velocity += (LOOSE_TILT - swing.angle) * 60 * dt;
        swing.velocity *= Math.exp(-dt * 2.6);
        swing.angle += swing.velocity * dt;
        if (Math.abs(LOOSE_TILT - swing.angle) + Math.abs(swing.velocity) * 0.1 > 0.0008) moving = true;
      }
    }
    tiles.filter((tile) => tile.loose).forEach(hang);

    draw();
    if (moving) wake();
  }

  function wake() {
    if (!raf && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  }

  const blockAt = (x: number, y: number, list: Block[] = blocks) =>
    list.findIndex(({ box }) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1);
  const tileAt = (x: number, y: number) =>
    quoteUp ? blockAt(x + portalCentre[0] - width / 2, y + portalCentre[1] - height / 2, tiles) : -1;

  window.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse" || !onScreen) return;
      const box = canvas.getBoundingClientRect();
      pointer.x = e.clientX - box.left;
      pointer.y = e.clientY - box.top;
      pointer.inside = true;
      hovered = blockAt(pointer.x, pointer.y);
      hoveredTile = tileAt(pointer.x, pointer.y);
      wake();
    },
    { passive: true },
  );
  root.addEventListener("pointerleave", () => {
    pointer.inside = false;
    hovered = hoveredTile = -1;
    wake();
  });
  // Press a letter and it is punched into the wall, then springs back out.
  canvas.addEventListener("pointerdown", (e) => {
    if (progress > 0.05) return;
    const box = canvas.getBoundingClientRect();
    const block = blocks[blockAt(e.clientX - box.left, e.clientY - box.top)];
    if (block) block.velocity = -wallZ * 26;
    wake();
  });

  beyond.addEventListener("pointerdown", (e) => {
    const box = canvas.getBoundingClientRect();
    const tile = tiles[tileAt(e.clientX - box.left, e.clientY - box.top)];
    if (!tile) return;
    tile.velocity = -tileDepth * 26;
    if (tile.loose) swing.velocity += 5;
    wake();
  });

  window.addEventListener("scroll", wake, { passive: true });
  document.addEventListener("visibilitychange", wake);
  new ResizeObserver(() => {
    measure();
    draw();
    wake();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    last = performance.now();
    wake();
  }).observe(hero);
  new MutationObserver(() => {
    readColors();
    draw();
  }).observe(root, { attributes: true, attributeFilter: ["class"] });

  readColors();
  measure();
  progress = scrollProgress();
  // Arriving mid-page: the entrance has nothing to show for itself.
  if (progress > 0) blocks.forEach((block) => ((block.lift = 0), (block.delay = 0)));
  eye.x = portalCentre[0];
  eye.y = portalCentre[1] + Math.min(width, height) * 0.5;
  draw();
  hero.classList.add("is-live");
  // Late fonts can rewrap the text beside the quote and move its tiles.
  void document.fonts.ready.then(() => {
    measure();
    draw();
    wake();
  });
  wake();
}

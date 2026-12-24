import { NAME_LAYOUTS, NAME_ROOM, type Point } from "~/lib/letterforms";

// Footer: the name from the home hero as a row of solid blocks. They rise once
// when the footer comes up, lean with the pointer and dent when pressed.
// Parallel projection: every letter runs back from its front along `lean`.

type Wall = { a: Point; b: Point; nx: number; ny: number; edge: boolean };
type Block = { rings: Point[][]; walls: Wall[]; x0: number; x1: number; lift: number; velocity: number; delay: number };

const REACH = 30; // longest lean, in letterform units
const REST: Point = [16, 22];

export function initEndName() {
  const host = document.querySelector<HTMLElement>("[data-end-name]");
  const canvas = host?.querySelector("canvas");
  const c = canvas?.getContext("2d");
  if (!host || !canvas || !c || !document.documentElement.classList.contains("m-ready")) return;

  const { width, height, glyphs } = NAME_LAYOUTS.footer;
  const blocks: Block[] = glyphs.map((glyph, i) => {
    const place = (ring: Point[]) => ring.map(([x, y]): Point => [x + glyph.x + NAME_ROOM, y + glyph.y + NAME_ROOM]);
    const rings = [place(glyph.outer), ...(glyph.hole ? [place(glyph.hole)] : [])];
    return {
      rings,
      // Rings run clockwise, so (dy, -dx) points out of the letter; in a hole it is the other way round.
      walls: rings.flatMap((ring, r) => buildWalls(ring, r ? -1 : 1)),
      x0: glyph.x + NAME_ROOM,
      x1: glyph.x + NAME_ROOM + glyph.w,
      lift: 0,
      velocity: 0,
      delay: i * 0.06,
    };
  });

  let unit = 1;
  let colors = { front: "", side: "", under: "", ink: "" };
  const lean = { x: REST[0], y: REST[1], tx: REST[0], ty: REST[1] };
  let hovered = -1;
  let risen = false;
  let onScreen = false;
  let raf = 0;
  let before = 0;

  function readColors() {
    const css = getComputedStyle(host!);
    const get = (name: string) => css.getPropertyValue(name).trim();
    colors = { front: get("--accent-pink"), side: get("--accent-violet"), under: get("--accent-cyan"), ink: get("--color-ink") };
  }

  /** The walls of `block` between two depths; 0 is the back, 1 a resting front. */
  function paintWalls(list: { wall: Wall; from: number; to: number }[]) {
    const { x: lx, y: ly } = lean;
    list
      .filter(({ wall, from, to }) => to > from && wall.nx * lx + wall.ny * ly > 0)
      // A wall further along the lean stands in front of the ones before it.
      .sort((p, q) => (p.wall.a[0] + p.wall.b[0] - q.wall.a[0] - q.wall.b[0]) * lx + (p.wall.a[1] + p.wall.b[1] - q.wall.a[1] - q.wall.b[1]) * ly)
      .forEach(({ wall: { a, b, nx, ny, edge }, from, to }) => {
        const [n, f] = [1 - to, 1 - from];
        c!.beginPath();
        c!.moveTo(a[0] + lx * n, a[1] + ly * n);
        c!.lineTo(b[0] + lx * n, b[1] + ly * n);
        c!.lineTo(b[0] + lx * f, b[1] + ly * f);
        c!.lineTo(a[0] + lx * f, a[1] + ly * f);
        c!.closePath();
        c!.fillStyle = c!.strokeStyle = Math.abs(ny) > Math.abs(nx) ? colors.under : colors.side;
        c!.lineWidth = 0.6;
        c!.fill();
        c!.stroke();
        if (!edge) return;
        c!.strokeStyle = colors.ink;
        c!.lineWidth = 2;
        c!.beginPath();
        c!.moveTo(a[0] + lx * n, a[1] + ly * n);
        c!.lineTo(a[0] + lx * f, a[1] + ly * f);
        c!.stroke();
      });
  }

  function paintFront({ rings, lift }: Block) {
    c!.beginPath();
    for (const ring of rings) {
      ring.forEach(([x, y], i) => c![i ? "lineTo" : "moveTo"](x + lean.x * (1 - lift), y + lean.y * (1 - lift)));
      c!.closePath();
    }
    c!.fillStyle = colors.front;
    c!.strokeStyle = colors.ink;
    c!.lineWidth = 2.4;
    c!.fill("evenodd");
    c!.stroke();
  }

  function draw() {
    c!.clearRect(0, 0, width + NAME_ROOM * 2, height + NAME_ROOM * 2);
    const shown = blocks.filter((block) => block.lift > 0);
    const high = shown.filter((block) => block.lift > 1.001);
    paintWalls(shown.flatMap(({ walls, lift }) => walls.map((wall) => ({ wall, from: 0, to: Math.min(lift, 1) }))));
    shown.filter((block) => !high.includes(block)).forEach(paintFront);
    // Letters that stand out beyond the row cover their neighbours.
    paintWalls(high.flatMap(({ walls, lift }) => walls.map((wall) => ({ wall, from: 1, to: lift }))));
    high.forEach(paintFront);
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min((now - before) / 1000 || 0.016, 0.05);
    before = now;
    let moving = false;

    const follow = 1 - Math.exp(-dt * 7);
    lean.x += (lean.tx - lean.x) * follow;
    lean.y += (lean.ty - lean.y) * follow;
    if (Math.hypot(lean.tx - lean.x, lean.ty - lean.y) > 0.05) moving = true;

    blocks.forEach((block, i) => {
      if (block.delay > 0) {
        block.delay -= dt;
        moving = true;
        return;
      }
      const rest = i === hovered ? 1.4 : 1;
      block.velocity += (rest - block.lift) * 170 * dt;
      block.velocity *= Math.exp(-dt * 15);
      block.lift = Math.max(0.02, block.lift + block.velocity * dt);
      if (Math.abs(rest - block.lift) + Math.abs(block.velocity) * 0.05 > 0.004) moving = true;
      else {
        block.lift = rest;
        block.velocity = 0;
      }
    });
    draw();
    if (moving) wake();
  }
  function wake() {
    if (!raf && risen && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function measure() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    unit = canvas!.clientWidth / (width + NAME_ROOM * 2);
    canvas!.width = Math.round(canvas!.clientWidth * dpr);
    canvas!.height = Math.round(canvas!.clientHeight * dpr);
    c!.setTransform(unit * dpr, 0, 0, unit * dpr, 0, 0);
    c!.lineJoin = c!.lineCap = "round";
    draw();
  }

  const letterAt = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    const x = (e.clientX - box.left) / unit;
    return blocks.findIndex(({ x0, x1 }) => x >= x0 && x <= x1);
  };
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!onScreen || e.pointerType !== "mouse") return;
      const box = canvas.getBoundingClientRect();
      const share = (v: number) => Math.min(1, Math.max(-1, v));
      lean.tx = share((e.clientX - box.left - box.width / 2) / (box.width / 2)) * REACH;
      lean.ty = share((e.clientY - box.top - box.height / 2) / box.height) * REACH;
      hovered = e.target === canvas ? letterAt(e) : -1;
      wake();
    },
    { passive: true },
  );
  document.documentElement.addEventListener("pointerleave", () => {
    [lean.tx, lean.ty] = REST;
    hovered = -1;
    wake();
  });
  canvas.addEventListener("pointerdown", (e) => {
    const block = blocks[letterAt(e)];
    if (block) block.velocity = -26;
    wake();
  });

  document.addEventListener("visibilitychange", wake);
  new ResizeObserver(measure).observe(canvas);
  new IntersectionObserver(
    ([entry]) => {
      onScreen = entry.isIntersecting;
      if (entry.intersectionRatio > 0.4) risen = true;
      before = performance.now();
      wake();
    },
    { threshold: [0, 0.45] },
  ).observe(canvas);
  new MutationObserver(() => {
    readColors();
    draw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  readColors();
  measure();
  host.classList.add("is-live");
}

function buildWalls(ring: Point[], side: number): Wall[] {
  const n = ring.length;
  return ring.map((a, i) => {
    const b = ring[(i + 1) % n];
    const z = ring[(i + n - 1) % n];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const turn = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(a[1] - z[1], a[0] - z[0]);
    const bend = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    return { a, b, nx: ((b[1] - a[1]) / length) * side, ny: ((a[0] - b[0]) / length) * side, edge: bend > 0.5 };
  });
}

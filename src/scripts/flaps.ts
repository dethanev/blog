// Now page: a split-flap board like the ones in old stations, on a 2D canvas.
// Every cell holds one character. Passing the pointer over the board ruffles
// the flaps, a press sends a wave across all of them, and the clock is real.

type Cell = {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string; // CSS colour variable of a label cell, "" for a plain one
  text: string;
  /** Characters still to come; the cell shows `text` before the first turn. */
  queue: string[];
  start: number;
};
type Row = { label: string; name: string; parts: string[] };

const TURN = 74; // ms for one flap to fall
const WIDE_COLS = 21; // label 4, a gap, text 16
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit" });

export function initFlaps() {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-flaps]");
  const clockCanvas = document.querySelector<HTMLCanvasElement>("[data-flaps-clock]");
  if (!canvas || !clockCanvas) return;

  const rows: Row[] = JSON.parse(canvas.dataset.flaps!);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pool = [...new Set(rows.flatMap((row) => [...row.parts.join("").replace(/\s/g, "")]))];
  const digits = [..."0123456789"];

  const board = createBoard(canvas, pool, reduced, (width) => {
    const wide = width >= 560;
    const cells: Omit<Cell, "queue" | "start">[] = [];
    const cols = wide ? WIDE_COLS : 8;
    const gap = wide ? 5 : 4;
    const w = (width - gap * (cols - 1)) / cols;
    const h = wide ? w * 1.42 : w * 1.16;
    let y = 0;
    const put = (text: string, from: number, count: number, label = "") => {
      const chars = [...text];
      for (let i = 0; i < count; i++) {
        cells.push({ x: (from + i) * (w + gap), y, w, h, label, text: chars[i]?.trim() ?? "" });
      }
    };
    for (const { label, name, parts } of rows) {
      put(name, 0, 4, label);
      if (wide) {
        put(parts.join(""), 5, 16);
        y += h + 14;
      } else {
        put("", 4, 4);
        for (const part of parts) {
          y += h + gap;
          put(part, 0, 8);
        }
        y += h + 14;
      }
    }
    return { cells, height: y - 14 };
  });

  const clock = createBoard(clockCanvas, digits, reduced, (width) => {
    const gap = 5;
    const w = (width - gap * 4) / 4.6;
    const h = w * 1.42;
    let x = 0;
    const cells = [...TIME.format(new Date())].map((text) => {
      const cell = { x, y: 0, w: text === ":" ? w * 0.6 : w, h, label: "", text };
      x += cell.w + gap;
      return cell;
    });
    return { cells, height: h };
  });

  const tick = () => {
    clock.set([...TIME.format(new Date())]);
    window.setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
  };

  const at = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top] as const;
  };
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") board.ruffle(...at(e), false);
  });
  canvas.addEventListener("click", (e) => board.ruffle(...at(e as PointerEvent), true));

  // Canvas text does not wait for web fonts by itself.
  const family = getComputedStyle(canvas).fontFamily;
  document.fonts
    .load(`800 40px ${family}`, "Python 0123456789")
    .catch(() => {})
    .then(() => {
      board.open();
      clock.open();
      tick();
    });
}

function createBoard(
  canvas: HTMLCanvasElement,
  pool: string[],
  reduced: MediaQueryList,
  layout: (width: number) => { cells: Omit<Cell, "queue" | "start">[]; height: number },
) {
  const ctx = canvas.getContext("2d")!;
  let cells: Cell[] = [];
  let faces = new Map<string, HTMLCanvasElement>();
  let dpr = 1;
  let opened = false;
  let raf = 0;

  const random = () => pool[Math.floor(Math.random() * pool.length)];

  // One closed flap card with its character, drawn once and then reused.
  function face(cell: Cell, text: string) {
    const key = `${cell.label}|${cell.w.toFixed(1)}|${text}`;
    const known = faces.get(key);
    if (known) return known;
    const style = getComputedStyle(canvas);
    const art = document.createElement("canvas");
    art.width = Math.ceil(cell.w * dpr);
    art.height = Math.ceil(cell.h * dpr);
    const c = art.getContext("2d")!;
    c.scale(dpr, dpr);
    c.beginPath();
    c.roundRect(0, 0, cell.w, cell.h, Math.min(7, cell.w * 0.1));
    c.clip();
    c.fillStyle = cell.label ? style.getPropertyValue(cell.label).trim() : "#24242c";
    c.fillRect(0, 0, cell.w, cell.h);
    // The upper flap catches a little less light than the lower one.
    c.fillStyle = "rgb(0 0 0 / 0.16)";
    c.fillRect(0, 0, cell.w, cell.h / 2);
    c.fillStyle = cell.label ? style.getPropertyValue("--color-ink").trim() : style.getPropertyValue("--color-bg").trim();
    const size = Math.min(cell.w * 0.78, cell.h * 0.6);
    c.font = `800 ${size}px ${style.fontFamily}`;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    // A little low, so the slit does not strike out characters like 一.
    c.fillText(text, cell.w / 2, cell.h / 2 + size * 0.36 + cell.h * 0.035);
    faces.set(key, art);
    return art;
  }

  /** Draws one cell and returns whether it is still turning. */
  function paint(cell: Cell, now: number) {
    const { x, y, w, h } = cell;
    let t = (now - cell.start) / TURN;
    while (cell.queue.length && t >= 1) {
      cell.text = cell.queue.shift()!;
      cell.start += TURN;
      t -= 1;
    }
    const half = (art: HTMLCanvasElement, lower: boolean, squash = 1) => {
      const cut = Math.round(art.height / 2);
      const [sy, sh] = lower ? [cut, art.height - cut] : [0, cut];
      const dh = (h / 2) * squash;
      ctx.drawImage(art, 0, sy, art.width, sh, x, lower ? y + h / 2 : y + h / 2 - dh, w, dh);
    };
    ctx.clearRect(x - 0.5, y - 0.5, w + 1, h + 1);
    const current = face(cell, cell.text);
    if (cell.queue.length && t > 0) {
      const next = face(cell, cell.queue[0]);
      half(next, false);
      half(current, true);
      // Gravity: the flap starts slowly and slaps down.
      const turn = Math.pow(t, 1.5) * Math.PI;
      const squash = Math.abs(Math.cos(turn));
      const falling = turn < Math.PI / 2;
      half(falling ? current : next, !falling, squash);
      ctx.fillStyle = `rgb(0 0 0 / ${(0.45 * (1 - squash)).toFixed(3)})`;
      ctx.fillRect(x, falling ? y + (h / 2) * (1 - squash) : y + h / 2, w, (h / 2) * squash);
    } else {
      half(current, false);
      half(current, true);
    }
    // The slit between the flaps and the pins that hold them.
    const slit = Math.max(1, h * 0.014);
    ctx.fillStyle = "rgb(8 8 11 / 0.5)";
    ctx.fillRect(x, y + h / 2 - slit / 2, w, slit);
    ctx.fillStyle = "#08080b";
    const pin = Math.max(1, w * 0.032);
    ctx.fillRect(x, y + h / 2 - pin * 1.5, pin, pin * 3);
    ctx.fillRect(x + w - pin, y + h / 2 - pin * 1.5, pin, pin * 3);
    return cell.queue.length > 0;
  }

  function frame() {
    raf = 0;
    const now = performance.now();
    let turning = false;
    for (const cell of cells) if (cell.queue.length && paint(cell, now)) turning = true;
    if (turning) wake();
  }
  function wake() {
    if (!raf) raf = requestAnimationFrame(frame);
  }
  /** Turns a cell through a few random characters to `text`. */
  function send(cell: Cell, text: string, turns: number, delay: number) {
    if (reduced.matches) {
      cell.text = text;
      cell.queue = [];
      paint(cell, performance.now());
      return;
    }
    cell.queue = [...Array.from({ length: turns }, random), text];
    cell.start = performance.now() + delay;
    wake();
  }

  function measure() {
    const width = canvas.clientWidth;
    if (!width) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    faces = new Map();
    const plan = layout(width);
    cells = plan.cells.map((cell) => ({ ...cell, text: opened ? cell.text : "", queue: [], start: 0 }));
    canvas.style.height = `${plan.height}px`;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(plan.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const now = performance.now();
    cells.forEach((cell) => paint(cell, now));
  }

  measure();
  let width = canvas.clientWidth;
  new ResizeObserver(() => {
    if (canvas.clientWidth === width) return;
    width = canvas.clientWidth;
    measure();
  }).observe(canvas);
  new MutationObserver(measure).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  return {
    /** First show: everything rattles into place from left to right. */
    open() {
      faces = new Map();
      opened = true;
      const goal = layout(canvas.clientWidth).cells;
      cells.forEach((cell, i) => {
        send(cell, goal[i].text, goal[i].text ? 5 + Math.floor(Math.random() * 5) : 2, cell.x * 0.7 + cell.y * 0.5);
      });
    },
    set(texts: string[]) {
      cells.forEach((cell, i) => {
        const goal = cell.queue.at(-1) ?? cell.text;
        if (goal !== texts[i]) send(cell, texts[i], 0, 0);
      });
    },
    ruffle(px: number, py: number, wave: boolean) {
      if (reduced.matches || !opened) return;
      for (const cell of cells) {
        if (cell.queue.length) continue;
        const away = Math.hypot(cell.x + cell.w / 2 - px, cell.y + cell.h / 2 - py);
        if (wave) send(cell, cell.text, 3, away * 0.9);
        else if (away < cell.h * 0.8) send(cell, cell.text, 1, away * 0.8);
      }
    },
  };
}

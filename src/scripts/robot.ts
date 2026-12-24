// Draws the mascot as solid blocks, shaded like the letters of the name, with a
// dot-matrix screen for a face. ~/scripts/mascot.ts decides what it does; this
// file knows how it looks and moves. Parallel projection: x right, y down, z
// toward the viewer, in units of 1/100 of the robot's width.

export type Mood = "idle" | "happy" | "wow" | "dizzy" | "love" | "sleep" | "lost";
export type Act = "wave" | "jump" | "spin" | "search" | "cheer";

type Vec = [number, number, number];
type Flat = [number, number];
type Turn = { yaw: number; pitch: number; at: Vec };
type Box = { at: Vec; size: Vec; r: number; front: string; side?: string };

// The canvas reaches past the button on every side: room for jumps and flames.
const VIEW = { x: -40, y: -50, w: 180, h: 210 };
const REST = { yaw: -0.42, pitch: 0.16 };
const FEET = 111;
const HEAD: Box = { at: [49, 46, 0], size: [70, 54, 38], r: 9, front: "yellow" };
const TORSO: Box = { at: [49, 89, 0], size: [36, 24, 22], r: 5, front: "pink" };
const COLS = 14;
const ROWS = 10;
const DOT = 3.7;

const FACES: Record<Mood | "blink", string[]> = {
  idle: ["", "", "...##....##...", "...##....##...", "...##....##...", "...##....##...", "", ".....#..#.....", "......##......"],
  blink: ["", "", "", "", "", "..####..####..", "", ".....#..#.....", "......##......"],
  happy: ["", "", "...#......#...", "..#.#....#.#..", ".#...#..#...#.", "", "....######....", "....######....", ".....####....."],
  wow: ["", "..####..####..", "..#..#..#..#..", "..#..#..#..#..", "..####..####..", "", "......##......", ".....#..#.....", "......##......"],
  dizzy: ["", "..#..#..#..#..", "...##....##...", "...##....##...", "..#..#..#..#..", "", "", "...##..##..#..", "..#..##..##..."],
  love: ["", ".##.##..##.##.", ".#####..#####.", "..###....###..", "...#......#...", "", "....#....#....", ".....####....."],
  sleep: ["..........###.", "...........#..", "..........###.", "", ".####....####.", "", "", "......##......"],
  lost: [".###.....###..", "....#.......#.", "..##......##..", "..#.......#...", "", "..#.......#...", "", ".....####.....", "....#....#...."],
};

const ease = (t: number) => t * t * (3 - 2 * t);
const wave = (t: number, times: number) => Math.sin(t * Math.PI * 2 * times);
const clamp = (v: number, reach: number) => Math.min(reach, Math.max(-reach, v));

export function createRobot(canvas: HTMLCanvasElement, still: boolean) {
  const c = canvas.getContext("2d")!;
  const dots = new Float32Array(COLS * ROWS);
  let paint: Record<string, string> = {};
  let mood: Mood = "idle";
  let act: { name: Act; time: number } | null = null;
  let raf = 0;
  let before = 0;
  let blink = 0;
  let clock = 0;

  // Where the head is asked to look, and the springs that get it there.
  const aim = { ...REST };
  const pose = { ...REST };
  const antenna = { bend: 0, velocity: 0 };
  // Set from outside while the robot is carried or flying.
  const drive = { roll: 0, jets: 0, dangle: 0 };
  const now = { roll: 0, jets: 0, dangle: 0 };

  function readColors() {
    const css = getComputedStyle(canvas);
    const get = (name: string) => css.getPropertyValue(name).trim();
    paint = {
      yellow: get("--accent-yellow"), pink: get("--accent-pink"), paper: get("--paper"), ink: get("--ink"),
      side: get("--block-side"), under: get("--block-under"), lime: "#c6f25a", heart: "#ff7ba0", glass: "#15151d",
    };
  }

  const project = ([x, y, z]: Vec, { yaw, pitch, at }: Turn): Vec => {
    const [dx, dy, dz] = [x - at[0], y - at[1], z - at[2]];
    const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
    const near = dz * cy - dx * sy;
    return [at[0] + dx * cy + dz * sy, at[1] + dy * cp + near * sp, near * cp - dy * sp];
  };

  function trace(points: (Vec | Flat)[]) {
    c.beginPath();
    points.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x, y));
    c.closePath();
  }

  /** A rounded slab. Returns whether its printed front faces the viewer. */
  function drawBox({ at, size: [w, h, d], r, front, side = "side" }: Box, turn: Turn) {
    const ring: Flat[] = [];
    for (const [i, [sx, sy]] of ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as Flat[]).entries()) {
      for (let k = 0; k <= 5; k++) {
        const a = -Math.PI / 2 + ((i + k / 5) * Math.PI) / 2;
        ring.push([at[0] + sx * (w / 2 - r) + Math.cos(a) * r, at[1] + sy * (h / 2 - r) + Math.sin(a) * r]);
      }
    }
    const near = ring.map(([x, y]) => project([x, y, at[2] + d / 2], turn));
    const far = ring.map(([x, y]) => project([x, y, at[2] - d / 2], turn));
    const facing = Math.cos(turn.yaw) * Math.cos(turn.pitch) > 0;
    const cap = facing ? near : far;
    const walls = ring.flatMap((a, i) => {
      const j = (i + 1) % ring.length;
      const quad = [near[i], near[j], far[j], far[i]];
      const area = quad.reduce((sum, [x, y], k) => sum + x * quad[(k + 1) % 4][1] - quad[(k + 1) % 4][0] * y, 0);
      if (area > -0.01) return [];
      const flat = Math.abs(ring[j][0] - a[0]) > Math.abs(ring[j][1] - a[1]);
      return [{ quad, tone: flat ? paint.under : paint[side] }];
    });

    // One heavy outline around the whole solid, then its faces on top.
    c.strokeStyle = paint.ink;
    c.lineWidth = 6.4;
    for (const shape of [cap, ...walls.map((wall) => wall.quad)]) {
      trace(shape);
      c.stroke();
    }
    for (const { quad, tone } of walls) {
      trace(quad);
      c.fillStyle = c.strokeStyle = tone;
      c.lineWidth = 0.5;
      c.fill();
      c.stroke();
    }
    trace(cap);
    c.fillStyle = facing ? paint[front] : paint.side;
    c.fill();
    c.strokeStyle = paint.ink;
    c.lineWidth = 2.6;
    c.stroke();
    return facing;
  }

  /** Draws flat artwork on the front of a box, `x`/`y` from its middle. */
  function onFront({ at, size }: Box, turn: Turn, draw: () => void) {
    const z = at[2] + size[2] / 2;
    const [ox, oy] = project([at[0], at[1], z], turn);
    const [ax, ay] = project([at[0] + 1, at[1], z], turn);
    const [bx, by] = project([at[0], at[1] + 1, z], turn);
    c.save();
    c.transform(ax - ox, ay - oy, bx - ox, by - oy, ox, oy);
    draw();
    c.restore();
  }

  function rounded(x: number, y: number, w: number, h: number, r: number) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
  }

  function drawFace() {
    rounded(-28, -20.5, 56, 41, 4);
    c.fillStyle = paint.glass;
    c.strokeStyle = paint.ink;
    c.lineWidth = 2.6;
    c.fill();
    c.stroke();
    c.fillStyle = mood === "love" ? paint.heart : paint.lime;
    dots.forEach((light, i) => {
      const x = ((i % COLS) - (COLS - 1) / 2) * DOT;
      const y = (Math.floor(i / COLS) - (ROWS - 1) / 2) * DOT;
      const size = DOT * (0.62 + 0.3 * light);
      c.globalAlpha = 0.09 + 0.91 * light;
      c.fillRect(x - size / 2, y - size / 2, size, size);
    });
    c.globalAlpha = 1;
  }

  function limb(from: Vec, to: Vec) {
    c.strokeStyle = paint.ink;
    c.lineWidth = 3.6;
    c.beginPath();
    c.moveTo(from[0], from[1]);
    c.lineTo(to[0], to[1]);
    c.stroke();
  }
  function ball([x, y]: Vec, r: number, fill: string) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.strokeStyle = paint.ink;
    c.lineWidth = 2.8;
    c.fill();
    c.stroke();
  }

  function draw() {
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.restore();

    // What the current act adds to the pose.
    let [hop, squash, spin, sway, left, right] = [0, 0, 0, 0, 0, 0];
    if (act) {
      const length = LENGTH[act.name];
      const t = Math.min(1, act.time / length);
      const jump = (u: number) => {
        hop = Math.sin(Math.min(1, Math.max(0, (u - 0.15) / 0.65)) * Math.PI) * 26;
        squash = u < 0.15 ? wave(u / 0.3, 1) * 0.12 : u > 0.8 ? Math.sin(((u - 0.8) / 0.2) * Math.PI) * 0.1 : -0.04;
      };
      if (act.name === "wave") right = 1.95 * Math.min(1, t * 6, (1 - t) * 6) + wave(t, 4) * 0.35 * Math.min(1, (1 - t) * 6);
      if (act.name === "jump") jump(t);
      if (act.name === "spin") {
        spin = ease(t) * Math.PI * 2;
        hop = Math.sin(t * Math.PI) * 12;
      }
      if (act.name === "search") sway = wave(t, 1.5) * 0.7 * (1 - t);
      if (act.name === "cheer") {
        jump((t * 2) % 1);
        left = right = 2.1 * Math.min(1, t * 8, (1 - t) * 8) + wave(t, 5) * 0.2;
      }
    }
    if (mood === "lost" && !still) sway += Math.sin(clock * 2.2) * 0.45;
    const flying = Math.max(now.jets, act && hop > 4 ? 0.7 : 0);
    left += now.dangle * 1.9 + now.jets * 0.45;
    right += now.dangle * 1.9 + now.jets * 0.45;

    const head: Turn = { yaw: pose.yaw + spin + sway, pitch: pose.pitch, at: [49, 60, 0] };
    const body: Turn = { yaw: pose.yaw * 0.55 + spin + sway * 0.3, pitch: pose.pitch * 0.7, at: [49, 89, 0] };

    c.save();
    c.translate(49, 60 - hop);
    c.rotate(now.roll);
    c.translate(-49, -60);
    c.translate(49, FEET);
    c.scale(1 + squash, 1 - squash);
    c.translate(-49, -FEET);

    const feet = [-9, 9].map((dx): Box => ({ at: [49 + dx, 104, 0], size: [10, 14, 12], r: 2.5, front: "paper" }));
    if (flying > 0.02) for (const foot of feet) drawFlame(project([foot.at[0], 111, 0], body), flying);

    const parts: { z: number; draw: () => void }[] = [{ z: 0, draw: () => drawBox(TORSO, body) && onFront(TORSO, body, drawChest) }];
    for (const foot of feet) parts.push({ z: -20, draw: () => drawBox(foot, body) });
    for (const [side, lift] of [[-1, left], [1, right]]) {
      const swing = 0.72 + lift;
      const shoulder: Vec = [49 + side * 18, 83, 0];
      const hand: Vec = [shoulder[0] + side * Math.sin(swing) * 18, 83 + Math.cos(swing) * 18, 3];
      const [from, to] = [project(shoulder, body), project(hand, body)];
      parts.push({ z: to[2], draw: () => (limb(from, to), ball(to, 5, paint.paper)) });
    }
    parts.sort((p, q) => p.z - q.z).forEach((part) => part.draw());

    // Head: the far ear, the antenna, the head itself, the near ear.
    const ears = [-1, 1]
      .map((side): Box => ({ at: [49 + side * 38, 47, 0], size: [7, 20, 18], r: 2.5, front: "pink", side: "pink" }))
      .map((box) => ({ box, z: project(box.at, head)[2] }))
      .sort((p, q) => p.z - q.z);
    drawBox(ears[0].box, head);
    const root = project([49, 20, 0], head);
    const tip: Vec = [root[0] + Math.sin(antenna.bend) * 15, root[1] - Math.cos(antenna.bend) * 15, 0];
    c.strokeStyle = paint.ink;
    c.lineWidth = 3.6;
    c.beginPath();
    c.moveTo(root[0], root[1]);
    c.quadraticCurveTo(root[0], root[1] - 9, tip[0], tip[1]);
    c.stroke();
    ball(tip, 4.6, paint.pink);
    if (drawBox(HEAD, head)) onFront(HEAD, head, drawFace);
    drawBox(ears[1].box, head);
    c.restore();
  }

  function drawChest() {
    c.fillStyle = paint.paper;
    c.strokeStyle = paint.ink;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(-7.5, 0, 3, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    rounded(0, -2.2, 12, 4.4, 1);
    c.fill();
    c.stroke();
  }

  function drawFlame([x, y]: Vec, power: number) {
    const length = (20 + 5 * Math.sin(clock * 47 + x)) * power;
    for (const [w, l, fill] of [[5.5, length, paint.pink], [2.6, length * 0.55, paint.yellow]] as const) {
      c.beginPath();
      c.moveTo(x - w, y);
      c.quadraticCurveTo(x - w, y + l * 0.5, x, y + l);
      c.quadraticCurveTo(x + w, y + l * 0.5, x + w, y);
      c.closePath();
      c.fillStyle = fill;
      c.fill();
      if (fill !== paint.pink) continue;
      c.strokeStyle = paint.ink;
      c.lineWidth = 2.4;
      c.stroke();
    }
  }

  function lightUp(speed: number) {
    const face = FACES[blink > 0 && mood === "idle" ? "blink" : mood];
    // An idle robot also moves its eyes, one dot at a time.
    const shift = mood === "idle" ? Math.round(clamp((pose.yaw - REST.yaw) * 2.4, 1)) : 0;
    let changing = false;
    dots.forEach((light, i) => {
      const row = Math.floor(i / COLS);
      const lit = face[row]?.[(i % COLS) - (row < 6 ? shift : 0)] === "#" ? 1 : 0;
      dots[i] += (lit - light) * speed;
      if (Math.abs(lit - dots[i]) > 0.01) changing = true;
      else dots[i] = lit;
    });
    return changing;
  }

  function frame(time: number) {
    raf = 0;
    const dt = Math.min((time - before) / 1000 || 0.016, 0.04);
    before = time;
    clock += dt;
    blink = Math.max(0, blink - dt);

    const follow = 1 - Math.exp(-dt * 9);
    const turned = (aim.yaw - pose.yaw) * follow;
    pose.yaw += turned;
    pose.pitch += (aim.pitch - pose.pitch) * follow;
    let moving = Math.abs(aim.yaw - pose.yaw) + Math.abs(aim.pitch - pose.pitch) > 0.002;
    const catchUp = 1 - Math.exp(-dt * 14);
    for (const key of ["roll", "jets", "dangle"] as const) {
      now[key] += (drive[key] - now[key]) * catchUp;
      if (Math.abs(drive[key] - now[key]) > 0.003) moving = true;
      else now[key] = drive[key];
    }
    if (act) {
      act.time += dt;
      if (act.time >= LENGTH[act.name]) act = null;
      moving = true;
    }
    antenna.velocity += -antenna.bend * 260 * dt - turned * 9 - (drive.roll - now.roll) * 60 * dt;
    if (act) antenna.velocity += Math.sin(act.time * 24) * 26 * dt;
    antenna.velocity *= Math.exp(-dt * 5);
    antenna.bend = clamp(antenna.bend + antenna.velocity * dt, 1.1);
    if (Math.abs(antenna.bend) + Math.abs(antenna.velocity) * 0.05 > 0.004) moving = true;

    if (lightUp(1 - Math.exp(-dt * 22))) moving = true;
    draw();
    if (moving || blink > 0 || now.jets > 0 || mood === "lost") wake();
  }
  function wake() {
    if (still) {
      lightUp(1);
      draw();
    } else if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function measure() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!canvas.clientWidth) return; // folded away
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    const unit = canvas.width / VIEW.w;
    c.setTransform(unit, 0, 0, unit, -VIEW.x * unit, -VIEW.y * unit);
    c.lineJoin = c.lineCap = "round";
    draw();
  }

  readColors();
  lightUp(1);
  new ResizeObserver(measure).observe(canvas);
  document.addEventListener("visibilitychange", wake);
  if (!still) {
    window.setInterval(() => {
      blink = 0.13;
      wake();
    }, 4200);
  }

  return {
    drive,
    wake,
    setMood(next: Mood) {
      mood = next;
      wake();
    },
    act(name: Act) {
      if (still) return;
      act = { name, time: 0 };
      wake();
    },
    /** Turns the head: -1 to 1 on both axes, or back to rest. */
    look(x?: number, y?: number) {
      aim.yaw = x === undefined ? REST.yaw : clamp(x, 1) * 0.62;
      aim.pitch = y === undefined ? REST.pitch : 0.08 + clamp(y, 1) * 0.42;
      wake();
    },
    repaint() {
      readColors();
      draw();
    },
  };
}

const LENGTH: Record<Act, number> = { wave: 1.5, jump: 0.7, spin: 0.9, search: 1, cheer: 1.4 };

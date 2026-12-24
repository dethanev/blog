// Projects page: scrolling turns one CSS 3D phone a full revolution per project.
// The next scene is wiped in from the right; its edge passes behind the phone
// exactly when the back faces the visitor, which is also when the app changes.

const REST_YAW = -28; // degrees; keeps a side of the phone in view at rest

const clamp = (v: number, from: number, to: number) => Math.min(to, Math.max(from, v));
const smooth = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

export function initPhone() {
  const track = document.querySelector<HTMLElement>("[data-phone-track]");
  const space = track?.querySelector<HTMLElement>("[data-phone-space]");
  const phone = track?.querySelector<HTMLElement>("[data-phone]");
  const edge = track?.querySelector<HTMLElement>("[data-phone-edge]");
  if (!track || !space || !phone || !edge) return;

  const scenes = Array.from(track.querySelectorAll<HTMLElement>("[data-scene]"));
  const screens = Array.from(track.querySelectorAll<HTMLElement>("[data-screen]"));
  const glare = track.querySelector<HTMLElement>("[data-glare]");
  const last = scenes.length - 1;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  let width = 0;
  let centre = 0.5; // where the phone stands, as a share of the width
  let progress = 0; // 0 at the opening scene, 1 at the first project, ...
  let shown = 0;
  let onScreen = true;
  let raf = 0;
  let before = 0;

  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  const spin = { angle: 0, velocity: 0, home: 0, held: false, x: 0, at: 0 };

  function scrolled() {
    const box = track!.getBoundingClientRect();
    const room = box.height - window.innerHeight;
    const at = room > 0 ? clamp(-box.top / room, 0, 1) * last : 0;
    return reduced.matches ? Math.round(at) : at;
  }

  function draw() {
    const from = Math.min(Math.floor(progress), last - 1);
    const part = progress - from;
    // Scenes hold still around each stop. The small linear share keeps the
    // phone answering every bit of scroll in between.
    const wipe = smooth(0.18, 0.82, part);
    const turn = 0.06 * part + 0.94 * wipe;

    const rest = REST_YAW * Math.cos(Math.PI * turn) ** 2;
    const yaw = rest - 360 * turn + look.x * 12 + spin.angle;
    phone!.style.transform = `rotateX(${(-5 - look.y * 7).toFixed(2)}deg) rotateY(${yaw.toFixed(2)}deg)`;
    // Reflections move against the turn.
    const facing = Math.sin((yaw * Math.PI) / 180);
    if (glare) glare.style.transform = `translateX(${(-facing * 52).toFixed(2)}%)`;

    const now = turn < 0.5 ? from : from + 1;
    if (now !== shown) {
      shown = now;
      screens.forEach((screen) => screen.classList.toggle("is-shown", Number(screen.dataset.screen) === now));
    }

    // The wipe runs from the right edge to the left one and is at the phone
    // halfway. Unlike the turn it has no linear share: it is gone at rest.
    const bend = 4 * centre - 2;
    const x = 1 - wipe + bend * wipe * (1 - wipe);
    scenes.forEach((scene, i) => {
      if (i === 0) return;
      const open = i <= from ? 0 : i === from + 1 ? x : 1;
      scene.style.clipPath = open <= 0 ? "none" : `inset(0 0 0 ${(open * 100).toFixed(3)}%)`;
      const copy = scene.firstElementChild as HTMLElement;
      copy.style.transform = open > 0 && open < 1 ? `translateX(${(open * 9).toFixed(3)}vw)` : "";
    });
    edge!.style.transform = `translateX(${wipe > 0 && wipe < 1 ? (x * width - 2).toFixed(1) : -10}px)`;
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min((now - before) / 1000 || 0.016, 0.05);
    before = now;
    let moving = false;

    const target = scrolled();
    progress += (target - progress) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 14));
    if (Math.abs(target - progress) > 0.0004) moving = true;
    else progress = target;

    const follow = 1 - Math.exp(-dt * 6);
    look.x += (look.tx - look.x) * follow;
    look.y += (look.ty - look.y) * follow;
    if (Math.hypot(look.tx - look.x, look.ty - look.y) > 0.002) moving = true;

    if (!spin.held && (spin.angle || spin.velocity)) {
      // Let go: coast, then settle on the full turn picked at release.
      spin.velocity += (spin.home - spin.angle) * 30 * dt;
      spin.velocity *= Math.exp(-dt * 7.5);
      spin.angle += spin.velocity * dt;
      if (Math.abs(spin.home - spin.angle) + Math.abs(spin.velocity) * 0.1 > 0.05) moving = true;
      else spin.angle = spin.velocity = 0;
    }

    draw();
    if (moving) wake();
  }

  function wake() {
    if (!raf && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function measure() {
    width = track!.clientWidth;
    centre = space!.offsetLeft / width;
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

  // Grab the phone and give it a spin.
  phone.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    phone.setPointerCapture(e.pointerId);
    spin.held = true;
    spin.x = e.clientX;
    spin.at = e.timeStamp;
    spin.velocity = 0;
  });
  phone.addEventListener("pointermove", (e) => {
    if (!spin.held) return;
    const moved = (e.clientX - spin.x) * 0.55;
    const dt = Math.max(e.timeStamp - spin.at, 1) / 1000;
    spin.angle += moved;
    spin.velocity = clamp(spin.velocity * 0.6 + (moved / dt) * 0.4, -1600, 1600);
    spin.x = e.clientX;
    spin.at = e.timeStamp;
    wake();
  });
  const release = (e: PointerEvent) => {
    if (!spin.held) return;
    spin.held = false;
    // Held still before letting go: nothing to coast on.
    if (reduced.matches || e.timeStamp - spin.at > 90) spin.velocity = 0;
    if (reduced.matches) spin.angle = 0;
    // Picked once: a target that kept following the velocity would feed it.
    spin.home = Math.round((spin.angle + spin.velocity * 0.18) / 360) * 360;
    wake();
  };
  phone.addEventListener("pointerup", release);
  phone.addEventListener("pointercancel", release);

  // Tabbing to a link brings its scene up.
  track.addEventListener("focusin", (e) => {
    const i = scenes.findIndex((scene) => scene.contains(e.target as Node));
    if (i < 0 || i === Math.round(scrolled())) return;
    const box = track.getBoundingClientRect();
    const top = window.scrollY + box.top + ((box.height - window.innerHeight) * i) / last;
    window.scrollTo({ top, behavior: "instant" });
  });

  new ResizeObserver(measure).observe(track);
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    before = performance.now();
    wake();
  }).observe(track);

  progress = scrolled();
  measure();
}

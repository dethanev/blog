import { spawnConfetti } from "./interactions";
import { createRobot, type Act, type Mood } from "./robot";

const STORAGE_KEY = "dethanev:mascot:v1";

function readCollapsed() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

function writeCollapsed(collapsed: boolean) {
  try {
    if (collapsed) window.localStorage.setItem(STORAGE_KEY, "collapsed");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Collapsing still works for this page when storage is unavailable.
  }
}

export function initMascot() {
  const dock = document.querySelector<HTMLElement>("[data-mascot-dock]");
  const bot = dock?.querySelector<HTMLButtonElement>("[data-mascot]");
  const bubble = dock?.querySelector<HTMLElement>("[data-mascot-bubble]");
  const canvas = bot?.querySelector("canvas");
  if (!dock || !bot || !bubble || !canvas || dock.dataset.mascotBound === "1") return;
  dock.dataset.mascotBound = "1";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const robot = createRobot(canvas, reduceMotion);
  let baseMood: Mood = document.querySelector("[data-mascot-lost]") ? "lost" : "idle";
  let moodTimer: number | undefined;
  let bubbleTimer: number | undefined;

  const setMood = (mood: Mood) => {
    robot.setMood(mood);
  };
  let flashing = false;
  const flashMood = (mood: Mood, ms = 1200) => {
    window.clearTimeout(moodTimer);
    flashing = true;
    setMood(mood);
    moodTimer = window.setTimeout(() => {
      flashing = false;
      setMood(baseMood);
    }, ms);
  };
  const setBaseMood = (mood: Mood) => {
    baseMood = mood;
    if (!flashing) setMood(mood);
  };
  const act = (name: Act) => {
    if (reduceMotion) return;
    robot.act(name);
    bot.dataset.act = name; // on phones it steps out from the edge meanwhile
    window.setTimeout(() => {
      if (bot.dataset.act === name) delete bot.dataset.act;
    }, 1600);
  };
  const say = (text: string, ms = 1800) => {
    window.clearTimeout(bubbleTimer);
    bubble.textContent = text;
    bubble.classList.add("is-on");
    bubbleTimer = window.setTimeout(() => bubble.classList.remove("is-on"), ms);
  };
  const confettiFromBot = (count: number) => {
    if (reduceMotion) return;
    const rect = bot.getBoundingClientRect();
    void spawnConfetti(rect.left + rect.width / 2, rect.top + rect.height * 0.3, count);
  };

  setMood(baseMood);

  // Collapse / reopen
  const applyCollapsed = (collapsed: boolean) => {
    dock.toggleAttribute("data-collapsed", collapsed);
  };
  applyCollapsed(readCollapsed());
  dock.querySelector("[data-mascot-close]")?.addEventListener("click", () => {
    applyCollapsed(true);
    writeCollapsed(true);
  });
  dock.querySelector("[data-mascot-reopen]")?.addEventListener("click", () => {
    applyCollapsed(false);
    writeCollapsed(false);
    act("jump");
    say("我回來了！");
  });

  // Click / Enter on the robot
  const clickLines = ["嗶嗶！", "好癢！", "在寫 code 嗎？", "記得喝水", "Bug 退散！"];
  bot.addEventListener("click", (e) => {
    if (carried && e.detail) return; // the end of a throw, not a click
    if (Math.random() < 0.5) {
      act("jump");
      flashMood("love");
      confettiFromBot(5);
    } else {
      act("spin");
      flashMood("dizzy", 1400);
    }
    say(clickLines[Math.floor(Math.random() * clickLines.length)]);
  });

  // The head follows the mouse
  if (!reduceMotion) {
    let frame = 0;
    window.addEventListener("pointermove", (e) => {
      if (frame || e.pointerType !== "mouse") return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = bot.getBoundingClientRect();
        robot.look((e.clientX - rect.left - rect.width / 2) / 420, (e.clientY - rect.top - rect.height * 0.4) / 420);
      });
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => robot.look());
  }

  // Pick it up and throw it: it bounces off the window and flies back on its jets
  let state: "home" | "held" | "thrown" | "returning" = "home";
  let carried = false;
  const body = { x: 0, y: 0, vx: 0, vy: 0, time: 0 };
  const grab = { x: 0, y: 0, id: -1 };
  let flightFrame = 0;
  let flightBefore = 0;
  const place = () => {
    bot.style.transform = state === "home" ? "" : `translate(${body.x.toFixed(1)}px, ${body.y.toFixed(1)}px)`;
  };
  /** How far the robot can go from its dock before it meets the window's edge. */
  const room = () => ({
    left: -dock.offsetLeft,
    right: window.innerWidth - dock.offsetLeft - dock.offsetWidth,
    top: -dock.offsetTop,
    bottom: window.innerHeight - dock.offsetTop - dock.offsetHeight,
  });
  const fly = (time: number) => {
    const dt = Math.min((time - flightBefore) / 1000 || 0.016, 0.033);
    flightBefore = time;
    body.time += dt;
    if (state === "thrown") {
      const edge = room();
      body.vy += 2600 * dt;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      if (body.x < edge.left || body.x > edge.right) {
        body.x = Math.min(edge.right, Math.max(edge.left, body.x));
        body.vx *= -0.6;
        flashMood("dizzy", 900);
      }
      if (body.y < edge.top || body.y > edge.bottom) {
        body.y = Math.min(edge.bottom, Math.max(edge.top, body.y));
        body.vy *= -0.55;
        body.vx *= 0.8;
      }
      if (body.time > 1.1) {
        state = "returning";
        robot.drive.jets = 1;
        robot.drive.dangle = 0;
        flashMood("happy", 1400);
      }
    } else if (state === "returning") {
      body.vx += (-38 * body.x - 10.5 * body.vx) * dt;
      body.vy += (-38 * body.y - 10.5 * body.vy) * dt;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      if (Math.hypot(body.x, body.y) < 0.6 && Math.hypot(body.vx, body.vy) < 12) {
        state = "home";
        Object.assign(robot.drive, { roll: 0, jets: 0 });
        delete bot.dataset.act;
        updateAway();
      }
    } else {
      // Held still, the speed of the hand dies away.
      body.vx *= Math.exp(-dt * 9);
      body.vy *= Math.exp(-dt * 9);
    }
    if (state !== "home") robot.drive.roll = Math.max(-0.8, Math.min(0.8, body.vx / 1500));
    robot.wake();
    place();
    flightFrame = state === "home" ? 0 : requestAnimationFrame(fly);
  };
  if (!reduceMotion) {
    bot.addEventListener("pointerdown", (e) => {
      carried = false;
      if (e.button || state !== "home") return;
      Object.assign(grab, { x: e.clientX, y: e.clientY, id: e.pointerId });
      bot.setPointerCapture(e.pointerId);
    });
    let last = { x: 0, y: 0, time: 0 };
    bot.addEventListener("pointermove", (e) => {
      if (e.pointerId !== grab.id) return;
      const [x, y] = [e.clientX - grab.x, e.clientY - grab.y];
      if (state === "home") {
        if (Math.hypot(x, y) < 8) return;
        state = "held";
        carried = true;
        window.clearTimeout(moodTimer);
        flashing = true;
        setMood("wow");
        bot.dataset.act = "held";
        robot.drive.dangle = 1;
        last = { x, y, time: e.timeStamp };
        Object.assign(body, { x, y, vx: 0, vy: 0 });
        flightBefore = performance.now();
        flightFrame = requestAnimationFrame(fly);
      }
      const dt = Math.max(1, e.timeStamp - last.time) / 1000;
      body.vx += ((x - last.x) / dt - body.vx) * 0.4;
      body.vy += ((y - last.y) / dt - body.vy) * 0.4;
      last = { x, y, time: e.timeStamp };
      Object.assign(body, { x, y });
    });
    const release = () => {
      grab.id = -1;
      if (state !== "held") return;
      const speed = Math.hypot(body.vx, body.vy);
      const limit = Math.min(1, 2600 / (speed || 1));
      Object.assign(body, { vx: body.vx * limit, vy: body.vy * limit, time: 0 });
      state = "thrown";
      flashMood("wow", 1200);
      if (!flightFrame) flightFrame = requestAnimationFrame(fly);
    };
    bot.addEventListener("pointerup", release);
    bot.addEventListener("pointercancel", release);
  }

  // Page-specific behaviour
  if (document.querySelector("[data-hero]")) {
    window.setTimeout(() => {
      act("wave");
      flashMood("happy", 1600);
      say("嗨！歡迎來玩 👋", 2200);
    }, 1100);
  }

  // Step aside whenever reading text sits under the robot (phones, narrow
  // windows). Offsets ignore its own slide transform, so this measures where
  // it would be, not where it currently is.
  const TEXT = "p, li, dd, dt, blockquote, pre, td, time, h2, h3, [data-mascot-avoid]";
  let awayTicking = false;
  let boostTimer: number | undefined;
  const boost = (leaving: boolean) => {
    const outward = dock.offsetLeft > window.innerWidth / 2 ? 1 : -1;
    Object.assign(robot.drive, { jets: 1, roll: (leaving ? 0.4 : -0.4) * outward });
    robot.wake();
    window.clearTimeout(boostTimer);
    boostTimer = window.setTimeout(() => {
      if (state !== "home") return;
      Object.assign(robot.drive, { jets: 0, roll: 0 });
      robot.wake();
    }, 420);
  };
  const updateAway = () => {
    if (awayTicking) return;
    awayTicking = true;
    requestAnimationFrame(() => {
      awayTicking = false;
      if (state !== "home") return;
      const x = dock.offsetLeft, y = dock.offsetTop, w = dock.offsetWidth, h = dock.offsetHeight;
      const points: [number, number][] = [];
      for (const fx of [0.1, 0.5, 0.9]) for (let fy = 0.05; fy < 1; fy += 0.125) points.push([x + w * fx, y + h * fy]);
      const covers = points.some(([px, py]) =>
        document.elementsFromPoint(px, py).some((el) => !dock.contains(el) && el.matches(TEXT)),
      );
      if (covers !== dock.hasAttribute("data-away") && dock.hasAttribute("data-mascot-ready")) boost(covers);
      dock.toggleAttribute("data-away", covers);
      dock.setAttribute("data-mascot-ready", "");
    });
  };
  window.addEventListener("scroll", updateAway, { passive: true });
  window.addEventListener("resize", updateAway, { passive: true });
  // Books on the blog page move without any scrolling.
  for (const type of ["transitionend", "animationend"]) {
    document.addEventListener(type, (e) => {
      if (e.target instanceof Element && e.target.matches("[data-book]")) updateAway();
    });
  }
  document.addEventListener("scene-settled", updateAway);
  updateAway();

  const prose = document.querySelector<HTMLElement>(".prose-body");
  if (prose) {
    let finished = false;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const rect = prose.getBoundingClientRect();
        const vh = window.innerHeight;
        const progress = (vh - rect.top) / (rect.height + vh * 0.5);

        const dockTop = dock.offsetTop;

        if (!finished && rect.bottom < dockTop) {
          finished = true;
          setBaseMood("happy");
          act("cheer");
          say("讀完了！太強了 🎉", 2400);
          confettiFromBot(10);
          return;
        }
        if (!finished) setBaseMood(progress > 0.3 ? "wow" : "idle");
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    onScroll();
  }

  document.querySelectorAll<HTMLElement>("[data-category-filter]").forEach((filter) => {
    filter.addEventListener("click", () => {
      // interactions.ts updates the count in its own click handler first.
      window.setTimeout(() => {
        const count = document.querySelector("[data-filter-count]")?.textContent ?? "";
        act("search");
        say(`找到 ${count} 篇！`);
      }, 0);
    });
  });

  document.querySelectorAll<HTMLElement>("[data-clap]").forEach((btn) => {
    btn.addEventListener("click", () => {
      flashMood("love", 900);
      act("jump");
    });
  });

  if (document.querySelector("[data-mascot-lost]")) {
    window.setTimeout(() => say("咦？這裡是哪裡…", 2600), 900);
  }

  const root = document.documentElement;
  let wasDark = root.classList.contains("dark");
  new MutationObserver(() => {
    const isDark = root.classList.contains("dark");
    if (isDark === wasDark) return;
    wasDark = isDark;
    robot.repaint();
    if (isDark) {
      flashMood("sleep", 1800);
      say("晚安 🌙");
    } else {
      act("jump");
      flashMood("happy", 1200);
      say("早安 ☀️");
    }
  }).observe(root, { attributes: true, attributeFilter: ["class"] });
}

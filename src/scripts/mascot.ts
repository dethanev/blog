import { spawnConfetti } from "./interactions";

type Mood = "idle" | "happy" | "wow" | "dizzy" | "love" | "sleep" | "lost";
type Act = "wave" | "jump" | "spin" | "search" | "cheer";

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
  if (!dock || !bot || !bubble || dock.dataset.mascotBound === "1") return;
  dock.dataset.mascotBound = "1";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let baseMood: Mood = document.querySelector("[data-mascot-lost]") ? "lost" : "idle";
  let moodTimer: number | undefined;
  let bubbleTimer: number | undefined;

  const setMood = (mood: Mood) => {
    bot.dataset.mood = mood;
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
    delete bot.dataset.act;
    void bot.getBoundingClientRect(); // restart the CSS animation
    bot.dataset.act = name;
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
  bot.addEventListener("click", () => {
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

  // Eyes follow the cursor on pointer devices
  const eyes = bot.querySelector<SVGGElement>("[data-mascot-eyes]");
  if (eyes && !reduceMotion && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    let frame = 0;
    window.addEventListener("pointermove", (e) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = bot.getBoundingClientRect();
        const dx = e.clientX - (rect.left + rect.width / 2);
        const dy = e.clientY - (rect.top + rect.height * 0.35);
        const dist = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, dist / 300) * 3;
        eyes.style.transform = `translate(${(dx / dist) * reach}px, ${(dy / dist) * reach}px)`;
      });
    }, { passive: true });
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
  const updateAway = () => {
    if (awayTicking) return;
    awayTicking = true;
    requestAnimationFrame(() => {
      awayTicking = false;
      const x = dock.offsetLeft, y = dock.offsetTop, w = dock.offsetWidth, h = dock.offsetHeight;
      const points: [number, number][] = [];
      for (const fx of [0.1, 0.5, 0.9]) for (let fy = 0.05; fy < 1; fy += 0.125) points.push([x + w * fx, y + h * fy]);
      const covers = points.some(([px, py]) =>
        document.elementsFromPoint(px, py).some((el) => !dock.contains(el) && el.matches(TEXT)),
      );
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

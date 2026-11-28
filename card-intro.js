// ============================================================
// card-intro.js — 生日限定卡包开箱：撕包 → SR/SSR/隐藏款三卡 → 时空隧道转场
// 纯 DOM + Canvas 2D 实现，不依赖 Three.js，完成后调用 onComplete() 进入蛋糕场景
// ============================================================

const $ = (id) => document.getElementById(id);

let done = false;        // 整个开箱流程是否已经完整走过一次（本次会话内只需要一次）
let tornOnce = false;
let revealedCount = 0;   // 已经翻开的卡片数（SR/SSR/隐藏款），用于判断何时允许触发隐藏款
const REQUIRED_BEFORE_HIDDEN = 2; // 要求先看过 SR 与 SSR，才允许触发隐藏款的隧道转场

/** 对外入口：展示卡包开箱流程，流程结束后调用 onComplete() */
export function showCardIntro(onComplete) {
  const root = $("card-intro");
  if (!root) { onComplete?.(); return; }

  // 已经体验过一次开箱，之后（例如重新点「开启摄像头」）直接跳过，不重复打扰
  if (done) { onComplete?.(); return; }

  root.classList.add("is-active");
  bindOnce();
  activeOnComplete = onComplete;
}

let activeOnComplete = null;
let bound = false;

function bindOnce() {
  if (bound) return;
  bound = true;

  const pack = $("pack");
  const tearLine = $("pack-tear-line");
  const cardRow = $("card-row");

  tearLine.addEventListener("click", () => tearPack(pack, cardRow));

  $("card-sr").addEventListener("click", () => onCardClick("sr"));
  $("card-ssr").addEventListener("click", () => onCardClick("ssr"));
  $("card-hidden").addEventListener("click", () => onCardClick("hidden"));

  $("ssr-zoom-close").addEventListener("click", (e) => {
    e.stopPropagation();
    closeSsrZoom();
  });
  $("ssr-zoom").addEventListener("click", (e) => {
    if (e.target.id === "ssr-zoom") closeSsrZoom();
  });
}

/* ============================================================
   一、撕开卡包
   ============================================================ */
function tearPack(pack, cardRow) {
  if (tornOnce) return;
  tornOnce = true;
  pack.classList.add("is-torn");
  setTimeout(() => {
    cardRow.classList.add("is-visible");
  }, 260);
}

/* ============================================================
   二、三张卡的点击逻辑
   ============================================================ */
function onCardClick(kind) {
  if (kind === "hidden") {
    if (revealedCount < REQUIRED_BEFORE_HIDDEN) {
      // 还没看过另外两张卡，给个轻提示，继续等待
      pulseHint("先看看另外两张卡吧 ✦");
      return;
    }
    openHiddenCard();
    return;
  }
  if (kind === "sr") openSrCard();
  if (kind === "ssr") openSsrCard();
}

function pulseHint(text) {
  const hint = $("pack-hint");
  if (!hint) return;
  const old = hint.textContent;
  hint.textContent = text;
  hint.style.opacity = "1";
  clearTimeout(pulseHint._t);
  pulseHint._t = setTimeout(() => { hint.textContent = old; }, 1800);
}

const flippedOnce = { sr: false, ssr: false, hidden: false };
function markRevealed(kind) {
  if (!flippedOnce[kind]) {
    flippedOnce[kind] = true;
    revealedCount++;
  }
}

/* ---------- SR：烟花 ---------- */
function openSrCard() {
  const slot = $("card-sr");
  const wasFlipped = slot.classList.contains("is-flipped");
  slot.classList.toggle("is-flipped");
  markRevealed("sr");
  if (!wasFlipped) {
    setTimeout(() => runFireworks($("fireworks-canvas")), 420);
    setTimeout(() => runFullscreenFireworks(), 460);
  }
}

function runFireworks(canvas) {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 150, h = canvas.clientHeight || 220;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);

  const colors = ["#ffd9a8", "#ff9fc4", "#bfe8ff", "#ffe39e", "#ffffff"];
  let particles = [];
  function burst(x, y) {
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
      const speed = 0.8 + Math.random() * 1.6;
      particles.push({
        x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        life: 1, color: colors[Math.floor(Math.random() * colors.length)],
        size: 1.4 + Math.random() * 1.6,
      });
    }
  }
  burst(w * 0.5, h * 0.42);
  setTimeout(() => burst(w * 0.3, h * 0.55), 260);
  setTimeout(() => burst(w * 0.7, h * 0.58), 480);

  let raf = null;
  const start = performance.now();
  function tick(now) {
    const dt = Math.min((now - (tick._last || now)) / 1000, 0.05);
    tick._last = now;
    ctx.clearRect(0, 0, w, h);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.035; p.life -= dt * 0.9;
    });
    particles = particles.filter(p => p.life > 0);
    particles.forEach(p => {
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    if (now - start < 2600) {
      raf = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(raf);
    }
  }
  raf = requestAnimationFrame(tick);
}

/** 全屏烟花：翻开 SR 卡后，在整个视口上演一场更盛大的烟花秀，
 *  几秒后自然淡出，露出已经翻好、显示文案的 SR 卡。 */
function runFullscreenFireworks() {
  const canvas = $("fullscreen-fireworks-canvas");
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  canvas.classList.add("is-active");

  const colors = ["#ffd9a8", "#ff9fc4", "#bfe8ff", "#ffe39e", "#ffffff", "#ffb6d9"];
  let particles = [];
  function burst(x, y, scale = 1) {
    const n = 70;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.25;
      const speed = (1.6 + Math.random() * 3.2) * scale;
      particles.push({
        x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        life: 1, color: colors[Math.floor(Math.random() * colors.length)],
        size: (1.8 + Math.random() * 2.2) * scale,
      });
    }
  }

  const bursts = [
    [0.5, 0.32, 1.15], [0.22, 0.45, 0.9], [0.78, 0.42, 0.9],
    [0.35, 0.6, 0.75], [0.65, 0.58, 0.8], [0.5, 0.25, 1.0],
  ];
  bursts.forEach(([bx, by, scale], i) => {
    setTimeout(() => burst(w * bx, h * by, scale), i * 320);
  });

  let raf = null;
  const start = performance.now();
  const TOTAL_MS = 3400;
  function tick(now) {
    const dt = Math.min((now - (tick._last || now)) / 1000, 0.05);
    tick._last = now;
    ctx.clearRect(0, 0, w, h);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.vy += 0.045; p.life -= dt * 0.55;
    });
    particles = particles.filter(p => p.life > 0);
    particles.forEach(p => {
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      // 细尾光，让烟花更有拖尾感
      ctx.beginPath();
      ctx.arc(p.x - p.vx * 1.6, p.y - p.vy * 1.6, p.size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    const elapsed = now - start;
    if (elapsed < TOTAL_MS) {
      raf = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(raf);
      canvas.classList.remove("is-active");
      setTimeout(() => ctx.clearRect(0, 0, w, h), 520);
    }
  }
  raf = requestAnimationFrame(tick);
}

/* ---------- SSR：放大翻转 ---------- */
let calendarPlayed = false; // 翻页日历只自动播放一次，之后打开直接呈现定格状态
function openSsrCard() {
  markRevealed("ssr");
  const zoom = $("ssr-zoom");
  zoom.classList.add("is-open");
  playDeskCalendar();
}
function closeSsrZoom() {
  $("ssr-zoom").classList.remove("is-open");
  $("card-ssr").classList.add("is-flipped");
}

/** 大日历自动翻页：逐页"撕"走前面几页，最终定格在 2026年12月3日（农历十月廿五） */
function playDeskCalendar() {
  if (calendarPlayed) return;
  calendarPlayed = true;
  const calendar = $("desk-calendar");
  const blessing = $("ssr-zoom-blessing");
  if (!calendar) return;
  // 延迟一点再开始翻页，让放大弹出动画先完成，视觉上更从容
  setTimeout(() => {
    calendar.classList.add("is-flipping");
    // 与 CSS 里最后一页的翻页延迟 + 翻页时长对齐，翻完后淡入祝福语
    setTimeout(() => { if (blessing) blessing.style.opacity = "1"; }, 1900);
  }, 300);
}

/* ---------- 隐藏款：揭晓 + 粒子化 + 时空隧道 ---------- */
function openHiddenCard() {
  const slot = $("card-hidden");
  if (slot.classList.contains("is-flipped")) return;
  slot.classList.add("is-flipped");
  markRevealed("hidden");

  setTimeout(() => startShatterAndTunnel(), 1700);
}

function startShatterAndTunnel() {
  const root = $("card-intro");
  const pack = $("pack");
  const cardRow = $("card-row");
  const tunnel = $("tunnel-canvas");

  // 卡面与卡包残影一起淡出
  pack.style.opacity = "0";
  cardRow.style.opacity = "0";

  tunnel.classList.add("is-active");
  runTunnel(tunnel, () => {
    root.classList.remove("is-active");
    done = true;
    const cb = activeOnComplete;
    activeOnComplete = null;
    cb?.();
  });
}

/** 经典"穿越时空隧道"效果：从中心向外加速放射的光条，叠加白闪收尾 */
function runTunnel(canvas, onDone) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const cx = w / 2, cy = h / 2;

  const STREAK_COUNT = 160;
  const streaks = Array.from({ length: STREAK_COUNT }, () => ({
    angle: Math.random() * Math.PI * 2,
    dist: Math.random() * 40,
    speed: 2 + Math.random() * 3,
    len: 20 + Math.random() * 60,
    hue: Math.random() < 0.3 ? "#ffd9a8" : Math.random() < 0.6 ? "#ffc9de" : "#bfe8ff",
  }));

  const DURATION = 1500;
  const start = performance.now();

  function tick(now) {
    const t = Math.min((now - start) / DURATION, 1);
    const accel = 1 + t * t * 14; // 越到后面冲得越快
    ctx.fillStyle = `rgba(10,4,12,${0.4 + t * 0.2})`;
    ctx.fillRect(0, 0, w, h);

    streaks.forEach(s => {
      s.dist += s.speed * accel;
      const x1 = cx + Math.cos(s.angle) * s.dist;
      const y1 = cy + Math.sin(s.angle) * s.dist;
      const x2 = cx + Math.cos(s.angle) * (s.dist + s.len * (0.4 + t));
      const y2 = cy + Math.sin(s.angle) * (s.dist + s.len * (0.4 + t));
      ctx.strokeStyle = s.hue;
      ctx.globalAlpha = Math.min(1, 0.3 + t * 0.9);
      ctx.lineWidth = 1.4 + t * 2.2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (s.dist > Math.max(w, h)) {
        s.dist = Math.random() * 40;
        s.angle = Math.random() * Math.PI * 2;
      }
    });
    ctx.globalAlpha = 1;

    // 收尾白闪，过渡到真正的蛋糕场景
    if (t > 0.82) {
      const flash = (t - 0.82) / 0.18;
      ctx.fillStyle = `rgba(255,250,240,${flash})`;
      ctx.fillRect(0, 0, w, h);
    }

    if (t < 1) {
      requestAnimationFrame(tick);
    } else {
      setTimeout(() => {
        canvas.classList.remove("is-active");
        onDone();
      }, 80);
    }
  }
  requestAnimationFrame(tick);
}

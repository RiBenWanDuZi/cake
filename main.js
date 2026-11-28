// ============================================================
// main.js — Three.js 手势交互生日蛋糕
// 纯发光点粒子 + 自定义 shader（位置插值在 GPU 完成，极致丝滑）
// 由 christmas-tree 项目改造：圣诞树形态 → 三层生日蛋糕 + 蜡烛火焰
// ============================================================
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { gesture, photos, bus, nextPhotoId } from "./store.js";

console.log("✅ main.js loaded (生日蛋糕 · 粒子版)");

export let scene, camera, renderer, controls;

let booted = false;
let clock;
let cakeRoot;
let cakePoints, cakeUniforms;
let plateGroup;
let openCur = 0; // 专门跟踪"手张开程度"，不受捏合/OK 覆盖影响，驱动蜡烛↔文字切换
let goldHaloGroup, goldHaloRings; // 环绕蛋糕的金色星光环
let candleGroup, candleFlames = [];
let wishTextPoints, wishTextUniforms;
let cakeTargetPositions; // 指向 buildCakeParticles 内生成的蛋糕目标坐标数组，供开场动画"汇聚"阶段采样
let introActive = false, introVisible = 0; // 开场动画是否进行中 / 主场景可见度(0~1，开场动画驱动)
let introPhase = -1, introPhaseStart = 0; // 0=螺旋上升 1=爆炸成星云 2=停留 3=汇聚成蛋糕 4=结束
let starsPoints; // 背景星空粒子层引用，开场动画期间临时调亮/调大，营造"身处星空中"的沉浸感
let introSpreadValue = 1; // 开场动画期间直接接管的蛋糕"散开↔聚合"状态，跳过手势缓动，避免跳变
let introStarBoost = 0;
let introComet, introCometGlow, introTrailLine, introTrailPositions, introTrailCount = 0;
let introSparkPool = [], introSparkPoints, introSparkGeo;
let introNebulaPoints, introNebulaGeo, introNebulaData = [];
let photoObjects = [];

const _v = new THREE.Vector3();
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);

/* ============================================================
   一、程序化贴图
   ============================================================ */
function radialTexture(inner = "rgba(255,255,255,0.95)", mid = "rgba(180,220,255,0.35)", outer = "rgba(120,180,255,0)") {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.3, mid);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 蜡烛杆的糖果条纹贴图 */
function candyStripeTexture() {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff6ea";
  ctx.fillRect(0, 0, 64, 128);
  ctx.strokeStyle = "#ff6f91";
  ctx.lineWidth = 14;
  ctx.lineCap = "round";
  for (let i = -2; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 28, 128);
    ctx.lineTo(i * 28 + 48, 0);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** 带相框 + 标题的照片贴图；图片异步加载完成后刷新 */
function frameTexture(image, caption) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  const drawFrame = (drawn) => {
    ctx.clearRect(0, 0, 512, 640);
    const g = ctx.createLinearGradient(0, 0, 512, 640);
    g.addColorStop(0, "#f6ead0"); g.addColorStop(0.5, "#d9bd8c"); g.addColorStop(1, "#9a7742");
    ctx.fillStyle = g; roundRect(ctx, 6, 6, 500, 628, 16); ctx.fill();
    ctx.strokeStyle = "rgba(70,44,16,0.5)"; ctx.lineWidth = 3; roundRect(ctx, 14, 14, 484, 612, 12); ctx.stroke();
    ctx.fillStyle = "#1a0f08"; roundRect(ctx, 30, 30, 452, 500, 6); ctx.fill();
    if (drawn) {
      ctx.save(); roundRect(ctx, 30, 30, 452, 500, 6); ctx.clip();
      drawCover(ctx, drawn, 30, 30, 452, 500); ctx.restore();
    } else {
      ctx.fillStyle = "rgba(255,210,170,0.14)";
      ctx.font = '64px "Apple Color Emoji","Segoe UI Emoji",serif';
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("🎂", 256, 280);
    }
    ctx.fillStyle = "rgba(20,12,4,0.35)"; roundRect(ctx, 30, 546, 452, 62, 5); ctx.fill();
    ctx.fillStyle = "#fff3d4"; ctx.font = '500 27px "Songti SC","SimSun",serif';
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    let text = String(caption || "生日回忆");
    if (text.length > 12) text = text.slice(0, 11) + "…";
    ctx.fillText(text, 256, 578);
  };
  drawFrame(null);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (image) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { drawFrame(img); tex.needsUpdate = true; };
    img.onerror = () => {};
    img.src = image;
  }
  return tex;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawCover(ctx, img, x, y, w, h) {
  const ir = img.width / img.height, br = w / h;
  let sw, sh, sx, sy;
  if (ir > br) { sh = img.height; sw = sh * br; sx = (img.width - sw) / 2; sy = 0; }
  else { sw = img.width; sh = sw / br; sx = 0; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function demoDataURL(title, sub, c1, c2) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 640;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 512, 640);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 640);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.globalAlpha = Math.random() * 0.7 + 0.2;
    ctx.beginPath(); ctx.arc(Math.random() * 512, Math.random() * 640, Math.random() * 1.8 + 0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,244,218,0.96)"; ctx.font = '300 62px "Songti SC","SimSun",serif'; ctx.fillText(title, 256, 330);
  ctx.fillStyle = "rgba(255,244,218,0.72)"; ctx.font = '300 24px "Songti SC","SimSun",serif'; ctx.fillText(sub, 256, 380);
  return c.toDataURL("image/jpeg", 0.9);
}

/* ============================================================
   二、蛋糕的形态：三层蛋糕 + 裱花滴落圈
   ============================================================ */
const CAKE_H = 8.2;
const CAKE_BOTTOM = -4.2;

// 每一层：y0/y1 为归一化高度区间（0~1），r 为该层半径
const CAKE_TIERS = [
  { y0: 0.00, y1: 0.33, r: 4.4 },   // 底层：巧克力 / 奶油
  { y0: 0.37, y1: 0.63, r: 3.05 },  // 中层：草莓奶油
  { y0: 0.67, y1: 0.90, r: 1.85 },  // 顶层：香草奶油，插蜡烛
];
// 层与层之间的裱花滴落圈（奶油鼓起再收窄）
// bulge 调低：之前 1.16/1.18 会让滴落圈明显凸出两侧蛋糕轮廓之外，
// 纯粒子呈现下这个凸起看起来像"断层"而不是圆润的奶油层次，收窄到接近贴合。
const CAKE_GAPS = [
  { y0: 0.33, y1: 0.37, rFrom: 4.4, rTo: 3.05, bulge: 1.04 },
  { y0: 0.63, y1: 0.67, rFrom: 3.05, rTo: 1.85, bulge: 1.05 },
];
const TOP_T = CAKE_TIERS[CAKE_TIERS.length - 1].y1; // 顶层奶油面所在高度

function tierRadius(t) {
  t = clamp(t, 0, 1);
  for (const tier of CAKE_TIERS) {
    if (t >= tier.y0 && t <= tier.y1) {
      // local：0 = 本层底部，1 = 本层顶部
      const local = (t - tier.y0) / Math.max(tier.y1 - tier.y0, 1e-6);
      // 轻微"桶形"腰线，避免死板的直筒圆柱，更像真实蛋糕胚体
      const barrel = 1 + Math.sin(local * Math.PI) * 0.035;
      // 顶部边沿的外翻幅度调小：之前与下面裱花滴落圈的鼓起叠加，
      // 在纯粒子呈现下会显得"凸出断层"而不是圆润过渡，这里收得更平滑。
      const topLip = 1 + smoothstep(0.82, 1, local) * 0.02;
      const bottomTaper = 1 - (1 - smoothstep(0, 0.12, local)) * 0.025;
      return tier.r * barrel * topLip * bottomTaper;
    }
  }
  for (const gap of CAKE_GAPS) {
    if (t >= gap.y0 && t <= gap.y1) {
      const p = (t - gap.y0) / (gap.y1 - gap.y0);
      const bulgeProfile = Math.sin(p * Math.PI);
      const base = lerp(gap.rFrom, gap.rTo, p);
      const maxR = Math.max(gap.rFrom, gap.rTo) * gap.bulge;
      return lerp(base, maxR, bulgeProfile);
    }
  }
  return CAKE_TIERS[0].r;
}

/** 按半径（层越大越容易被抽到）随机挑一层 */
function pickTierWeighted() {
  const weights = CAKE_TIERS.map((t) => t.r);
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < CAKE_TIERS.length; i++) {
    r -= weights[i];
    if (r <= 0) return CAKE_TIERS[i];
  }
  return CAKE_TIERS[CAKE_TIERS.length - 1];
}

/** 蛋糕表面上的一点（用于照片挂点等），t 为归一化高度 */
function cakeSurfacePoint(t, angle, jitter = 0) {
  const r = tierRadius(t) + jitter;
  return { x: Math.cos(angle) * r, y: CAKE_BOTTOM + t * CAKE_H, z: Math.sin(angle) * r };
}
function scatterPoint() {
  const u = Math.random(), v = Math.random();
  const theta = u * Math.PI * 2, phi = Math.acos(2 * v - 1);
  const r = rand(5.5, 12);
  return {
    x: Math.sin(phi) * Math.cos(theta) * r,
    y: Math.cos(phi) * r * 0.7 + rand(-1, 1),
    z: Math.sin(phi) * Math.sin(theta) * r,
  };
}

/** 生成蛋糕形坐标：裱花螺旋 / 奶油滴落圈 / 顶面糖针 / 内部填充 混合 */
function cakePoint(i, total) {
  const rnd = Math.random();
  if (rnd < 0.36) {
    // 密集水平环层：每层蛋糕内切出若干条等高圆环，紧贴表面半径，
    // 是让蛋糕"看起来是实心的"的主力——没有这层蛋糕会显得稀疏透空。
    const tier = pickTierWeighted();
    const ringLayers = 26;
    const layer = Math.floor(Math.random() * ringLayers) / (ringLayers - 1);
    const t = tier.y0 + layer * (tier.y1 - tier.y0);
    const angle = Math.random() * Math.PI * 2;
    const r = tierRadius(t) * (0.975 + 0.03 * Math.random());
    return { x: Math.cos(angle) * r, y: CAKE_BOTTOM + t * CAKE_H + rand(-0.012, 0.012), z: Math.sin(angle) * r, t, sprinkle: false };
  } else if (rnd < 0.6) {
    // 叠加在环层之上的竖向裱花螺旋纹，增加表面质感变化，同样紧贴半径
    const tier = pickTierWeighted();
    const t = rand(tier.y0 + 0.004, tier.y1 - 0.004);
    const strands = 16, turns = 4.5;
    const localT = (t - tier.y0) / (tier.y1 - tier.y0);
    const strand = i % strands;
    const angle = localT * turns * Math.PI * 2 + strand * (Math.PI * 2 / strands) + rand(-0.05, 0.05);
    const r = tierRadius(t) * (0.975 + 0.035 * Math.random());
    return { x: Math.cos(angle) * r, y: CAKE_BOTTOM + t * CAKE_H, z: Math.sin(angle) * r, t, sprinkle: false };
  } else if (rnd < 0.8) {
    // 层与层之间的裱花滴落圈
    const gap = CAKE_GAPS[Math.floor(Math.random() * CAKE_GAPS.length)];
    const t = rand(gap.y0, gap.y1);
    const angle = Math.random() * Math.PI * 2;
    const r = tierRadius(t) * (0.975 + 0.045 * Math.random());
    return { x: Math.cos(angle) * r, y: CAKE_BOTTOM + t * CAKE_H + rand(-0.02, 0.02), z: Math.sin(angle) * r, t, sprinkle: Math.random() < 0.55 };
  } else if (rnd < 0.92) {
    // 顶层奶油圆面 + 彩色糖针
    const tier = CAKE_TIERS[CAKE_TIERS.length - 1];
    const t = tier.y1;
    const angle = Math.random() * Math.PI * 2;
    const r = tier.r * 0.95 * Math.sqrt(Math.random());
    return { x: Math.cos(angle) * r, y: CAKE_BOTTOM + t * CAKE_H + rand(-0.015, 0.03), z: Math.sin(angle) * r, t, sprinkle: Math.random() < 0.4 };
  } else {
    // 少量内部填充，防止斜角透视时看穿蛋糕内部；占比降低，因为表面已经足够密实
    const tier = pickTierWeighted();
    const t = rand(tier.y0, tier.y1);
    const angle = Math.random() * Math.PI * 2;
    const r = tierRadius(t) * 0.93 * Math.sqrt(Math.random());
    return { x: Math.cos(angle) * r, y: CAKE_BOTTOM + t * CAKE_H + rand(-0.04, 0.04), z: Math.sin(angle) * r, t, sprinkle: false };
  }
}

/* ============================================================
   三、发光粒子系统（GPU 插值，丝滑）
   ============================================================ */
// 提高密度：纯粒子方案下，密度是让蛋糕"看起来是实心的"唯一来源
const PARTICLE_COUNT = 42000;

const VERT = `
  attribute vec3 aCake;
  attribute vec3 aScatter;
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uSpread;
  uniform float uTime;
  uniform float uDpr;
  uniform float uFade;
  uniform float uGlitter;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec3 pos = mix(aCake, aScatter, uSpread);
    // 散开时的漂浮扰动
    float w = uSpread * 0.5;
    pos.x += sin(uTime * 0.7 + aPhase) * w;
    pos.y += cos(uTime * 0.55 + aPhase) * w;
    pos.z += sin(uTime * 0.65 + aPhase * 1.4) * w;
    vColor = aColor;
    // 闪烁 × 整体淡出（OK 文案时粒子隐去）× 实壳在场时稍微收一点亮度，让"外壳+粒子"更像一体
    vAlpha = (0.55 + 0.45 * sin(uTime * 2.2 + aPhase * 2.0)) * uFade * uGlitter;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize * uDpr * (72.0 / max(-mv.z, 0.1)) * (1.0 - 0.25 * uSpread);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    // 双层辉光：紧致亮核 + 柔和外晕，让粒子像真正的发光星点而非硬白点
    float core = smoothstep(0.17, 0.0, d);
    float halo = pow(smoothstep(0.5, 0.0, d), 1.35);
    float glow = core * 0.85 + halo * 0.6;
    vec3 lit = mix(vColor, vec3(1.0), core * 0.35);
    gl_FragColor = vec4(lit, glow * clamp(vAlpha, 0.0, 1.0));
  }
`;

const TEXT_VERT = `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vTwinkle;
  void main() {
    vColor = aColor;
    vTwinkle = 0.6 + 0.4 * sin(uTime * 2.4 + aPhase * 2.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uDpr * (80.0 / max(-mv.z, 0.1));
    gl_Position = projectionMatrix * mv;
  }
`;
const TEXT_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vTwinkle;
  uniform float uOpacity;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.17, 0.0, d);
    float halo = pow(smoothstep(0.5, 0.0, d), 1.35);
    float glow = core * 0.85 + halo * 0.6;
    vec3 lit = mix(vColor, vec3(1.0), core * 0.4);
    gl_FragColor = vec4(lit, glow * vTwinkle * uOpacity);
  }
`;

function cakeColor(t, sprinkle) {
  if (sprinkle && Math.random() < 0.92) {
    const sprinkleColors = [0xff5c7a, 0xffd23f, 0x4fd1c5, 0x9b8cff, 0xff8fab, 0xffffff];
    return new THREE.Color(sprinkleColors[Math.floor(Math.random() * sprinkleColors.length)]);
  }
  // 巧克力 → 奶油白 → 草莓粉 → 淡粉 → 香草白，三层分段渐变
  const choco = new THREE.Color(0x6b3a22);
  const cream = new THREE.Color(0xffe3b0);
  const rose = new THREE.Color(0xff8fae);
  const pink = new THREE.Color(0xffd3e2);
  const vanilla = new THREE.Color(0xfff6e8);
  const white = new THREE.Color(0xffffff);
  const c = new THREE.Color();
  if (t < 0.34) c.copy(choco).lerp(cream, smoothstep(0, 0.34, t));
  else if (t < 0.64) c.copy(rose).lerp(pink, smoothstep(0.37, 0.64, t));
  else c.copy(vanilla).lerp(white, smoothstep(0.67, 0.92, t));
  c.offsetHSL(rand(-0.01, 0.01), rand(-0.04, 0.04), rand(-0.05, 0.08));
  return c;
}

function buildCakeParticles() {
  const geo = new THREE.BufferGeometry();
  const cake = new Float32Array(PARTICLE_COUNT * 3);
  const scatter = new Float32Array(PARTICLE_COUNT * 3);
  const colors = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const cp = cakePoint(i, PARTICLE_COUNT);
    const sc = scatterPoint();
    cake[i * 3] = cp.x; cake[i * 3 + 1] = cp.y; cake[i * 3 + 2] = cp.z;
    scatter[i * 3] = sc.x; scatter[i * 3 + 1] = sc.y; scatter[i * 3 + 2] = sc.z;
    const c = cakeColor(cp.t ?? clamp((cp.y - CAKE_BOTTOM) / CAKE_H), cp.sprinkle);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    // 大小分层：多数细密星点 + 少量较大亮点，制造闪烁层次
    // 密度提高后把基础点调小一些，让表面读起来更像紧实的奶油颗粒而不是稀疏大光点
    sizes[i] = Math.random() < 0.06 ? rand(2.0, 3.0) : rand(0.55, 1.35);
    phases[i] = rand(0, Math.PI * 2);
  }

  geo.setAttribute("position", new THREE.BufferAttribute(cake, 3)); // 占位，实际用 aCake
  geo.setAttribute("aCake", new THREE.BufferAttribute(cake, 3));
  geo.setAttribute("aScatter", new THREE.BufferAttribute(scatter, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  cakeTargetPositions = cake; // 供开场动画"汇聚成蛋糕"阶段采样目标坐标

  cakeUniforms = {
    uSpread: { value: 0 },
    uTime: { value: 0 },
    uDpr: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uFade: { value: 1 },
    uGlitter: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: cakeUniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  cakePoints = new THREE.Points(geo, mat);
  cakePoints.frustumCulled = false;
  cakeRoot.add(cakePoints);
}

/** 底部同心光环（蛋糕台/餐盘上的光斑） */
function buildPlateRings() {
  plateGroup = new THREE.Group();
  const radii = [2.6, 3.4, 4.3, 5.4];
  const glowTex = radialTexture("rgba(255,255,255,0.95)", "rgba(255,210,170,0.35)", "rgba(255,180,120,0)");
  radii.forEach((radius, ri) => {
    const count = 900 + ri * 250;
    const pos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.01, 0.01);
      const r = radius + rand(-0.12, 0.12);
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = CAKE_BOTTOM - 0.15 + rand(-0.05, 0.05);
      pos[i * 3 + 2] = Math.sin(a) * r;
      sizes[i] = rand(0.7, 1.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const ringColors = [0xffd9a8, 0xffc9de, 0xffe39e, 0xffb3c6];
    const mat = new THREE.PointsMaterial({
      color: ringColors[ri % ringColors.length],
      size: 0.16, map: glowTex, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    });
    const ring = new THREE.Points(geo, mat);
    ring.userData.speed = (ri % 2 === 0 ? 1 : -1) * (0.03 + ri * 0.012);
    plateGroup.add(ring);
  });
  cakeRoot.add(plateGroup);
}

/** 顶层蛋糕上的生日蜡烛（糖果条纹蜡烛杆 + 跳动的火焰 + 暖光） */
function buildCandles() {
  candleGroup = new THREE.Group();
  candleFlames = [];

  const count = 5;
  const ringR = 1.0;
  const stickH = 1.3;
  const stripeTex = candyStripeTexture();
  const flameGlowTex = radialTexture("rgba(255,244,214,0.95)", "rgba(255,180,90,0.45)", "rgba(255,130,40,0)");

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + rand(-0.08, 0.08);
    const cx = Math.cos(angle) * ringR;
    const cz = Math.sin(angle) * ringR;

    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.09, stickH, 10),
      new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.6, metalness: 0.05, transparent: true })
    );
    stick.position.set(cx, stickH / 2, cz);
    candleGroup.add(stick);

    const wick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6),
      new THREE.MeshBasicMaterial({ color: 0x2a1a12, transparent: true })
    );
    wick.position.set(cx, stickH + 0.05, cz);
    candleGroup.add(wick);

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.1, 0.26, 10),
      new THREE.MeshBasicMaterial({
        color: 0xffb352, transparent: true, opacity: 0.92,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    flame.position.set(cx, stickH + 0.17, cz);
    candleGroup.add(flame);

    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flameGlowTex, color: 0xffcf8c, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85,
    }));
    glow.scale.set(0.95, 0.95, 1);
    glow.position.set(cx, stickH + 0.2, cz);
    candleGroup.add(glow);

    const light = new THREE.PointLight(0xffb067, 1.4, 6.5, 2);
    light.position.set(cx, stickH + 0.25, cz);
    candleGroup.add(light);

    candleFlames.push({ stick, wick, flame, glow, light, phase: rand(0, Math.PI * 2) });
  }

  candleGroup.position.set(0, CAKE_BOTTOM + TOP_T * CAKE_H + 0.04, 0);
  cakeRoot.add(candleGroup);
}

/** 蛋糕实心外壳：静止（未张开手）时呈现一个"看起来真实"的紧凑蛋糕本体，
 *  手一张开便淡出，把舞台让给已经存在的发光粒子散开效果——粒子行为完全不变。 */

/** 把文字采样成发光粒子：双手张开时蜡烛"化作"这句祝福，蜡烛本体随之隐去 */
function sampleTextPoints(text, worldWidth = 13) {
  const cw = 1024, ch = 300;
  const c = document.createElement("canvas");
  c.width = cw; c.height = ch;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 150px "Noto Serif SC","Songti SC","SimSun",serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cw / 2, ch / 2 + 6);
  const data = ctx.getImageData(0, 0, cw, ch).data;

  const scale = worldWidth / cw;
  const palette = [0xffd9a8, 0xffc9de, 0xffe39e, 0xffffff];
  const positions = [];
  const colors = [];
  const sizes = [];
  const phases = [];
  const step = 2;
  for (let y = 0; y < ch; y += step) {
    for (let x = 0; x < cw; x += step) {
      const alpha = data[(y * cw + x) * 4 + 3];
      if (alpha < 140) continue;
      if (Math.random() < 0.18) continue; // 稀疏化，避免过于密实
      const wx = (x - cw / 2) * scale + rand(-0.02, 0.02);
      const wy = -(y - ch / 2) * scale + rand(-0.02, 0.02);
      const wz = rand(-0.08, 0.08);
      positions.push(wx, wy, wz);
      const col = new THREE.Color(palette[Math.floor(Math.random() * palette.length)]);
      colors.push(col.r, col.g, col.b);
      sizes.push(rand(2.0, 3.2));
      phases.push(rand(0, Math.PI * 2));
    }
  }
  return { positions, colors, sizes, phases };
}

function buildWishText() {
  const { positions, colors, sizes, phases } = sampleTextPoints("22岁生日快乐");
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array(colors), 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(sizes), 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array(phases), 1));

  wishTextUniforms = {
    uTime: { value: 0 },
    uDpr: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uOpacity: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: wishTextUniforms,
    vertexShader: TEXT_VERT,
    fragmentShader: TEXT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  wishTextPoints = new THREE.Points(geo, mat);
  wishTextPoints.frustumCulled = false;
  // 直接挂在场景上（不挂在会旋转的 cakeRoot 下），这样蛋糕转动时文字
  // 始终稳稳悬浮在画面正中间，不会被带着转到侧面或背面。
  // 位置取在蛋糕与摄像头之间，字更大更醒目。
  wishTextPoints.position.set(0, 0.6, 8);
  scene.add(wishTextPoints);
}

function buildStars() {
  // 密度调高一些：开场动画期间会把这层星空临时调亮调大，营造"身处星空中"的沉浸感，
  // 平时（动画结束后）恢复到较低的常驻亮度，不会显得过曝。
  const N = 2600;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const warm = new THREE.Color(0xffd9b8), cool = new THREE.Color(0xffc9de), white = new THREE.Color(0xffffff);
  for (let i = 0; i < N; i++) {
    const r = rand(35, 100), th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
    // 冷暖色层次：多数暖白，少量糖果粉与金
    const roll = Math.random();
    const base = roll < 0.12 ? warm : roll < 0.3 ? cool : white;
    const w = rand(0.35, 1);
    col[i * 3] = base.r * w; col[i * 3 + 1] = base.g * w; col[i * 3 + 2] = base.b * w;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  starsPoints = new THREE.Points(g, new THREE.PointsMaterial({
    size: 0.62, vertexColors: true, transparent: true, opacity: 0.78,
    sizeAttenuation: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0.25)", "rgba(255,255,255,0)"),
  }));
  scene.add(starsPoints);
}

/** 环绕蛋糕旋转的三颗大号流星粒子（头部亮点 + 拖尾光带），持续围绕飞行，与手势状态无关 */
/** 环绕蛋糕旋转的金色星光环：两圈倾斜的暖金色光点，持续缓慢旋转、各自独立闪烁，
 *  取代原来略显粗糙的"流星"效果，呈现更精致的金色星光环绕质感。 */
const STAR_VERT = `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uDpr;
  varying float vTwinkle;
  void main() {
    vTwinkle = 0.5 + 0.5 * sin(uTime * 2.6 + aPhase * 2.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uDpr * (110.0 / max(-mv.z, 0.1));
    gl_Position = projectionMatrix * mv;
  }
`;
const STAR_FRAG = `
  precision mediump float;
  varying float vTwinkle;
  uniform float uOpacity;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.14, 0.0, d);
    float halo = pow(smoothstep(0.5, 0.0, d), 1.5);
    float glow = core * 0.9 + halo * 0.55;
    vec3 col = mix(vec3(1.0, 0.86, 0.6), vec3(1.0), core * 0.6);
    gl_FragColor = vec4(col, glow * vTwinkle * uOpacity);
  }
`;

function buildGoldHalo() {
  goldHaloGroup = new THREE.Group();
  const ringsCfg = [
    { radius: 6.3, tilt: 0.5, count: 46, speed: 0.15, sizeRange: [10, 20] },
    { radius: 7.5, tilt: -0.32, count: 34, speed: -0.1, sizeRange: [7, 15] },
  ];
  goldHaloRings = ringsCfg.map((cfg) => {
    const n = cfg.count;
    const pos = new Float32Array(n * 3);
    const sizes = new Float32Array(n);
    const phases = new Float32Array(n);
    const baseAngles = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.05, 0.05);
      baseAngles[i] = a;
      sizes[i] = rand(cfg.sizeRange[0], cfg.sizeRange[1]);
      phases[i] = rand(0, Math.PI * 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    const uniforms = {
      uTime: { value: 0 },
      uDpr: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uOpacity: { value: 0.85 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    goldHaloGroup.add(points);
    return { points, uniforms, cfg, baseAngles, rotation: 0 };
  });
  scene.add(goldHaloGroup);
}

function updateGoldHalo(dt, time, spread, visible = 1) {
  if (!goldHaloRings) return;
  goldHaloRings.forEach((ring) => {
    ring.rotation += dt * ring.cfg.speed * (1 + spread * 0.3);
    const posAttr = ring.points.geometry.attributes.position;
    const n = ring.baseAngles.length;
    for (let i = 0; i < n; i++) {
      const a = ring.baseAngles[i] + ring.rotation;
      const zFlat = Math.sin(a) * ring.cfg.radius;
      posAttr.array[i * 3] = Math.cos(a) * ring.cfg.radius;
      posAttr.array[i * 3 + 1] = zFlat * Math.sin(ring.cfg.tilt) * 0.55 + 0.4;
      posAttr.array[i * 3 + 2] = zFlat * Math.cos(ring.cfg.tilt);
    }
    posAttr.needsUpdate = true;
    ring.uniforms.uTime.value = time;
    ring.uniforms.uOpacity.value = 0.85 * visible;
  });
}

/* ============================================================
   三·五、开场动画：彗星螺旋上升 → 爆炸成多层星云环 → 汇聚成蛋糕粒子
   只在首次进入蛋糕场景时播放一次，播放期间主场景（蛋糕/蜡烛/光环）保持隐藏。
   ============================================================ */
// 螺旋收束在蛋糕本体的空间范围内：起点在蛋糕中轴偏下、外圈较宽处，
// 终点在蛋糕中轴偏上、半径收到接近轴心处——不再从地面之下冲到蛋糕上方的半空。
const INTRO_OUTER_R = 6.4;
const INTRO_INNER_R = 0.3;
const INTRO_Y0 = CAKE_BOTTOM + 0.1 * CAKE_H;
const INTRO_Y1 = CAKE_BOTTOM + 0.86 * CAKE_H;
const INTRO_LOOPS = 3.5;
const INTRO_RISE_DUR = 2.0;      // 阶段0：螺旋上升
const INTRO_EXPLODE_DUR = 0.85;  // 阶段1：顶点爆炸 → 星云环沉降
const INTRO_DWELL_DUR = 0.35;    // 阶段2：星云短暂停留
const INTRO_CONVERGE_DUR = 1.3;  // 阶段3：汇聚成蛋糕
const INTRO_TRAIL_MAX = 420;
const NEBULA_COUNT = 3400;
const SPARK_POOL = 320;

const SPARK_VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uDpr * (90.0 / max(-mv.z, 0.1));
    gl_Position = projectionMatrix * mv;
  }
`;
const SPARK_FRAG = `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.16, 0.0, d);
    float halo = pow(smoothstep(0.5, 0.0, d), 1.4);
    float glow = core * 0.9 + halo * 0.55;
    vec3 col = mix(vColor, vec3(1.0), core * 0.5);
    gl_FragColor = vec4(col, glow * vAlpha);
  }
`;

/** 螺旋路径：p=0 为蛋糕底部外圈，p=1 为蛋糕顶部正中轴线 */
function introSpiralPos(p) {
  const angle = p * INTRO_LOOPS * Math.PI * 2;
  // 用 p^0.88 让半径收窄更均匀连续（大→小），不再在起步阶段就骤然收紧
  const radius = lerp(INTRO_OUTER_R, INTRO_INNER_R, Math.pow(p, 0.88));
  // 高度范围收在蛋糕本体内部：中轴偏下 → 中轴偏上，不冲出蛋糕的空间范围
  const height = lerp(INTRO_Y0, INTRO_Y1, p);
  return { x: Math.cos(angle) * radius, y: height, z: Math.sin(angle) * radius };
}

function buildIntroComet() {
  const glowTex = radialTexture("rgba(255,250,235,1)", "rgba(255,214,140,0.55)", "rgba(255,180,90,0)");
  introCometGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xffdca0, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0,
  }));
  introCometGlow.scale.set(1.6, 1.6, 1);
  scene.add(introCometGlow);

  introComet = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xffffff, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0,
  }));
  introComet.scale.set(0.55, 0.55, 1);
  scene.add(introComet);

  introTrailPositions = new Float32Array(INTRO_TRAIL_MAX * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(introTrailPositions, 3));
  trailGeo.setDrawRange(0, 0);
  introTrailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({
    color: 0xffd98a, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  introTrailCount = 0;
  scene.add(introTrailLine);
}

function buildIntroSparkPool() {
  introSparkPool = Array.from({ length: SPARK_POOL }, () => ({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1 }));
  introSparkGeo = new THREE.BufferGeometry();
  const pos = new Float32Array(SPARK_POOL * 3);
  const sizes = new Float32Array(SPARK_POOL);
  const alphas = new Float32Array(SPARK_POOL);
  const colors = new Float32Array(SPARK_POOL * 3);
  introSparkGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  introSparkGeo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  introSparkGeo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
  introSparkGeo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uDpr: { value: Math.min(window.devicePixelRatio || 1, 2) } },
    vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  introSparkPoints = new THREE.Points(introSparkGeo, mat);
  introSparkPoints.frustumCulled = false;
  scene.add(introSparkPoints);
}

function spawnSpark(x, y, z) {
  const slot = introSparkPool.find((s) => !s.active);
  if (!slot) return;
  const a = rand(0, Math.PI * 2), spd = rand(0.4, 1.6);
  slot.active = true;
  slot.x = x; slot.y = y; slot.z = z;
  slot.vx = Math.cos(a) * spd * 0.4;
  slot.vy = rand(-0.3, 0.9);
  slot.vz = Math.sin(a) * spd * 0.4;
  slot.life = slot.maxLife = rand(0.45, 0.85);
  const palette = [[1, 0.86, 0.55], [1, 0.95, 0.8], [1, 0.7, 0.85]];
  const c = palette[Math.floor(Math.random() * palette.length)];
  slot.r = c[0]; slot.g = c[1]; slot.b = c[2];
  slot.size = rand(2.2, 4.2);
}

function updateIntroSparks(dt) {
  const pos = introSparkGeo.attributes.position.array;
  const sizes = introSparkGeo.attributes.aSize.array;
  const alphas = introSparkGeo.attributes.aAlpha.array;
  const colors = introSparkGeo.attributes.aColor.array;
  introSparkPool.forEach((s, i) => {
    if (s.active) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.vy -= dt * 0.6;
      s.life -= dt;
      if (s.life <= 0) s.active = false;
    }
    pos[i * 3] = s.x; pos[i * 3 + 1] = s.y; pos[i * 3 + 2] = s.z;
    sizes[i] = s.size || 2;
    alphas[i] = s.active ? clamp(s.life / s.maxLife) : 0;
    colors[i * 3] = s.r || 1; colors[i * 3 + 1] = s.g || 0.9; colors[i * 3 + 2] = s.b || 0.7;
  });
  introSparkGeo.attributes.position.needsUpdate = true;
  introSparkGeo.attributes.aSize.needsUpdate = true;
  introSparkGeo.attributes.aAlpha.needsUpdate = true;
  introSparkGeo.attributes.aColor.needsUpdate = true;
}

/** 多层星云环的"定居"目标位置：若干层不同高度/半径的同心环，带厚度与密度起伏 */
// 半径随层数单调收窄（下宽上窄），直接呼应蛋糕三层的锥形轮廓，而不是中间鼓起的"纺锤形"，
// 这样星云在停留阶段就已经隐约呈现蛋糕的锥形，衔接到最终汇聚会更自然。
function nebulaRingTarget(seed) {
  const layers = 5;
  const li = Math.floor(seed * layers) % layers;
  const layerT = li / (layers - 1);
  // 高度范围略超出蛋糕本体（上下各留一点余量），但不再拉得过高
  const y = CAKE_BOTTOM - 0.4 + layerT * (CAKE_H * 1.28);
  // 半径从底层的 5.6（比蛋糕最宽层略大，形成朦胧光晕感）单调收窄到顶层的 0.9
  const baseR = lerp(5.6, 0.9, Math.pow(layerT, 0.82));
  const angle = rand(0, Math.PI * 2);
  const r = baseR * (0.82 + 0.28 * Math.random());
  return { x: Math.cos(angle) * r, y: y + rand(-0.35, 0.35), z: Math.sin(angle) * r };
}

function buildIntroNebula() {
  introNebulaGeo = new THREE.BufferGeometry();
  const pos = new Float32Array(NEBULA_COUNT * 3);
  const sizes = new Float32Array(NEBULA_COUNT);
  const alphas = new Float32Array(NEBULA_COUNT);
  const colors = new Float32Array(NEBULA_COUNT * 3);
  introNebulaData = [];
  const palette = [[1, 0.85, 0.55], [0.78, 0.62, 1], [1, 0.72, 0.86], [1, 0.95, 0.85]];
  for (let i = 0; i < NEBULA_COUNT; i++) {
    const target = nebulaRingTarget(Math.random());
    const c = palette[Math.floor(Math.random() * palette.length)];
    const cakeIdx = Math.floor((i / NEBULA_COUNT) * PARTICLE_COUNT);
    introNebulaData.push({
      targetRing: target,
      cakeX: cakeTargetPositions[cakeIdx * 3], cakeY: cakeTargetPositions[cakeIdx * 3 + 1], cakeZ: cakeTargetPositions[cakeIdx * 3 + 2],
      r: c[0], g: c[1], b: c[2],
      size: rand(1.6, 3.2),
      burstDir: rand(0, Math.PI * 2), burstAmp: rand(0.4, 1.4),
    });
    sizes[i] = introNebulaData[i].size;
    colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2];
  }
  introNebulaGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  introNebulaGeo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  introNebulaGeo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
  introNebulaGeo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uDpr: { value: Math.min(window.devicePixelRatio || 1, 2) } },
    vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  introNebulaPoints = new THREE.Points(introNebulaGeo, mat);
  introNebulaPoints.frustumCulled = false;
  introNebulaPoints.visible = false;
  scene.add(introNebulaPoints);
}

/** 启动开场动画：在 bootScene 末尾调用一次 */
function startIntro() {
  introActive = true;
  introVisible = 0;
  introSpreadValue = 1;
  introPhase = 0;
  introPhaseStart = clock.getElapsedTime();
  buildIntroComet();
  buildIntroSparkPool();
  buildIntroNebula();
}

function disposeIntroAssets() {
  [introComet, introCometGlow, introTrailLine, introSparkPoints, introNebulaPoints].forEach((obj) => {
    if (!obj) return;
    scene.remove(obj);
    obj.geometry?.dispose?.();
    obj.material?.map?.dispose?.();
    obj.material?.dispose?.();
  });
  introComet = introCometGlow = introTrailLine = introSparkPoints = introNebulaPoints = null;
}

function updateIntro(dt, time) {
  if (!introActive) return;
  const elapsed = time - introPhaseStart;

  if (introPhase === 0) {
    // 阶段0：沿螺旋路径上升，拖出光屑尾迹 + 金色光轨
    const p = clamp(elapsed / INTRO_RISE_DUR);
    const pos = introSpiralPos(p);
    introComet.position.set(pos.x, pos.y, pos.z);
    introCometGlow.position.copy(introComet.position);
    const appear = smoothstep(0, 0.08, p);
    introComet.material.opacity = appear;
    introCometGlow.material.opacity = appear * 0.8;
    const pulse = 1 + 0.18 * Math.sin(time * 14);
    introComet.scale.set(0.55 * pulse, 0.55 * pulse, 1);

    if (introTrailCount < INTRO_TRAIL_MAX) {
      introTrailPositions[introTrailCount * 3] = pos.x;
      introTrailPositions[introTrailCount * 3 + 1] = pos.y;
      introTrailPositions[introTrailCount * 3 + 2] = pos.z;
      introTrailCount++;
      introTrailLine.geometry.setDrawRange(0, introTrailCount);
      introTrailLine.geometry.attributes.position.needsUpdate = true;
    }
    if (Math.random() < 0.85) spawnSpark(pos.x, pos.y, pos.z);
    updateIntroSparks(dt);

    if (p >= 1) {
      introPhase = 1;
      introPhaseStart = time;
      introNebulaPoints.visible = true;
      // 爆炸瞬间，彗星位置作为星云粒子的起点
      introNebulaData.forEach((d) => { d.startX = pos.x; d.startY = pos.y; d.startZ = pos.z; });
    }
  } else if (introPhase === 1) {
    // 阶段1：顶点爆炸 → 向多层星云环沉降；光轨与彗星快速收束淡出
    const p = clamp(elapsed / INTRO_EXPLODE_DUR);
    const fadeOut = 1 - smoothstep(0, 0.3, p);
    introComet.material.opacity = fadeOut;
    introCometGlow.material.opacity = fadeOut * 0.8;
    introTrailLine.material.opacity = fadeOut * 0.95;
    updateIntroSparks(dt);

    const ease = 1 - Math.pow(1 - p, 3);
    const bulge = Math.sin(p * Math.PI) * 0.6; // 先冲出再回落的"爆炸感"
    const pos = introNebulaGeo.attributes.position.array;
    const alphas = introNebulaGeo.attributes.aAlpha.array;
    introNebulaData.forEach((d, i) => {
      const bx = Math.cos(d.burstDir) * d.burstAmp * bulge;
      const bz = Math.sin(d.burstDir) * d.burstAmp * bulge;
      pos[i * 3] = lerp(d.startX, d.targetRing.x, ease) + bx;
      pos[i * 3 + 1] = lerp(d.startY, d.targetRing.y, ease) + bulge * 0.3;
      pos[i * 3 + 2] = lerp(d.startZ, d.targetRing.z, ease) + bz;
      alphas[i] = smoothstep(0, 0.15, p);
    });
    introNebulaGeo.attributes.position.needsUpdate = true;
    introNebulaGeo.attributes.aAlpha.needsUpdate = true;

    if (p >= 1) { introPhase = 2; introPhaseStart = time; }
  } else if (introPhase === 2) {
    // 阶段2：星云短暂停留
    const p = clamp(elapsed / INTRO_DWELL_DUR);
    if (p >= 1) { introPhase = 3; introPhaseStart = time; }
  } else if (introPhase === 3) {
    // 阶段3 重新设计为两段，彻底消除之前的"闪光/跳变"：
    // 前半段(0~0.5p)——只做位置收拢，星云粒子从星云环位置过渡到蛋糕目标位置，
    //   此时星云保持完全不透明、蛋糕本体保持完全不可见，没有任何透明度变化；
    // 后半段(0.5~1p)——位置已经到位（形状和蛋糕完全一致），
    //   只做星云→蛋糕本体的"互补"交叉淡入淡出（两者透明度之和恒为1），
    //   不会同时叠加变亮，自然也不会有闪光；蛋糕的散开↔聚合状态在前半段已经
    //   同步收拢到"聚合成型"，不依赖手势缓动，和星云的收拢节奏完全同步。
    const p = clamp(elapsed / INTRO_CONVERGE_DUR);
    const posP = clamp(p / 0.5);
    const posEase = posP * posP * (3 - 2 * posP);
    const pos = introNebulaGeo.attributes.position.array;
    const alphas = introNebulaGeo.attributes.aAlpha.array;
    introNebulaData.forEach((d, i) => {
      pos[i * 3] = lerp(d.targetRing.x, d.cakeX, posEase);
      pos[i * 3 + 1] = lerp(d.targetRing.y, d.cakeY, posEase);
      pos[i * 3 + 2] = lerp(d.targetRing.z, d.cakeZ, posEase);
      alphas[i] = 1 - smoothstep(0.5, 1, p);
    });
    introNebulaGeo.attributes.position.needsUpdate = true;
    introNebulaGeo.attributes.aAlpha.needsUpdate = true;
    introSpreadValue = 1 - posEase; // 与星云位置收拢同步，形状在后半段开始前已完全对齐
    introVisible = smoothstep(0.5, 1, p); // 与星云淡出严格互补

    if (p >= 1) {
      introPhase = 4;
      introActive = false;
      introVisible = 1;
      introSpreadValue = 0;
      disposeIntroAssets();
    }
  }
}


/* ============================================================
   四、照片（相框 + 光晕 + 各自出场动效）
   ============================================================ */
const ENTRANCES = [
  (p) => ({ s: 0.25 + 0.75 * smoothstep(0, 1, p) + Math.sin(p * Math.PI) * 0.28, ry: 0, rz: 0, y: 0, o: smoothstep(0, 0.25, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: (1 - p) * Math.PI, rz: 0, y: 0, o: smoothstep(0, 0.4, p) }),
  (p) => ({ s: smoothstep(0, 1, p), ry: 0, rz: (1 - p) * Math.PI * 2, y: (1 - p) * 5, o: smoothstep(0, 0.5, p) }),
  (p) => ({ s: 1, ry: p < 0.5 ? (0.5 - p) * Math.PI * 2 : 0, rz: 0, y: 0, o: smoothstep(0, 0.2, p) }),
  (p) => {
    const c = 1.70158, c3 = c + 1;
    const e = 1 + c3 * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
    return { s: clamp(e, 0, 1.45), ry: 0, rz: 0, y: (1 - p) * -2, o: smoothstep(0, 0.3, p) };
  },
  (p) => ({ s: smoothstep(0, 1, p) * (1 + Math.sin(p * Math.PI * 3) * 0.06), ry: 0, rz: (1 - p) * 0.5, y: (1 - p) * -3.5, o: smoothstep(0, 0.45, p) }),
];

function createPhotoObject(rec) {
  const glowTex = radialTexture("rgba(255,240,220,0.9)", "rgba(255,200,150,0.35)", "rgba(255,170,110,0)");
  const tex = frameTexture(rec.src, rec.caption);
  const group = new THREE.Group();
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 1.02),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, toneMapped: false })
  );
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 2.1),
    new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
  halo.position.z = -0.05;
  group.add(halo, plane);
  cakeRoot.add(group);

  // 随机挂在蛋糕侧面（不同高度、不同角度）
  const t = rand(0.02, 0.88);
  const surf = cakeSurfacePoint(t, rand(0, Math.PI * 2), rand(0.15, 0.55));
  const sc = scatterPoint();
  const obj = {
    id: rec.id, group, plane, halo, tex,
    tx: surf.x, ty: surf.y, tz: surf.z,
    sx: sc.x, sy: sc.y, sz: sc.z,
    baseRotY: rand(-0.3, 0.3), phase: rand(0, 6.28),
    style: rec.id % ENTRANCES.length,
    enterStart: clock ? clock.getElapsedTime() : 0,
    enterDur: rand(0.85, 1.35),
    highlight: 0, highlightTarget: 0,
  };
  rec._obj = obj;
  photoObjects.push(obj);
  return obj;
}

export function addPhoto(src, caption) {
  const rec = { id: nextPhotoId(), src, caption: caption || "生日回忆" };
  photos.push(rec);
  if (booted) createPhotoObject(rec);
  bus.emit("photo:added", rec);
  return rec;
}
export function removePhoto(id) {
  const i = photos.findIndex(p => p.id === id);
  if (i >= 0) photos.splice(i, 1);
  const oi = photoObjects.findIndex(o => o.id === id);
  if (oi >= 0) {
    const o = photoObjects[oi];
    cakeRoot.remove(o.group);
    o.plane.geometry.dispose(); o.plane.material.dispose();
    o.halo.geometry.dispose(); o.halo.material.map?.dispose(); o.halo.material.dispose();
    o.tex.dispose();
    photoObjects.splice(oi, 1);
  }
  bus.emit("photo:removed", id);
}
export function getScreenPhotos() {
  if (!booted) return [];
  cakeRoot.updateMatrixWorld(true);
  const W = window.innerWidth, H = window.innerHeight;
  return photoObjects.map(o => {
    _v.copy(o.group.position); cakeRoot.localToWorld(_v);
    const ndc = _v.clone().project(camera);
    return {
      id: o.id,
      x: (ndc.x * 0.5 + 0.5) * W, y: (-ndc.y * 0.5 + 0.5) * H,
      nx: ndc.x * 0.5 + 0.5, ny: -ndc.y * 0.5 + 0.5,
      visible: ndc.z < 1,
    };
  }).filter(p => p.visible);
}
export function highlightPhoto(id, on) {
  const o = photoObjects.find(x => x.id === id);
  if (o) o.highlightTarget = on ? 1 : 0;
}
export function pulsePhoto(id) {
  const o = photoObjects.find(x => x.id === id);
  if (o) o.highlightTarget = 1;
}

/* ============================================================
   五、主循环
   ============================================================ */
let spreadCur = 0;
let scaleCur = 1;
let spinCur = 0;   // 手掌旋转驱动的角速度
let fadeCur = 1;   // 整体淡出：1=完整显示，≈0=隐去（OK文案时）

function updatePhotos(time, fade = 1) {
  for (const o of photoObjects) {
    let s = 1, ry = 0, rz = 0, oy = 0, opa = 1;
    if (o.enterStart >= 0) {
      const p = clamp((time - o.enterStart) / o.enterDur);
      const st = ENTRANCES[o.style](p);
      s = st.s; ry = st.ry; rz = st.rz; oy = st.y; opa = st.o;
      if (p >= 1) o.enterStart = -1;
    }
    o.highlight += (o.highlightTarget - o.highlight) * 0.12;
    const k = clamp(spreadCur, 0, 1);
    const bob = Math.sin(time * 0.9 + o.phase) * 0.12;
    o.group.position.set(
      lerp(o.tx, o.sx, k),
      lerp(o.ty, o.sy, k) + oy + bob,
      lerp(o.tz, o.sz, k)
    );
    o.group.scale.setScalar(s * (1 + 0.35 * o.highlight));
    o.group.lookAt(camera.position);
    o.group.rotateY(o.baseRotY + ry);
    o.group.rotateZ(rz);
    o.plane.material.opacity = opa * fade;
    o.halo.material.opacity = ((0.28 + 0.14 * Math.sin(time * 1.8 + o.phase)) * opa + o.highlight * 0.45) * fade;
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.getElapsedTime();

  updateIntro(dt, time);

  // 背景星空：开场动画播放期间调亮调大，营造"身处星空中"再汇聚成蛋糕的沉浸感；
  // 动画结束后缓慢回落到常驻的低亮度，不是硬切。
  introStarBoost += ((introActive ? 1 : 0) - introStarBoost) * (1 - Math.exp(-dt * (introActive ? 2.2 : 0.6)));
  starsPoints.material.opacity = lerp(0.78, 1, introStarBoost);
  starsPoints.material.size = lerp(0.62, 1.05, introStarBoost);

  // 手势 → 形态
  let target = smoothstep(0.16, 0.82, gesture.openness);
  // 单独记录"张开程度"（不被捏合/OK 覆盖），用于驱动蜡烛↔文字切换
  const openTarget = gesture.handPresent ? smoothstep(0.16, 0.82, gesture.openness) : 0;
  openCur += (openTarget - openCur) * (1 - Math.exp(-dt * 4.5));
  if (!gesture.handPresent) target = 0;
  if (gesture.pinch) target = Math.max(target, 0.9);   // 捏合：保持散开
  if (gesture.ok) target = 1;                          // OK：粒子彻底四散
  if (introActive) {
    // 开场动画播放期间，蛋糕的"散开↔聚合"状态由动画时间线直接接管（见
    // updateIntro 的 introSpreadValue），不叠加手势缓动，避免两套时间线
    // 互相抢控制权造成跳变/闪烁；动画结束后无缝交还给手势逻辑。
    spreadCur = introSpreadValue;
  } else {
    spreadCur += (target - spreadCur) * (1 - Math.exp(-dt * 4.2));
  }

  // 整体淡出：OK 文案展示期间粒子几乎隐去，让文案成为绝对主角
  let fadeTarget = 1;
  if (gesture.wishActive) fadeTarget = 0.06;          // 文案：粒子隐去
  fadeCur += (fadeTarget - fadeCur) * (1 - Math.exp(-dt * (gesture.wishActive ? 4.5 : 3.2)));

  const sTarget = gesture.handPresent ? clamp(gesture.scale, 0.55, 1.75) : 1;
  scaleCur += (sTarget - scaleCur) * (1 - Math.exp(-dt * 4));
  cakeRoot.scale.setScalar(scaleCur);

  // 旋转：基础缓慢旋转 + 手掌顺逆时针控制；OK 四散时轻微加速，营造绽放感
  spinCur += (gesture.spin - spinCur) * (1 - Math.exp(-dt * 6));
  const spinBoost = gesture.ok ? 0.5 : 0;
  cakeRoot.rotation.y += dt * (0.06 + spreadCur * 0.12 + spinCur + spinBoost);
  cakeRoot.position.y = Math.sin(time * 0.7) * 0.1;

  // 更新 shader uniform（位置插值全在 GPU）
  cakeUniforms.uSpread.value = spreadCur;
  cakeUniforms.uTime.value = time;
  cakeUniforms.uFade.value = fadeCur * introVisible;

  // 光环随散开淡入并反向缓慢旋转（跟随整体淡出）
  plateGroup.children.forEach(r => {
    r.rotation.y += dt * r.userData.speed * (1 + spreadCur);
    r.material.opacity = (0.35 + spreadCur * 0.4) * fadeCur * introVisible;
  });

  // 纯粒子蛋糕：不再有实心外壳，uGlitter 恒定为满亮度。
  cakeUniforms.uGlitter.value = 1;

  // 环绕蛋糕的金色星光环，持续缓慢旋转，不受手势影响
  updateGoldHalo(dt, time, spreadCur, introVisible);

  // 张开手掌：蜡烛"化作"发光文字——张开越充分，文字越亮、蜡烛越隐去
  // 用独立的 openCur（只看张开程度，不受捏合/OK 影响）驱动，阈值放低，
  // 手不需要张到极限也能触发切换，识别没那么精准时也能看到效果。
  const textFade = smoothstep(0.22, 0.55, openCur) * fadeCur * introVisible;
  const candleFade = (1 - smoothstep(0.18, 0.5, openCur)) * fadeCur * introVisible;
  wishTextUniforms.uTime.value = time;
  wishTextUniforms.uOpacity.value = textFade;

  // 蜡烛火焰跳动（跟随整体淡出 + 张开手掌时隐去）
  candleFlames.forEach(f => {
    const flick = 0.75 + 0.25 * Math.sin(time * 9 + f.phase) + 0.08 * Math.sin(time * 23 + f.phase * 2);
    f.light.intensity = (1.0 + flick * 0.9) * candleFade;
    f.flame.scale.setScalar(0.85 + flick * 0.3);
    f.flame.material.opacity = 0.88 * candleFade;
    f.glow.material.opacity = (0.55 + flick * 0.35) * candleFade;
    f.glow.scale.setScalar(0.8 + flick * 0.3);
    f.stick.material.opacity = candleFade;
    f.wick.material.opacity = candleFade;
  });
  candleGroup.rotation.z = Math.sin(time * 0.5) * 0.03;

  updatePhotos(time, fadeCur);
  controls.update();
  renderer.render(scene, camera);
}

/* ============================================================
   六、启动
   ============================================================ */
export function bootScene() {
  if (booted) return;
  booted = true;

  const canvas = document.getElementById("scene-canvas");
  // 某些手机（尤其是省电模式下的 iPhone，或低端安卓 GPU）在强制要求
  // "high-performance" 独立 GPU 时会创建失败，之前这里没有兜底，一旦失败
  // 整个 3D 场景就静默不渲染、没有任何提示。现在做降级重试 + 用户可见报错。
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  } catch (e1) {
    console.warn("WebGL 高性能模式创建失败，尝试默认模式", e1);
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "default", failIfMajorPerformanceCaveat: false });
    } catch (e2) {
      console.error("WebGL 渲染器创建失败", e2);
      bus.emit("ui:toast", { msg: "当前设备不支持所需的图形渲染（WebGL），场景无法显示", dur: 6000 });
      booted = false;
      return;
    }
  }
  if (!renderer.getContext()) {
    console.error("WebGL 上下文不可用");
    bus.emit("ui:toast", { msg: "当前设备不支持所需的图形渲染（WebGL），场景无法显示", dur: 6000 });
    booted = false;
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e0710);
  scene.fog = new THREE.FogExp2(0x0e0710, 0.006);

  // 发光点粒子（Points/ShaderMaterial）不需要场景光照，但新加的实心蛋糕外壳
  // 用的是会响应光照的材质，补一点柔和的半球光 + 主光，让它在握拳/静止状态下
  // 看起来像一块真正打了光的蛋糕，而不是一团黑影。
  scene.add(new THREE.HemisphereLight(0xffe3d0, 0x2a1020, 1.25));
  const keyLight = new THREE.DirectionalLight(0xffe8c8, 0.95);
  keyLight.position.set(3, 6, 4);
  scene.add(keyLight);
  // 侧后方补一个暖粉色轮廓光，勾出蛋糕边缘，奶油的光泽感更明显
  const rimLight = new THREE.DirectionalLight(0xffb3d6, 0.5);
  rimLight.position.set(-4, 2, -5);
  scene.add(rimLight);

  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);
  camera.position.set(0, 1.2, 19);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 8;
  controls.maxDistance = 34;
  controls.maxPolarAngle = Math.PI * 0.88;
  controls.target.set(0, 0.4, 0);

  clock = new THREE.Clock();

  cakeRoot = new THREE.Group();
  scene.add(cakeRoot);

  buildStars();
  buildCakeParticles();
  buildPlateRings();
  buildCandles();
  buildWishText();
  buildGoldHalo();

  // 照片由 app.js 在启动时从 /api/photos 自动加载，这里不再塞默认示例图。
  // 若调用方已提前 addPhoto（如 localStorage 恢复），则正常创建其 3D 对象。
  photos.forEach(createPhotoObject);

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (cakeUniforms) cakeUniforms.uDpr.value = Math.min(window.devicePixelRatio || 1, 2);
  });

  startIntro();
  animate();
  bus.emit("scene:ready");
  console.log("✅ 生日蛋糕粒子场景就绪");
}

const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const inTension = document.getElementById("in-tension");
const inDamping = document.getElementById("in-damping");
const inTilt = document.getElementById("in-tilt");
const outTension = document.getElementById("out-tension");
const outDamping = document.getElementById("out-damping");
const outTilt = document.getElementById("out-tilt");
const btnTop = document.getElementById("btn-top");
const btnBottom = document.getElementById("btn-bottom");
const btnSplash = document.getElementById("btn-splash");
const btnReset = document.getElementById("btn-reset");
const panel = document.getElementById("panel");
const panelToggle = document.getElementById("panel-toggle");

const THEMES = {
  kohaku: {
    top: "#d60c24",
    bottom: "#f4f3ee",
    line: "#141414",
    orbFill: "#141414",
    orbCore: "#ff6b35",
    topLabel: "紅",
    bottomLabel: "白",
    topBtnText: "紅を押す",
    bottomBtnText: "白を押す",
    topBtnBg: "#d60c24",
    topBtnColor: "#ffffff",
    bottomBtnBg: "#f4f3ee",
    bottomBtnColor: "#141414",
    textTop: "rgba(255,255,255,0.92)",
    textBottom: "rgba(20,20,20,0.9)",
    gloss: "rgba(255,255,255,0.18)",
  },
  splat: {
    top: "#ff2a85",
    bottom: "#c8ff00",
    line: "#161024",
    orbFill: "#161024",
    orbCore: "#00e5ff",
    topLabel: "INK A",
    bottomLabel: "INK B",
    topBtnText: "Pink +",
    bottomBtnText: "Lime +",
    topBtnBg: "#ff2a85",
    topBtnColor: "#ffffff",
    bottomBtnBg: "#c8ff00",
    bottomBtnColor: "#161024",
    textTop: "rgba(255,255,255,0.92)",
    textBottom: "rgba(22,16,36,0.9)",
    gloss: "rgba(255,255,255,0.34)",
  },
  ocean: {
    top: "#0b192c",
    bottom: "#00b4d8",
    line: "#90e0ef",
    orbFill: "#023e8a",
    orbCore: "#caf0f8",
    topLabel: "AIR",
    bottomLabel: "SEA",
    topBtnText: "Wave ↓",
    bottomBtnText: "Surge ↑",
    topBtnBg: "#132a46",
    topBtnColor: "#e0f7ff",
    bottomBtnBg: "#00b4d8",
    bottomBtnColor: "#041c2c",
    textTop: "rgba(202,240,248,0.28)",
    textBottom: "rgba(4,28,44,0.32)",
    gloss: "rgba(255,255,255,0.38)",
  },
};

let themeKey = "kohaku";
let width = 0;
let height = 0;
let dpr = 1;

const COLUMNS = 140;
const SPREAD = 0.24;
let tension = Number(inTension.value);
let damping = Number(inDamping.value);
let tiltDeg = Number(inTilt.value);

let balance = 0.5;
let targetBalance = 0.5;

const springs = Array.from({ length: COLUMNS }, () => ({
  y: 0,
  v: 0,
}));

const droplets = [];
const orb = {
  x: 0,
  y: 0,
  vy: 0,
  r: 42,
};

const pointer = {
  x: 0,
  y: 0,
  px: 0,
  py: 0,
  active: false,
  down: false,
};

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  orb.x = width * 0.5;
  orb.r = Math.max(30, Math.min(46, width * 0.036));
}

function baseLineY(x) {
  const rad = (tiltDeg * Math.PI) / 180;
  const centerY = height * balance;
  return centerY + (x - width * 0.5) * Math.tan(rad);
}

function getColumnIndex(x) {
  return Math.max(0, Math.min(COLUMNS - 1, Math.round((x / width) * (COLUMNS - 1))));
}

function splashAt(x, velocity, radiusCols = 5, spawnCount = 8) {
  const idx = getColumnIndex(x);
  for (let i = -radiusCols; i <= radiusCols; i++) {
    const k = idx + i;
    if (k < 0 || k >= COLUMNS) continue;
    const falloff = Math.cos((i / (radiusCols + 1)) * (Math.PI * 0.5));
    springs[k].v += velocity * falloff;
  }

  const theme = THEMES[themeKey];
  const surfaceY = baseLineY(x) + springs[idx].y;
  const dir = velocity >= 0 ? -1 : 1;
  const color = dir < 0 ? theme.bottom : theme.top;

  for (let i = 0; i < spawnCount; i++) {
    droplets.push({
      x: x + (Math.random() - 0.5) * 34,
      y: surfaceY,
      vx: (Math.random() - 0.5) * 7,
      vy: dir * (4 + Math.random() * Math.min(14, Math.abs(velocity) * 0.32 + 4)),
      r: 3 + Math.random() * 6.5,
      color,
      dir,
      life: 1,
    });
  }
  if (droplets.length > 160) {
    droplets.splice(0, droplets.length - 160);
  }
}

function applyTheme(key) {
  themeKey = key;
  const t = THEMES[key];
  btnTop.textContent = t.topBtnText;
  btnBottom.textContent = t.bottomBtnText;
  btnTop.style.background = t.topBtnBg;
  btnTop.style.color = t.topBtnColor;
  btnBottom.style.background = t.bottomBtnBg;
  btnBottom.style.color = t.bottomBtnColor;
}

// Pointer interactions
canvas.addEventListener("pointermove", (e) => {
  const rect = canvas.getBoundingClientRect();
  const nx = e.clientX - rect.left;
  const ny = e.clientY - rect.top;

  if (pointer.active) {
    const syPrev = baseLineY(pointer.x) + springs[getColumnIndex(pointer.x)].y;
    const syCurr = baseLineY(nx) + springs[getColumnIndex(nx)].y;
    const crossed =
      (pointer.y - syPrev) * (ny - syCurr) <= 0 ||
      Math.abs(ny - syCurr) < 42;

    if (crossed) {
      const vy = Math.max(-42, Math.min(42, (ny - pointer.y) * 1.15));
      const vxBoost = Math.min(18, Math.abs(nx - pointer.x) * 0.4);
      const impulse = Math.abs(vy) > 2 ? vy : (ny < syCurr ? 1 : -1) * vxBoost;
      splashAt(nx, impulse * 0.55, 4, Math.abs(impulse) > 8 ? 3 : 0);
    }
  }

  pointer.px = pointer.x;
  pointer.py = pointer.y;
  pointer.x = nx;
  pointer.y = ny;
  pointer.active = true;
});

canvas.addEventListener("pointerdown", (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  pointer.down = true;
  pointer.x = x;
  pointer.y = y;
  pointer.active = true;

  const sy = baseLineY(x) + springs[getColumnIndex(x)].y;
  const fromTop = y < sy;
  splashAt(x, fromTop ? 26 : -26, 6, 12);
});

window.addEventListener("pointerup", () => {
  pointer.down = false;
});

window.addEventListener("pointerleave", () => {
  pointer.active = false;
  pointer.down = false;
});

// Controls
btnTop.addEventListener("click", () => {
  targetBalance = Math.min(0.76, targetBalance + 0.055);
  splashAt(width * (0.28 + Math.random() * 0.44), 28, 7, 14);
});

btnBottom.addEventListener("click", () => {
  targetBalance = Math.max(0.24, targetBalance - 0.055);
  splashAt(width * (0.28 + Math.random() * 0.44), -28, 7, 14);
});

btnSplash.addEventListener("click", () => {
  splashAt(width * 0.25, 24, 6, 10);
  splashAt(width * 0.5, -32, 7, 14);
  splashAt(width * 0.75, 24, 6, 10);
});

btnReset.addEventListener("click", () => {
  targetBalance = 0.5;
  for (const s of springs) {
    s.y = 0;
    s.v = 0;
  }
  droplets.length = 0;
  splashAt(width * 0.5, 16, 6, 6);
});

inTension.addEventListener("input", () => {
  tension = Number(inTension.value);
  outTension.textContent = tension.toFixed(3);
});

inDamping.addEventListener("input", () => {
  damping = Number(inDamping.value);
  outDamping.textContent = damping.toFixed(3);
});

inTilt.addEventListener("input", () => {
  tiltDeg = Number(inTilt.value);
  outTilt.textContent = `${tiltDeg}°`;
});

panelToggle.addEventListener("click", () => {
  const collapsed = panel.classList.toggle("collapsed");
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
});

document.getElementById("swatches").addEventListener("click", (e) => {
  const btn = e.target.closest(".swatch");
  if (!btn) return;
  document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  btn.classList.add("active");
  applyTheme(btn.dataset.theme);
  splashAt(width * 0.5, -22, 7, 12);
});

window.addEventListener("resize", resize);

// Simulation + Render
let time = 0;
const leftDeltas = new Float32Array(COLUMNS);
const rightDeltas = new Float32Array(COLUMNS);

function step() {
  time += 0.016;
  balance += (targetBalance - balance) * 0.08;

  // Gentle ambient swell so surface feels alive
  for (let i = 0; i < COLUMNS; i++) {
    const s = springs[i];
    const ambient = Math.sin(time * 2.1 + i * 0.14) * 0.08;
    const accel = -tension * s.y - damping * s.v + ambient;
    s.v += accel;
    s.y += s.v;
  }

  // Wave propagation passes
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < COLUMNS; i++) {
      if (i > 0) {
        leftDeltas[i] = SPREAD * (springs[i].y - springs[i - 1].y);
        springs[i - 1].v += leftDeltas[i];
      }
      if (i < COLUMNS - 1) {
        rightDeltas[i] = SPREAD * (springs[i].y - springs[i + 1].y);
        springs[i + 1].v += rightDeltas[i];
      }
    }
    for (let i = 0; i < COLUMNS; i++) {
      if (i > 0) springs[i - 1].y += leftDeltas[i];
      if (i < COLUMNS - 1) springs[i + 1].y += rightDeltas[i];
    }
  }

  // Center orb rides the wave with spring buoyancy
  const midIdx = Math.floor(COLUMNS / 2);
  const orbTargetY = baseLineY(orb.x) + springs[midIdx].y;
  orb.vy += (orbTargetY - orb.y) * 0.14;
  orb.vy *= 0.82;
  orb.y += orb.vy;

  // Update droplets
  for (let i = droplets.length - 1; i >= 0; i--) {
    const d = droplets[i];
    d.x += d.vx;
    d.y += d.vy;
    d.vy += d.dir < 0 ? 0.42 : -0.42;
    d.life -= 0.014;
    const sy = baseLineY(d.x) + springs[getColumnIndex(d.x)].y;
    const reentered = (d.dir < 0 && d.y > sy && d.vy > 0) || (d.dir > 0 && d.y < sy && d.vy < 0);
    if (reentered) {
      springs[getColumnIndex(d.x)].v += d.vy * 0.45;
      droplets.splice(i, 1);
    } else if (d.life <= 0 || d.x < -40 || d.x > width + 40) {
      droplets.splice(i, 1);
    }
  }
}

function draw() {
  const theme = THEMES[themeKey];

  // Top region fill
  ctx.fillStyle = theme.top;
  ctx.fillRect(0, 0, width, height);

  // Big typographic labels in background (Kohaku inspired)
  const fontSize = Math.min(width * 0.18, height * 0.24, 190);
  ctx.save();
  ctx.font = `900 ${fontSize}px "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = theme.textTop;
  ctx.fillText(theme.topLabel, width * 0.14, height * Math.max(0.2, balance * 0.52));
  ctx.restore();

  // Compute smooth surface points
  const pts = new Array(COLUMNS);
  for (let i = 0; i < COLUMNS; i++) {
    const x = (i / (COLUMNS - 1)) * width;
    const y = baseLineY(x) + springs[i].y;
    pts[i] = { x, y };
  }

  // Bottom liquid region
  ctx.beginPath();
  ctx.moveTo(0, pts[0].y);
  for (let i = 0; i < COLUMNS - 1; i++) {
    const xc = (pts[i].x + pts[i + 1].x) * 0.5;
    const yc = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
  }
  ctx.lineTo(width, pts[COLUMNS - 1].y);
  ctx.lineTo(width, height + 20);
  ctx.lineTo(0, height + 20);
  ctx.closePath();
  ctx.fillStyle = theme.bottom;
  ctx.fill();

  // Subtle glossy highlight ribbon right below surface
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, pts[0].y + 8);
  for (let i = 0; i < COLUMNS - 1; i++) {
    const xc = (pts[i].x + pts[i + 1].x) * 0.5;
    const yc = (pts[i].y + pts[i + 1].y) * 0.5 + 8;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y + 8, xc, yc);
  }
  ctx.strokeStyle = theme.gloss;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.restore();

  // Bottom typographic label clipped to bottom region
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, pts[0].y);
  for (let i = 0; i < COLUMNS - 1; i++) {
    const xc = (pts[i].x + pts[i + 1].x) * 0.5;
    const yc = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
  }
  ctx.lineTo(width, pts[COLUMNS - 1].y);
  ctx.lineTo(width, height + 20);
  ctx.lineTo(0, height + 20);
  ctx.closePath();
  ctx.clip();

  ctx.font = `900 ${fontSize}px "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillStyle = theme.textBottom;
  ctx.fillText(theme.bottomLabel, width * 0.86, height * Math.min(0.84, balance + (1 - balance) * 0.52));
  ctx.restore();

  // Crisp boundary stroke
  ctx.beginPath();
  ctx.moveTo(0, pts[0].y);
  for (let i = 0; i < COLUMNS - 1; i++) {
    const xc = (pts[i].x + pts[i + 1].x) * 0.5;
    const yc = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
  }
  ctx.lineTo(width, pts[COLUMNS - 1].y);
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Center organic liquid necking around floating orb (Kohaku-style)
  const midIdx = Math.floor(COLUMNS / 2);
  const slope = (pts[Math.min(COLUMNS - 1, midIdx + 2)].y - pts[Math.max(0, midIdx - 2)].y) /
                (pts[Math.min(COLUMNS - 1, midIdx + 2)].x - pts[Math.max(0, midIdx - 2)].x || 1);
  const angle = Math.atan(slope);

  ctx.save();
  ctx.translate(orb.x, orb.y);
  ctx.rotate(angle);
  const R = orb.r;
  const neckW = R * 2.35;
  ctx.beginPath();
  ctx.moveTo(-neckW, 0);
  ctx.bezierCurveTo(-R * 1.15, -2, -R * 0.9, -R * 1.08, 0, -R * 1.08);
  ctx.bezierCurveTo(R * 0.9, -R * 1.08, R * 1.15, -2, neckW, 0);
  ctx.bezierCurveTo(R * 1.15, 2, R * 0.9, R * 1.08, 0, R * 1.08);
  ctx.bezierCurveTo(-R * 0.9, R * 1.08, -R * 1.15, 2, -neckW, 0);
  ctx.closePath();
  ctx.fillStyle = theme.orbFill;
  ctx.fill();

  // Inner glossy core
  const grad = ctx.createRadialGradient(-R * 0.25, -R * 0.25, R * 0.1, 0, 0, R * 0.65);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.35, theme.orbCore);
  grad.addColorStop(1, theme.orbFill);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.56, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Splash droplets
  for (const d of droplets) {
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r * Math.max(0.35, d.life), 0, Math.PI * 2);
    ctx.fillStyle = d.color;
    ctx.fill();
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
}

function loop() {
  step();
  draw();
  requestAnimationFrame(loop);
}

resize();
applyTheme(themeKey);
orb.y = height * 0.5;
splashAt(width * 0.5, 20, 8, 8);
loop();

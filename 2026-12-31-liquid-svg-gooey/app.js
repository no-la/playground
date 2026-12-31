const layer = document.getElementById("goo-layer");
const coreEl = document.getElementById("core-blob");
const cursorEl = document.getElementById("cursor-blob");
const blurEl = document.getElementById("goo-blur");
const matrixEl = document.getElementById("goo-matrix");

const inBlur = document.getElementById("in-blur");
const inContrast = document.getElementById("in-contrast");
const inCount = document.getElementById("in-count");
const outBlur = document.getElementById("out-blur");
const outContrast = document.getElementById("out-contrast");
const outCount = document.getElementById("out-count");

const btnBurst = document.getElementById("btn-burst");
const btnGravity = document.getElementById("btn-gravity");
const btnReset = document.getElementById("btn-reset");
const panel = document.getElementById("panel");
const panelToggle = document.getElementById("panel-toggle");

const PAD = 40; // matches .goo-layer inset: -40px
let width = window.innerWidth;
let height = window.innerHeight;
let gravityOn = false;

const pointer = {
  x: width * 0.5,
  y: height * 0.5,
  tx: width * 0.5,
  ty: height * 0.5,
  active: false,
  down: false,
};

const blobs = [];

function createBlob(opts = {}) {
  const el = document.createElement("div");
  const isAlt = opts.alt ?? Math.random() > 0.65;
  el.className = isAlt ? "blob alt" : "blob";
  const r = opts.r ?? 24 + Math.random() * 34;
  el.style.width = `${r * 2}px`;
  el.style.height = `${r * 2}px`;
  layer.appendChild(el);

  const angle = Math.random() * Math.PI * 2;
  const dist = 40 + Math.random() * Math.min(width, height) * 0.28;
  return {
    el,
    r,
    x: opts.x ?? width * 0.5 + Math.cos(angle) * dist,
    y: opts.y ?? height * 0.5 + Math.sin(angle) * dist,
    vx: opts.vx ?? (Math.random() - 0.5) * 3.2,
    vy: opts.vy ?? (Math.random() - 0.5) * 3.2,
    phase: Math.random() * Math.PI * 2,
    orbitSpeed: (Math.random() - 0.5) * 0.014,
  };
}

function setBlobCount(target) {
  while (blobs.length < target) {
    blobs.push(createBlob());
  }
  while (blobs.length > target) {
    const b = blobs.pop();
    b.el.remove();
  }
}

function updateFilter() {
  const blur = Number(inBlur.value);
  const contrast = Number(inContrast.value);
  const shift = -Math.round(contrast * 0.38);
  outBlur.textContent = blur;
  outContrast.textContent = contrast;
  blurEl.setAttribute("stdDeviation", String(blur));
  matrixEl.setAttribute(
    "values",
    `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${contrast} ${shift}`
  );
}

function burstAt(x, y, count = 6) {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const speed = 5 + Math.random() * 8;
    const b = createBlob({
      x,
      y,
      r: 14 + Math.random() * 20,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed - (gravityOn ? 4 : 0),
    });
    blobs.push(b);
  }
  // Keep total bounded for smooth DOM performance
  const maxBlobs = 36;
  while (blobs.length > maxBlobs) {
    const old = blobs.shift();
    old.el.remove();
  }
  inCount.value = Math.min(28, blobs.length);
  outCount.textContent = blobs.length;
}

function resetScene() {
  while (blobs.length) {
    blobs.pop().el.remove();
  }
  inCount.value = "14";
  outCount.textContent = "14";
  setBlobCount(14);
}

// Pointer interactions
window.addEventListener("pointermove", (e) => {
  pointer.tx = e.clientX;
  pointer.ty = e.clientY;
  if (!pointer.active) {
    pointer.active = true;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    cursorEl.classList.add("active");
  }
});

window.addEventListener("pointerdown", (e) => {
  if (e.target.closest(".panel, .topbar, .goo-dock-wrap")) return;
  pointer.down = true;
  pointer.tx = e.clientX;
  pointer.ty = e.clientY;
  pointer.active = true;
  cursorEl.classList.add("active");
  burstAt(e.clientX, e.clientY, 4);
});

window.addEventListener("pointerup", () => {
  pointer.down = false;
});

window.addEventListener("pointerleave", () => {
  pointer.active = false;
  pointer.down = false;
  cursorEl.classList.remove("active");
});

window.addEventListener("resize", () => {
  width = window.innerWidth;
  height = window.innerHeight;
});

// Controls
inBlur.addEventListener("input", updateFilter);
inContrast.addEventListener("input", updateFilter);
inCount.addEventListener("input", () => {
  const n = Number(inCount.value);
  outCount.textContent = n;
  setBlobCount(n);
});

btnBurst.addEventListener("click", () => {
  burstAt(width * 0.5, height * 0.5, 7);
});

btnGravity.addEventListener("click", () => {
  gravityOn = !gravityOn;
  btnGravity.setAttribute("aria-pressed", String(gravityOn));
  if (!gravityOn) {
    for (const b of blobs) {
      b.vy -= 4 + Math.random() * 4;
    }
  }
});

btnReset.addEventListener("click", resetScene);

panelToggle.addEventListener("click", () => {
  const collapsed = panel.classList.toggle("collapsed");
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
});

document.getElementById("swatches").addEventListener("click", (e) => {
  const btn = e.target.closest(".swatch");
  if (!btn) return;
  document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  btn.classList.add("active");
  const theme = btn.dataset.theme;
  if (theme === "kohaku") {
    document.body.removeAttribute("data-theme");
  } else {
    document.body.setAttribute("data-theme", theme);
  }
});

// Main physics loop
let t = 0;
function tick() {
  t += 0.016;
  const cx = width * 0.5;
  const cy = height * 0.5;

  // Smooth cursor blob
  pointer.x += (pointer.tx - pointer.x) * 0.24;
  pointer.y += (pointer.ty - pointer.y) * 0.24;
  cursorEl.style.transform = `translate3d(${pointer.x + PAD - 41}px, ${pointer.y + PAD - 41}px, 0)`;

  // Subtle breathing core blob
  const coreScale = 1 + Math.sin(t * 1.9) * 0.07;
  const corePullX = pointer.active ? (pointer.x - cx) * 0.05 : 0;
  const corePullY = pointer.active ? (pointer.y - cy) * 0.05 : 0;
  coreEl.style.transform = `translate3d(${cx + corePullX + PAD - 78}px, ${cy + corePullY + PAD - 78}px, 0) scale(${coreScale})`;

  for (let i = 0; i < blobs.length; i++) {
    const b = blobs[i];
    b.phase += 0.02;

    if (gravityOn) {
      b.vy += 0.36;
      b.vx *= 0.992;
      b.vy *= 0.992;
    } else {
      // Gentle spring toward center with organic swirl
      const dx = cx - b.x;
      const dy = cy - b.y;
      const dist = Math.hypot(dx, dy) || 1;
      const desired = 110 + Math.sin(b.phase) * 55;
      const pull = (dist - desired) * 0.0018;
      b.vx += (dx / dist) * pull - (dy / dist) * b.orbitSpeed * 4;
      b.vy += (dy / dist) * pull + (dx / dist) * b.orbitSpeed * 4;
      b.vx *= 0.975;
      b.vy *= 0.975;
    }

    // Pointer attraction / push
    if (pointer.active) {
      const pdx = pointer.x - b.x;
      const pdy = pointer.y - b.y;
      const pdist = Math.hypot(pdx, pdy) || 1;
      if (pdist < 220) {
        const strength = pointer.down ? 0.55 : 0.22;
        const force = (1 - pdist / 220) * strength;
        b.vx += (pdx / pdist) * force;
        b.vy += (pdy / pdist) * force;
      }
    }

    b.x += b.vx;
    b.y += b.vy;

    // Soft walls
    const margin = b.r + 12;
    if (b.x < margin) { b.x = margin; b.vx = Math.abs(b.vx) * 0.72; }
    if (b.x > width - margin) { b.x = width - margin; b.vx = -Math.abs(b.vx) * 0.72; }
    if (b.y < margin) { b.y = margin; b.vy = Math.abs(b.vy) * 0.72; }
    if (b.y > height - margin) { b.y = height - margin; b.vy = -Math.abs(b.vy) * 0.68; }

    b.el.style.transform = `translate3d(${b.x + PAD - b.r}px, ${b.y + PAD - b.r}px, 0)`;
  }

  requestAnimationFrame(tick);
}

updateFilter();
setBlobCount(14);
tick();

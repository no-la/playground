const canvas = document.getElementById("gl-canvas");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });

if (!gl) {
  document.getElementById("fallback").hidden = false;
  throw new Error("WebGL2 not available");
}

const PALETTES = [
  { a: [1.0, 0.16, 0.47], b: [0.72, 1.0, 0.0], hexA: "#ff2a78", hexB: "#b8ff00" },
  { a: [1.0, 0.42, 0.0], b: [0.0, 0.85, 1.0], hexA: "#ff6b00", hexB: "#00d9ff" },
  { a: [0.55, 0.24, 1.0], b: [1.0, 0.9, 0.0], hexA: "#8b3dff", hexB: "#ffe600" },
  { a: [0.85, 0.02, 0.16], b: [0.95, 0.94, 0.91], hexA: "#d90429", hexB: "#f4f3ee" },
];

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

// Stamp shader: paints organic lobed Splatoon ink splats into ping-pong RGBA8 FBO
// R = Team A height, G = Team B height, B = Freshness/ripple energy
const STAMP_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_prev;
uniform vec2 u_res;
uniform vec2 u_center;
uniform float u_radius;
uniform float u_team;      // 0.0 = Team A, 1.0 = Team B
uniform float u_seed;
uniform float u_spiky;     // lobe irregularity
out vec4 outColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec4 prev = texture(u_prev, v_uv);

  vec2 d = (v_uv - u_center) * vec2(u_res.x / u_res.y, 1.0);
  float dist = length(d);
  float angle = atan(d.y, d.x);

  // Organic multi-frequency splat contour
  float lobes =
    0.16 * sin(angle * 5.0 + u_seed * 6.28) +
    0.11 * sin(angle * 9.0 - u_seed * 11.3) +
    0.07 * cos(angle * 13.0 + u_seed * 19.7);
  float effR = u_radius * (1.0 + lobes * u_spiky);

  float ink = smoothstep(effR, effR * 0.62, dist);
  if (ink <= 0.001) {
    outColor = prev;
    return;
  }

  // Fresh splat replaces opposing team cleanly and builds raised thickness
  float r = prev.r;
  float g = prev.g;
  float fresh = prev.b;

  if (u_team < 0.5) {
    r = max(r, ink);
    g = g * (1.0 - smoothstep(0.18, 0.55, ink));
  } else {
    g = max(g, ink);
    r = r * (1.0 - smoothstep(0.18, 0.55, ink));
  }
  fresh = max(fresh, ink);

  outColor = vec4(r, g, fresh, 1.0);
}
`;

// Advect/decay pass: optional gravity drip + freshness decay
const STEP_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_prev;
uniform vec2 u_texel;
uniform float u_drip;
out vec4 outColor;

float hash1(float x) {
  return fract(sin(x * 127.1) * 43758.5453);
}

void main() {
  vec4 cur = texture(u_prev, v_uv);

  if (u_drip > 0.5) {
    // Column-varying drip speed so ink forms natural rivulets
    float col = floor(v_uv.x * 160.0);
    float speed = 0.6 + 1.8 * hash1(col);
    vec4 above = texture(u_prev, v_uv + vec2(0.0, u_texel.y * speed));
    // Only drip where ink above is thick
    float dripA = smoothstep(0.62, 0.92, above.r) * 0.14;
    float dripB = smoothstep(0.62, 0.92, above.g) * 0.14;
    cur.r = max(cur.r, min(above.r, cur.r + dripA));
    cur.g = max(cur.g, min(above.g, cur.g + dripB));
    if (dripA > dripB && cur.r > 0.45) cur.g *= 0.92;
    if (dripB > dripA && cur.g > 0.45) cur.r *= 0.92;
  }

  cur.b = max(0.0, cur.b - 0.016);
  outColor = cur;
}
`;

// Display pass: renders studio arena floor + thick raised glossy Splatoon ink with Sobel normals
const DISPLAY_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_map;
uniform vec2 u_res;
uniform vec2 u_texel;
uniform float u_time;
uniform float u_gloss;
uniform float u_height;
uniform vec3 u_colA;
uniform vec3 u_colB;
out vec4 outColor;

float sampleHeight(vec2 uv) {
  vec4 m = texture(u_map, uv);
  float h = max(m.r, m.g);
  // Subtle animated wet surface undulation inside thick ink
  float ripple = sin(uv.x * 46.0 + u_time * 2.2) * cos(uv.y * 38.0 - u_time * 1.8) * 0.025;
  float freshWobble = sin((uv.x + uv.y) * 70.0 - u_time * 8.0) * m.b * 0.045;
  return h + (ripple + freshWobble) * smoothstep(0.35, 0.85, h);
}

vec3 arenaFloor(vec2 uv) {
  // Subtle concrete / skatepark tile floor (Splatoon stage vibe)
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 tile = uv * aspect * 10.0;
  vec2 g = abs(fract(tile - 0.5) - 0.5) / fwidth(tile);
  float line = 1.0 - min(min(g.x, g.y), 1.0);

  // Subtle diagonal hazard stripe accent along center line
  float centerBand = smoothstep(0.012, 0.0, abs(uv.x - 0.5));
  float vig = 1.0 - 0.28 * length((uv - 0.5) * 1.4);

  vec3 floorCol = vec3(0.16, 0.18, 0.22) * vig;
  floorCol = mix(floorCol, vec3(0.24, 0.27, 0.33), line * 0.38);
  floorCol = mix(floorCol, vec3(0.32, 0.35, 0.42), centerBand * 0.35);
  return floorCol;
}

void main() {
  vec4 m = texture(u_map, v_uv);
  float hC = max(m.r, m.g);
  vec3 bg = arenaFloor(v_uv);

  // Crisp Splatoon puddle silhouette with soft contact shadow around edge
  float shadow = smoothstep(0.06, 0.34, hC);
  bg *= (1.0 - shadow * 0.42);

  float mask = smoothstep(0.28, 0.42, hC);
  if (mask < 0.001) {
    outColor = vec4(bg, 1.0);
    return;
  }

  // Sobel-like gradient from heightmap for raised 3D paint normal
  vec2 ox = vec2(u_texel.x * 2.2, 0.0);
  vec2 oy = vec2(0.0, u_texel.y * 2.2);
  float hL = sampleHeight(v_uv - ox);
  float hR = sampleHeight(v_uv + ox);
  float hD = sampleHeight(v_uv - oy);
  float hU = sampleHeight(v_uv + oy);

  vec3 N = normalize(vec3((hL - hR) * 3.8 * u_height, (hD - hU) * 3.8 * u_height, 1.0));
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L1 = normalize(vec3(-0.42, 0.62, 0.85));
  vec3 L2 = normalize(vec3(0.58, -0.45, 0.68));
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);

  float diff = max(dot(N, L1), 0.0);
  float spec1 = pow(max(dot(N, H1), 0.0), 36.0) * u_gloss;
  float spec2 = pow(max(dot(N, H2), 0.0), 18.0) * 0.42 * u_gloss;
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.5);

  // Pick dominant team color cleanly (Splatoon inks don't muddy into brown)
  float teamBlend = smoothstep(-0.08, 0.08, m.g - m.r);
  vec3 baseCol = mix(u_colA, u_colB, teamBlend);

  // Subtle internal glossy marbling
  float sheen = 0.5 + 0.5 * sin(v_uv.x * 28.0 + v_uv.y * 22.0 + u_time * 1.4);
  vec3 inkCol = baseCol * (0.72 + 0.34 * diff + 0.06 * sheen);

  // Crisp glossy specular & wet rim bevel
  inkCol += vec3(1.0) * (spec1 * 0.92 + spec2 * 0.35);
  inkCol += mix(baseCol, vec3(1.0), 0.55) * fresnel * 0.35;

  // Darker thickened rim right on the silhouette border
  float rim = smoothstep(0.42, 0.28, hC);
  inkCol *= (1.0 - rim * 0.25);

  outColor = vec4(mix(bg, inkCol, mask), 1.0);
}
`;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s));
  }
  return s;
}

function makeProgram(fragSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT_SRC));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(p));
  }
  return p;
}

const stampProg = makeProgram(STAMP_FRAG);
const stepProg = makeProgram(STEP_FRAG);
const displayProg = makeProgram(DISPLAY_FRAG);

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

let width = 0;
let height = 0;
let dpr = 1;
let fboW = 1024;
let fboH = 576;
let targets = [];
let ping = 0;

function createTarget(w, h) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo, w, h };
}

function clearTargets() {
  for (const t of targets) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.w, t.h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  turfGrid.fill(0);
  updateTurfUI();
}

// Fast CPU mirror grid (64x36) for zero-stall Turf War percentage
const GRID_W = 64;
const GRID_H = 36;
const turfGrid = new Uint8Array(GRID_W * GRID_H);

function markTurf(uvX, uvY, radiusNorm, team) {
  const aspect = width / (height || 1);
  const rx = Math.ceil((radiusNorm / aspect) * GRID_W);
  const ry = Math.ceil(radiusNorm * GRID_H);
  const cx = Math.floor(uvX * GRID_W);
  const cy = Math.floor(uvY * GRID_H);
  const val = team === 0 ? 1 : 2;
  for (let y = Math.max(0, cy - ry); y <= Math.min(GRID_H - 1, cy + ry); y++) {
    for (let x = Math.max(0, cx - rx); x <= Math.min(GRID_W - 1, cx + rx); x++) {
      const dx = ((x + 0.5) / GRID_W - uvX) * aspect;
      const dy = (y + 0.5) / GRID_H - uvY;
      if (dx * dx + dy * dy <= radiusNorm * radiusNorm * 0.78) {
        turfGrid[y * GRID_W + x] = val;
      }
    }
  }
}

const pctAEl = document.getElementById("pct-a");
const pctBEl = document.getElementById("pct-b");
const barAEl = document.getElementById("bar-a");
const barBEl = document.getElementById("bar-b");

function updateTurfUI() {
  let a = 0;
  let b = 0;
  for (let i = 0; i < turfGrid.length; i++) {
    if (turfGrid[i] === 1) a++;
    else if (turfGrid[i] === 2) b++;
  }
  const total = turfGrid.length;
  const pa = Math.round((a / total) * 100);
  const pb = Math.round((b / total) * 100);
  pctAEl.textContent = `${pa}%`;
  pctBEl.textContent = `${pb}%`;
  barAEl.style.width = `${pa}%`;
  barBEl.style.width = `${pb}%`;
}

function stampCircle(uvX, uvY, radius, team, spiky = 1.0) {
  const src = targets[ping];
  const dst = targets[1 - ping];

  gl.useProgram(stampProg);
  gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
  gl.viewport(0, 0, dst.w, dst.h);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, src.tex);
  gl.uniform1i(gl.getUniformLocation(stampProg, "u_prev"), 0);
  gl.uniform2f(gl.getUniformLocation(stampProg, "u_res"), dst.w, dst.h);
  gl.uniform2f(gl.getUniformLocation(stampProg, "u_center"), uvX, uvY);
  gl.uniform1f(gl.getUniformLocation(stampProg, "u_radius"), radius);
  gl.uniform1f(gl.getUniformLocation(stampProg, "u_team"), team);
  gl.uniform1f(gl.getUniformLocation(stampProg, "u_seed"), Math.random());
  gl.uniform1f(gl.getUniformLocation(stampProg, "u_spiky"), spiky);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  ping = 1 - ping;
  markTurf(uvX, uvY, radius, team);
}

function splat(uvX, uvY, team, mode) {
  const aspect = width / (height || 1);
  if (mode === "roller") {
    stampCircle(uvX, uvY, 0.085, team, 0.25);
    // Tiny edge droplets
    if (Math.random() < 0.45) {
      const a = Math.random() * Math.PI * 2;
      const dist = 0.08 + Math.random() * 0.04;
      stampCircle(uvX + (Math.cos(a) * dist) / aspect, uvY + Math.sin(a) * dist, 0.016, team, 0.5);
    }
  } else if (mode === "bomb") {
    stampCircle(uvX, uvY, 0.13, team, 1.35);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const dist = 0.09 + Math.random() * 0.15;
      const r = 0.014 + Math.random() * 0.036;
      stampCircle(uvX + (Math.cos(a) * dist) / aspect, uvY + Math.sin(a) * dist, r, team, 0.9);
    }
  } else {
    // Shooter
    stampCircle(uvX, uvY, 0.055 + Math.random() * 0.02, team, 1.05);
    const drops = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < drops; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 0.045 + Math.random() * 0.08;
      const r = 0.01 + Math.random() * 0.02;
      stampCircle(uvX + (Math.cos(a) * dist) / aspect, uvY + Math.sin(a) * dist, r, team, 0.7);
    }
  }
  updateTurfUI();
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);

  if (targets.length === 0) {
    fboW = Math.min(1280, Math.max(640, Math.floor(width)));
    fboH = Math.min(900, Math.max(420, Math.floor(height)));
    targets = [createTarget(fboW, fboH), createTarget(fboW, fboH)];
    clearTargets();
    seedInitialSplats();
  }
}

function seedInitialSplats() {
  splat(0.32, 0.56, 0, "bomb");
  splat(0.24, 0.42, 0, "shooter");
  splat(0.68, 0.48, 1, "bomb");
  splat(0.76, 0.62, 1, "shooter");
}

// State
let activeTeam = 0;
let brushMode = "shooter";
let paletteIdx = 0;
let gloss = 1.25;
let inkHeight = 1.35;
let dripOn = false;

function applyPalette(idx) {
  paletteIdx = idx;
  const p = PALETTES[idx];
  document.documentElement.style.setProperty("--team-a", p.hexA);
  document.documentElement.style.setProperty("--team-b", p.hexB);
}

// Pointer events
let drawing = false;
let drawTeam = 0;
let lastX = 0;
let lastY = 0;

function toUV(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left) / rect.width,
    y: 1.0 - (clientY - rect.top) / rect.height,
  };
}

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("pointerdown", (e) => {
  drawing = true;
  drawTeam = e.button === 2 ? 1 - activeTeam : activeTeam;
  const uv = toUV(e.clientX, e.clientY);
  lastX = uv.x;
  lastY = uv.y;
  splat(uv.x, uv.y, drawTeam, brushMode);
});

canvas.addEventListener("pointermove", (e) => {
  if (!drawing) return;
  const uv = toUV(e.clientX, e.clientY);
  const dist = Math.hypot(uv.x - lastX, uv.y - lastY);
  const stepDist = brushMode === "roller" ? 0.015 : brushMode === "bomb" ? 0.09 : 0.032;
  if (dist >= stepDist) {
    const steps = Math.min(8, Math.ceil(dist / stepDist));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      splat(lastX + (uv.x - lastX) * t, lastY + (uv.y - lastY) * t, drawTeam, brushMode);
    }
    lastX = uv.x;
    lastY = uv.y;
  }
});

window.addEventListener("pointerup", () => {
  drawing = false;
});

// UI controls
const btnTeamA = document.getElementById("btn-team-a");
const btnTeamB = document.getElementById("btn-team-b");
btnTeamA.addEventListener("click", () => {
  activeTeam = 0;
  btnTeamA.classList.add("active");
  btnTeamB.classList.remove("active");
});
btnTeamB.addEventListener("click", () => {
  activeTeam = 1;
  btnTeamB.classList.add("active");
  btnTeamA.classList.remove("active");
});

document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    brushMode = btn.dataset.mode;
  });
});

document.getElementById("palettes").addEventListener("click", (e) => {
  const btn = e.target.closest(".swatch");
  if (!btn) return;
  document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  btn.classList.add("active");
  applyPalette(Number(btn.dataset.pal));
});

const inGloss = document.getElementById("in-gloss");
const inHeight = document.getElementById("in-height");
const outGloss = document.getElementById("out-gloss");
const outHeight = document.getElementById("out-height");

inGloss.addEventListener("input", () => {
  gloss = Number(inGloss.value);
  outGloss.textContent = gloss.toFixed(2);
});

inHeight.addEventListener("input", () => {
  inkHeight = Number(inHeight.value);
  outHeight.textContent = inkHeight.toFixed(2);
});

const btnDrip = document.getElementById("btn-drip");
btnDrip.addEventListener("click", () => {
  dripOn = !dripOn;
  btnDrip.setAttribute("aria-pressed", String(dripOn));
});

document.getElementById("btn-clear").addEventListener("click", clearTargets);

const panel = document.getElementById("panel");
const panelToggle = document.getElementById("panel-toggle");
panelToggle.addEventListener("click", () => {
  const collapsed = panel.classList.toggle("collapsed");
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
});

window.addEventListener("resize", resize);

let start = performance.now();
function frame(now) {
  const t = (now - start) * 0.001;

  // Step pass (drip + freshness decay)
  const src = targets[ping];
  const dst = targets[1 - ping];
  gl.useProgram(stepProg);
  gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
  gl.viewport(0, 0, dst.w, dst.h);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, src.tex);
  gl.uniform1i(gl.getUniformLocation(stepProg, "u_prev"), 0);
  gl.uniform2f(gl.getUniformLocation(stepProg, "u_texel"), 1 / dst.w, 1 / dst.h);
  gl.uniform1f(gl.getUniformLocation(stepProg, "u_drip"), dripOn ? 1.0 : 0.0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  ping = 1 - ping;

  // Display pass
  const pal = PALETTES[paletteIdx];
  gl.useProgram(displayProg);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, targets[ping].tex);
  gl.uniform1i(gl.getUniformLocation(displayProg, "u_map"), 0);
  gl.uniform2f(gl.getUniformLocation(displayProg, "u_res"), canvas.width, canvas.height);
  gl.uniform2f(gl.getUniformLocation(displayProg, "u_texel"), 1 / fboW, 1 / fboH);
  gl.uniform1f(gl.getUniformLocation(displayProg, "u_time"), t);
  gl.uniform1f(gl.getUniformLocation(displayProg, "u_gloss"), gloss);
  gl.uniform1f(gl.getUniformLocation(displayProg, "u_height"), inkHeight);
  gl.uniform3fv(gl.getUniformLocation(displayProg, "u_colA"), pal.a);
  gl.uniform3fv(gl.getUniformLocation(displayProg, "u_colB"), pal.b);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  requestAnimationFrame(frame);
}

applyPalette(0);
resize();
requestAnimationFrame(frame);

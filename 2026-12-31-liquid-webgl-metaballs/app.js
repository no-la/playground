const canvas = document.getElementById("gl-canvas");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });

if (!gl) {
  document.getElementById("fallback").hidden = false;
  throw new Error("WebGL2 not available");
}

const MAX_BALLS = 28;

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform int u_count;
uniform int u_material;
uniform float u_blend;
uniform float u_gloss;
uniform vec4 u_balls[${MAX_BALLS}];   // xy = pos (px), z = radius (px), w = colorMix (0 or 1)

out vec4 outColor;

vec3 studioBackdrop(vec2 uv, int matId) {
  // Subtle crisp grid + studio gradient so refraction is immediately legible
  vec2 gridUv = uv * 12.0;
  vec2 cell = abs(fract(gridUv - 0.5) - 0.5) / fwidth(gridUv);
  float line = 1.0 - min(min(cell.x, cell.y), 1.0);

  if (matId == 0) {
    // Clear Water on bright studio grid
    vec3 base = mix(vec3(0.91, 0.95, 0.99), vec3(0.75, 0.86, 0.96), uv.y);
    float stripe = smoothstep(0.42, 0.58, sin(uv.x * 16.0 + uv.y * 8.0) * 0.5 + 0.5);
    base = mix(base, vec3(0.82, 0.91, 0.98), stripe * 0.35);
    return mix(base, vec3(0.55, 0.72, 0.88), line * 0.28);
  } else if (matId == 1) {
    // Mercury on dark studio
    vec3 base = mix(vec3(0.06, 0.08, 0.12), vec3(0.14, 0.18, 0.25), uv.y);
    return mix(base, vec3(0.32, 0.4, 0.52), line * 0.24);
  } else if (matId == 2) {
    // Neon Jelly on deep ink dark
    vec3 base = mix(vec3(0.05, 0.05, 0.1), vec3(0.11, 0.08, 0.18), uv.y);
    return mix(base, vec3(0.25, 0.22, 0.38), line * 0.22);
  } else {
    // Kohaku gloss on warm paper
    vec3 base = mix(vec3(0.96, 0.95, 0.93), vec3(0.90, 0.88, 0.85), uv.y);
    return mix(base, vec3(0.80, 0.76, 0.72), line * 0.24);
  }
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
  vec2 uv = px / u_res;

  float field = 0.0;
  vec2 grad = vec2(0.0);
  float colorWeight = 0.0;
  float totalWeight = 0.0;

  for (int i = 0; i < ${MAX_BALLS}; i++) {
    if (i >= u_count) break;
    vec4 b = u_balls[i];
    vec2 d = px - b.xy;
    float r = b.z * u_blend;
    float d2 = dot(d, d) + 1.0;
    float contrib = (r * r) / d2;
    field += contrib;
    // Analytical gradient of r^2 / (|d|^2 + 1)
    grad += (-2.0 * contrib / d2) * d;
    colorWeight += contrib * b.w;
    totalWeight += contrib;
  }

  vec3 bg = studioBackdrop(uv, u_material);

  float threshold = 1.0;
  float edgeWidth = 0.06;
  float mask = smoothstep(threshold - edgeWidth, threshold + edgeWidth, field);

  // Soft drop shadow outside liquid
  float shadow = smoothstep(threshold - 0.35, threshold, field) * (1.0 - mask);
  bg *= (1.0 - shadow * (u_material == 0 || u_material == 3 ? 0.16 : 0.32));

  if (mask < 0.001) {
    outColor = vec4(bg, 1.0);
    return;
  }

  // Construct 3D surface normal from 2D scalar field gradient
  float dome = clamp((field - threshold) * 0.55, 0.0, 2.5);
  vec2 nxy = -grad * 24.0;
  float nz = 0.85 + dome * 0.9;
  vec3 N = normalize(vec3(nxy.x, -nxy.y, nz));
  vec3 V = vec3(0.0, 0.0, 1.0);

  vec3 L1 = normalize(vec3(-0.45, 0.65, 0.85));
  vec3 L2 = normalize(vec3(0.65, -0.45, 0.60));
  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);

  float diff1 = max(dot(N, L1), 0.0);
  float spec1 = pow(max(dot(N, H1), 0.0), 48.0) * u_gloss;
  float spec2 = pow(max(dot(N, H2), 0.0), 22.0) * 0.45 * u_gloss;
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

  float mixRatio = clamp(colorWeight / max(totalWeight, 0.0001), 0.0, 1.0);
  vec3 liquidCol;

  if (u_material == 0) {
    // Clear Water / Glass with chromatic refraction
    vec2 refrUv = uv + N.xy * 0.045;
    float rCh = studioBackdrop(refrUv + N.xy * 0.006, u_material).r;
    float gCh = studioBackdrop(refrUv, u_material).g;
    float bCh = studioBackdrop(refrUv - N.xy * 0.006, u_material).b;
    vec3 refr = vec3(rCh, gCh, bCh);
    vec3 tint = mix(vec3(0.76, 0.93, 1.0), vec3(0.88, 0.97, 1.0), diff1);
    liquidCol = refr * tint;
    liquidCol += vec3(0.55, 0.85, 1.0) * fresnel * 0.55;
    liquidCol += vec3(1.0) * (spec1 * 1.15 + spec2 * 0.5);
  } else if (u_material == 1) {
    // Liquid Mercury (high-contrast chrome reflection)
    vec3 R = reflect(-V, N);
    float horizon = smoothstep(-0.2, 0.25, R.y);
    vec3 env = mix(vec3(0.08, 0.11, 0.18), vec3(0.92, 0.96, 1.0), horizon);
    float band = smoothstep(0.65, 0.95, sin(R.x * 9.0 + R.y * 5.0 + u_time * 0.4) * 0.5 + 0.5);
    env = mix(env, vec3(0.62, 0.78, 0.98), band * 0.35);
    liquidCol = env * (0.75 + 0.35 * diff1) + vec3(1.0) * (spec1 * 1.3 + fresnel * 0.4);
  } else if (u_material == 2) {
    // Splatoon Neon Jelly (Pink + Lime blending)
    vec3 cA = vec3(1.0, 0.16, 0.52);
    vec3 cB = vec3(0.78, 1.0, 0.06);
    vec3 base = mix(cA, cB, smoothstep(0.2, 0.8, mixRatio));
    vec3 sub = base * (0.55 + 0.55 * diff1);
    liquidCol = sub + base * fresnel * 0.65 + vec3(1.0) * (spec1 * 1.1 + spec2 * 0.4);
  } else {
    // Kohaku Enamel Gloss (Crimson + Porcelain)
    vec3 cA = vec3(0.84, 0.04, 0.14);
    vec3 cB = vec3(0.97, 0.96, 0.94);
    vec3 base = mix(cA, cB, smoothstep(0.3, 0.7, mixRatio));
    vec3 lit = base * (0.62 + 0.45 * diff1);
    liquidCol = lit + vec3(1.0, 0.96, 0.95) * (spec1 * 1.05 + spec2 * 0.35) - vec3(0.18) * fresnel * 0.45;
  }

  vec3 finalCol = mix(bg, liquidCol, mask);
  outColor = vec4(finalCol, 1.0);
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

const prog = gl.createProgram();
gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
  throw new Error(gl.getProgramInfoLog(prog));
}
gl.useProgram(prog);

const uRes = gl.getUniformLocation(prog, "u_res");
const uTime = gl.getUniformLocation(prog, "u_time");
const uCount = gl.getUniformLocation(prog, "u_count");
const uMaterial = gl.getUniformLocation(prog, "u_material");
const uBlend = gl.getUniformLocation(prog, "u_blend");
const uGloss = gl.getUniformLocation(prog, "u_gloss");
const uBalls = gl.getUniformLocation(prog, "u_balls");

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

let width = 0;
let height = 0;
let dpr = 1;
let materialId = 0;
let blend = 1.15;
let gloss = 1.0;
let gravityOn = false;

const pointer = {
  x: 0,
  y: 0,
  tx: 0,
  ty: 0,
  active: false,
  down: false,
};

const balls = [];
const ballData = new Float32Array(MAX_BALLS * 4);

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
}

function seedBalls() {
  balls.length = 0;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseR = Math.min(width, height) * 0.068;

  // Ball 0 is the cursor-following metaball
  balls.push({
    x: cx,
    y: cy,
    vx: 0,
    vy: 0,
    r: baseR * 0.9,
    colorMix: 0,
    isCursor: true,
    phase: 0,
  });

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const dist = baseR * (1.2 + Math.random() * 2.5);
    balls.push({
      x: cx + Math.cos(a) * dist,
      y: cy + Math.sin(a) * dist,
      vx: (Math.random() - 0.5) * 3.5,
      vy: (Math.random() - 0.5) * 3.5,
      r: baseR * (0.55 + Math.random() * 0.65),
      colorMix: i % 2 === 0 ? 0 : 1,
      isCursor: false,
      phase: Math.random() * Math.PI * 2,
    });
  }
}

function burstAt(x, y) {
  const baseR = Math.min(width, height) * 0.05;
  for (let i = 0; i < 4; i++) {
    if (balls.length >= MAX_BALLS) {
      balls.splice(1, 1);
    }
    const a = Math.random() * Math.PI * 2;
    const spd = 4 + Math.random() * 7;
    balls.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - (gravityOn ? 5 : 0),
      r: baseR * (0.5 + Math.random() * 0.5),
      colorMix: Math.random() > 0.5 ? 1 : 0,
      isCursor: false,
      phase: Math.random() * Math.PI * 2,
    });
  }
}

// Pointer events
canvas.addEventListener("pointermove", (e) => {
  pointer.tx = e.clientX;
  pointer.ty = e.clientY;
  if (!pointer.active) {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  }
});

canvas.addEventListener("pointerdown", (e) => {
  pointer.tx = e.clientX;
  pointer.ty = e.clientY;
  pointer.active = true;
  pointer.down = true;
  burstAt(e.clientX, e.clientY);
});

window.addEventListener("pointerup", () => {
  pointer.down = false;
});

window.addEventListener("pointerleave", () => {
  pointer.active = false;
  pointer.down = false;
});

// Controls
const inBlend = document.getElementById("in-blend");
const inGloss = document.getElementById("in-gloss");
const outBlend = document.getElementById("out-blend");
const outGloss = document.getElementById("out-gloss");
const btnGravity = document.getElementById("btn-gravity");
const btnBurst = document.getElementById("btn-burst");
const btnReset = document.getElementById("btn-reset");
const panel = document.getElementById("panel");
const panelToggle = document.getElementById("panel-toggle");

inBlend.addEventListener("input", () => {
  blend = Number(inBlend.value);
  outBlend.textContent = blend.toFixed(2);
});

inGloss.addEventListener("input", () => {
  gloss = Number(inGloss.value);
  outGloss.textContent = gloss.toFixed(2);
});

btnGravity.addEventListener("click", () => {
  gravityOn = !gravityOn;
  btnGravity.setAttribute("aria-pressed", String(gravityOn));
  if (!gravityOn) {
    for (let i = 1; i < balls.length; i++) {
      balls[i].vy -= 4 + Math.random() * 4;
    }
  }
});

btnBurst.addEventListener("click", () => {
  burstAt(width * 0.5, height * 0.5);
});

btnReset.addEventListener("click", seedBalls);

panelToggle.addEventListener("click", () => {
  const collapsed = panel.classList.toggle("collapsed");
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
});

document.getElementById("materials").addEventListener("click", (e) => {
  const btn = e.target.closest(".swatch");
  if (!btn) return;
  document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  btn.classList.add("active");
  materialId = Number(btn.dataset.mat);
});

window.addEventListener("resize", resize);

let start = performance.now();

function frame(now) {
  const t = (now - start) * 0.001;
  const cx = width * 0.5;
  const cy = height * 0.5;

  // Update cursor metaball
  const cBall = balls[0];
  if (pointer.active) {
    pointer.x += (pointer.tx - pointer.x) * 0.25;
    pointer.y += (pointer.ty - pointer.y) * 0.25;
    cBall.x = pointer.x;
    cBall.y = pointer.y;
  } else {
    cBall.x = cx + Math.cos(t * 0.9) * Math.min(width, height) * 0.16;
    cBall.y = cy + Math.sin(t * 1.25) * Math.min(width, height) * 0.12;
  }

  for (let i = 1; i < balls.length; i++) {
    const b = balls[i];
    b.phase += 0.018;

    if (gravityOn) {
      b.vy += 0.34;
      b.vx *= 0.992;
      b.vy *= 0.992;
    } else {
      const dx = cx - b.x;
      const dy = cy - b.y;
      const dist = Math.hypot(dx, dy) || 1;
      const orbitR = Math.min(width, height) * 0.18 + Math.sin(b.phase) * 44;
      const spring = (dist - orbitR) * 0.0016;
      b.vx += (dx / dist) * spring - (dy / dist) * 0.04;
      b.vy += (dy / dist) * spring + (dx / dist) * 0.04;
      b.vx *= 0.98;
      b.vy *= 0.98;
    }

    if (pointer.active) {
      const pdx = pointer.x - b.x;
      const pdy = pointer.y - b.y;
      const pdist = Math.hypot(pdx, pdy) || 1;
      if (pdist < 240) {
        const pull = (1 - pdist / 240) * (pointer.down ? 0.65 : 0.25);
        b.vx += (pdx / pdist) * pull;
        b.vy += (pdy / pdist) * pull;
      }
    }

    b.x += b.vx;
    b.y += b.vy;

    const pad = b.r * 0.8 + 10;
    if (b.x < pad) { b.x = pad; b.vx = Math.abs(b.vx) * 0.78; }
    if (b.x > width - pad) { b.x = width - pad; b.vx = -Math.abs(b.vx) * 0.78; }
    if (b.y < pad) { b.y = pad; b.vy = Math.abs(b.vy) * 0.78; }
    if (b.y > height - pad) { b.y = height - pad; b.vy = -Math.abs(b.vy) * 0.72; }
  }

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    ballData[i * 4 + 0] = b.x * dpr;
    ballData[i * 4 + 1] = b.y * dpr;
    ballData[i * 4 + 2] = b.r * dpr;
    ballData[i * 4 + 3] = b.colorMix;
  }

  gl.uniform2f(uRes, canvas.width, canvas.height);
  gl.uniform1f(uTime, t);
  gl.uniform1i(uCount, balls.length);
  gl.uniform1i(uMaterial, materialId);
  gl.uniform1f(uBlend, blend);
  gl.uniform1f(uGloss, gloss);
  gl.uniform4fv(uBalls, ballData);

  gl.drawArrays(gl.TRIANGLES, 0, 3);
  requestAnimationFrame(frame);
}

resize();
seedBalls();
requestAnimationFrame(frame);

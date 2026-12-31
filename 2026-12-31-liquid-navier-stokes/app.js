const canvas = document.getElementById("gl-canvas");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });

if (!gl) {
  document.getElementById("fallback").hidden = false;
  throw new Error("WebGL2 not available");
}

const extFloat = gl.getExtension("EXT_color_buffer_float");
const extHalfFloat = gl.getExtension("EXT_color_buffer_half_float");
const supportLinear = Boolean(gl.getExtension("OES_texture_float_linear"));

if (!extFloat && !extHalfFloat) {
  document.getElementById("fallback").hidden = false;
  throw new Error("Floating point FBO not supported");
}

const TEX_FILTER = supportLinear ? gl.LINEAR : gl.NEAREST;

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

const SPLAT_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_target;
uniform float u_aspect;
uniform vec2 u_point;
uniform vec3 u_color;
uniform float u_radius;
out vec4 outColor;
void main() {
  vec2 p = v_uv - u_point;
  p.x *= u_aspect;
  vec3 splat = exp(-dot(p, p) / u_radius) * u_color;
  vec3 base = texture(u_target, v_uv).xyz;
  outColor = vec4(base + splat, 1.0);
}
`;

const ADVECTION_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_velocity;
uniform sampler2D u_source;
uniform vec2 u_texelSize;
uniform float u_dt;
uniform float u_dissipation;
out vec4 outColor;
void main() {
  vec2 coord = v_uv - u_dt * texture(u_velocity, v_uv).xy * u_texelSize;
  outColor = u_dissipation * texture(u_source, coord);
}
`;

const DIVERGENCE_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_velocity;
uniform vec2 u_texelSize;
out vec4 outColor;
void main() {
  float L = texture(u_velocity, v_uv - vec2(u_texelSize.x, 0.0)).x;
  float R = texture(u_velocity, v_uv + vec2(u_texelSize.x, 0.0)).x;
  float B = texture(u_velocity, v_uv - vec2(0.0, u_texelSize.y)).y;
  float T = texture(u_velocity, v_uv + vec2(0.0, u_texelSize.y)).y;
  vec2 C = texture(u_velocity, v_uv).xy;
  if (v_uv.x - u_texelSize.x < 0.0) L = -C.x;
  if (v_uv.x + u_texelSize.x > 1.0) R = -C.x;
  if (v_uv.y - u_texelSize.y < 0.0) B = -C.y;
  if (v_uv.y + u_texelSize.y > 1.0) T = -C.y;
  float div = 0.5 * (R - L + T - B);
  outColor = vec4(div, 0.0, 0.0, 1.0);
}
`;

const CURL_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_velocity;
uniform vec2 u_texelSize;
out vec4 outColor;
void main() {
  float L = texture(u_velocity, v_uv - vec2(u_texelSize.x, 0.0)).y;
  float R = texture(u_velocity, v_uv + vec2(u_texelSize.x, 0.0)).y;
  float B = texture(u_velocity, v_uv - vec2(0.0, u_texelSize.y)).x;
  float T = texture(u_velocity, v_uv + vec2(0.0, u_texelSize.y)).x;
  float vorticity = R - L - T + B;
  outColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
}
`;

const VORTICITY_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_velocity;
uniform sampler2D u_curl;
uniform vec2 u_texelSize;
uniform float u_curlStrength;
uniform float u_dt;
out vec4 outColor;
void main() {
  float L = texture(u_curl, v_uv - vec2(u_texelSize.x, 0.0)).x;
  float R = texture(u_curl, v_uv + vec2(u_texelSize.x, 0.0)).x;
  float B = texture(u_curl, v_uv - vec2(0.0, u_texelSize.y)).x;
  float T = texture(u_curl, v_uv + vec2(0.0, u_texelSize.y)).x;
  float C = texture(u_curl, v_uv).x;

  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(L) - abs(R));
  force /= length(force) + 0.0001;
  force *= u_curlStrength * C;
  force.y *= -1.0;

  vec2 vel = texture(u_velocity, v_uv).xy + force * u_dt;
  vel = clamp(vel, vec2(-1000.0), vec2(1000.0));
  outColor = vec4(vel, 0.0, 1.0);
}
`;

const PRESSURE_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_pressure;
uniform sampler2D u_divergence;
uniform vec2 u_texelSize;
out vec4 outColor;
void main() {
  float L = texture(u_pressure, v_uv - vec2(u_texelSize.x, 0.0)).x;
  float R = texture(u_pressure, v_uv + vec2(u_texelSize.x, 0.0)).x;
  float B = texture(u_pressure, v_uv - vec2(0.0, u_texelSize.y)).x;
  float T = texture(u_pressure, v_uv + vec2(0.0, u_texelSize.y)).x;
  float div = texture(u_divergence, v_uv).x;
  float pressure = (L + R + B + T - div) * 0.25;
  outColor = vec4(pressure, 0.0, 0.0, 1.0);
}
`;

const GRAD_SUB_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_pressure;
uniform sampler2D u_velocity;
uniform vec2 u_texelSize;
out vec4 outColor;
void main() {
  float L = texture(u_pressure, v_uv - vec2(u_texelSize.x, 0.0)).x;
  float R = texture(u_pressure, v_uv + vec2(u_texelSize.x, 0.0)).x;
  float B = texture(u_pressure, v_uv - vec2(0.0, u_texelSize.y)).x;
  float T = texture(u_pressure, v_uv + vec2(0.0, u_texelSize.y)).x;
  vec2 vel = texture(u_velocity, v_uv).xy - vec2(R - L, T - B);
  outColor = vec4(vel, 0.0, 1.0);
}
`;

const DISPLAY_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_dye;
uniform vec2 u_texelSize;
uniform float u_gloss;
out vec4 outColor;
void main() {
  vec3 c = texture(u_dye, v_uv).rgb;

  if (u_gloss > 0.01) {
    vec3 cL = texture(u_dye, v_uv - vec2(u_texelSize.x, 0.0)).rgb;
    vec3 cR = texture(u_dye, v_uv + vec2(u_texelSize.x, 0.0)).rgb;
    vec3 cB = texture(u_dye, v_uv - vec2(0.0, u_texelSize.y)).rgb;
    vec3 cT = texture(u_dye, v_uv + vec2(0.0, u_texelSize.y)).rgb;

    float dx = length(cR) - length(cL);
    float dy = length(cT) - length(cB);
    vec3 N = normalize(vec3(-dx * 2.4, -dy * 2.4, 0.35));
    vec3 L = normalize(vec3(-0.4, 0.65, 0.85));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(N, H), 0.0), 28.0) * u_gloss;
    float density = smoothstep(0.04, 0.35, length(c));
    c += vec3(0.95, 0.98, 1.0) * spec * density * 0.85;
  }

  // Subtle dark slate backdrop so ink pops vividly
  vec3 bg = vec3(0.03, 0.038, 0.065);
  vec3 mapped = bg + (1.0 - exp(-c * 2.2));
  outColor = vec4(mapped, 1.0);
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
  const uniforms = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(p, i);
    uniforms[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { program: p, uniforms };
}

const progs = {
  splat: makeProgram(SPLAT_FRAG),
  advection: makeProgram(ADVECTION_FRAG),
  divergence: makeProgram(DIVERGENCE_FRAG),
  curl: makeProgram(CURL_FRAG),
  vorticity: makeProgram(VORTICITY_FRAG),
  pressure: makeProgram(PRESSURE_FRAG),
  gradSub: makeProgram(GRAD_SUB_FRAG),
  display: makeProgram(DISPLAY_FRAG),
};

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

function createFBO(w, h, internalFormat, format, type, filter) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return {
    tex,
    fbo,
    w,
    h,
    texelSizeX: 1 / w,
    texelSizeY: 1 / h,
    attach(unit) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      return unit;
    },
  };
}

function createDoubleFBO(w, h, internalFormat, format, type, filter) {
  let fbo1 = createFBO(w, h, internalFormat, format, type, filter);
  let fbo2 = createFBO(w, h, internalFormat, format, type, filter);
  return {
    w,
    h,
    texelSizeX: 1 / w,
    texelSizeY: 1 / h,
    get read() { return fbo1; },
    get write() { return fbo2; },
    swap() {
      const tmp = fbo1;
      fbo1 = fbo2;
      fbo2 = tmp;
    },
  };
}

function blit(target) {
  if (target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
  } else {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

const SIM_RES = 160;
const DYE_RES = 768;

let velocity;
let dye;
let divergence;
let curlFBO;
let pressure;

function getRes(base) {
  const aspect = canvas.width / (canvas.height || 1);
  return aspect >= 1
    ? { w: Math.round(base * aspect), h: base }
    : { w: base, h: Math.round(base / aspect) };
}

function initFBOs() {
  const sim = getRes(SIM_RES);
  const dyeDim = getRes(DYE_RES);
  const type = gl.HALF_FLOAT;
  velocity = createDoubleFBO(sim.w, sim.h, gl.RGBA16F, gl.RGBA, type, TEX_FILTER);
  dye = createDoubleFBO(dyeDim.w, dyeDim.h, gl.RGBA16F, gl.RGBA, type, TEX_FILTER);
  divergence = createFBO(sim.w, sim.h, gl.RGBA16F, gl.RGBA, type, gl.NEAREST);
  curlFBO = createFBO(sim.w, sim.h, gl.RGBA16F, gl.RGBA, type, gl.NEAREST);
  pressure = createDoubleFBO(sim.w, sim.h, gl.RGBA16F, gl.RGBA, type, gl.NEAREST);
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  if (!velocity) {
    initFBOs();
    burstSplats(6);
  }
}

// Color palettes
let palette = "rainbow";
let colorPhase = 0;

function hsvToRgb(h, s, v) {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const mod = i % 6;
  if (mod === 0) return [v, t, p];
  if (mod === 1) return [q, v, p];
  if (mod === 2) return [p, v, t];
  if (mod === 3) return [p, q, v];
  if (mod === 4) return [t, p, v];
  return [v, p, q];
}

function nextColor() {
  colorPhase += 0.17;
  if (palette === "splat") {
    return Math.sin(colorPhase * 4.5) > 0 ? [1.0, 0.14, 0.48] : [0.68, 1.0, 0.04];
  }
  if (palette === "kohaku") {
    return Math.sin(colorPhase * 4.5) > 0 ? [0.95, 0.06, 0.18] : [0.85, 0.88, 0.92];
  }
  if (palette === "ocean") {
    return Math.sin(colorPhase * 3.0) > 0 ? [0.0, 0.82, 1.0] : [0.16, 0.36, 1.0];
  }
  return hsvToRgb(colorPhase % 1, 0.92, 0.95);
}

function splat(x, y, dx, dy, color, radius = 0.0028) {
  const aspect = canvas.width / (canvas.height || 1);

  gl.useProgram(progs.splat.program);
  gl.uniform1i(progs.splat.uniforms.u_target, velocity.read.attach(0));
  gl.uniform1f(progs.splat.uniforms.u_aspect, aspect);
  gl.uniform2f(progs.splat.uniforms.u_point, x, y);
  gl.uniform3f(progs.splat.uniforms.u_color, dx, dy, 0.0);
  gl.uniform1f(progs.splat.uniforms.u_radius, radius);
  blit(velocity.write);
  velocity.swap();

  gl.uniform1i(progs.splat.uniforms.u_target, dye.read.attach(0));
  gl.uniform3f(progs.splat.uniforms.u_color, color[0] * 1.45, color[1] * 1.45, color[2] * 1.45);
  gl.uniform1f(progs.splat.uniforms.u_radius, radius * 1.25);
  blit(dye.write);
  dye.swap();
}

function burstSplats(count = 5) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.6;
    const x = 0.5 + Math.cos(a) * (0.14 + Math.random() * 0.22);
    const y = 0.5 + Math.sin(a) * (0.14 + Math.random() * 0.22);
    const force = 520 + Math.random() * 420;
    const vx = Math.cos(a + 1.35) * force;
    const vy = Math.sin(a + 1.35) * force;
    splat(x, y, vx, vy, nextColor(), 0.0038);
  }
}

// Config
let curlStrength = 32;
let dyeDissipation = 0.988;
let gloss = 0.65;

// Pointer interaction
const pointer = { x: 0, y: 0, down: false, color: [1, 0.2, 0.5] };

function toUV(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / rect.width,
    y: 1.0 - (e.clientY - rect.top) / rect.height,
  };
}

canvas.addEventListener("pointerdown", (e) => {
  const uv = toUV(e);
  pointer.x = uv.x;
  pointer.y = uv.y;
  pointer.down = true;
  pointer.color = nextColor();
  splat(uv.x, uv.y, (Math.random() - 0.5) * 400, (Math.random() - 0.5) * 400, pointer.color, 0.004);
});

canvas.addEventListener("pointermove", (e) => {
  const uv = toUV(e);
  const dx = (uv.x - pointer.x) * 5800;
  const dy = (uv.y - pointer.y) * 5800;
  if (Math.abs(dx) + Math.abs(dy) > 1.5) {
    const col = pointer.down ? pointer.color : nextColor();
    splat(uv.x, uv.y, dx, dy, col, pointer.down ? 0.0034 : 0.0022);
  }
  pointer.x = uv.x;
  pointer.y = uv.y;
});

window.addEventListener("pointerup", () => {
  pointer.down = false;
});

// Controls
const inCurl = document.getElementById("in-curl");
const inFade = document.getElementById("in-fade");
const inGloss = document.getElementById("in-gloss");
const outCurl = document.getElementById("out-curl");
const outFade = document.getElementById("out-fade");
const outGloss = document.getElementById("out-gloss");

inCurl.addEventListener("input", () => {
  curlStrength = Number(inCurl.value);
  outCurl.textContent = curlStrength;
});

inFade.addEventListener("input", () => {
  dyeDissipation = Number(inFade.value);
  outFade.textContent = dyeDissipation.toFixed(3);
});

inGloss.addEventListener("input", () => {
  gloss = Number(inGloss.value);
  outGloss.textContent = gloss.toFixed(2);
});

document.getElementById("btn-splat").addEventListener("click", () => burstSplats(5));
document.getElementById("btn-clear").addEventListener("click", () => {
  initFBOs();
});

document.getElementById("palettes").addEventListener("click", (e) => {
  const btn = e.target.closest(".swatch");
  if (!btn) return;
  document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  btn.classList.add("active");
  palette = btn.dataset.pal;
  burstSplats(4);
});

const panel = document.getElementById("panel");
const panelToggle = document.getElementById("panel-toggle");
panelToggle.addEventListener("click", () => {
  const collapsed = panel.classList.toggle("collapsed");
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
});

window.addEventListener("resize", resize);

function step(dt) {
  // 1. Curl
  gl.useProgram(progs.curl.program);
  gl.uniform2f(progs.curl.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(progs.curl.uniforms.u_velocity, velocity.read.attach(0));
  blit(curlFBO);

  // 2. Vorticity confinement
  gl.useProgram(progs.vorticity.program);
  gl.uniform2f(progs.vorticity.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(progs.vorticity.uniforms.u_velocity, velocity.read.attach(0));
  gl.uniform1i(progs.vorticity.uniforms.u_curl, curlFBO.attach(1));
  gl.uniform1f(progs.vorticity.uniforms.u_curlStrength, curlStrength);
  gl.uniform1f(progs.vorticity.uniforms.u_dt, dt);
  blit(velocity.write);
  velocity.swap();

  // 3. Divergence
  gl.useProgram(progs.divergence.program);
  gl.uniform2f(progs.divergence.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(progs.divergence.uniforms.u_velocity, velocity.read.attach(0));
  blit(divergence);

  // 4. Jacobi pressure solve
  gl.useProgram(progs.pressure.program);
  gl.uniform2f(progs.pressure.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(progs.pressure.uniforms.u_divergence, divergence.attach(0));
  for (let i = 0; i < 20; i++) {
    gl.uniform1i(progs.pressure.uniforms.u_pressure, pressure.read.attach(1));
    blit(pressure.write);
    pressure.swap();
  }

  // 5. Gradient subtract
  gl.useProgram(progs.gradSub.program);
  gl.uniform2f(progs.gradSub.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(progs.gradSub.uniforms.u_pressure, pressure.read.attach(0));
  gl.uniform1i(progs.gradSub.uniforms.u_velocity, velocity.read.attach(1));
  blit(velocity.write);
  velocity.swap();

  // 6. Advect velocity
  gl.useProgram(progs.advection.program);
  gl.uniform2f(progs.advection.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY);
  gl.uniform1i(progs.advection.uniforms.u_velocity, velocity.read.attach(0));
  gl.uniform1i(progs.advection.uniforms.u_source, velocity.read.attach(1));
  gl.uniform1f(progs.advection.uniforms.u_dt, dt);
  gl.uniform1f(progs.advection.uniforms.u_dissipation, 0.985);
  blit(velocity.write);
  velocity.swap();

  // 7. Advect dye
  gl.uniform2f(progs.advection.uniforms.u_texelSize, dye.texelSizeX, dye.texelSizeY);
  gl.uniform1i(progs.advection.uniforms.u_velocity, velocity.read.attach(0));
  gl.uniform1i(progs.advection.uniforms.u_source, dye.read.attach(1));
  gl.uniform1f(progs.advection.uniforms.u_dissipation, dyeDissipation);
  blit(dye.write);
  dye.swap();
}

function render() {
  gl.useProgram(progs.display.program);
  gl.uniform1i(progs.display.uniforms.u_dye, dye.read.attach(0));
  gl.uniform2f(progs.display.uniforms.u_texelSize, dye.texelSizeX, dye.texelSizeY);
  gl.uniform1f(progs.display.uniforms.u_gloss, gloss);
  blit(null);
}

let lastTime = performance.now();
function loop(now) {
  const dt = Math.min((now - lastTime) * 0.001, 0.0167);
  lastTime = now;
  step(dt);
  render();
  requestAnimationFrame(loop);
}

resize();
requestAnimationFrame(loop);

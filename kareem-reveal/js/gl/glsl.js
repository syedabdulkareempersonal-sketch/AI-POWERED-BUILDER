/*
 * Shared GLSL chunks (GLSL ES 1.00 syntax; three.js converts for WebGL2).
 */

export const HASH = /* glsl */ `
// Dave Hoskins' sine-free hashes: stable across GPUs, deterministic per index
vec4 hash41(float p) {
  vec4 p4 = fract(vec4(p) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
vec4 hash42(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

export const NOISE = /* glsl */ `
// Simplex 3D noise — Ashima Arts / Stefan Gustavson (MIT)
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
// divergence-free 2D flow: curl of a scalar noise potential
vec2 curl2(vec3 p) {
  const float e = 0.09;
  float n = snoise(p);
  float nx = snoise(p + vec3(e, 0.0, 0.0));
  float ny = snoise(p + vec3(0.0, e, 0.0));
  return vec2(ny - n, n - nx) / e;
}
`;

/*
 * Closed-form particle motion, shared by the GPU position pass (full tier) and the
 * vertex-evaluated path (lite tier). A pure function of (particle, time):
 *
 *   emergence   lift off the typography along its outward normal
 *   expansion   travel to a home position anywhere in the frame volume
 *   flow        curl-noise turbulence (coherent, divergence free)
 *   vortex      differential rotation about the figure (integrated analytically)
 *   repulsion   free particles are pushed off the forming figure's boundary and
 *               fade while crossing it
 *   assembly    polar flight from the swarm to the target with a fixed angular
 *               start (frozen at flight start, so wrapping can never jump),
 *               arriving with momentum and settling with a damped overshoot
 *   landed      exactly on the target
 */
export const MOTION = /* glsl */ `
uniform vec2 uEmerge;        // emergence window
uniform vec2 uWin0;          // landing windows per stage
uniform vec2 uWin1;
uniform vec2 uWin2;
uniform vec2 uWin3;
uniform vec2 uWin4;
uniform vec2 uWin5;
uniform vec2 uWin6;
uniform vec2 uFlight;        // flight time min / max
uniform vec2 uCenter;        // figure centre (world)
uniform vec4 uVortexWin;     // start, ramp-in, end, ramp-out
uniform float uVortexK;      // swirl gain
uniform vec4 uRepelWin;      // in0, in1, out0, out1
#ifdef USE_PERSON_SDF
uniform sampler2D uPersonSDF;
uniform vec4 uSdfMap;        // world -> sdf uv: (x0, y0, 1/w, 1/h)
uniform float uSdfRange;     // world units encoded on each side
#endif

vec2 stageWindow(float s) {
  if (s < 0.5) return uWin0;
  if (s < 1.5) return uWin1;
  if (s < 2.5) return uWin2;
  if (s < 3.5) return uWin3;
  if (s < 4.5) return uWin4;
  if (s < 5.5) return uWin5;
  return uWin6;
}

// integral of the vortex envelope (smoothstep in, plateau, smoothstep out)
float vortexAngle(float t) {
  float a = uVortexWin.x, L1 = uVortexWin.y, b = uVortexWin.z, L2 = uVortexWin.w;
  float I = 0.0;
  if (t <= a) return 0.0;
  float x = clamp((t - a) / L1, 0.0, 1.0);
  I += L1 * (x * x * x - 0.5 * x * x * x * x);
  float p0 = a + L1, p1 = b - L2;
  I += clamp(t, p0, p1) - p0;
  float y = clamp((t - p1) / L2, 0.0, 1.0);
  I += L2 * (y - (y * y * y - 0.5 * y * y * y * y));
  return uVortexK * I;
}

float repelEnv(float t) {
  return smoothstep(uRepelWin.x, uRepelWin.y, t) * (1.0 - smoothstep(uRepelWin.z, uRepelWin.w, t));
}

#ifdef USE_PERSON_SDF
float personSD(vec2 xy) {
  vec2 uv = (xy - uSdfMap.xy) * uSdfMap.zw;
  return (0.5 - texture2D(uPersonSDF, uv).r) * 2.0 * uSdfRange;   // world units, negative inside
}
#endif

struct Free { vec3 p; float fade; float e; };

// free swarm position at time t
Free freeMotion(vec2 S, float ang, float letter, float tEmerge, vec4 h, vec4 g, float t) {
  Free f;
  float tau = max(t - tEmerge, 0.0);
  vec2 n = vec2(cos(ang), sin(ang));
  float lift = 1.0 - exp(-tau / 0.45);
  vec3 P1 = vec3(S + n * (0.03 + 0.035 * h.w) * lift + vec2(0.0, 0.016 * tau), 0.015 * lift);
  // expansion: off the glass fast, easing into the flow (most particles are home by ~12 s)
  float x = clamp((tau - 0.1 + 0.3 * h.w) / 2.5, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - x * x * (3.0 - 2.0 * x), 1.7);
  // homes: three layers of one coordinated flow
  //   field (40%)  fills the whole frame, corners and edges included
  //   arms  (45%)  two open spiral streams about the figure: crimson from K-A-R sweeping
  //                the left third, cyan from E-E-M sweeping the right third, each made
  //                of seven filaments
  //   deep  (15%)  a dim, wide layer far behind and in front of the plane (parallax, bokeh)
  float deep = step(0.85, g.w);
  vec3 H;
  if (g.w < 0.4) {
    H = vec3(mix(-1.46, 1.46, g.x), mix(-0.83, 0.83, g.y), mix(-0.9, 0.5, pow(g.z, 1.3)));
  } else if (g.w < 0.85) {
    float rH = 0.15 + 1.1 * sqrt(g.x);
    float fil = floor(g.y * 7.0);
    float jit = fract(g.y * 7.0) - 0.5;
    float off = (fil - 3.0) * 0.1 + 0.03 * sin(fil * 2.7 + letter) + jit * jit * jit * 0.3;
    float arm = (letter < 2.5 ? 3.14159265 : 0.0) - 0.6 * log(rH / 0.3) + off;
    H = vec3(uCenter + vec2(cos(arm) * rH * 1.3, sin(arm) * rH * 0.75), mix(-0.9, 0.6, pow(g.z, 1.2)));
  } else {
    float a = g.y * 6.2831853;
    float rr = 0.35 + 1.5 * sqrt(g.x);
    H = vec3(uCenter + vec2(cos(a) * rr * 1.25, sin(a) * rr * 0.8), mix(-2.0, 1.2, pow(g.z, 1.6)));
  }
  vec3 P = mix(P1, H, e);
  // coordinated swirl about the figure; the gentle differential keeps the streams open
  vec2 d = P.xy - uCenter;
  float r = length(d);
  float th = vortexAngle(t) * 0.8 / (0.6 + r);
  float cs = cos(th), sn = sin(th);
  P.xy = uCenter + vec2(cs * d.x - sn * d.y, sn * d.x + cs * d.y);
  // turbulence in world space: the streams flow through slowly evolving eddies
  float amp = 0.085 * (0.18 + 0.82 * e);
  vec2 c1 = curl2(vec3(P.xy * 1.1 + vec2(3.1, -1.7), t * 0.3 + 3.0));
  vec2 c2 = curl2(vec3(P.xy * 2.6 + vec2(-7.4, 2.2), t * 0.55 + 11.0));
  P.xy += (c1 + 0.3 * c2) * amp * 0.6;
  P.z += amp * mix(0.5, 1.0, deep) * snoise(vec3(P.xy * 0.8 + 4.0, t * 0.2 + g.w * 5.0));
  // the flow carries density: particles brighten in its currents and dim in its voids
  float dens = smoothstep(-0.1, 0.55, snoise(vec3(P.xy * 0.75 + vec2(1.7, -3.1), t * 0.12 + 7.0)));
  f.fade = mix(1.0, 0.5, deep) * mix(g.w < 0.4 ? 0.03 : 0.25, 1.0, dens * e + (1.0 - e));
  // faint while still on the glass: the word dissolves into light rather than glitter
  f.fade *= mix(0.3, 1.0, smoothstep(0.02, 0.3, e));
  f.e = e;
#ifdef USE_PERSON_SDF
  {
    float rep = repelEnv(t);
    if (rep > 0.0) {
      float sd = personSD(P.xy);
      float ex = 0.004;
      vec2 grad = vec2(personSD(P.xy + vec2(ex, 0.0)) - personSD(P.xy - vec2(ex, 0.0)),
                       personSD(P.xy + vec2(0.0, ex)) - personSD(P.xy - vec2(0.0, ex)));
      vec2 gdir = grad / max(length(grad), 1e-5);
      // push only inside a band around the silhouette (continuous everywhere)
      float band = smoothstep(0.12, 0.0, sd) * smoothstep(-0.07, -0.015, sd);
      P.xy += gdir * band * rep * 0.07;
      // particles inside the figure fade instead of being pushed
      f.fade *= 1.0 - rep * smoothstep(0.01, -0.05, sd);
    }
  }
#endif
  f.p = P;
  return f;
}

struct Motion {
  vec3 pos;     // world position
  float air;    // 1 while airborne
  float land;   // 0..1 landing (opaque square)
  float alpha;  // emergence fade
  float fade;   // repulsion fade
  float tLand;  // landing time
  float u;      // flight progress
};

Motion particleMotion(vec2 T, vec2 S, vec4 info, vec4 h, vec4 g, float t) {
  Motion m;
  float stage = info.x;
  float rank = info.y;
  float letter = info.z;
  float ang = info.w;
  float tEmerge = uEmerge.x + (uEmerge.y - uEmerge.x) * (0.55 * letter / 5.0 + 0.45 * h.x);
  vec2 win = stageWindow(stage);
  float tLand = win.x + max(win.y - win.x - 0.12, 0.05) * rank + 0.1 * h.y;
  float flight = mix(uFlight.x, uFlight.y, h.z);
  float tStart = tLand - flight;
  m.tLand = tLand;
  m.alpha = smoothstep(tEmerge, tEmerge + 0.55, t);
  m.air = 1.0;
  m.land = 0.0;
  m.fade = 1.0;
  m.u = 0.0;

  if (t <= tEmerge) {                          // still part of the typography
    m.pos = vec3(S, 0.0);
    m.alpha = 0.0;
    return m;
  }

  if (t >= tLand + flight * 0.2) {           // settled: exactly on target
    m.pos = vec3(T, 0.0);
    m.air = 0.0;
    m.land = 1.0;
    m.u = 1.0;
    return m;
  }

  float u = clamp((t - tStart) / flight, 0.0, 1.0);
  m.u = u;
  // part of the swarm drifts dark once expanded and lights up again on its way in
  float darkSel = step(0.35, fract(g.w * 13.7 + h.z * 3.1));
  if (t < tStart) {
    Free f = freeMotion(S, ang, letter, tEmerge, h, g, t);
    m.pos = f.p;
    m.fade = f.fade * (1.0 - 0.97 * darkSel * f.e);
    return m;
  }

  // flight: frozen start (polar) so the interpolation can never wrap
  Free f0 = freeMotion(S, ang, letter, tEmerge, h, g, tStart);
  vec2 a0 = f0.p.xy - uCenter;
  vec2 a1 = T - uCenter;
  float r0 = length(a0);
  float r1 = length(a1);
  float an0 = atan(a0.y, a0.x);
  float an1 = atan(a1.y, a1.x);
  // angle still to travel, counter-clockwise (the direction of the vortex) up to ~210
  // degrees; beyond that the particle takes the short way round
  float da = mod(an1 - an0, 6.2831853);
  da = da > 3.64 ? da - 6.2831853 : da;
  float uA = clamp(u / 0.84, 0.0, 1.0);
  float w = mix(uA * uA * (3.0 - 2.0 * uA), uA, 0.3);   // arrives with momentum
  float wa = 1.0 - pow(1.0 - w, 1.35);                   // angle converges a little earlier
  float an = an1 - da * (1.0 - wa);
  float rr = mix(r0, r1, w);
  vec3 path = vec3(uCenter + rr * vec2(cos(an), sin(an)), mix(f0.p.z, 0.0, w));
  // first 22% of the flight: hand over smoothly from the live swarm
  float handover = smoothstep(0.0, 0.22, u);
  if (handover < 1.0) {
    Free fl = freeMotion(S, ang, letter, tEmerge, h, g, t);
    path = mix(fl.p, path, handover);
    m.fade = mix(fl.fade * (1.0 - 0.97 * darkSel * fl.e), 1.0, handover);
  }
  m.pos = path;
  // arrival: a damped overshoot along the arrival direction, gone before u = 1
  if (u > 0.84) {
    float wp = mix(0.96 * 0.96 * (3.0 - 2.0 * 0.96), 0.96, 0.3);
    float wap = 1.0 - pow(1.0 - wp, 1.35);
    float anp = an1 - da * (1.0 - wap);
    vec2 prev = uCenter + mix(r0, r1, wp) * vec2(cos(anp), sin(anp));
    vec2 dir = T - prev;
    float dl = length(dir);
    dir = dl > 1e-6 ? dir / dl : vec2(0.0, 1.0);
    float ts = (u - 0.84) * flight;
    float vArr = 0.3 * length(T - f0.p.xy) / (0.84 * flight);
    float A = min(vArr / 34.0, 0.0065);
    float settle = exp(-ts / 0.075) * sin(ts * 34.0) * (1.0 - smoothstep(0.9, 1.0, u));
    m.pos = vec3(T + dir * A * settle, 0.0);
  }
  // the glow stays with the particle until it sits on its target; the cell fades in
  // underneath it as it settles
  m.air = 1.0 - smoothstep(0.86, 0.95, u);
  m.land = smoothstep(0.84, 0.92, u);
  return m;
}
`;

export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

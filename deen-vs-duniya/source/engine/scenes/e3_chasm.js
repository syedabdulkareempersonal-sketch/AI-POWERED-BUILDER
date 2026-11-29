// E3 CHASM WORLD — two plateaus split by a deep chasm: modern campus (left, x<0) vs madrasa (right, x>0).
// One consistent world for three scenes: dusk (33.2-51.3), night (78.4-90.2), nadir->dawn (102.5-115.4).
// Rendering: analytic ground plane + chasm SDF march, campus towers by exact 2D-DDA box tracing,
// madrasa by bounded SDF march, analytic height fog + chasm mist, emissive overlays (threads, pillar, pattern, bridge).

const FRAG = /* glsl */`
#define SUND  uK[0].xyz
#define SUNI  uK[0].w
#define SUNC  uK[1].rgb
#define DISK  uK[1].w
#define ZEN   uK[2].rgb
#define STARS uK[2].w
#define HOR   uK[3].rgb
#define HGLOW uK[3].w
#define AMB   uK[4].rgb
#define FOGD  uK[4].w
#define HAZE  uK[5].rgb
#define MISTD uK[5].w
#define WINLIT uK[6].x
#define WINI  uK[6].y
#define LAMPI uK[6].z
#define MOONI uK[6].w
#define PIL   uK[7]
#define PIL2  uK[8]
#define THR   uK[9]
#define ANTI  uK[10].rgb
#define ESHAD uK[10].w
#define MISTC uK[11].rgb
#define SHEETS uK[11].w
#define CLOUDS uK[12].x
#define CITYG uK[12].y
#define GLINT uK[12].z
#define NIGHT uK[12].w
#define RGLOW uK[13].x
#define HAZEK uK[13].y
#define SKYK uK[13].z
#define MOTES uK[13].w

const float CW = 35.;
const vec3  MAD = vec3(92., 0., -105.);
const float CS = 32.;
const vec2  CO = vec2(-244., -226.);
const float CN = 6.;
const float CHMAX = 172.;
const vec3  GOLD = vec3(1., .72, .38);

float gPix;      // angular size of one pixel (radians)
vec3 gRt, gUp, gFw; float gF;
float noiseQ(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*f*(f*(f*6. - 15.) + 10.);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y); }

// ------------------------------------------------------------ chasm
float chC(float z){ return 5.5*sin(z*.0036+.8) + 1.6*sin(z*.0123+2.3); }
float chRim(float z){ return CW + 2.2*sin(z*.021+1.3) + 1.3*sin(z*.057+.4) + .6*sin(z*.143+2.9); }
float strataU(float y, float z){ return -y/7.5 + .45*sin(z*.0041+.5) + .12*sin(z*.023+1.1); }
float chW(float y, float z){
  float w = chRim(z) + y*.018;
  float u = strataU(y, z);
  float li = floor(u), f = fract(u);
  float hard = hash11(li*1.731 + .37);
  w -= (.35 + 2.3*hard*hard) * smoothstep(0., .22, f) * smoothstep(1., .62, f);
  w += 3.2*(noise2(vec2(z*.045, y*.018 + 3.)) - .5) + 1.1*(noise2(vec2(z*.16, y*.05)) - .5);   // buttresses + gullies
  w += .5*exp(y*.8);
  return w;
}
float chD(vec3 p){ return chW(p.y, p.z) - abs(p.x - chC(p.z)); }   // >0 inside the void

// ------------------------------------------------------------ campus (exact box tracing over a 2D grid)
struct Cell { float style; vec2 c; vec3 hs; float crown; float seed; };
Cell getCell(vec2 id){
  Cell C; C.style = 0.; C.c = vec2(0.); C.hs = vec3(0.); C.crown = 0.; C.seed = 0.;
  vec4 h = vec4(hash22(id*1.31 + 7.7), hash22(id*.73 + 19.1));
  float h5 = hash12(id*2.17 + 3.3);
  vec2 cc = CO + (id + .5)*CS;
  vec2 dc = cc - vec2(-96., -124.);
  float f = exp(-dot(dc, dc)/(2.*74.*74.));
  C.seed = h5;
  if (h.x < .16) return C;
  bool lowb = (f*1.3 + h.y*.4) < .45;
  float hx = mix(6., 11.5, h.z), hz = mix(6., 11.5, h.w);
  float H = 26. + (30. + 112.*h5*h5)*f + 14.*h.y;
  if (lowb){ hx = mix(10., 14.5, h.z); hz = mix(8., 14.5, h.w); H = mix(9., 18., h5); }
  vec2 off = (vec2(hash12(id + .5), hash12(id + 9.1)) - .5) * 2. * max(vec2(CS*.5 - 1.2) - vec2(hx, hz), 0.);
  C.c = cc + off; C.hs = vec3(hx, H*.5, hz);
  C.style = lowb ? 3. : (h.y > .58 ? 2. : 1.);
  C.crown = (!lowb && h5 > .3) ? H*.13 : 0.;
  return C;
}
vec2 boxT(vec3 ro, vec3 ird, vec3 c, vec3 h){
  vec3 t1 = (c - h - ro)*ird, t2 = (c + h - ro)*ird;
  vec3 tn = min(t1, t2), tf = max(t1, t2);
  return vec2(max(max(tn.x, tn.y), tn.z), min(min(tf.x, tf.y), tf.z));
}
vec3 safeInv(vec3 d){ return 1./vec3(abs(d.x)<1e-6?1e-6:d.x, abs(d.y)<1e-6?1e-6:d.y, abs(d.z)<1e-6?1e-6:d.z); }

// returns t (1e9 if none); outputs cell + whether crown box was hit
float traceCampus(vec3 ro, vec3 rd, float tmax, out Cell hc, out float isCrown, bool anyHit){
  hc.style = 0.; isCrown = 0.;
  vec3 ird = safeInv(rd);
  vec2 bb = boxT(ro, ird, vec3(CO.x + CN*CS*.5, CHMAX*.5, CO.y + CN*CS*.5), vec3(CN*CS*.5, CHMAX*.5, CN*CS*.5));
  if (bb.y < max(bb.x, 0.) || bb.x > tmax) return 1e9;
  float t = max(bb.x, 0.) + 1e-3;
  float tEnd = min(bb.y, tmax);
  vec2 pos = (ro.xz + rd.xz*t - CO)/CS;
  vec2 cell = clamp(floor(pos), vec2(0.), vec2(CN - 1.));
  vec2 stp = sign(rd.xz);
  vec2 tDelta = abs(CS*ird.xz);
  vec2 tMax = t + ((cell + max(stp, 0.)) - pos)*CS*ird.xz;
  float best = 1e9;
  for (int i = 0; i < 22; i++){
    if (cell.x < 0. || cell.y < 0. || cell.x >= CN || cell.y >= CN) break;
    Cell C = getCell(cell);
    if (C.style > 0.){
      vec2 b = boxT(ro, ird, vec3(C.c.x, C.hs.y, C.c.y), C.hs);
      if (b.x < b.y && b.y > 0. && b.x < best && b.x < tmax){ best = max(b.x, 0.); hc = C; isCrown = 0.; }
      if (C.crown > 0.){
        vec3 ch = vec3(C.hs.x*.72, C.crown*.5, C.hs.z*.72);
        vec2 b2 = boxT(ro, ird, vec3(C.c.x, C.hs.y*2. + ch.y, C.c.y), ch);
        if (b2.x < b2.y && b2.y > 0. && b2.x < best && b2.x < tmax){ best = max(b2.x, 0.); hc = C; isCrown = 1.; }
      }
      if (best < 1e8) break;
    }
    float tn = min(tMax.x, tMax.y);
    if (tn > tEnd) break;
    if (tMax.x < tMax.y){ tMax.x += tDelta.x; cell.x += stp.x; } else { tMax.y += tDelta.y; cell.y += stp.y; }
  }
  return best;
}
float campusShadow(vec3 p, vec3 L){
  Cell c; float cr;
  float t = traceCampus(p, L, 1e9, c, cr, true);
  return t < 1e8 ? 0. : 1.;
}

// ------------------------------------------------------------ madrasa (local coords q = p - MAD; front faces -x, toward the chasm)
float archD(vec2 p, float w, float h){
  p.x = abs(p.x);
  float r = w*1.35;
  vec2 c = vec2(w - r, h);
  float dRect = sdBox2(p - vec2(0., h*.5), vec2(w, h*.5));
  float dArc = max(length(p - c) - r, h - .4 - p.y);
  return min(dRect, dArc);
}
float dElli(vec3 p, float r, float sy){ return (length(vec3(p.x, p.y/sy, p.z)) - r) * min(1., sy) * .95; }
float sdOct(vec2 p, float r){ vec2 a = abs(p); return max(max(a.x, a.y), (a.x + a.y)*.70711) - r; }
float mapMad(vec3 q){
  float d = 1e9;
  // ---- prayer hall + pishtaq
  float hall = sdBox(q - vec3(-24., 5.5, 0.), vec3(11., 5.5, 28.));
  float pish = sdBox(q - vec3(-35.6, 9.6, 0.), vec3(1.6, 9.6, 7.4));
  float par = max(sdBox(q - vec3(-24., 11.5, 0.), vec3(11., .55, 28.)), -sdBox(q - vec3(-24., 11.5, 0.), vec3(10.55, 1., 27.55)));
  par = max(par, -max(abs(fract((q.x + q.z)/1.7) - .5)*1.7 - .42, 11.6 - q.y));
  float body = min(min(hall, par), pish);
  float az = abs(q.z) - 12.;
  float zr = az - 6.*clamp(floor(az/6. + .5), 0., 2.);
  float recA = max(archD(vec2(zr, q.y), 2.0, 5.0), abs(q.x + 35.) - 2.4);
  float recP = max(archD(vec2(q.z, q.y), 4.3, 10.4), abs(q.x + 35.4) - 3.0);
  body = max(body, -min(recA, recP));
  d = body;
  // ---- main dome on drum
  vec3 c = q - vec3(-24., 0., 0.);
  float rxz = length(c.xz);
  if (rxz < 13. && q.y > 9.){
    float drum = max(rxz - 9.5, abs(q.y - 14.) - 3.);
    float lip  = max(rxz - 10.1, abs(q.y - 17.1) - .35);
    float dome = max(dElli(c - vec3(0., 17., 0.), 9.25, 1.24), 17. - q.y);
    float fin  = max(rxz - .22, abs(q.y - 31.3) - 3.4);
    fin = min(fin, length(c - vec3(0., 29.4, 0.)) - .62);
    fin = min(fin, length(c - vec3(0., 31.6, 0.)) - .42);
    d = min(d, min(min(drum, lip), min(dome, fin)));
  } else d = min(d, max(rxz - 12., 9. - q.y));
  // ---- side domes
  vec3 s = vec3(c.x, q.y, abs(q.z) - 18.);
  float rs = length(s.xz);
  if (rs < 6. && q.y > 10.){
    float sdr = max(rs - 4.7, abs(q.y - 12.2) - 1.2);
    float sdo = max(dElli(s - vec3(0., 13.4, 0.), 4.45, 1.16), 13.4 - q.y);
    float sfi = max(rs - .14, abs(q.y - 19.8) - 1.4);
    d = min(d, min(min(sdr, sdo), sfi));
  } else d = min(d, max(rs - 4.8, 10.9 - q.y));
  // ---- minarets
  vec3 m = vec3(q.x + 36.5, q.y, abs(q.z) - 34.);
  float rm = length(m.xz);
  if (rm > 4.4) d = min(d, max(rm - 3.6, q.y - 60.));
  else {
    float base = max(sdOct(m.xz, 3.0), abs(q.y - 6.5) - 6.5);
    float bcap = max(sdOct(m.xz, 3.25), abs(q.y - 13.2) - .45);
    float shaft = max(rm - (2.05 - (q.y - 13.)*.0075), abs(q.y - 26.5) - 13.5);
    float cor = max((rm - (2.0 + max(q.y - 36.6, 0.)*.48))*.85, abs(q.y - 37.8) - 1.2);
    float bal = max(rm - 3.05, abs(q.y - 39.4) - .42);
    float upper = max(rm - 1.55, abs(q.y - 44.6) - 5.2);
    float bal2 = max(rm - 2.1, abs(q.y - 47.2) - .3);
    float cap = max((rm - 1.8*sat((57.5 - q.y)/7.7))*.97, max(49.8 - q.y, q.y - 57.5));
    float fin = max(rm - .11, abs(q.y - 58.8) - 1.4);
    d = min(d, min(min(min(base, bcap), min(shaft, cor)), min(min(bal, upper), min(min(bal2, cap), fin))));
  }
  // ---- courtyard arcade ring (gallery 5 m deep, arches pierced through)
  vec2 rq = q.xz - vec2(17., 0.);
  vec2 a = abs(rq);
  float ring2 = max(sdBox2(rq, vec2(30., 34.)), -sdBox2(rq, vec2(25., 29.)));
  float ring = max(ring2, abs(q.y - 3.6) - 3.6);
  float rpar = max(max(sdBox2(rq, vec2(30., 34.)), -sdBox2(rq, vec2(29.6, 33.6))), abs(q.y - 7.65) - .45);
  rpar = max(rpar, -max(abs(fract((q.x + q.z)/1.5) - .5)*1.5 - .36, 7.7 - q.y));
  ring = min(ring, rpar);
  if (ring < 4.){
    float uz = q.z - 5.*clamp(floor(q.z/5. + .5), -5., 5.);
    float ux = rq.x - 5.*clamp(floor(rq.x/5. + .5), -4., 4.);
    float archZ = max(archD(vec2(uz, q.y), 1.65, 3.3), abs(a.x - 27.5) - 2.7);
    float archX = max(archD(vec2(ux, q.y), 1.65, 3.3), abs(a.y - 31.5) - 2.7);
    ring = max(ring, -min(archZ, archX));
    // corner chhatris
    vec3 k = vec3(a.x - 27.5, q.y - 7.2, a.y - 31.5);
    float kd = max(length(k.xz) - 2.8, abs(k.y - .55) - .55);
    kd = min(kd, max(dElli(k - vec3(0., 1.1, 0.), 2.55, 1.12), 1.1 - k.y));
    ring = min(ring, kd);
  }
  d = min(d, ring);
  return d;
}
vec3 madNormal(vec3 q, float e){
  vec2 k = vec2(1., -1.);
  return normalize(k.xyy*mapMad(q + k.xyy*e) + k.yyx*mapMad(q + k.yyx*e) + k.yxy*mapMad(q + k.yxy*e) + k.xxx*mapMad(q + k.xxx*e));
}
vec2 madBox(vec3 ro, vec3 rd){
  vec3 ird = safeInv(rd);
  return boxT(ro, ird, MAD + vec3(4., 30., 0.), vec3(45.5, 30.5, 40.5));
}
float traceMad(vec3 ro, vec3 rd, float tmax){
  vec2 bb = madBox(ro, rd);
  if (bb.y < max(bb.x, 0.) || bb.x > tmax) return 1e9;
  float t = max(bb.x, 0.);
  float tEnd = min(bb.y, tmax);
  for (int i = 0; i < 80; i++){
    float d = mapMad(ro + rd*t - MAD);
    if (d < max(.004, t*gPix*.6)) return t;
    t += d*.92;
    if (t > tEnd) break;
  }
  return 1e9;
}
float mapMadLite(vec3 q){
  float d = sdBox(q - vec3(-24.4, 6., 0.), vec3(11.4, 6., 28.));
  d = min(d, sdBox(q - vec3(-35.6, 9.6, 0.), vec3(1.6, 9.6, 7.4)));
  vec3 c = q - vec3(-24., 0., 0.);
  d = min(d, max(dElli(c - vec3(0., 17., 0.), 9.3, 1.24), 11. - q.y));
  d = min(d, length(vec3(c.x, q.y - 13.6, abs(q.z) - 18.)) - 4.6);
  vec3 m = vec3(q.x + 36.5, q.y, abs(q.z) - 34.);
  float rm = length(m.xz);
  d = min(d, max(rm - (q.y < 13.5 ? 3.1 : (q.y < 39. ? 2.0 : 1.6*sat((57.5 - q.y)/8.))), q.y - 58.));
  vec2 rq = q.xz - vec2(17., 0.);
  d = min(d, max(max(sdBox2(rq, vec2(30., 34.)), -sdBox2(rq, vec2(25., 29.))), abs(q.y - 4.) - 4.));
  return d;
}
float madShadow(vec3 p, vec3 L){
  vec2 bb = madBox(p, L);
  if (bb.y < max(bb.x, 0.)) return 1.;
  float t = max(bb.x, .3), res = 1.;
  for (int i = 0; i < 24; i++){
    float d = mapMadLite(p + L*t - MAD);
    res = min(res, 8.*d/t + .02*t);
    if (res < .02) break;
    t += clamp(d, .3, 6.);
    if (t > bb.y) break;
  }
  return sat(res);
}
// warm lamp light around the madrasa (arcades, portal, gallery) — no visibility, light spills through openings
vec3 madLamps(vec3 q){
  if (LAMPI <= 0.) return vec3(0.);
  float I = 0.;
  float az = abs(q.z) - 12.;
  float zr = az - 6.*clamp(floor(az/6. + .5), 0., 2.);
  vec3 l1 = vec3(q.x + 33.6, q.y - 4.3, zr);           I += 1.0/(1. + dot(l1, l1)*.30);
  vec3 l2 = vec3(q.x + 33.4, q.y - 8.2, q.z);          I += 2.6/(1. + dot(l2, l2)*.07);
  vec2 rq = q.xz - vec2(17., 0.); vec2 a = abs(rq);
  float uz = q.z - 5.*clamp(floor(q.z/5. + .5), -5., 5.);
  float ux = rq.x - 5.*clamp(floor(rq.x/5. + .5), -4., 4.);
  vec3 l3 = vec3(a.x - 27.5, q.y - 3.0, uz);           I += .75/(1. + dot(l3, l3)*.45);
  vec3 l4 = vec3(ux, q.y - 3.0, a.y - 31.5);           I += .75/(1. + dot(l4, l4)*.45);
  vec3 l5 = vec3(rq.x, q.y - 1.5, rq.y);               I += .6/(1. + dot(l5, l5)*.01);     // courtyard lanterns
  return vec3(1., .6, .28) * I * LAMPI;
}

// ------------------------------------------------------------ sky
vec3 skyCol(vec3 rd){
  vec3 L = SUND;
  float h = rd.y, hp = max(h, 0.);
  vec2 az = normalize(rd.xz + vec2(1e-5, 0.)), sz = normalize(L.xz + vec2(1e-5, 0.));
  float side = sat(dot(az, sz)*.5 + .5);           // 1 toward the sun's azimuth
  vec3 col = mix(HOR, ZEN, pow(sat(hp*SKYK), .55));
  col += SUNC*HGLOW*(pow(side, 5.)*exp(-hp*3.5)*.9 + pow(side, 2.)*exp(-hp*7.)*.25);   // sun-side glow
  float anti = pow(sat(1. - side), 1.2);
  col += ANTI*anti*smoothstep(.02, .09, hp)*exp(-hp*6.);       // belt of Venus
  col *= 1. - ESHAD*anti*(1. - smoothstep(0., .07, hp))*.35;    // earth shadow
  float mu = dot(rd, L);
  col += SUNC*HGLOW*(.4*pow(sat(mu), 16.) + .1*pow(sat(mu), 3.));
  return col;
}
vec3 skyFull(vec3 rd, float pixA){
  vec3 col = skyCol(rd);
  float mu = dot(rd, SUND);
  // disc (sun or moon), analytically anti-aliased
  float ang = acos(clamp(mu, -1., 1.));
  if (DISK > 0.){
    float r = .0085;
    col += SUNC * DISK * smoothstep(r + pixA*1.5, r - pixA*1.5, ang) * 40.;
  }
  if (MOONI > 0.){
    float r = .016;
    float disk = smoothstep(r + pixA*1.5, r - pixA*1.5, ang);
    vec3 mp = rd - SUND*mu;
    float mare = .8 + .2*noiseQ(mp.xy*560. + 3.) - .12*noiseQ(mp.zy*260.);
    col += vec3(.9, .95, 1.05) * MOONI * disk * mare * 9.;
    col += vec3(.35, .45, .7) * MOONI * (.06*exp(-ang*30.) + .03*exp(-ang*6.));
  }
  if (STARS > 0. && rd.y > 0.){
    col += starfield(rd, .32, uTime) * STARS * .55 * smoothstep(.0, .25, rd.y);
  }
  if (CLOUDS > 0. && rd.y > .015){
    vec2 uv = rd.xz/(rd.y + .06);
    uv = vec2(uv.x*.55 + uv.y*.2, uv.y*.9 - uv.x*.12)*1.1 + vec2(uTime*.004, 0.);
    float c = fbm2(uv*vec2(.7, 2.4) + 4.);
    c = smoothstep(.56, .86, c) * smoothstep(.015, .12, rd.y) * smoothstep(1.2, .3, rd.y);
    vec3 cl = mix(skyCol(rd)*1.15, SUNC*HGLOW*.8 + ANTI*.6, .5);
    col = mix(col, cl, c*CLOUDS);
  }
  return col;
}
// distant mesas / dunes as an angular skyline
float mesaH(vec3 rd, float k){
  float a = atan(rd.x, rd.z);
  float n = noise2(vec2(a*(5.5 + k*3.), 1.3 + k*7.));
  float m = smoothstep(.48, .6, n)*(.6 + .4*noise2(vec2(a*23., k*3.)));
  float dune = .25*noise2(vec2(a*14., 5. + k)) + .12*noise2(vec2(a*41., 9. + k));
  return (m*.022 + dune*.012 + .002) * (1. - .45*k);
}

// ------------------------------------------------------------ atmosphere
float expInt(float oy, float dy, float t, float H){
  float a = exp(-oy/H);
  float k = dy/H;
  if (abs(k*t) < 1e-3) return a*t;
  return a*(1. - exp(clamp(-k*t, -80., 80.)))/k;
}
vec3 hazeCol(vec3 rd){
  vec3 h = skyCol(normalize(vec3(rd.x, .02, rd.z)));
  return mix(h, HAZE, HAZEK);
}
vec3 applyAtmos(vec3 col, vec3 ro, vec3 rd, float t, float yEnd){
  vec3 hz = hazeCol(rd);
  // haze: the part of the path above the rim is lit; below the rim it is in the chasm's shadow
  float t0 = (rd.y < 0. && ro.y > 0.) ? min(ro.y/-rd.y, t) : t;
  float tauA = FOGD*expInt(ro.y, rd.y, t0, 240.);
  float tauB = t > t0 ? FOGD*(expInt(ro.y, rd.y, t, 240.) - expInt(ro.y, rd.y, t0, 240.)) : 0.;
  float tauM = MISTD*expInt(ro.y + 15., rd.y, t, 20.);
  float deep = exp(min(yEnd, 0.)/70.);
  vec3 ms = MISTC*mix(.12, 1., deep);
  vec3 hzB = hz*.25;
  float tB = tauB + tauM;
  float TB = exp(-tB);
  vec3 below = col*TB + (hzB*tauB + ms*tauM)/max(tB, 1e-6)*(1. - TB);
  float TA = exp(-tauA);
  return below*TA + hz*(1. - TA);
}

// ------------------------------------------------------------ helpers
float pulseInt(float x, float a){ return floor(x)*a + min(fract(x), a); }
// box-filtered pulse train: fraction of [x-w/2, x+w/2] where fract(x) < a
float pulseF(float x, float a, float w){ w = max(w, 1e-4); return (pulseInt(x + .5*w, a) - pulseInt(x - .5*w, a))/w; }
// filtered thin line at integer positions, half-width hw (all in pattern units)
float gridLine(float x, float hw, float w){ return pulseF(x + hw, 2.*hw, w); }

float star8(vec2 p){ // distance to 8-fold star lattice lines (cell units)
  vec2 g = fract(p) - .5;
  float d = 1e3;
  for (int k = 0; k < 2; k++){ vec2 r = g*rot(float(k)*PI*.25); d = min(d, abs(sdBox2(r, vec2(.25)))); }
  vec2 a = abs(g);
  d = min(d, abs(a.x + a.y - .707)*.7071);
  d = min(d, abs(length(g) - .1));
  return d;
}

// ------------------------------------------------------------ shading
vec3 ambientLight(vec3 n){ return AMB*(.62 + .38*n.y) + HAZE*.12*(1. - n.y)*.5; }

vec3 envRefl(vec3 r){
  if (r.y > 0.){
    vec2 az = normalize(r.xz + vec2(1e-5, 0.)), sz = normalize(SUND.xz + vec2(1e-5, 0.));
    float side = sat(dot(az, sz)*.5 + .5);
    return skyCol(r) + SUNC*RGLOW*pow(side, 6.)*exp(-r.y*3.2)*2.;
  }
  vec3 h = hazeCol(r);
  return mix(h, h*.25 + AMB*.4, smoothstep(0., -.3, r.y));
}
vec3 shadeCampus(vec3 p, vec3 rd, float t, Cell C, float isCrown){
  vec3 bc = vec3(C.c.x, C.hs.y, C.c.y);
  vec3 hs = C.hs;
  if (isCrown > .5){ hs = vec3(C.hs.x*.72, C.crown*.5, C.hs.z*.72); bc.y = C.hs.y*2. + hs.y; }
  vec3 lp = (p - bc)/hs;
  vec3 al = abs(lp);
  vec3 n;
  if (al.x > al.y && al.x > al.z) n = vec3(sign(lp.x), 0., 0.);
  else if (al.z > al.y) n = vec3(0., 0., sign(lp.z));
  else n = vec3(0., sign(lp.y), 0.);
  float cosv = max(abs(dot(rd, n)), .08);
  float fp = t*gPix/cosv;                       // footprint (m) on the surface
  vec3 L = SUND;
  float sh = 1.;
  if (dot(n, L) > 0.){ sh = campusShadow(p + n*.08, L); if (sh > 0.) sh *= madShadow(p + n*.08, L); }
  float ndl = max(dot(n, L), 0.)*sh;
  float seed = C.seed;
  float topY = C.hs.y*2. + C.crown;
  vec3 sunL = SUNC*SUNI*ndl;
  vec3 amb = ambientLight(n);
  if (n.y < -.5) return amb*.1;
  if (n.y > .5){                                  // roof: dark membrane + rooftop plant grid
    vec3 alb = vec3(.13, .135, .14)*(.8 + .4*hash11(seed*9.1));
    float g = max(gridLine(p.x/6., .04, fp/6.), gridLine(p.z/6., .04, fp/6.));
    alb = mix(alb, vec3(.22), g*.5);
    vec3 col = alb*(sunL + amb);
    float edge = 1. - smoothstep(0., .8 + fp, min(hs.x - abs(p.x - bc.x), hs.z - abs(p.z - bc.z)));
    col += vec3(.6, .78, 1.)*edge*.08*NIGHT*step(.4, seed);
    return col;
  }
  float u = (abs(n.x) > .5 ? p.z : p.x) + seed*37.;
  float uc = (abs(n.x) > .5 ? p.z - bc.z : p.x - bc.x);          // across-face coordinate from centre
  float halfW = abs(n.x) > .5 ? hs.z : hs.x;
  float y = p.y;
  vec3 r = reflect(rd, n);
  float cosi = sat(dot(-rd, n));
  vec3 env = envRefl(r);
  float glint = pow(sat(dot(r, L)), 4000.)*GLINT*SUNI*sh*3.;
  // corner highlight (bevelled vertical edges catch the light)
  float corner = smoothstep(.5 + fp, 0., halfW - abs(uc));
  float style = C.style;
  vec3 col;
  if (style > 2.5){                               // low block: pale stone panels + ribbon windows
    float fh = 4.4;
    float wy = y/fh;
    float rib = pulseF(wy - .38, .44, fp/fh);
    float mul = gridLine(u/2.2, .04, fp/2.2);
    float glass = rib*(1. - mul*.85);
    vec3 alb = vec3(.62, .6, .56)*(.85 + .2*hash11(seed*3.7));
    vec3 panel = alb*(sunL + amb);
    vec2 wid = vec2(floor(u/6.6), floor(wy));
    float lit = step(hash12(wid + seed*91.), WINLIT);
    lit = mix(lit, WINLIT, smoothstep(.25, .9, fp/6.6));
    vec3 inter = vec3(.008, .01, .014) + mix(vec3(.7, .84, 1.), vec3(1., .8, .55), step(.75, hash12(wid*1.3 + 7.)))*lit*WINI*.55;
    float fres = .05 + .95*pow(1. - cosi, 5.);
    vec3 gl = inter*(1. - fres) + env*(fres*.9 + .1)*vec3(.7, .8, .9) + glint;
    col = mix(panel, gl, glass);
    return col;
  }
  // ---- glass towers: style 1 = flush unitised curtain wall, style 2 = vertical fins
  int ti = int(floor(hash11(seed*17.3)*4.));
  vec3 tint = ti == 0 ? vec3(.55, .72, .92) : ti == 1 ? vec3(.58, .78, .80) : ti == 2 ? vec3(.80, .70, .58) : vec3(.72, .76, .82);
  float F0 = style > 1.5 ? .26 : .4;
  float fres = F0 + (1. - F0)*pow(1. - cosi, 5.);
  float fh = 3.8, mw = style > 1.5 ? 3.0 : 1.5;
  float wy = y/fh, wu = u/mw;
  float slab = pulseF(wy, .3, fp/fh);
  float mull = gridLine(wu, style > 1.5 ? .09 : .05, fp/mw);
  vec2 wid = vec2(floor(wu), floor(wy));
  float fl = hash12(vec2(wid.y, seed*31.));
  float occ = WINLIT*(.25 + 1.5*fl*fl);
  float run = floor(1. + 3.*hash12(vec2(wid.y*.7, seed*9.)));
  float lit = step(hash12(vec2(floor(wu/run), wid.y) + seed*57.), occ);
  float br = .6 + .8*hash12(wid*1.7 + seed*3.);
  lit = mix(lit*br, occ, smoothstep(.3, 1., fp/(mw*2.)));
  lit = mix(lit, WINLIT, smoothstep(.3, 1., fp/(fh*.7)));
  float warm = step(.55, hash12(vec2(floor(wy/3.), seed*5.)));
  float pv = mix(hash12(wid*vec2(.37, 1.) + seed*13.) - .5, 0., smoothstep(.3, 1., fp/mw));
  vec3 rr = normalize(r + vec3(0., pv*.007, 0.));
  vec3 env2 = envRefl(rr);
  {
    Cell rc; float rcr;
    float tr = traceCampus(p + n*.15, rr, 600., rc, rcr, false);
    if (tr < 1e8){
      vec3 ph = p + n*.15 + rr*tr;
      vec3 lq = (ph - vec3(rc.c.x, rc.hs.y, rc.c.y))/max(rc.hs, vec3(.1));
      vec3 aq = abs(lq);
      vec3 n2 = aq.x > aq.z ? vec3(sign(lq.x), 0., 0.) : vec3(0., 0., sign(lq.z));
      if (aq.y > max(aq.x, aq.z)) n2 = vec3(0., 1., 0.);
      vec3 r2 = reflect(rr, n2);
      float lit2 = step(hash12(floor(vec2(dot(ph.xz, n2.zx), ph.y/3.8)) + rc.seed*57.), WINLIT);
      vec3 c2 = envRefl(r2)*.32 + SUNC*SUNI*max(dot(n2, L), 0.)*.05 + vec3(1., .8, .6)*lit2*WINI*.25 + AMB*.1;
      env2 = mix(c2, hazeCol(rr), 1. - exp(-tr*FOGD*1.5));
    } else if (rr.y < 0.){
      float tg = (p.y + .15)/max(-rr.y, 1e-3);
      vec3 gp = p + rr*tg;
      vec3 gc = vec3(.36, .3, .25)*(SUNC*SUNI*max(L.y, 0.)*.8 + AMB) + vec3(.6, .7, .9)*NIGHT*.02;
      env2 = mix(gc, hazeCol(rr), 1. - exp(-tg*FOGD*1.2));
    }
  }
  vec3 inter = vec3(.004, .006, .01) + mix(vec3(.66, .8, 1.), vec3(1., .74, .46), warm)*lit*WINI;
  vec3 ft = mix(vec3(1.), tint, .55);
  vec3 gl = inter*(1. - fres)*tint + env2*ft*fres + glint*ft;
  vec3 metal = vec3(.05, .052, .056)*(sunL + amb) + env*.06;
  if (style > 1.5) metal = vec3(.30, .30, .30)*(sunL + amb) + env*.05;
  vec3 spand = env2*ft*fres*.85 + vec3(.004, .005, .007);
  col = mix(gl, spand, slab*(1. - .4*smoothstep(.5, 1.5, fp/fh)));
  col = mix(col, metal, mull*(.55 + .3*NIGHT));
  col += (sunL*.25 + env*.15)*corner*.6;
  // crown LED band at night on the taller towers
  float band = smoothstep(1.2 + fp, 0., abs(y - (topY - 1.6)) - .3);
  col += vec3(.6, .78, 1.)*band*NIGHT*.55*step(.45, seed);
  return col;
}

vec3 shadeMad(vec3 p, vec3 rd, float t){
  vec3 q = p - MAD;
  float e = max(.02, t*gPix*.8);
  vec3 n = madNormal(q, e);
  vec3 L = SUND;
  float sh = dot(n, L) > 0. ? madShadow(p + n*.12, L) : 0.;
  float ao = sat(.3 + .7*mapMad(q + n*1.5)/1.5) * sat(.5 + .5*mapMad(q + n*.4)/.4);
  vec3 c = q - vec3(-24., 0., 0.);
  float rxz = length(c.xz);
  vec3 s = vec3(c.x, q.y, abs(q.z) - 18.);
  vec3 m = vec3(q.x + 36.5, q.y, abs(q.z) - 34.);
  vec2 rq = q.xz - vec2(17., 0.); vec2 ra = abs(rq);
  float isDome = step(16.9, q.y)*step(rxz, 10.3) + step(13.3, q.y)*step(length(s.xz), 4.8);
  float isMin = step(length(m.xz), 3.6);
  float isChh = step(7.9, q.y)*step(length(vec2(ra.x - 27.5, ra.y - 31.5)), 3.);
  float isPish = step(abs(q.z), 7.45)*step(q.x, -33.9);
  float isDrum = step(10.9, q.y)*step(q.y, 17.)*step(rxz, 9.6) + step(10.9, q.y)*step(length(s.xz), 4.8);
  float marble = sat(isDome + isMin + isChh + isPish + isDrum);
  vec3 sand = vec3(.56, .39, .27), ivory = vec3(.70, .65, .57);
  float grain = noise2(q.xz*.7 + q.y*.4)*.6 + noise2(vec2(q.x + q.z, q.y)*2.3)*.4;
  vec3 alb = mix(sand*(.88 + .2*grain), ivory*(.94 + .08*grain), marble);
  // ivory trims: parapet bands + string course + arch frames (alfiz)
  float trim = 0.;
  trim = max(trim, smoothstep(e, 0., abs(q.y - 10.75) - .18)*(1. - marble));
  trim = max(trim, smoothstep(e, 0., abs(q.y - 6.9) - .14)*(1. - marble)*step(-14., q.x));
  float az = abs(q.z) - 12.;
  float zr = az - 6.*clamp(floor(az/6. + .5), 0., 2.);
  float fa = archD(vec2(zr, q.y), 2.0, 5.0);
  trim = max(trim, smoothstep(e, 0., abs(fa - .45) - .12)*step(q.x, -34.7)*step(abs(q.z), 27.));
  float uz = q.z - 5.*clamp(floor(q.z/5. + .5), -5., 5.);
  float ux = rq.x - 5.*clamp(floor(rq.x/5. + .5), -4., 4.);
  float fz = archD(vec2(uz, q.y), 1.65, 3.3), fx = archD(vec2(ux, q.y), 1.65, 3.3);
  trim = max(trim, smoothstep(e, 0., abs(fz - .35) - .1)*step(abs(abs(ra.x - 27.5) - 2.5), .06)*step(ra.y, 28.));
  trim = max(trim, smoothstep(e, 0., abs(fx - .35) - .1)*step(abs(abs(ra.y - 31.5) - 2.5), .06)*step(ra.x, 24.));
  alb = mix(alb, ivory*1.05, trim*.85);
  // pishtaq: inlaid rectangular frame + spandrel panels
  if (isPish > .5){
    vec2 pp = vec2(q.z, q.y - 9.6);
    float fr = abs(sdBox2(pp, vec2(6.6, 8.8)));
    alb = mix(alb, sand*.8, smoothstep(e, 0., fr - .22)*.8);
  }
  // recessed (inside arches): darker, lamp lit
  float inRec = step(-34.6, q.x)*step(q.x, -32.4)*step(abs(q.z), 27.5)*step(q.y, 10.);
  alb *= 1. - .25*inRec;
  // minaret bands
  alb *= 1. - .3*isMin*smoothstep(e, 0., abs(fract(q.y/6.5) - .5)*6.5 - .16)*step(13.5, q.y)*step(q.y, 36.);
  vec3 col = alb*(SUNC*SUNI*max(dot(n, L), 0.)*sh + ambientLight(n)*ao);
  // marble sheen on domes (soft sky reflection)
  if (isDome + isChh > .5){
    vec3 r = reflect(rd, n);
    float fr = .03 + .25*pow(1. - sat(dot(-rd, n)), 4.);
    col += envRefl(r)*fr*ao;
  }
  // gilded finials
  float fin = step(28.6, q.y)*step(rxz, .8) + step(57.4, q.y)*isMin + step(18.4, q.y)*step(length(s.xz), .3);
  if (fin > .5){
    vec3 r = reflect(rd, n);
    col = GOLD*.45*(SUNC*SUNI*max(dot(n, L), 0.)*sh + ambientLight(n)) + GOLD*envRefl(r)*.7 + GOLD*LAMPI*.8;
  }
  col += alb*madLamps(q)*ao;
  // drum windows (16 small arched windows)
  if (isDrum > .5 && rxz > 9.2 && rxz < 9.8){
    float ang = atan(c.z, c.x)/TAU*16.;
    float wu = (fract(ang) - .5)*(TAU*9.5/16.);
    float wa = archD(vec2(wu, q.y - 12.4), .62, 1.6);
    float win = smoothstep(e, -e, wa);
    col = mix(col, vec3(1., .62, .3)*(.06 + 2.4*LAMPI) + vec3(.01), win);
  }
  // minaret lantern rings
  if (isMin > .5){
    float lr = smoothstep(.5 + e, .0, abs(q.y - 40.4) - .25) + smoothstep(.5 + e, 0., abs(q.y - 47.9) - .2);
    col += vec3(1., .68, .35)*lr*LAMPI*2.4;
  }
  // flood light on domes & minarets at night (warm, from below)
  col += alb*vec3(1., .72, .45)*LAMPI*(isDome*.75*smoothstep(32., 15., q.y) + isMin*.35*smoothstep(58., 8., q.y) + (1. - marble)*.18*smoothstep(12., 0., q.y));
  return col;
}

float calmZone(vec2 xz){ vec2 a = vec2(abs(xz.x) - 92., xz.y - 26.); return smoothstep(110., 50., length(a*vec2(.75, 1.))); }
float sandMask(vec2 xz){ return smoothstep(.42, .62, noiseQ(xz*.0042 + 3.1)*.7 + noiseQ(xz*.017*mat2(.8, .6, -.6, .8) + 1.3)*.3)*(1. - .95*calmZone(xz)); }
// wind-sculpted sand: warped parallel ridges with sharp crests (two scales)
float duneH(vec2 xz, float fp){
  vec2 w = vec2(noiseQ(xz*.0065 + 2.), noiseQ(xz*.0065*mat2(.8, .6, -.6, .8) + 5.));
  float ph1 = dot(xz, vec2(.045, .12)) + 7.*w.x + 3.*w.y;
  float h = pow(.5 + .5*sin(ph1), 2.5)*1.4*sat(1.6 - fp/5.);
  float k2 = sat(1. - fp/.55);
  if (k2 > 0.){
    float ph2 = dot(xz, vec2(.55, 1.25)) + 9.*w.y + 4.*sin(xz.x*.09);
    h += pow(.5 + .5*sin(ph2), 2.)*.11*k2;
  }
  return h;
}
vec3 groundNormal(vec2 xz, float fp){
  float sm = sandMask(xz);
  vec2 g = vec2(0.);
  if (sm > .01){
    float e = .35;
    float h0 = duneH(xz, fp), hx = duneH(xz + vec2(e, 0.), fp), hz = duneH(xz + vec2(0., e), fp);
    g = vec2(hx - h0, hz - h0)/e*sm;
  }
  // gentle large-scale undulation of the rock (C2 noise: no grid creases)
  vec2 q = xz*.006*mat2(.8, .6, -.6, .8);
  float b0 = noiseQ(q), bx = noiseQ(q + vec2(.03, 0.)), bz = noiseQ(q + vec2(0., .03));
  g += vec2(bx - b0, bz - b0)/.03*.006*3.;
  return normalize(vec3(-g.x, 1., -g.y));
}

float lineCov(float d, float w, float fp){ return sat((w - d)/max(fp, .02) + .5)*min(1., 2.*w/max(fp, 1e-3)); }
vec3 patternGlow(vec2 xz, float fp, float shapeMask){
  if (PIL.w <= 0.) return vec3(0.);
  vec2 rel = xz - PIL2.xy;
  float rr = length(rel);
  if (rr > PIL.z + 40.) return vec3(0.);
  float S = 22.;
  float cov = lineCov(star8(rel/S + .5)*S, .17, fp);
  float ang = atan(rel.y, rel.x);
  float sec = PI/8.;
  float a = mod(ang + sec*.5, sec) - sec*.5;
  float ray = lineCov(abs(sin(a))*rr, .3, fp)*exp(-rr/420.);
  float ring = lineCov(abs(rr - 34.), .4, fp) + lineCov(abs(rr - 12.), .3, fp);
  float front = exp(-pow((rr - PIL.z)/7., 2.));
  float behind = PIL.z - rr;
  float trail = behind > 0. ? (.12 + .8*exp(-behind/45.)) : 0.;
  float I = cov*(trail + front*2.5) + ray*(1.3 + 2.*front)*step(rr, PIL.z + 3.) + ring*1.6*step(rr, PIL.z) + front*.05;
  I *= PIL.w*shapeMask*(1. + 1.5*exp(-rr/25.));
  return GOLD*I;
}

vec3 desertAlb(vec2 xz, float fp){
  mat2 R = mat2(.8, .6, -.6, .8);
  float n1 = fbm2(xz*.0026 + 1.7);
  float n2 = noiseQ(xz*.021*R + 5.3)*.6 + noiseQ(xz*.047 + 1.1)*.4;
  float n3 = noiseQ(xz*.13*R + 2.1)*.6 + noiseQ(xz*.29 + 7.7)*.4;
  vec3 sand = vec3(.47, .37, .27), rock = vec3(.21, .17, .145), pale = vec3(.55, .49, .41), rust = vec3(.38, .24, .16);
  float pat = n1 + .3*(n2 - .5);
  vec3 a = mix(rock, mix(rock*1.35, rust, .5), smoothstep(.4, .6, pat));
  a = mix(a, pale*.92, .35*smoothstep(.5, .78, fbm2(xz*.0011 + 9.)));
  float sm = sandMask(xz);
  a = mix(a, sand*(.92 + .12*n2), sm*.85);
  float wash = abs(noiseQ(xz*.0052 + 3.) - .5) + .35*abs(noiseQ(xz*.017*R + 8.) - .5);
  a = mix(a, pale, smoothstep(.05 + fp*.002, 0., wash)*.4);
  a *= .86 + .28*mix(n3, .5, smoothstep(.8, 5., fp));
  // scattered dark boulders on the rock (fade to their mean with distance)
  vec2 g = xz/7.; vec2 gi = floor(g); vec2 gr = hash22(gi);
  float rd2 = length(fract(g) - .2 - .6*gr)*7.;
  float br = .5*gr.x + .2;
  float cov = smoothstep(br + fp, br - fp, rd2)*step(.78, gr.y)*(1. - sm);
  a *= 1. - .45*mix(cov, .012*(1. - sm), smoothstep(.6, 3., fp));
  return a;
}

vec3 shadeGround(vec3 p, vec3 rd, float t){
  vec2 xz = p.xz;
  float cosv = max(-rd.y, .03);
  float fp = t*gPix/cosv;
  vec3 L = SUND;
  // desert plateau albedo
  vec3 alb = desertAlb(xz, fp);
  float edgeD = abs(p.x - chC(p.z)) - chW(0., p.z);           // distance to the rim (m)
  vec3 n = groundNormal(xz, fp);
  float spec = 0.;
  vec3 emis = vec3(0.);
  float ao = 1.;
  // campus pavement + roads + street lights
  vec2 cr = (xz - CO)/CS;
  if (cr.x > -.15 && cr.y > -.15 && cr.x < CN + .15 && cr.y < CN + .15){
    vec3 pave = vec3(.36, .36, .37)*(.9 + .2*noise2(xz*.3));
    vec2 f2 = fract(cr);
    float road = max(gridLine(cr.x, .1, fp/CS), gridLine(cr.y, .1, fp/CS));
    pave = mix(pave, vec3(.10, .105, .11), road);
    float inC = smoothstep(-.15, 0., min(min(cr.x, cr.y), min(CN - cr.x, CN - cr.y)));
    alb = mix(alb, pave, inC);
    n = mix(n, vec3(0., 1., 0.), inC);
    // street lights along roads (every 8 m), energy-preserving AA
    vec2 sp = vec2(xz.x - CO.x, xz.y - CO.y);
    vec2 gq = vec2(fract(sp.x/CS + .5) - .5, fract(sp.y/8. + .5) - .5)*vec2(CS, 8.);
    vec2 gq2 = vec2(fract(sp.x/8. + .5) - .5, fract(sp.y/CS + .5) - .5)*vec2(8., CS);
    float r0 = .35, rr = max(r0, 1.2*fp);
    float sl = exp(-dot(gq, gq)/(rr*rr)) + exp(-dot(gq2, gq2)/(rr*rr));
    emis += vec3(.85, .9, 1.)*sl*(r0*r0)/(rr*rr)*NIGHT*6.*inC;
    emis += vec3(.5, .6, .8)*NIGHT*.03*inC*(1. - road*.5);
    // contact AO near tower bases
    vec2 id = floor(cr);
    if (id.x >= 0. && id.y >= 0. && id.x < CN && id.y < CN){
      Cell C = getCell(id);
      if (C.style > 0.){
        float bd = sdBox2(xz - C.c, C.hs.xz);
        ao *= .55 + .45*smoothstep(0., 7., bd);
        emis += vec3(.7, .82, 1.)*NIGHT*.25*exp(-max(bd, 0.)/3.)*WINI*.3;
      }
    }
  }
  // madrasa plinth / courtyard paving / pool
  vec3 q = p - MAD;
  float plinth = sdBox2(q.xz - vec2(4., 0.), vec2(47., 42.));
  if (plinth < 2.){
    float inP = smoothstep(1., -1., plinth);
    vec3 stone = vec3(.55, .49, .40)*(.9 + .15*noise2(q.xz*.5));
    vec2 rq = q.xz - vec2(17., 0.);
    float court = sdBox2(rq, vec2(25., 29.));
    if (court < 0.){
      float sl = star8(rq/6. + .5)*6.;
      float ln = sat((.12 - sl)/max(fp, .02) + .5)*min(1., .24/max(fp, 1e-3));
      stone = mix(stone, vec3(.30, .24, .18), ln*.7);
      emis += GOLD*ln*LAMPI*.08;
    }
    alb = mix(alb, stone, inP);
    n = mix(n, vec3(0., 1., 0.), inP);
    float pool = sdBox2(rq, vec2(7., 7.));
    if (pool < 0.){
      vec3 rr = reflect(rd, vec3(0., 1., 0.));
      float fres = .02 + .98*pow(1. - cosv, 5.);
      alb = vec3(.02, .03, .035);
      emis += skyCol(rr)*(.25 + .75*fres) + vec3(1., .62, .3)*LAMPI*.25;
    }
    ao *= .6 + .4*smoothstep(0., 3., mapMad(vec3(q.x, .6, q.z)));
    emis += alb*madLamps(vec3(q.x, .3, q.z))*1.2;
  }
  // rim: weathered lighter band + thin dark crack, darker just before the drop
  float rimB = exp(-max(edgeD, 0.)/2.2);
  alb = mix(alb, alb*vec3(1.2, 1.12, 1.04), rimB*.6);
  float sh = 1.;
  if (SUNI > 0.){
    sh = campusShadow(p + vec3(0., .05, 0.), L);
    if (sh > 0.) sh *= madShadow(p + vec3(0., .05, 0.), L);
  }
  vec3 col = alb*(SUNC*SUNI*max(dot(n, L), 0.)*sh + ambientLight(n)*ao) + emis;
  // dawn pattern (lines of light spreading over the land)
  col += patternGlow(xz, fp, 1.);
  // light pool of the pillar
  if (PIL.y > 0.){
    vec2 rel = xz - PIL2.xy; float r2 = dot(rel, rel);
    float on = smoothstep(80., 0., PIL.x);
    col += alb*GOLD*PIL.y*on*(900./(r2 + 900.))*3.;
  }
  return col;
}

vec3 shadeWall(vec3 p, vec3 rd, float t){
  float e = max(.05, t*gPix);
  float s = sign(p.x - chC(p.z));
  // gradient of chD (pointing into the void)
  float dy = (chW(p.y + e, p.z) - chW(p.y - e, p.z))/(2.*e);
  float dz = (chW(p.y, p.z + e) - chW(p.y, p.z - e))/(2.*e) + s*(chC(p.z + e) - chC(p.z - e))/(2.*e);
  vec3 n = normalize(vec3(-s, dy, dz));
  {
    float kb = sat(1. - e/1.2);
    mat2 R2 = mat2(.8, .6, -.6, .8);
    vec2 bq = vec2(p.z, p.y*1.6)*.35;
    vec2 bq2 = R2*vec2(p.z, p.y)*1.1 + 3.;
    float b0 = noiseQ(bq) + .4*noiseQ(bq2), bz = noiseQ(bq + vec2(.12, 0.)) + .4*noiseQ(bq2 + R2*vec2(.12*3.14, 0.)), by = noiseQ(bq + vec2(0., .12)) + .4*noiseQ(bq2 + R2*vec2(0., .12*3.14));
    vec2 bg = vec2(bz - b0, by - b0)/.12*.35*.5*kb;
    n = normalize(n + vec3(0., bg.y, bg.x));
  }
  float u = strataU(p.y, p.z);
  float li = floor(u);
  float h = hash11(li*3.17 + .1), h2 = hash11(li*7.7 + 2.);
  vec3 alb = mix(vec3(.46, .32, .21), vec3(.64, .54, .42), h);
  alb = mix(alb, vec3(.42, .20, .12), step(.62, h2)*.85);
  alb = mix(alb, vec3(.20, .15, .12), step(.88, h2)*.8);
  float fu = fract(u);
  float fu2 = fract(u*3.1 + h*7.);
  alb *= .72 + .28*smoothstep(0., .3, fu);                                // darker soft band base
  alb *= .9 + .1*smoothstep(.0, .2, fu2)*smoothstep(1., .7, fu2);         // fine bedding
  float streak = noise2(vec2(p.z*.3, p.y*.015));
  alb *= .78 + .34*mix(streak, .5, smoothstep(.5, 3., e));
  float depth = max(-p.y, 0.);
  float skyVis = sat(70./(70. + depth*1.6));
  vec3 L = SUND;
  float ndl = max(dot(n, L), 0.);
  // the opposite rim shadows the wall: light enters only above the line where the far rim blocks it
  float shTop = 1.;
  if (L.y > 0.){
    float wAcross = 2.*chW(p.y, p.z);
    float lx = abs(L.x) + 1e-3;
    float yBlock = -(wAcross/lx)*L.y;                        // depth reached by light across the gap
    shTop = (-s*L.x > 0.) ? smoothstep(yBlock - 6., yBlock + 6., p.y) : 0.;
    shTop = max(shTop, smoothstep(-.5, .2, dot(vec3(-s, 0., 0.), L)) * 0.);
  }
  vec3 col = alb*(SUNC*SUNI*ndl*shTop + ambientLight(n)*skyVis*(.5 + .5*n.y));
  // warm bounce from the sunlit opposite wall into the shadowed one
  float litOpp = (-s*L.x < 0.) ? 1. : 0.;
  col += alb*SUNC*SUNI*max(L.y, 0.)*litOpp*.55*exp(-depth/60.)*smoothstep(-10., 5., p.y + 40.);
  // faint lamp spill on the right wall below the madrasa / city glow on the left at night
  col += alb*NIGHT*CITYG*exp(-depth/25.)*mix(vec3(.25, .35, .55), vec3(.6, .4, .2), step(0., s))*.12;
  return col;
}

// ------------------------------------------------------------ overlays
vec2 proj(vec3 wp){
  vec3 d = wp - uCamPos;
  float z = max(dot(d, gFw), .01);
  return vec2(dot(d, gRt), dot(d, gUp))/z*gF;
}
float sdBez(vec2 pos, vec2 A, vec2 B, vec2 C){   // iq — distance to quadratic bezier, also returns param in gBezT
  vec2 a = B - A, b = A - 2.*B + C, c = a*2., d = A - pos;
  float kk = 1./max(dot(b, b), 1e-8);
  float kx = kk*dot(a, b), ky = kk*(2.*dot(a, a) + dot(d, b))/3., kz = kk*dot(d, a);
  float res;
  float p = ky - kx*kx, p3 = p*p*p, q = kx*(2.*kx*kx - 3.*ky) + kz, h = q*q + 4.*p3;
  if (h >= 0.){
    h = sqrt(h); vec2 x = (vec2(h, -h) - q)/2.;
    vec2 uv = sign(x)*pow(abs(x), vec2(1./3.));
    float tt = sat(uv.x + uv.y - kx);
    vec2 qq = d + (c + b*tt)*tt; res = dot(qq, qq);
    gBezT = tt;
  } else {
    float z = sqrt(-p); float v = acos(clamp(q/(p*z*2.), -1., 1.))/3.;
    float m = cos(v), n = sin(v)*1.732050808;
    vec3 tt = clamp(vec3(m + m, -n - m, n - m)*z - kx, 0., 1.);
    vec2 qx = d + (c + b*tt.x)*tt.x; float dx = dot(qx, qx);
    vec2 qy = d + (c + b*tt.y)*tt.y; float dy2 = dot(qy, qy);
    if (dx < dy2){ res = dx; gBezT = tt.x; } else { res = dy2; gBezT = tt.y; }
  }
  return sqrt(res);
}
`;

// gBezT must be declared before sdBez; prepend declaration.
const FRAG_FULL = 'float gBezT;\n' + FRAG + /* glsl */`
vec3 threads(vec2 uv, float tHit, vec3 rd){
  if (THR.y <= 0.) return vec3(0.);
  vec3 acc = vec3(0.);
  float tt = THR.x;
  float px = 1./uRes.y;
  for (int i = 0; i < 10; i++){
    float fi = float(i);
    float side = i < 5 ? -1. : 1.;               // left = cool, right = gold
    float k = mod(fi, 5.);
    float z = 22. - k*30. + (side > 0. ? 13. : 0.) + (hash11(fi*9.7) - .5)*8.;
    float yA = -.8 - hash11(fi*3.1)*7.;
    float xr = chC(z) + side*(chRim(z) + yA*.018 - 1.2);
    vec3 A = vec3(xr, yA, z);
    float delay = k*.13 + (side > 0. ? .07 : 0.) + hash11(fi*7.3)*.15;
    float grow = easeOut(sat((tt - delay)/1.35));
    float reach = (24. + 6.*hash11(fi*1.9))*grow;
    float sagK = ease(sat((tt - 1.95 - k*.09 - hash11(fi*2.2)*.2)/1.6));
    float sag = (5. + 4.*hash11(fi*4.3))*sagK;
    float fade = 1. - ease(sat((tt - 2.45 - k*.08 - hash11(fi*5.5)*.25)/1.05));
    if (fade <= 0. || grow <= 0.) continue;
    float lift = (2. + 3.*hash11(fi*6.1))*grow;
    vec3 T = A + vec3(-side*reach*(1. - .22*sagK), lift*.6*(1. - sagK) - sag, (hash11(fi*5.1) - .5)*5.*grow);
    vec3 M = mix(A, T, .5) + vec3(0., lift*.5*(1. - sagK) + sag*.12, 0.);
    vec2 pa = proj(A), pm = proj(M), pt = proj(T);
    vec2 bmin = min(min(pa, pm), pt) - px*45., bmax = max(max(pa, pm), pt) + px*45.;
    if (uv.x < bmin.x || uv.y < bmin.y || uv.x > bmax.x || uv.y > bmax.y) continue;
    vec2 pb = 2.*pm - .5*(pa + pt);              // control point so the curve passes through M
    vec2 sg = pt - pa;
    float sl2 = max(dot(sg, sg), 1e-10);
    vec2 bb2 = pa - 2.*pb + pt;
    float d, s;
    if (dot(bb2, bb2) < 1e-4*sl2){               // (near) straight: segment distance (bezier solve is degenerate)
      s = sat(dot(uv - pa, sg)/sl2); d = length(uv - pa - sg*s);
    } else { d = sdBez(uv, pa, pb, pt); s = gBezT; }
    float depthT = dot(mix(mix(A, M, s), mix(M, T, s), s) - uCamPos, gFw);
    float occl = smoothstep(4., 0., depthT - tHit*dot(rd, gFw));
    float w = px*(.9 + .5*(1. - s))*(.8 + .5*hash11(fi*8.8));
    float core = exp(-d*d/(w*w));
    float halo = exp(-d/(px*9.))*.22;
    // energy pulses travelling outward, flicker at the tip, broken dashes as it fails
    float flick = .65 + .35*sin(tt*23. + fi*2.1)*sin(tt*9.7 + fi);
    float tip = smoothstep(1., .55, s);
    float dash = mix(1., smoothstep(.3, .6, noise2(vec2(s*14. - tt*3., fi*3.))), sat((tt - 1.6)/1.))*mix(1., tip, .6);
    float pulse = .7 + .6*pow(.5 + .5*sin(s*18. - tt*9. + fi), 6.);
    float hMod = mix(1., .55, sat((tt - 1.6)/1.))*mix(1., .85, smoothstep(.4, 1., s));
    float I = (core*2.6*occl*dash*pulse + halo*(.5 + .5*occl)*hMod)*(1. - .45*s)*mix(1., flick, smoothstep(.4, 1., s))*fade*THR.y;
    vec3 colr = side < 0. ? vec3(.62, .8, 1.25) : vec3(1.25, .82, .4);
    acc += colr*I;
    // spark at the growing/failing tip
    float dt = length(uv - pt);
    acc += colr*exp(-dt*dt/(px*px*9.))*1.8*fade*grow*flick*THR.y;
  }
  return acc;
}

vec3 pillar(vec3 ro, vec3 rd, float tHit){
  if (PIL.y <= 0.) return vec3(0.);
  vec2 o = ro.xz - PIL2.xy; vec2 d = rd.xz;
  float dd = max(dot(d, d), 1e-7);
  float ts = max(-dot(o, d)/dd, 0.);
  vec2 cpt = o + d*ts;
  float r = length(cpt);
  float y = ro.y + rd.y*ts;
  float occ = smoothstep(tHit + 5., tHit - 5., ts);
  float R = 6.;
  float core = exp(-r*r/(R*R*.3));
  float glow = exp(-r/(R*1.6))*.45 + exp(-r/(R*7.))*.055;
  float ym = smoothstep(PIL.x - 3., PIL.x + 40., y)*smoothstep(-1., 2., y);
  float front = exp(-pow((y - PIL.x)/14., 2.))*(1. - smoothstep(60., 0., PIL.x)*.6);
  float topFade = smoothstep(2600., 600., y);
  float inner = exp(-r*r/(R*R*.05));
  vec3 c = (GOLD*core*2.4 + vec3(1., .86, .62)*inner*2.5 + GOLD*glow)*ym*topFade + vec3(1., .85, .6)*front*core*8.;
  // contact flare (ground burst)
  float burst = smoothstep(20., 0., PIL.x)*exp(-abs(y)/24.)*smoothstep(-3., 0., y)*exp(-r/20.)*1.4;
  return (c + GOLD*burst)*PIL.y*occ;
}

vec3 bridge(vec3 ro, vec3 rd, float tHit){
  if (PIL2.z <= 0.) return vec3(0.);
  float zc = PIL2.y;
  vec3 acc = vec3(0.);
  // volumetric glow around the span (closest approach of the ray to the segment)
  vec3 A = vec3(chC(zc) - 45., .5, zc), B = vec3(chC(zc) + 45., .5, zc);
  vec3 ba = B - A, oa = ro - A;
  float bb = dot(ba, ba), rb = dot(rd, ba), ob = dot(oa, ba), ro2 = dot(rd, oa);
  float den = bb - rb*rb;
  float sp = sat((ob - rb*ro2)/max(den, 1e-6));
  float tr = max(dot(A + ba*sp - ro, rd), 0.);
  vec3 cp = ro + rd*tr;
  float dl = length(cp - (A + ba*sp));
  float span = smoothstep(0., .15, sp)*smoothstep(1., .85, sp);
  float reached = smoothstep(PIL.z + 5., PIL.z - 25., length(vec2(A.x + ba.x*sp, zc) - PIL2.xy));
  acc += GOLD*(exp(-dl/5.)*.45 + exp(-dl/22.)*.07)*span*reached*PIL2.z*step(tr, tHit + 10.);
  if (abs(rd.z) > 1e-4){
    float tz = (zc - ro.z)/rd.z;
    if (tz > 0. && tz < tHit + 2.){
      vec3 pz = ro + rd*tz;
      float hw = chRim(zc) + 3.;
      float xa = pz.x - chC(zc);
      float xc = clamp(xa, -hw, hw);
      float ya = 11.*(1. - (xc/hw)*(xc/hw)) - 1.;
      // distance to the arc (vertical + slope-corrected), in metres
      float slope = -22.*xc/(hw*hw);
      float da = abs(pz.y - ya)/sqrt(1. + slope*slope);
      da = max(da, abs(xa) - hw);
      float fpz = tz*gPix;
      float sideR = smoothstep(PIL.z + 5., PIL.z - 25., length(vec2(pz.x, zc) - PIL2.xy));
      float core = exp(-da*da/max(.12, fpz*fpz*2.));
      float halo = exp(-da/3.)*.35 + exp(-da/14.)*.1;
      // ribs: thin verticals from deck to arch every 7 m
      float rib = lineCov(abs(fract(xa/7. + .5) - .5)*7., .12, fpz)*step(-.6, pz.y)*step(pz.y, ya)*step(abs(xa), hw - 2.);
      acc += GOLD*(core*2.2 + halo + rib*.9)*sideR*PIL2.z;
    }
  }
  if (rd.y >= 0.) return acc;
  float yb = -.6;
  float tb = (yb - ro.y)/rd.y;
  if (tb <= 0. || tb > tHit) return acc;
  vec3 p = ro + rd*tb;
  if (chD(p) < 0.) return acc;
  float bw = 9.;
  float dz = abs(p.z - zc);
  if (dz > bw + 6.) return acc;
  float fp = tb*gPix/max(-rd.y, .05);
  float rr = length(p.xz - PIL2.xy);
  float reach = smoothstep(PIL.z + 5., PIL.z - 15., rr);
  float S = 6.;
  float cov = lineCov(star8((p.xz - vec2(chC(zc), zc))/S + .5)*S, .16, fp);
  float body = smoothstep(bw + fp, bw - fp, dz);
  float rail = lineCov(abs(dz - bw), .3, fp)*2.5 + exp(-abs(dz - bw)/1.2)*.4;
  float I = (cov*2.2*body + body*.16 + rail*1.6)*reach*PIL2.z;
  return acc + GOLD*I;
}

vec3 mistSheets(vec3 col, vec3 ro, vec3 rd, float tHit){
  if (SHEETS <= 0. || rd.y >= 0.) return col;
  for (int i = 0; i < 2; i++){
    float ys = i == 0 ? -62. : -105.;
    float ts = (ys - ro.y)/rd.y;
    if (ts <= 0. || ts > tHit) continue;
    vec3 p = ro + rd*ts;
    float inside = chD(p);
    if (inside < 0.) continue;
    float fp = ts*gPix/max(-rd.y, .05);
    vec2 w = p.xz*vec2(.035, .012) + vec2(uTime*.01*(1. + float(i)), float(i)*7.3);
    float m = fbm2(w);
    m = smoothstep(.5, .85, mix(m, .55, smoothstep(4., 30., fp)));
    m *= smoothstep(0., 6., inside);
    vec3 mc = MISTC*(i == 0 ? .8 : .45);
    float tr = exp(-FOGD*ts*.5);
    col = mix(col, mc, m*SHEETS*(i == 0 ? .55 : .7)*tr);
  }
  return col;
}

void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  gFw = normalize(uCamTgt - uCamPos);
  vec3 upw = vec3(sin(uCamRoll), cos(uCamRoll), 0.);
  gRt = normalize(cross(gFw, upw)); gUp = cross(gRt, gFw);
  gF = 1./tan(radians(uFov)*.5);
  gPix = 1./(uRes.y*gF);
  vec2 uv = (gl_FragCoord.xy - .5*uRes)/uRes.y;

  float tG = rd.y < 0. ? -ro.y/rd.y : 1e9;
  Cell hc; float isCrown;
  float tc = traceCampus(ro, rd, tG, hc, isCrown, false);
  float tm = traceMad(ro, rd, min(tc, tG));
  vec3 col;
  float tHit = 1e9, yEnd = 0.;
  if (tm < 1e8){
    tHit = tm; vec3 p = ro + rd*tm; col = shadeMad(p, rd, tm); yEnd = p.y;
  } else if (tc < 1e8){
    tHit = tc; vec3 p = ro + rd*tc; col = shadeCampus(p, rd, tc, hc, isCrown); yEnd = p.y;
  } else if (rd.y < 0.){
    vec3 pg = ro + rd*tG;
    if (chD(vec3(pg.x, 0., pg.z)) < 0.){
      tHit = tG; col = shadeGround(pg, rd, tG); yEnd = 0.;
    } else {
      float t = tG; float hit = 0.;
      for (int i = 0; i < 64; i++){
        vec3 p = ro + rd*t;
        if (p.y < -470.) break;
        float d = chD(p);
        if (d < max(.02, t*gPix)){ hit = 1.; break; }
        t += max(d*.55, .02);
      }
      vec3 p = ro + rd*t;
      tHit = t; yEnd = p.y;
      col = hit > .5 ? shadeWall(p, rd, t) : MISTC*.1;
      if (hit < .5) yEnd = -470.;
    }
  }
  if (tHit < 1e8){
    // far plateau: replace by distant mesas when the ground lies beyond the skyline
    col = applyAtmos(col, ro, rd, tHit, yEnd);
    col = mistSheets(col, ro, rd, tHit);
  }
  if (tHit > 2500. && rd.y > -.2){
    // sky + skyline
    vec3 sky = skyFull(rd, gPix);
    vec3 r2 = normalize(vec3(rd.x, 0., rd.z));
    float m1 = mesaH(r2, 0.), m2 = mesaH(r2, 1.);
    float aa = gPix*1.5;
    float horY = rd.y + ro.y/7000.;
    vec3 far = tHit < 1e8 ? col : sky;
    vec3 c2 = mix(far, mix(hazeCol(rd), vec3(.0), .0)*.82 + ZEN*.05, smoothstep(aa, -aa, horY - m2));
    vec3 c1 = mix(c2, hazeCol(rd)*.62 + ZEN*.08, smoothstep(aa, -aa, horY + .002 - m1*.8));
    col = tHit < 1e8 ? mix(col, c1, smoothstep(2500., 6000., tHit)) : c1;
    if (tHit > 1e8) tHit = 1e9;
  }
  col += bridge(ro, rd, tHit);
  col += pillar(ro, rd, tHit);
  col += threads(uv, tHit, rd);
  if (MOTES > 0.){
    float b = bokeh(uv*1.15 + vec2(.1, 0.), uTime*.6, 18., .006) + .6*bokeh(uv*.8 - vec2(.3, .1), uTime*.45 + 3., 12., .009);
    col += GOLD*b*MOTES*.35*(.4 + .6*smoothstep(.5, -.1, abs(uv.x + .32)));
  }
  col = max(col, vec3(0.));
  if (any(isnan(col))) col = vec3(0.);
  fragColor = vec4(col, 1.);
}
`;

// =================================================================== JS: timing, camera, lighting
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sat = (x) => clamp(x, 0, 1);
const smooth = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const smoother = (x) => { x = sat(x); return x * x * x * (x * (x * 6 - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
const mixv = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const easeIn = (x) => { x = sat(x); return x * x * x; };
const easeOut = (x) => 1 - Math.pow(1 - sat(x), 3);

// monotone cubic (Fritsch-Carlson) interpolation through keyed values; flat (eased) at both ends
function mono(ts, ys, t) {
  const n = ts.length;
  if (t <= ts[0]) return ys[0];
  if (t >= ts[n - 1]) return ys[n - 1];
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (ts[i + 1] - ts[i]));
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * (ts[i + 1] - ts[i]) + (ts[i] - ts[i - 1]), w2 = (ts[i + 1] - ts[i]) + 2 * (ts[i] - ts[i - 1]); m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  let i = 0; while (t > ts[i + 1]) i++;
  const h = ts[i + 1] - ts[i], s = (t - ts[i]) / h;
  const h00 = 2 * s * s * s - 3 * s * s + 1, h10 = s * s * s - 2 * s * s + s, h01 = -2 * s * s * s + 3 * s * s, h11 = s * s * s - s * s;
  return h00 * ys[i] + h10 * h * m[i] + h01 * ys[i + 1] + h11 * h * m[i + 1];
}
function path(keys, t) {
  const ts = keys.map((k) => k.t);
  const out = {};
  for (const f of ['pos', 'tgt']) out[f] = [0, 1, 2].map((j) => mono(ts, keys.map((k) => k[f][j]), t));
  out.fov = mono(ts, keys.map((k) => k.fov), t);
  out.roll = mono(ts, keys.map((k) => k.roll || 0), t);
  return out;
}
// subtle organic drift (<= ~0.25 deg) applied to the look target
function drift(cam, t, amp = 1) {
  const d = Math.hypot(...cam.tgt.map((v, i) => v - cam.pos[i]));
  const a = 0.0035 * amp * d;
  const nx = Math.sin(t * 0.37 + 1.1) * 0.6 + Math.sin(t * 0.71 + 2.3) * 0.4;
  const ny = Math.sin(t * 0.29 + 0.4) * 0.6 + Math.sin(t * 0.63 + 4.1) * 0.4;
  const nz = Math.sin(t * 0.33 + 3.7) * 0.5;
  cam.tgt = [cam.tgt[0] + nx * a, cam.tgt[1] + ny * a * 0.7, cam.tgt[2] + nz * a];
  return cam;
}

// lighting states (linear HDR)
const DUSK = {
  sun: norm([-0.33, 0.1, 1.0]), sunI: 2.9, sunC: [1.0, 0.55, 0.28], disk: 0,
  zen: [0.014, 0.03, 0.095], stars: 0, hor: [0.075, 0.085, 0.14], hglow: 0.9,
  amb: [0.045, 0.055, 0.095], fogD: 0.00035, haze: [0.08, 0.08, 0.12], mistD: 0.00012,
  win: [0.05, 0.55, 0.12, 0], anti: [0.15, 0.08, 0.095], eshad: 1.0, mistC: [0.03, 0.033, 0.05], sheets: 0.45,
  clouds: 0.45, cityG: 0, glint: 1.0, night: 0, rglow: 1.2, hazek: 0.45, skyk: 1.4,
};
const NIGHTS = {
  sun: norm([0.36, 0.075, -1.0]), sunI: 0.5, sunC: [0.55, 0.66, 0.95], disk: 0,
  zen: [0.0035, 0.0065, 0.017], stars: 1, hor: [0.011, 0.017, 0.034], hglow: 0.07,
  amb: [0.009, 0.013, 0.024], fogD: 0.0003, haze: [0.009, 0.013, 0.025], mistD: 0.00012,
  win: [0.3, 1.5, 0.85, 1.0], anti: [0.0, 0.0, 0.0], eshad: 0, mistC: [0.006, 0.009, 0.018], sheets: 0.6,
  clouds: 0.3, cityG: 1, glint: 0.0, night: 1, rglow: 0.0, hazek: 0.75, skyk: 1.4,
};
const NADIR = {
  ...NIGHTS, sun: norm([0.5, 0.75, -0.6]), sunI: 0.17, win: [0.3, 1.1, 0.6, 0], amb: [0.008, 0.011, 0.02], mistC: [0.012, 0.017, 0.032], sheets: 1.0, clouds: 0.2,
};
const DAWN = {
  sun: norm([0.12, 0.035, -1.0]), sunI: 1.9, sunC: [1.0, 0.56, 0.27], disk: 1,
  zen: [0.022, 0.048, 0.14], stars: 0, hor: [0.2, 0.12, 0.12], hglow: 0.55,
  amb: [0.05, 0.055, 0.085], fogD: 0.0001, haze: [0.1, 0.08, 0.08], mistD: 0.00012,
  win: [0.06, 0.5, 0.45, 0], anti: [0.12, 0.08, 0.1], eshad: 0.4, mistC: [0.026, 0.022, 0.03], sheets: 0.6,
  clouds: 0.55, cityG: 0.3, glint: 1.0, night: 0.15, rglow: 0.6, hazek: 0.7, skyk: 2.8,
};
function blendL(a, b, t) {
  const o = {};
  for (const k of Object.keys(a)) o[k] = Array.isArray(a[k]) ? mixv(a[k], b[k], t) : lerp(a[k], b[k], t);
  o.sun = norm(o.sun);
  return o;
}
function pack(L, fx = {}) {
  const P = fx.pillar || [0, 0, 0, 0], P2 = fx.pillar2 || [0, 0, 0, 0], T = fx.threads || [0, 0, 0, 0];
  return [
    [...L.sun, L.sunI], [...L.sunC, L.disk], [...L.zen, L.stars], [...L.hor, L.hglow],
    [...L.amb, L.fogD], [...L.haze, L.mistD], L.win, P, P2, T,
    [...L.anti, L.eshad], [...L.mistC, L.sheets], [L.clouds, L.cityG, L.glint, L.night], [L.rglow, L.hazek, L.skyk || 1.4, L.motes || 0],
  ];
}

// ---------------- scene 1: dusk (33.20 - 51.30)
const DUSK_KEYS = [
  { t: 33.2, pos: [-238, 84, 150], tgt: [-180, 74, -160], fov: 46 },
  { t: 37.3, pos: [-150, 88, 140], tgt: [-70, 66, -160], fov: 46 },
  { t: 39.5, pos: [-12, 52, 118], tgt: [84, 26, -104], fov: 46 },
  { t: 40.4, pos: [-4, 50, 150], tgt: [70, 20, -90], fov: 46 },
  { t: 42.1, pos: [5, 66, 342], tgt: [5, 0, -18], fov: 50 },
  { t: 44.1, pos: [5, 69, 336], tgt: [5, 0, -18], fov: 50 },
  { t: 48.6, pos: [0, 440, 82], tgt: [0, 0, 20], fov: 60 },
  { t: 51.3, pos: [0, 452, 78], tgt: [0, 0, 18], fov: 60 },
];
// ---------------- scene 2: night (78.40 - 90.20)
const NIGHT_KEYS = [
  { t: 78.4, pos: [-34, 104, 352], tgt: [0, 18, -210], fov: 55 },
  { t: 81.5, pos: [-14, 98, 326], tgt: [4, 18, -210], fov: 55 },
  { t: 82.7, pos: [34, 74, 196], tgt: [88, 24, -110], fov: 50 },
  { t: 83.55, pos: [30, 72, 190], tgt: [84, 24, -110], fov: 50 },
  { t: 84.75, pos: [-34, 78, 196], tgt: [-104, 48, -126], fov: 50 },
  { t: 85.55, pos: [-30, 76, 192], tgt: [-100, 46, -126], fov: 50 },
  { t: 86.6, pos: [0, 45, 200], tgt: [0, 3, -40], fov: 50 },
  { t: 90.2, pos: [0, 43, 188], tgt: [0, 3, -44], fov: 50 },
];
// ---------------- scene 3: nadir -> dawn (102.50 - 115.40)
const DAWN_KEYS = [
  { t: 111.3, pos: [0, 41, 286], tgt: [0, 13, -24], fov: 50 },
  { t: 115.4, pos: [0, 40, 262], tgt: [0, 13.5, -26], fov: 50 },
];
function nadirCam(t) {
  // very high aerial, slowly rotating about the rift; then descends to an oblique view along the chasm
  const a = lerp(-0.6, 0, smoother((t - 102.5) / 6.9));
  const G = [0, 0, -30];
  const H = lerp(680, 620, sat((t - 102.5) / 6.9));
  const tilt = 0.12;
  const high = { pos: [G[0] - Math.sin(a) * H * tilt, H, G[2] + Math.cos(a) * H * tilt], tgt: G, fov: 50 };
  if (t < 109.4) return high;
  const k = smoother((t - 109.4) / 1.95);
  const end = path(DAWN_KEYS, Math.max(t, 111.3));
  // descend along an arc: blend the target earlier than the position for a smooth tilt-up
  const kt = smoother((t - 109.4) / 1.7);
  return { pos: mixv(high.pos, end.pos, k), tgt: mixv(high.tgt, end.tgt, kt), fov: lerp(50, end.fov, k) };
}

export const SCENES = [
  {
    id: 'e3_cliffs_dusk', start: 33.20, end: 51.30, rs: 0.72, frag: FRAG_FULL,
    update(t) {
      const cam = drift(path(DUSK_KEYS, t), t, 1);
      const L = { ...DUSK, sun: norm([-0.33, lerp(0.105, 0.09, sat((t - 33.2) / 18)), 1.0]) };
      return { cam, k: pack(L), grade: { exposure: 1.05, bloom: 0.55, contrast: 1.06, sat: 1.02, vignette: 0.5 } };
    },
  },
  {
    id: 'e3_night', start: 78.40, end: 90.20, rs: 0.72, frag: FRAG_FULL,
    update(t) {
      const cam = drift(path(NIGHT_KEYS, t), t, 1);
      const thrT = t - 86.0;
      const threads = [thrT, thrT > -0.2 && t < 89.8 ? 1 : 0, 0, 0];
      return { cam, k: pack(NIGHTS, { threads }), grade: { exposure: 1.1, bloom: 0.75, contrast: 1.05, sat: 0.95, vignette: 0.55 } };
    },
  },
  {
    id: 'e3_nadir_dawn', start: 102.50, end: 115.40, rs: 0.72, frag: FRAG_FULL,
    update(t) {
      const cam = drift(nadirCam(t), t, 0.8);
      const dawn = smooth(109.4, 111.4, t);
      const gold = smooth(112.0, 114.2, t);
      const L = blendL(NADIR, DAWN, dawn);
      const elev = lerp(-0.03, 0.045, smooth(109.4, 114.8, t));
      const sunDir = norm([0.12, elev, -1.0]);
      const kd = smooth(109.6, 110.8, t);
      L.sun = norm(mixv(NADIR.sun, sunDir, kd));
      L.sunI = lerp(NADIR.sunI, DAWN.sunI * smooth(-0.02, 0.03, elev), kd);
      L.sunC = mixv(NADIR.sunC, DAWN.sunC, kd);
      L.disk = smooth(-0.014, 0.0, elev);
      L.hor = mixv(L.hor, [0.3, 0.2, 0.15], gold * 0.6);
      L.amb = mixv(L.amb, [0.075, 0.068, 0.07], gold);
      L.haze = mixv(L.haze, [0.16, 0.11, 0.08], gold);
      // pillar of light: descends 111.16 -> 112.10, contact flash, pattern + bridge spread
      const pd = sat((t - 111.16) / (112.1 - 111.16));
      // tip races down out of view, then travels visibly through the frame and accelerates into the land
      const pilY = t < 111.16 ? 3000 : t < 111.55 ? lerp(2600, 95, easeOut((t - 111.16) / 0.39)) : lerp(95, 0, Math.pow(sat((t - 111.55) / 0.55), 1.6));
      const pilI = smooth(111.1, 111.45, t) * (1 + 1.0 * (t > 112.1 ? Math.exp(-(t - 112.1) * 2.2) : 0)) * (1 - 0.4 * smooth(113.4, 115.4, t));
      const patR = t < 112.1 ? 0 : 700 * easeOut((t - 112.1) / 3.0) + 30 * (t - 112.1);
      const patI = t < 112.1 ? 0 : smooth(112.1, 112.25, t) * (1 - 0.2 * smooth(114, 115.4, t));
      const bridgeA = smooth(112.2, 113.0, t);
      const P = [-46, -24];
      L.motes = smooth(112.0, 113.2, t);
      const grade = {
        exposure: lerp(1.05, 1.0, dawn), bloom: lerp(0.65, 0.85, gold), contrast: 1.05,
        sat: lerp(0.5, 1.06, smooth(109.4, 111.2, t)), vignette: 0.55,
        flash: 0.05 * Math.exp(-Math.pow((t - 112.12) / 0.12, 2)),
        gain: mixv([0.93, 0.98, 1.07], [1.04, 1.0, 0.93], gold),
      };
      return { cam, k: pack(L, { pillar: [pilY, pilI, patR, patI], pillar2: [P[0], P[1], bridgeA, 0] }), grade };
    },
  },
];
export const E3_FRAG = FRAG_FULL; export const E3_DBG = { pack, DUSK, NIGHTS, DAWN, NADIR, norm };

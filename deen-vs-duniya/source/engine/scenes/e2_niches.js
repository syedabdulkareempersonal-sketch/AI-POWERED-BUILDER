// E2 NICHES — the wall of compartments (e2_niches) and the rituals (e2_rituals).
// Deterministic: every value is a pure function of film time.

// ---------------------------------------------------------------- shared GLSL
const COMMON = `
const float PITCH = 1.5;   // cell pitch (1.2 opening + 0.3 partition)
const float HO    = 0.6;   // half opening
const float DEP   = 0.8;   // niche depth
const float INS   = 0.10;  // sealed slab inset
const float GAPW  = 0.013; // gap around sealed slab
const float BEVW  = 0.02;  // bevel on opening edges
float gPA;                 // radians per pixel

// footprint-filtered value-noise fbm, returns ~[-.5,.5]
float fbmF(vec2 p, float fp){
  float a = .5, s = 0., f = 1.;
  for (int i=0;i<6;i++){
    float w = 1. - smoothstep(.25, .75, fp*f);
    if (w <= 0.) break;
    s += a*w*(noise2(p) - .5);
    p = mat2(1.6,1.2,-1.2,1.6)*p; f *= 2.; a *= .5;
  }
  return s;
}
// dark basalt / sandstone albedo with fine grain
vec3 stoneAlbM(vec2 p, float fp, float seed, float mot){
  float m = fbmF(p*1.3 + seed*7.13, fp*1.3);
  float g = fbmF(p*26. + seed*3.31, fp*26.);
  float fl = fbmF(p*90. + 1.7, fp*90.);
  vec3 c = vec3(.050,.047,.044);
  c *= 1. + 1.0*m*mot;
  c *= 1. + 0.9*g + .9*max(fl, 0.);
  return max(c, vec3(0.));
}
vec3 stoneAlb(vec2 p, float fp, float seed){ return stoneAlbM(p, fp, seed, 1.); }
// pointed arch opening (negative inside), base y=0, springing at h; exact-ish interior distance
float sdArchF(vec2 p, float w, float h){
  p.x = abs(p.x); float r = w*1.35; vec2 c = vec2(w - r, h);
  return max(max(p.x - w, -p.y), min(length(p - c) - r, p.y - h));
}
float sdSeg(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = sat(dot(pa, ba)/dot(ba, ba)); return length(pa - ba*h) - r; }
float sdRBox(vec3 p, vec3 b, float r){ return sdBox(p, b - r) - r; }
float D_GGX(float nh, float r){ float a = r*r; float a2 = a*a; float d = nh*nh*(a2 - 1.) + 1.; return a2/(PI*d*d + 1e-6); }
// box-filter coverage of band [a,b] for coordinate x with footprint fp
float band(float x, float a, float b, float fp){
  float h = fp*.5 + 1e-5;
  return sat((min(b, x + h) - max(a, x - h))/(2.*h));
}
// analytic gaussian haze along a ray segment [0,tMax] around point c (sigma s): returns integral of exp(-r^2/s^2)
float hazeBlob(vec3 ro, vec3 rd, vec3 c, float s, float tMax){
  float tc = dot(c - ro, rd);
  vec3 q = ro + rd*tc - c;
  float d2 = dot(q, q);
  float a0 = (0. - tc)/s, a1 = (tMax - tc)/s;
  // approximate erf with tanh
  float e = .5*(tanh(1.2*a1) - tanh(1.2*a0));
  return exp(-d2/(s*s)) * e * s * 1.7725;
}
`;

// ---------------------------------------------------------------- NICHES GLSL
const NICHES = COMMON + `
// featured niches: cells (ix,0) for ix = 1,0,-1,-2  -> k = 0..3  (N1 rightmost)
const vec3 WARM = vec3(1., .72, .38);
const vec3 COOL = vec3(.50, .68, 1.0);
const vec3 COLDRIM = vec3(.45, .62, .85);
const float ZSLOT = -0.13;
const vec3 LT = vec3(-.26, .86, .44);   // cold top light direction (normalised below)

vec3 nCol(int k){ return (k == 0 || k == 3) ? WARM : COOL; }
float nL(int k){ return k == 0 ? uK[0].x : k == 1 ? uK[0].y : k == 2 ? uK[0].z : uK[0].w; }
float nF(int k){ return k == 0 ? uK[1].x : k == 1 ? uK[1].y : k == 2 ? uK[1].z : uK[1].w; }
int featIdx(vec2 cell){
  if (cell.y != 0.) return -1;
  if (cell.x < -2.5 || cell.x > 1.5) return -1;
  return int(1.5 - cell.x);
}
float poolLight(vec2 p){ return exp(-(p.x*p.x)/(2.*7.5*7.5) - (p.y - .4)*(p.y - .4)/(2.*5.*5.)); }

// ------------------------------------------------ diorama SDFs (niche-local coords: floor y=-HO, back z=-DEP, opening z=0)
float gTilt;
bool gFull = false;   // disable bounding-volume early-outs (shadow / AO rays)

// N1: mihrab carved into the back wall + prayer rug
float mapN1(vec3 p, out float m){
  vec2 a = p.xy - vec2(0., -HO);
  float zb = p.z + DEP;                                // >0 in front of back wall
  float a1 = sdArchF(a, .36, .48);
  float a2 = sdArchF(a, .305, .465);
  float a3 = sdArchF(a, .25, .45);
  float rec = min(min(max(a1, -(zb + .025)), max(a2, -(zb + .05))), max(a3, -(zb + .09)));
  float wall = max(zb, -rec);
  // raised alfiz frame around the arch
  float fr = abs(sdBox2(a - vec2(0., .515), vec2(.435, .515))) - .012;
  float frame = max(fr, abs(zb - .006) - .006);
  frame = max(frame, -(a.y - .002));
  // engaged colonnettes at the jambs of the middle recess
  vec3 cp = vec3(abs(p.x) - .278, p.y, p.z + DEP + .033);
  float col = sdCylY(cp - vec3(0., -HO + .23, 0.), .016, .23);
  float cap = sdBox(cp - vec3(0., -HO + .47, 0.), vec3(.026, .013, .024));
  float bas = sdBox(cp - vec3(0., -HO + .012, 0.), vec3(.022, .012, .02));
  col = min(col, min(cap, bas));
  float d = wall; m = 1.;
  if (frame < d) { d = frame; m = 3.; }
  if (col < d) { d = col; m = 3.; }
  // rug
  float rug = sdRBox(p - vec3(0., -HO + .006, -.40), vec3(.235, .006, .345), .004);
  if (rug < d) { d = rug; m = 2.; }
  return d;
}

// N2: balance scale + coins (model units; scaled by 1.45 about the floor centre)
const float BH2 = .50;
float mapN2(vec3 p, out float m){
  m = 0.;
  float d = 1e3;
  vec3 b = p - vec3(0., -HO, -.42);
  float c = cos(gTilt), s = sin(gTilt);
  vec2 er = vec2(.25*c, .25*s);
  float bb = sdBox(b - vec3(0., .29, 0.), vec3(.36, .31, .11));
  d = bb;
  if (bb < .02 || gFull) {
    d = 1e3;
    float base = sdCylY(b - vec3(0., .010, 0.), .095, .010) - .002;
    base = min(base, sdCylY(b - vec3(0., .028, 0.), .062, .010) - .002);
    base = smin(base, sdCylY(b - vec3(0., .05, 0.), .022, .02), .02);
    float post = sdCylY(b - vec3(0., BH2*.5 + .02, 0.), .0085, BH2*.5 - .015);
    float pv = length(b - vec3(0., BH2 + .01, 0.)) - .015;
    float tip = sdCylY(b - vec3(0., BH2 + .045, 0.), .004, .03);
    vec3 bp = b - vec3(0., BH2, 0.);
    vec2 q = vec2(c*bp.x + s*bp.y, -s*bp.x + c*bp.y);
    float beam = sdBox(vec3(q, bp.z), vec3(.25, .0055, .006)) - .0015;
    beam = min(beam, length(vec3(abs(q.x) - .25, q.y, bp.z)) - .009);
    // pointer needle
    beam = min(beam, sdBox(vec3(q.x, q.y + .035, bp.z), vec3(.0025, .035, .002)));
    float dS = min(min(base, post), min(min(pv, tip), beam));
    if (dS < d) { d = dS; m = 4.; }
    for (int sd=0; sd<2; sd++){
      vec2 e = sd == 0 ? er : -er;
      vec3 hp = vec3(e.x, BH2 + e.y, 0.);
      vec3 pc = hp - vec3(0., .215, 0.);
      vec3 r = b - pc;
      float pan = max(abs(length(r - vec3(0., .085, 0.)) - .11) - .0022, r.y - .018);
      float ch = 1e3;
      for (int j=0;j<3;j++){
        float an = float(j)*2.0944 + .5;
        vec3 rim = pc + vec3(.078*cos(an), .018, .078*sin(an));
        ch = min(ch, sdSeg(b, hp, rim, .0019));
      }
      float hk = length(b - hp) - .006;
      float dd = min(pan, min(ch, hk));
      if (dd < d) { d = dd; m = 4.; }
      if (sd == 0) { // coins resting in the right pan
        for (int i=0;i<3;i++){
          float fi = float(i);
          float dc = sdCylY(r - vec3(.006*fi - .006, -.0195 + .0034 + fi*.0069, .004*fi), .03, .0029) - .0004;
          if (dc < d) { d = dc; m = 5.; }
        }
      }
    }
  }
  // coin stacks
  vec3 cs = p - vec3(.20, -HO, -.30);
  float cb = sdCylY(cs - vec3(0., .03, 0.), .045, .03);
  if (cb >= .02 && !gFull) d = min(d, cb);
  else {
    for (int i=0;i<8;i++){
      float fi = float(i);
      vec2 o = (hash22(vec2(fi, 3.1)) - .5)*.008;
      float dc = sdCylY(cs - vec3(o.x, .0034 + fi*.0069, o.y), .034, .0029) - .0004;
      if (dc < d) { d = dc; m = 5.; }
    }
  }
  vec3 cs2 = p - vec3(.30, -HO, -.20);
  float cb2 = sdCylY(cs2 - vec3(0., .015, 0.), .045, .02);
  if (cb2 >= .02 && !gFull) d = min(d, cb2);
  else {
    for (int i=0;i<4;i++){
      float fi = float(i);
      vec2 o = (hash22(vec2(fi, 7.7)) - .5)*.01;
      float dc = sdCylY(cs2 - vec3(o.x, .0034 + fi*.0069, o.y), .034, .0029) - .0004;
      if (dc < d) { d = dc; m = 5.; }
    }
  }
  float lc = sdCylY(p - vec3(-.22, -HO + .0033, -.26), .034, .0029) - .0004;
  vec3 tp = p - vec3(.10, -HO + .02, -.22);
  tp.xy = mat2(.94, -.34, .34, .94)*tp.xy;
  lc = min(lc, sdCylY(tp, .034, .0029) - .0004);
  if (lc < d) { d = lc; m = 5.; }
  return d;
}

// N3: stack of books + small modern school facade (model units; scaled by 1.5)
float gBookId; vec3 gBookQ; vec3 gBookHs;
float mapN3(vec3 p, out float m){
  m = 0.; float d = 1e3; gBookId = 0.;
  vec3 bs = p - vec3(-.19, -HO, -.29);
  float bb = sdBox(bs - vec3(0., .105, 0.), vec3(.19, .11, .15));
  d = bb;
  if (bb < .02 || gFull) {
    d = 1e3;
    float y = 0.;
    for (int i=0;i<4;i++){
      float fi = float(i);
      vec3 hs = (i == 0 ? vec3(.125, .019, .09) : i == 1 ? vec3(.108, .024, .08) : i == 2 ? vec3(.115, .015, .085) : vec3(.088, .021, .066))*1.22;
      float ang = i == 0 ? .05 : i == 1 ? -.16 : i == 2 ? .21 : -.07;
      vec2 off = i == 0 ? vec2(0.) : i == 1 ? vec2(.012, .006) : i == 2 ? vec2(-.008, -.004) : vec2(.006, .01);
      vec3 q = bs - vec3(off.x, y + hs.y, off.y);
      float c = cos(ang), s = sin(ang);
      q.xz = vec2(c*q.x + s*q.z, -s*q.x + c*q.z);
      float bx = sdRBox(q, hs, .003);
      float boxG = sdBox(q - vec3(.012, 0., 0.), vec3(hs.x, hs.y - .0042, hs.z + .01));
      float pages = sdBox(q - vec3(-.002, 0., 0.), vec3(hs.x - .002, hs.y, hs.z - .004));
      bx = max(bx, min(-boxG, pages));
      if (bx < d) { d = bx; m = 6.; gBookId = fi; gBookQ = q; gBookHs = hs; }
      y += hs.y*2.;
    }
  }
  vec3 sp = p - vec3(.15, -HO, -.50);
  float sb = sdBox(sp - vec3(-.03, .16, 0.), vec3(.24, .175, .12));
  if (sb >= .02 && !gFull) d = min(d, sb);
  else {
    float main = sdBox(sp - vec3(0., .15, 0.), vec3(.165, .15, .085));
    float wing = sdBox(sp - vec3(-.215, .07, .01), vec3(.055, .07, .07));
    float bld = min(main, wing);
    vec3 w = sp - vec3(0., .185, .085);
    vec2 cell = vec2(.048, .058);
    vec2 wi = clamp(floor(w.xy/cell + .5), vec2(-3., -2.), vec2(3., 1.));
    vec2 wl = w.xy - wi*cell;
    float win = sdBox(vec3(wl, w.z), vec3(.016, .019, .006));
    // wing windows (two rows of strip windows)
    vec3 ww = sp - vec3(-.215, .07, .08);
    float wy = ww.y - clamp(floor(ww.y/.05 + .5), -1., 0.)*.05;
    float wwin = sdBox(vec3(ww.x, wy - .012, ww.z), vec3(.04, .011, .006));
    float door = sdBox(sp - vec3(0., .0225, .085), vec3(.026, .0225, .008));
    bld = max(bld, -min(min(win, wwin), door));
    float parapet = sdBox(sp - vec3(0., .303, 0.), vec3(.169, .006, .089));
    parapet = max(parapet, -sdBox(sp - vec3(0., .31, 0.), vec3(.158, .01, .078)));
    float canopy = sdBox(sp - vec3(0., .05, .1), vec3(.04, .0035, .018));
    float steps = sdBox(sp - vec3(0., .004, .1), vec3(.045, .004, .02));
    // slender columns along the facade base
    float dd = min(min(bld, parapet), min(canopy, steps));
    if (dd < d) { d = dd; m = 7.; }
  }
  return d;
}

// N4: miniature mosque — dome on a drum + one slender minaret (model units; scaled by 1.55)
float mapN4(vec3 p, out float m){
  m = 0.; float d = 1e3;
  vec3 mp = p - vec3(.05, -HO, -.43);
  float bb = sdBox(mp - vec3(-.05, .30, 0.), vec3(.34, .31, .24));
  if (bb > .02 && !gFull) return min(d, bb);
  float plinth = sdBox(mp - vec3(-.04, .012, 0.), vec3(.32, .012, .21));
  float hall = sdBox(mp - vec3(0., .024 + .10, 0.), vec3(.19, .10, .145));
  vec3 ap = mp - vec3(0., .024, .145);
  float ax = ap.x - clamp(floor(ap.x/.095 + .5), -1., 1.)*.095;
  float arch = sdArchF(vec2(ax, ap.y - .02), .026, .075);
  float archCut = max(arch, abs(ap.z) - .012);
  vec3 sp = mp - vec3(.19, .024, 0.);
  float sz = sp.z - clamp(floor(sp.z/.09 + .5), -1., 1.)*.09;
  float sarch = max(sdArchF(vec2(sz, sp.y - .02), .024, .07), abs(sp.x) - .012);
  hall = max(hall, -min(archCut, sarch));
  float band = sdBox(mp - vec3(0., .228, 0.), vec3(.197, .008, .152));
  // small crenellations on the parapet
  vec3 cr = mp - vec3(0., .244, 0.);
  float crx = cr.x - clamp(floor(cr.x/.03 + .5), -6., 6.)*.03;
  float crz = cr.z - clamp(floor(cr.z/.03 + .5), -4., 4.)*.03;
  float cren = max(sdBox(cr, vec3(.195, .008, .15)), -sdBox(cr, vec3(.183, .02, .138)));
  cren = max(cren, -min(sdBox(vec3(crx, cr.y - .006, 0.), vec3(.006, .006, 1.)), sdBox(vec3(0., cr.y - .006, crz), vec3(1., .006, .006))));
  float drum = sdCylY(mp - vec3(0., .248 + .035, 0.), .098, .035);
  vec3 dp = mp - vec3(0., .318, 0.);
  float r = length(dp.xz);
  float dome = length(vec2(r, max(dp.y, 0.)*.80)) - .106;
  dome = max(dome, -dp.y);
  float tipc = sdSeg(mp, vec3(0., .318 + .12, 0.), vec3(0., .318 + .185, 0.), .0035);
  float ball = length(mp - vec3(0., .318 + .155, 0.)) - .009;
  float bld = min(min(plinth, hall), min(min(band, cren), drum));
  float gild = min(dome, min(tipc, ball));
  // minaret
  vec3 q = mp - vec3(-.255, 0., -.13);
  float sh = sdCylY(q - vec3(0., .024 + .20, 0.), .024, .20);
  float bal = sdCylY(q - vec3(0., .385, 0.), .036, .007);
  float bal2 = sdCylY(q - vec3(0., .398, 0.), .031, .006);
  float up = sdCylY(q - vec3(0., .44, 0.), .018, .045);
  float cone = max(length(q.xz) - .02*(1. - sat((q.y - .485)/.085)), max(-(q.y - .485), q.y - .57));
  float fin = sdSeg(q, vec3(0., .56, 0.), vec3(0., .6, 0.), .0025);
  bld = min(bld, min(min(sh, bal), min(bal2, up)));
  gild = min(gild, min(cone*.7, fin));
  if (bld < gild) { d = bld; m = 8.; } else { d = gild; m = 9.; }
  return d;
}

// scale dioramas about the floor centre so they fill the box
float mapN(vec3 p, int k, out float m){
  if (k == 0) return mapN1(p, m);
  const vec3 C = vec3(0., -HO, -.40);
  float S = k == 1 ? 1.45 : k == 2 ? 1.5 : 1.55;
  vec3 q = C + (p - C)/S;
  float d = k == 1 ? mapN2(q, m) : k == 2 ? mapN3(q, m) : mapN4(q, m);
  return d*S;
}
vec3 toModel(vec3 p, int k){
  if (k == 0) return p;
  const vec3 C = vec3(0., -HO, -.40);
  float S = k == 1 ? 1.45 : k == 2 ? 1.5 : 1.55;
  return C + (p - C)/S;
}
vec3 nrmN(vec3 p, int k){
  float m; const vec2 e = vec2(.0006, -.0006);
  return normalize(e.xyy*mapN(p + e.xyy, k, m) + e.yyx*mapN(p + e.yyx, k, m) + e.yxy*mapN(p + e.yxy, k, m) + e.xxx*mapN(p + e.xxx, k, m));
}
float shadowN(vec3 p, vec3 L, float maxt, int k, float jit){
  gFull = true;
  float res = 1., t = .004 + .006*jit, m, ph = 1e10;
  for (int i=0;i<18;i++){
    float h = mapN(p + L*t, k, m);
    float y = h*h/(2.*ph);
    float dd = sqrt(max(h*h - y*y, 0.));
    res = min(res, 10.*dd/max(t - y, 1e-4));
    ph = h;
    t += clamp(h, .006, .06);
    if (res < .01 || t > maxt) break;
  }
  gFull = false;
  return smoothstep(0., 1., res);
}
float aoN(vec3 p, vec3 n, int k){
  gFull = true;
  float o = 0., w = 1., m;
  for (int i=1;i<=4;i++){
    float h = .012*float(i)*float(i);
    o += w*max(h - mapN(p + n*h, k, m), 0.);
    w *= .6;
  }
  gFull = false;
  return sat(1. - 4.5*o);
}

// ---- per-niche lighting rig: key slot (shadowed), front fill and back wash (unshadowed)
float keyZ(int k){ return k == 0 ? -.68 : k == 3 ? -.20 : -.14; }
vec3 keyAx(int k){ return k == 0 ? vec3(0., -.985, .17) : vec3(0., -.86, -.5103); }
float fillG(int k){ return k == 0 ? .40 : 0.; }
float washG(int k){ return k == 0 ? 0. : k == 1 ? 1.0 : k == 2 ? .8 : .55; }
vec3 BEAMAX; float ZSL;
float washIrr(vec3 p, vec3 n){
  vec3 lp = vec3(clamp(p.x, -.42, .42), HO - .003, -DEP + .05);
  vec3 L = lp - p; float dl = length(L); L /= max(dl, 1e-4);
  return max(dot(n, L), 0.)*smoothstep(.62, .30, abs(p.x))/(dl*dl + .05)*.07;
}
float fillIrr(vec3 p, vec3 n){
  vec3 lp = vec3(clamp(p.x, -.35, .35), HO - .003, -.10);
  vec3 L = lp - p; float dl = length(L); L /= max(dl, 1e-4);
  float spot = smoothstep(-.1, .8, dot(-L, vec3(0., -.8, -.6)));
  return spot*max(dot(n, L), 0.)/(dl*dl + .15)*.42;
}
float slotIrr(vec3 p, vec3 n, out vec3 L, out float dl){
  vec3 lp = vec3(clamp(p.x, -.32, .32), HO - .003, ZSL);
  L = lp - p; dl = length(L); L /= max(dl, 1e-4);
  float spot = smoothstep(-.15, .80, dot(-L, BEAMAX));
  float xf = smoothstep(.66, .30, abs(p.x));
  return spot*xf*max(dot(n, L), 0.)/(dl*dl + .12)*.42;
}
vec3 nicheEnv(vec3 r, vec3 lc, float I){
  return lc*I*(.02 + 1.2*pow(sat(r.y), 8.) + .12*sat(-r.z)*(.6 + .4*r.y));
}

// rug pattern -> albedo
vec3 rugAlb(vec3 p, float fp){
  vec2 u = vec2(p.x/.235, (p.z + .40)/.345);       // [-1,1]^2 ; u.y = -1 at mihrab end
  vec2 a = abs(u);
  vec3 red = vec3(.20, .014, .020), red2 = vec3(.12, .008, .022), ind = vec3(.022, .032, .10), ivo = vec3(.46, .40, .30), gold = vec3(.50, .32, .09);
  float fpu = fp/.235;
  if (a.y > 1.) { // fringe
    float th = .6 + .4*smoothstep(.2, .5, abs(fract(p.x*260.) - .5))*(1. - smoothstep(.001, .004, fp));
    return ivo*.85*th;
  }
  vec3 c = red;
  float weave = (1. - smoothstep(.0006, .0025, fp));
  c *= .88 + .12*sin(p.x*1900.)*sin(p.z*1700.)*weave + .1*(noise2(p.xz*300.) - .5)*weave;
  float edgeX = 1. - a.x, edgeY = (1. - a.y)*.345/.235;
  float e = min(edgeX, edgeY);
  float b1 = band(e, 0., .045, fpu);
  float b2 = band(e, .045, .22, fpu);
  float b3 = band(e, .22, .245, fpu);
  float b4 = band(e, .245, .29, fpu);
  float along = edgeX < edgeY ? u.y*.345/.235 : u.x;
  // chevron / diamond chain inside the ivory band
  float mot = abs(fract(along*6.) - .5)*2.;
  float dia = band(abs(e - .1325)*3.2 + mot*.62, 0., .42, fpu*3.2);
  float dot2 = band(length(vec2((fract(along*6. + .5) - .5)/6., e - .1325)), 0., .012, fpu);
  vec3 bandCol = mix(ivo, ind, dia);
  bandCol = mix(bandCol, red, dot2);
  c = mix(c, ind, b1);
  c = mix(c, bandCol, b2);
  c = mix(c, gold, b3);
  c = mix(c, red2, b4);
  float field = (1. - b1)*(1. - b2)*(1. - b3)*(1. - b4);
  // prayer-niche arch shape at the far end (toward the mihrab)
  vec2 fa = vec2(u.x*.235, (u.y + .55)*.345);
  float ar = sdArchF(vec2(fa.x, -fa.y + .06), .115, .10);
  c = mix(c, red2, band(ar, -1., 0., fp)*field);
  c = mix(c, gold, band(abs(ar), 0., .0045, fp)*field);
  // hanging lamp motif inside the arch
  vec2 lp = vec2(fa.x, -fa.y + .06 - .13);
  float lamp = min(length(lp*vec2(1., 1.4)) - .016, sdBox2(lp - vec2(0., .04), vec2(.0015, .03)));
  c = mix(c, gold, band(lamp, -1., 0., fp)*field);
  // central 8-point star medallion + four small rosettes
  vec2 sc = vec2(u.x*.235, (u.y - .25)*.345);
  float st = 1e3;
  for (int k2=0;k2<2;k2++){ vec2 r = sc*rot(float(k2)*.7854); st = min(st, sdBox2(r, vec2(.05))); }
  c = mix(c, ind, band(st, -1., 0., fp)*field);
  c = mix(c, ivo, band(abs(st), 0., .0035, fp)*field);
  c = mix(c, gold, band(length(sc) - .016, -1., 0., fp)*field);
  vec2 rs = vec2(abs(sc.x) - .12, abs(sc.y + .02) - .09);
  c = mix(c, ivo*.8, band(length(rs) - .012, -1., 0., fp)*field);
  return c;
}

// engraved line relief: returns normal perturbation (xy) and groove mask from a line-distance function value + gradient
// ------------------------------------------------ material response inside featured niches
vec3 shadeInNiche(vec3 p, vec3 n, vec3 v, int k, float mat, float fp, bool isObj, float jit){
  vec3 lc = nCol(k);
  float I = nL(k);
  vec3 alb; float rough = .55; float metal = 0.;
  vec3 pm = toModel(p, k);
  {
    vec2 sp2 = p.xy*1.3 + p.zz*1.1 + float(k)*3.;
    float m1 = fbmF(sp2*1.1, fp*1.4), g1 = fbmF(sp2*30., fp*39.);
    alb = vec3(.058, .054, .050)*(1. + .35*m1 + .35*g1)*1.15;
  }
  float inlay = 0.;
  if (mat == 1.) {
    vec2 a = p.xy - vec2(0., -HO);
    float a1 = sdArchF(a, .36, .48);
    float inside = band(-a1, 0., 10., fp);
    vec3 ivory = vec3(.50, .42, .31)*(1. + fbmF(p.xy*14., fp*14.)*.35);
    alb = mix(alb, ivory, inside);
    float a3 = sdArchF(a, .25, .45);
    // engraved 8-fold lattice on the inner panel (relief via analytic groove normal)
    if (a3 < 0. && p.z < -DEP - .08) {
      vec2 g = p.xy*9. + vec2(.5, .3);
      float e0 = starLines(g, 0.);
      float ex = starLines(g + vec2(.02, 0.), 0.) - e0, ey = starLines(g + vec2(0., .02), 0.) - e0;
      float w = .045;
      float prof = 1. - smoothstep(0., w, abs(e0));
      vec2 grad = vec2(ex, ey)/.02*sign(e0);
      float fade = 1. - smoothstep(.002, .006, fp);
      n = normalize(n + vec3(grad*(smoothstep(0., w, abs(e0))*(1. - smoothstep(w*.6, w, abs(e0))))*.9*fade, 0.));
      alb *= 1. - .35*prof*fade;
      inlay = band(abs(e0)/9., 0., .0012, fp);
    }
    // gold-inlaid girih lines in the dark spandrels between arch and frame
    float inFrame = step(abs(a.x), .43)*step(a.y, 1.02)*step(.48, a.y);
    if (a1 > .012 && inFrame > 0. && p.z > -DEP - .01) {
      float gl = girih(p.xy*5.2 + vec2(.5, .17))/5.2;
      inlay = max(inlay, band(gl, 0., .0011, fp)*.9);
      alb *= .7;
    }
    alb = mix(alb, vec3(.85, .58, .22), inlay);
    rough = mix(rough, .28, inlay);
    metal = inlay;
  } else if (mat == 3.) { alb = vec3(.47, .40, .30)*(1. + fbmF(p.xy*25. + 3., fp*25.)*.35); rough = .5; }
  else if (mat == 2.) { alb = rugAlb(p, fp); rough = .95; }
  else if (mat == 4.) { alb = vec3(.66, .68, .72); metal = 1.; rough = .26; }
  else if (mat == 5.) { alb = vec3(.78, .79, .82); metal = 1.; rough = .2; }
  else if (mat == 6.) {
    float m2; mapN3(pm, m2);
    float id = gBookId;
    vec3 cov = id == 0. ? vec3(.05, .08, .16) : id == 1. ? vec3(.17, .17, .18) : id == 2. ? vec3(.04, .10, .10) : vec3(.42, .40, .36);
    alb = cov; rough = .55;
    vec3 bq = gBookQ, bh = gBookHs;
    float fpm = fp/1.5;
    float between = 1. - band(abs(bq.y), bh.y - .0045, 1., fpm);
    float notSpine = band(bq.x, -bh.x + .012, 1., fpm);
    float pg = between*notSpine;
    float lines = .88 + .12*sin(bq.y*2400.)*(1. - smoothstep(.0003, .0012, fpm));
    alb = mix(alb, vec3(.62, .58, .50)*lines, pg);
    rough = mix(rough, .85, pg);
    // embossed title band on the spine (no letters: plain gilt rules)
    float sp = (1. - notSpine)*band(abs(bq.z), .03, .036, fpm);
    alb = mix(alb, vec3(.6, .45, .2), sp); metal = sp;
  } else if (mat == 7.) {
    alb = vec3(.40, .41, .43)*(1. + fbmF(pm.xy*40., fp*30.)*.2); rough = .5;
  } else if (mat == 8.) {
    alb = vec3(.56, .48, .37)*(1. + fbmF(pm.xy*40. + 2., fp*30.)*.2); rough = .55;
  } else if (mat == 9.) {
    alb = vec3(1., .70, .30)*.92; metal = 1.; rough = .32;
  }
  BEAMAX = keyAx(k); ZSL = keyZ(k);
  vec3 L; float dl;
  float irr = slotIrr(p, n, L, dl);
  float sh = 1.;
  if (irr > 1e-4) sh = shadowN(p + n*.002, L, dl - .01, k, jit);
  vec3 h = normalize(L + v);
  float nh = max(dot(n, h), 0.), nv = max(dot(n, v), 1e-3);
  vec3 F0 = mix(vec3(.04), alb, metal);
  vec3 Fv = F0 + (1. - F0)*pow(1. - nv, 5.)*(1. - rough);
  vec3 F = F0 + (1. - F0)*pow(1. - max(dot(h, v), 0.), 5.);
  vec3 spec = F*D_GGX(nh, rough)*.25/nv;
  vec3 diff = alb*(1. - metal)/PI*3.;
  vec3 col = (diff + spec*min(1., irr*3.))*lc*I*irr*sh*3.0;
  float wi = washIrr(p, n)*washG(k) + fillIrr(p, n)*fillG(k);
  col += diff*lc*I*wi*3.;
  float ao = isObj ? aoN(p, n, k) : 1.;
  vec3 amb = mix(lc*.028, lc*.008, n.y*.5 + .5)*I + vec3(.003, .004, .007);
  col += alb*(1. - metal)*amb*ao;
  // reflections of the lit box for metals / sheen
  vec3 r = reflect(-v, n);
  col += Fv*nicheEnv(r, lc, I)*ao*mix(.15, 1., metal);
  return col;
}

// ------------------------------------------------ front face of the wall
vec3 shadeFront(vec3 h, vec2 q, vec2 cell, float fp, vec3 v){
  vec2 aq = abs(q);
  float mx = max(aq.x, aq.y);
  float e = mx - HO;
  vec3 nb = aq.x > aq.y ? vec3(-sign(q.x), 0., 1.) : vec3(0., -sign(q.y), 1.);
  float bev = band(e, 0., BEVW, fp);
  vec3 n = normalize(mix(vec3(0., 0., 1.), normalize(nb), bev));
  float seed = hash12(cell + 11.3);
  vec3 alb = stoneAlb(h.xy, fp, seed)*(.85 + .3*seed);
  vec3 lt = normalize(LT);
  float pool = poolLight(h.xy);
  float ndl = max(dot(n, lt), 0.);
  vec3 hh = normalize(lt + v);
  float spec = D_GGX(max(dot(n, hh), 0.), .42)*.04;
  vec3 col = (alb*ndl/PI*3. + spec)*COLDRIM*pool*.55;
  col += alb*vec3(.010, .013, .020)*pool;
  // rim catch on the bevels
  col += COLDRIM*bev*.022*pool*(.4 + .6*max(n.y, 0.));
  int k = featIdx(cell);
  if (k >= 0) {
    vec3 lc = nCol(k); float I = nL(k); float F = nF(k);
    // light from inside the lit niche catches the lower bevel / sill and spills on the face
    float sill = bev*smoothstep(.0, -.3, q.y)*max(n.y, 0.);
    col += lc*I*(sill*.35 + bev*.05);
    col += lc*I*alb*(.5*exp(-e/.09))*(.4 + .6*smoothstep(.4, -.6, q.y));
    // inlaid frame line
    float fl = band(e, .062, .073, fp);
    vec3 inlay = mix(vec3(.10, .085, .06), vec3(.08, .09, .11), float(k == 1 || k == 2));
    col = mix(col, inlay*(pool*.3 + I*.15) + lc*F*3.2, fl);
    // faint glow of the line onto the stone around it
    col += lc*F*alb*2.*exp(-abs(e - .067)/.02);
  }
  return col;
}

// exit distances from inside the opening box (xy only)
vec2 tSide(vec3 lo, vec3 rd, out vec2 sg){
  sg = vec2(rd.x >= 0. ? 1. : -1., rd.y >= 0. ? 1. : -1.);
  vec2 r = vec2(abs(rd.x) > 1e-6 ? rd.x : 1e-6*sg.x, abs(rd.y) > 1e-6 ? rd.y : 1e-6*sg.y);
  return (sg*HO - lo.xy)/r;
}

// ------------------------------------------------ sealed niche (slab inset + glowing gap)
vec3 shadeSealed(vec3 lo, vec3 rd, vec2 cell, float t0, out float tOut){
  vec3 v = -rd;
  vec2 sg; vec2 ts = tSide(lo, rd, sg);
  float tz = (-INS - lo.z)/rd.z;
  float tsm = max(min(ts.x, ts.y), t0);
  vec3 lt = normalize(LT);
  float seed = hash12(cell + 5.7);
  float Eg = uK[2].w*(.75 + .5*seed);
  vec3 col;
  if (tsm < tz) {
    tOut = tsm;
    vec3 p = lo + rd*tsm;
    vec3 n = ts.x < ts.y ? vec3(-sg.x, 0., 0.) : vec3(0., -sg.y, 0.);
    float fp = tsm*gPA/max(abs(dot(rd, n)), .15);
    vec3 alb = stoneAlb(p.xy + p.zz*3.1 + cell*7.3, fp, seed);
    float pool = poolLight(p.xy + cell*PITCH);
    float ndl = max(dot(n, lt), 0.);
    col = alb*ndl/PI*3.*COLDRIM*pool*.55 + alb*vec3(.010, .013, .02)*pool;
    float dz = p.z + INS;
    col += COLDRIM*Eg*alb*6.*exp(-dz/.022);
  } else {
    tOut = tz;
    vec3 p = lo + rd*tz;
    float fp = tz*gPA/max(-rd.z, .15);
    float de = HO - max(abs(p.x), abs(p.y));
    vec3 alb = stoneAlb(p.xy*1.1 + cell*3.7, fp, seed + 1.)*.85;
    float pool = poolLight(p.xy + vec2((cell.x + .5)*PITCH, cell.y*PITCH));
    // shadow from the opening lip (top light enters at an angle)
    float shy = smoothstep(-.02 - fp, .02 + fp, (HO - INS*lt.y/lt.z) - p.y);
    float shx = smoothstep(-.02 - fp, .02 + fp, p.x - (-HO - INS*lt.x/lt.z));
    float ndl = lt.z;
    col = alb*ndl/PI*3.*COLDRIM*pool*.55*shy*shx + alb*vec3(.010, .013, .02)*pool;
    // gap emission and glow on the slab rim
    float gap = band(de, -1., GAPW, fp);
    col += COLDRIM*Eg*alb*5.*exp(-max(de - GAPW, 0.)/.02);
    col = mix(col, COLDRIM*Eg*1.6, gap);
  }
  return col;
}

// ------------------------------------------------ featured (open) niche
float beamDen(vec3 q){
  vec3 rel = q - vec3(0., HO, ZSL);
  float al = dot(rel, BEAMAX);
  float dp = dot(rel.yz, vec2(BEAMAX.z, -BEAMAX.y));
  float w = .016 + max(al, 0.)*.16;
  return exp(-dp*dp/(w*w))*(.03/w)*smoothstep(-.02, .05, al)*smoothstep(.38, .26, abs(q.x) - max(al, 0.)*.08);
}
vec3 shadeFeatured(vec3 lo, vec3 rd, int k, float t0, float jit, out float tOut){
  vec3 v = -rd;
  BEAMAX = keyAx(k); ZSL = keyZ(k);
  vec2 sg; vec2 ts = tSide(lo, rd, sg);
  float tz = (-DEP - lo.z)/rd.z;
  float tsm = max(min(ts.x, ts.y), t0);
  float tEx = min(tsm, tz);
  float tMax = tEx;
  if (k == 0 && tz <= tsm) tMax = (-DEP - .1 - lo.z)/rd.z;
  float t = t0, m = 0.;
  bool hit = false;
  for (int i=0;i<90;i++){
    vec3 p = lo + rd*t;
    float d = mapN(p, k, m);
    if (d < .0003*t) { hit = true; break; }
    t += d*.92;
    if (t > tMax) break;
  }
  vec3 col;
  vec3 p; vec3 n; float mat;
  if (hit) {
    p = lo + rd*t; n = nrmN(p, k); mat = m;
  } else {
    t = tEx; p = lo + rd*t; mat = 0.;
    n = tz < tsm ? vec3(0., 0., 1.) : (ts.x < ts.y ? vec3(-sg.x, 0., 0.) : vec3(0., -sg.y, 0.));
  }
  tOut = t;
  float fp = t*gPA/max(abs(dot(rd, n)), .2);
  col = shadeInNiche(p, n, v, k, mat, fp, hit, jit);
  vec3 lc = nCol(k); float I = nL(k);
  // the light slots (emissive lines in the ceiling)
  if (!hit && n.y < -.5) {
    float sl = band(p.z - ZSL, -.016, .016, fp)*smoothstep(.36, .33, abs(p.x));
    col += lc*I*sl*8.;
  }
  vec3 pm = toModel(p, k);
  if (hit && mat == 7.) {
    vec3 sp = pm - vec3(.15, -HO, -.50);
    vec3 w = sp - vec3(0., .185, .085);
    vec2 cell = vec2(.048, .058);
    vec2 wi = clamp(floor(w.xy/cell + .5), vec2(-3., -2.), vec2(3., 1.));
    vec2 wl = w.xy - wi*cell;
    float inWin = step(abs(wl.x), .0165)*step(abs(wl.y), .0195)*step(abs(w.z + .006), .003)*step(abs(sp.x), .165);
    float on = step(.22, hash12(wi + 4.))*(.55 + .45*hash12(wi + 9.));
    vec3 wc = mix(vec3(.70, .85, 1.), vec3(1., .93, .8), step(.8, hash12(wi + 2.)));
    col += wc*inWin*on*(.04 + I)*2.0;
    vec3 ww = sp - vec3(-.215, .07, .08);
    float wy = ww.y - clamp(floor(ww.y/.05 + .5), -1., 0.)*.05;
    float inW2 = step(abs(ww.x), .04)*step(abs(wy - .012), .011)*step(abs(ww.z + .006), .003);
    col += vec3(.70, .85, 1.)*inW2*(.04 + I)*1.4;
    float dr = step(abs(sp.x), .026)*step(sp.y, .045)*step(abs(sp.z - .077), .003);
    col += vec3(.9, .94, 1.)*dr*(.04 + I)*1.6;
  }
  if (hit && mat == 8.) {
    vec3 mp = pm - vec3(.05, -HO, -.43);
    vec3 ap = mp - vec3(0., .024, .145);
    float ax = ap.x - clamp(floor(ap.x/.095 + .5), -1., 1.)*.095;
    float arch = sdArchF(vec2(ax, ap.y - .02), .026, .075);
    float inA = step(arch, -.001)*step(abs(ap.z + .012), .004);
    vec3 sp = mp - vec3(.19, .024, 0.);
    float sz = sp.z - clamp(floor(sp.z/.09 + .5), -1., 1.)*.09;
    float sa = step(sdArchF(vec2(sz, sp.y - .02), .024, .07), -.001)*step(abs(sp.x + .012), .004);
    float flick = 1.;
    col += vec3(1., .58, .22)*(inA + sa)*(.05 + I)*3.5*flick;
  }
  // volumetric beam + motes
  float seg = t - t0;
  float vol = 0.;
  for (int i=0;i<10;i++){
    float s = t0 + seg*(float(i) + jit)/10.;
    vol += beamDen(lo + rd*s);
  }
  vol *= seg/10.;
  col += lc*I*vol*.14;
  for (int j=0;j<2;j++){
    float zp = j == 0 ? -.30 : -.56;
    float s = (zp - lo.z)/rd.z;
    if (s > t0 && s < t) {
      vec3 q = lo + rd*s;
      vec2 g = q.xy/.06;
      vec2 id = floor(g);
      vec2 hh = hash22(id + float(j)*17.3);
      if (hh.x < .16) {
        vec2 c = (id + .5 + (hh - .5)*.6)*.06 + .012*vec2(sin(uTime*.37 + hh.y*20.), cos(uTime*.29 + hh.x*17.));
        float r = .0006 + .0009*hh.y;
        float fpm = s*gPA;
        float dd = length(q.xy - c);
        float a = smoothstep(r + fpm, max(r - fpm, 0.), dd)*min(1., r*r/(fpm*fpm + 1e-9));
        col += lc*I*a*beamDen(q)*2.2;
      }
    }
  }
  return col;
}


// ================================================================ SHATTER (t >= impact)
const float YC = 0.;
float gTI;                 // seconds since impact
const vec3 HOTW = vec3(1.0, .86, .62);
const vec3 GOLDL = vec3(1.0, .66, .30);
float Dk(float t){ t = max(t, 0.); return (1. - exp2(-1.082*t))/.75; }
// cheap smooth periodic (~sin) and cheap exp(-x) for x>=0
float csin(float x){ float u = fract(x*.15915494)*2. - 1.; return -4.*u*(1. - abs(u)); }
float cexpn(float x){ return 1./(1. + x + .5*x*x + .1667*x*x*x); }
// smooth release-time field (seconds after impact): rips up/down the seam, then sweeps outward
float tbS(vec2 r){
  float ax = abs(r.x);
  return .03 + abs(r.y - YC)/45. + ax/8.5 + (.10*csin(r.y*.83 + r.x*.31) + .06*csin(r.y*2.07 - r.x*.67))*sat(ax/3.);
}
float latS(float x){ return .55 + 1.5*cexpn(abs(x)/6.); }
float vzS(float x){ return 1. + .7*cexpn(abs(x)/5.); }
vec2 invLat(vec2 W){
  vec2 r = W;
  for (int i=0;i<2;i++){
    float Dd = Dk(gTI - tbS(r));
    r.x = sign(W.x)*max(abs(W.x) - latS(r.x)*Dd, 0.);
    r.y = YC + (W.y - YC)/(1. + .05*Dd);
  }
  return r;
}
mat3 rotAxis(vec3 a, float t){
  float s = sin(t), c = cos(t), oc = 1. - c;
  return mat3(oc*a.x*a.x + c, oc*a.x*a.y + a.z*s, oc*a.z*a.x - a.y*s,
              oc*a.x*a.y - a.z*s, oc*a.y*a.y + c, oc*a.y*a.z + a.x*s,
              oc*a.z*a.x + a.y*s, oc*a.y*a.z - a.x*s, oc*a.z*a.z + c);
}
float sheetV(int l){ return l == 0 ? 2.0 : l == 1 ? 3.7 : l == 2 ? 5.8 : 8.8; }
vec3 gCL; vec3 gCH;
void testChunk(vec3 ro, vec3 rd, vec2 n, int l, inout float tBest, inout vec3 nBest, inout vec4 info){
  vec2 N = vec2(n.x*PITCH, (n.y + .5)*PITCH);
  float hN = hash12(n*1.37 + 4.1);
  int k = (l + int(hN*4.)) % 4;
  vec3 off; vec3 hs;
  if (k == 0) { off = vec3(.375, 0., 0.); hs = vec3(.375, .15, .4); }
  else if (k == 1) { off = vec3(-.375, 0., 0.); hs = vec3(.375, .15, .4); }
  else if (k == 2) { off = vec3(0., .375, 0.); hs = vec3(.15, .375, .4); }
  else { off = vec3(0., -.375, 0.); hs = vec3(.15, .375, .4); }
  vec3 c0 = vec3(N + off.xy, -.4);
  vec3 h3 = hash33(vec3(n, float(k)) + 7.7);
  float tau = gTI - tbS(N) - h3.x*.03;
  vec3 c = c0; mat3 R = mat3(1.);
  if (tau > 0.) {
    float Dd = Dk(tau);
    float V = sheetV(l);
    float sx = c0.x > 0. ? 1. : c0.x < 0. ? -1. : 0.;
    vec2 jt = (h3.yz - .5)*.36*min(Dd, 1.);
    c.x = c0.x + sx*latS(c0.x)*Dd + jt.x;
    c.y = YC + (c0.y - YC)*(1. + .05*Dd) + jt.y;
    c.z = -.4 + V*vzS(c0.x)*(1. + (h3.x - .5)*.06)*Dd;
    hs *= 1. - .14*smoothstep(0., .5, tau);
  }
  {
    vec3 oc = ro - c; float b = dot(oc, rd); float rr = dot(hs, hs);
    float disc = b*b - dot(oc, oc) + rr;
    if (disc < 0. || -b - sqrt(max(disc, 0.)) > tBest) return;
  }
  if (tau > 0.) {
    vec3 ax = normalize(hash33(vec3(n, float(k)) + 1.3) - .5);
    R = rotAxis(ax, (1.2 + 3.*h3.y)*Dk(tau));
  }
  vec3 o = (ro - c)*R;
  vec3 d = rd*R;
  vec3 inv = 1./vec3(abs(d.x) > 1e-6 ? d.x : 1e-6, abs(d.y) > 1e-6 ? d.y : 1e-6, abs(d.z) > 1e-6 ? d.z : 1e-6);
  vec3 t1 = (-hs - o)*inv, t2 = (hs - o)*inv;
  vec3 tmin = min(t1, t2), tmax = max(t1, t2);
  float tn = max(max(tmin.x, tmin.y), tmin.z);
  float tf = min(min(tmax.x, tmax.y), tmax.z);
  vec3 nl = tmin.x > tmin.y && tmin.x > tmin.z ? vec3(-sign(d.x), 0., 0.) : tmin.y > tmin.z ? vec3(0., -sign(d.y), 0.) : vec3(0., 0., -sign(d.z));
  float cutHit = 0.;
  // two fracture planes (only once the piece has broken away)
  if (tau > 0.) {
    for (int j=0;j<2;j++){
      vec3 hj = hash33(vec3(n*3.1, float(k)*5. + float(j)*11.) + .5);
      vec3 pn = normalize(hj - .5);
      float D = dot(abs(pn), hs)*(.35 + .35*hj.x);
      float dn = dot(pn, d), on = dot(pn, o);
      if (abs(dn) < 1e-6) { if (on > D) tn = 1e9; }
      else {
        float tc = (D - on)/dn;
        if (dn < 0.) { if (tc > tn) { tn = tc; nl = pn; cutHit = 1.; } }
        else tf = min(tf, tc);
      }
    }
  }
  if (tn < tf && tn > 0. && tn < tBest) {
    tBest = tn;
    nBest = R*nl;
    info = vec4(n, float(k) + cutHit*8., tau);
    gCL = o + d*tn; gCH = hs;
  }
}
vec3 backE(vec2 w){
  float sc = uK[4].y;
  float dy = w.y - YC - 1.2;
  float core = exp2(-1.4427*(w.x*w.x/(2.*sc*sc) + dy*dy/(2.*7.5*7.5)));
  float br = exp2(-1.4427*(w.x*w.x + dy*dy)/(2.*5.*5.));
  float halo = exp2(-1.4427*length(vec2(w.x, dy))/2.2);
  // keep the lower centre (impact word) from blowing out
  float vfall = mix(.10, 1., smoothstep(-6.5, -.2, w.y - YC));
  return (HOTW*(core*uK[4].x + halo*uK[4].x*.35) + GOLDL*br*uK[4].z)*vfall;
}
float openAt(vec2 w){
  vec2 cell = vec2(floor(w.x/PITCH), floor(w.y/PITCH + .5));
  vec2 cc = vec2((cell.x + .5)*PITCH, cell.y*PITCH);
  vec2 q = w - cc;
  float burn = smoothstep(.0, .30, gTI - tbS(cc) + .05);
  float inOpen = smoothstep(HO + .02, HO - .14, max(abs(q.x), abs(q.y)));
  float relP = smoothstep(0., .8, gTI - tbS(w));
  return mix(relP*.22, burn, inOpen);
}
// voronoi crack distance (2D) -> x: distance to edge, y: cell id hash
vec2 vcrack(vec2 p){
  vec2 i = floor(p), f = fract(p);
  float d1 = 8., d2 = 8.; vec2 id1 = vec2(0);
  for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++){
    vec2 g = vec2(float(x), float(y));
    vec2 o = hash22(i + g)*.8 + .1;
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id1 = i + g; } else if (d < d2) d2 = d;
  }
  return vec2(sqrt(d2) - sqrt(d1), hash12(id1 + 3.3));
}

vec3 renderShatter(vec3 ro, vec3 rd, float jit, out float tHitOut){
  vec3 v = -rd;
  float tBest = 1e9; vec3 nB = vec3(0, 0, 1); vec4 info = vec4(0., 0., -1., -1.);
  // ---- debris / partitions: 4 depth sheets, 2x2 nodes each
  for (int l=0;l<4;l++){
    float V = sheetV(l);
    float s = (-.4 - ro.z)/rd.z;
    vec2 r = vec2(0.);
    for (int it=0; it<2; it++){
      vec3 P = ro + rd*s;
      r = invLat(P.xy);
      float Z = -.4 + V*vzS(r.x)*Dk(gTI - tbS(r));
      s = (Z - ro.z)/rd.z;
    }
    r = invLat((ro + rd*s).xy);
    vec2 u = vec2(r.x/PITCH, r.y/PITCH - .5);
    vec2 n0 = floor(u);
    testChunk(ro, rd, n0, l, tBest, nB, info);
    testChunk(ro, rd, n0 + vec2(1., 0.), l, tBest, nB, info);
    testChunk(ro, rd, n0 + vec2(0., 1.), l, tBest, nB, info);
    testChunk(ro, rd, n0 + vec2(1., 1.), l, tBest, nB, info);
  }
  vec3 chunkL = gCL, chunkH = gCH;
  vec3 col = vec3(0.);
  int what = tBest < 1e8 ? 1 : 0;
  // ---- sealed slabs (dissolving) and featured niches
  float sS = (-INS - ro.z)/rd.z;
  vec3 PS = ro + rd*sS;
  vec2 cellS = vec2(floor(PS.x/PITCH), floor(PS.y/PITCH + .5));
  vec2 ccS = vec2((cellS.x + .5)*PITCH, cellS.y*PITCH);
  vec2 qS = PS.xy - ccS;
  int kf = featIdx(cellS);
  float tBurn = gTI - (tbS(ccS) - .05);       // >0: slab is burning
  vec3 slabCol = vec3(0.); float slabA = 0.; float crackE = 0.;
  if (sS < tBest && max(abs(qS.x), abs(qS.y)) < HO && kf < 0) {
    float fp = sS*gPA/max(-rd.z, .15);
    vec2 vc = vcrack(qS*3.2 + cellS*7.1);
    float gone = smoothstep(.0, .06, tBurn - .06 - vc.y*.30);
    float de = HO - max(abs(qS.x), abs(qS.y));
    slabA = 1. - gone;
    if (de < GAPW) slabA = 0.;
    if (slabA > 0.) {
      tBest = sS; what = 2;
      vec3 alb = stoneAlb(qS*1.1 + cellS*3.7, fp, hash12(cellS + 6.) + 1.)*.85;
      float pool = poolLight(PS.xy);
      vec3 lt = normalize(LT);
      slabCol = alb*lt.z/PI*3.*COLDRIM*pool*.55 + alb*vec3(.010, .013, .02)*pool;
      float heat = smoothstep(-.35, .05, tBurn);
      vec3 gcol = mix(COLDRIM*uK[2].w, GOLDL*1.2, heat);
      slabCol += gcol*alb*6.*exp(-max(de - GAPW, 0.)/.03);
      float cr = band(vc.x/3.2, 0., .006 + .01*smoothstep(0., .2, tBurn), fp);
      crackE = cr*smoothstep(-.05, .05, tBurn);
      slabCol += backE(PS.xy)*crackE*1.5;
      slabCol *= slabA;
    }
  }
  vec3 featCol = vec3(0.); float featA = 0.;
  if (kf >= 0) {
    float s0 = -ro.z/rd.z;
    vec3 P0 = ro + rd*s0;
    vec2 q0 = P0.xy - ccS;
    if (max(abs(q0.x), abs(q0.y)) < HO && s0 < tBest) {
      vec2 vc = vcrack(q0*2.6 + 9.);
      float gone = smoothstep(.0, .08, tBurn - .10 - vc.y*.35);
      if (gone < 1.) {
        float tO;
        vec3 fc = shadeFeatured(ro - vec3(ccS, 0.), rd, kf, s0, jit, tO);
        if (tO <= tBest + 1e-3) {
          featCol = fc*(1. - gone) + backE(P0.xy)*band(vc.x/2.6, 0., .008, s0*gPA)*smoothstep(-.05, .05, tBurn)*2.*(1. - gone);
          featA = 1. - gone; tBest = min(tBest, tO); what = 3;
        }
      }
    }
  }
  // ---- background: the light behind the wall
  vec3 bg;
  {
    float sB = (-1.6 - ro.z)/rd.z;
    vec2 wB = (ro + rd*sB).xy;
    bg = backE(wB) + GOLDL*.012*uK[4].z;
  }
  if (what == 1) {
    vec3 n = nB;
    vec3 P = ro + rd*tBest;
    float tau = info.w;
    float isCut = step(7.5, info.z);
    float fp = tBest*gPA/max(abs(dot(rd, n)), .2);
    vec3 a = abs(chunkL)/chunkH;
    vec2 fc = a.x > a.y && a.x > a.z ? chunkL.yz : a.y > a.z ? chunkL.xz : chunkL.xy;
    vec2 fh = a.x > a.y && a.x > a.z ? chunkH.yz : a.y > a.z ? chunkH.xz : chunkH.xy;
    float edge = min(fh.x - abs(fc.x), fh.y - abs(fc.y));
    vec3 alb = stoneAlb(chunkL.xy*1.3 + chunkL.zz*.9 + info.xy*5.3 + mod(info.z, 8.)*2.1, fp, hash12(info.xy));
    alb = mix(alb, alb*1.6 + vec3(.012, .009, .006), isCut);   // fresh fracture is lighter
    vec3 lt = normalize(LT);
    float pool = poolLight(P.xy);
    vec3 hh = normalize(lt + v);
    col = (alb*max(dot(n, lt), 0.)/PI*3. + D_GGX(max(dot(n, hh), 0.), .42)*.04)*COLDRIM*pool*.55 + alb*vec3(.010, .013, .020)*pool;
    vec3 Eb = backE(P.xy);
    float rel = smoothstep(0., .35, tau);
    float op = mix(openAt(P.xy)*.5, 1., rel);
    // key from the breach: toward the seam and behind
    vec3 Ls = normalize(vec3(-P.x*.45, (YC + 1. - P.y)*.15, -1.));
    col += alb*Eb*op*max(dot(n, Ls), 0.)*1.2;
    // soft bounce of the gold light onto faces turned toward camera
    col += alb*Eb*op*.06*sat(n.z);
    float fr = pow(1. - max(dot(n, v), 0.), 4.);
    col += Eb*op*fr*.10*rel;
    col += Eb*op*band(edge, 0., .012, fp)*.10*rel;
    // fresh fracture faces glow like embers for a moment near the seam
    col += GOLDL*isCut*3.*exp(-tau*2.2)*exp(-abs(P.x)/5.)*rel;
    // the seam: a jagged crack of light running up/down the central partition
    if (tau <= 0. && n.z > .5) {
      float jag = .05*sin(P.y*3.1) + .035*sin(P.y*7.7 + 1.) + .02*sin(P.y*17.3);
      float reach = smoothstep(0., .4, 45.*gTI - abs(P.y - YC));
      float wc = .012 + .05*smoothstep(0., .25, gTI);
      float cr = band(P.x - jag, -wc, wc, fp)*reach;
      col += HOTW*cr*14.;
      col += HOTW*exp(-abs(P.x - jag)/.25)*reach*alb*14.;
    }
  } else if (what == 2) {
    col = slabCol;
  } else if (what == 3) {
    col = featCol;
  } else {
    col = bg;
  }
  // partially dissolved slab / featured niche -> let light through
  if (what == 2 && slabA < 1.) col += bg*(1. - slabA);
  if (what == 3 && featA < 1.) col += bg*(1. - featA);
  tHitOut = tBest < 1e8 ? tBest : 60.;
  // ---- volumetric light shafts through the openings (parallel to +z: radiate in perspective)
  float tW = (0. - ro.z)/rd.z;
  float tSt = max((12. - ro.z)/rd.z, 0.);
  float t0 = min(tSt, tW), t1 = min(tHitOut, tW);
  vec3 vol = vec3(0.);
  float segL = max(t1 - t0, 0.);
  const vec3 LS = vec3(0., YC + 1.2, -3.5);
  for (int i=0;i<10;i++){
    float s = t0 + segL*(float(i) + jit)/10.;
    vec3 p = ro + rd*s;
    vec2 w = LS.xy + (p.xy - LS.xy)*((-.5 - LS.z)/(p.z - LS.z));
    float o = openAt(w);
    vol += backE(w)*o*exp(-p.z*.10);
  }
  col += vol*segL/10.*.0075*uK[4].w;
  // ---- dust sheets drifting toward the camera, lit from behind
  for (int j=2;j>=0;j--){
    float zj = (j == 0 ? .8 : j == 1 ? 2.6 : 5.0) + 2.2*Dk(gTI)*(1. + float(j)*.5);
    float sj = (zj - ro.z)/rd.z;
    if (sj > 0. && sj < tHitOut) {
      vec2 w = (ro + rd*sj).xy;
      vec2 wr = vec2(w.x/(1. + .12*Dk(gTI)), w.y);
      float tau = gTI - tbS(wr*.9);
      float burst = smoothstep(0., .25, tau)*exp(-tau*.35);
      vec2 dq = wr*.38 + vec2(float(j)*7.3, -gTI*.15 + float(j));
      float n1 = .5*noise2(dq) + .25*noise2(dq*2.03 + 5.1) + .125*noise2(dq*4.01 + 1.7) + .0625;
      float den = burst*smoothstep(.50, .88, n1)*(.30 - .07*float(j))*uK[5].x;
      vec2 wb = LS.xy + (w - LS.xy)*((-.5 - LS.z)/(zj - LS.z));
      vec3 lit = backE(wb)*(.06 + .6*openAt(wb)) + vec3(.010, .012, .018);
      float a = 1. - exp(-den*1.2);
      col = mix(col, lit, a);
    }
  }
  return col;
}

void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  gPA = tan(radians(uFov)*.5)/uRes.y;
  gTilt = uK[3].x;
  float jit = hash12(gl_FragCoord.xy*.731 + 1.3);
  vec3 col = vec3(.004, .006, .011);
  float tHit = 1e4;
  gTI = uK[2].x;
  if (gTI >= 0. && rd.z < -1e-4) {
    col = renderShatter(ro, rd, jit, tHit);
  } else if (rd.z < -1e-4) {
    float t0 = -ro.z/rd.z;
    vec3 h = ro + rd*t0;
    vec2 cell = vec2(floor(h.x/PITCH), floor(h.y/PITCH + .5));
    vec2 cc = vec2((cell.x + .5)*PITCH, cell.y*PITCH);
    vec2 q = h.xy - cc;
    float fp = t0*gPA/max(-rd.z, .2);
    float e = max(abs(q.x), abs(q.y)) - HO;
    float cov = sat(e/fp + .5);
    vec3 cF = vec3(0), cI = vec3(0);
    float tI = t0;
    if (cov > 0.) cF = shadeFront(h, q, cell, fp, -rd);
    if (cov < 1.) {
      vec3 lo = ro - vec3(cc, 0.);
      int k = featIdx(cell);
      if (k >= 0) cI = shadeFeatured(lo, rd, k, t0, jit, tI);
      else cI = shadeSealed(lo, rd, cell, t0, tI);
    }
    col = mix(cI, cF, cov);
    tHit = mix(tI, t0, cov);
  }
  // haze around the lit niches
  for (int k=0;k<4;k++){
    float I = nL(k)*(gTI >= 0. ? exp(-gTI*6.) : 1.);
    if (I > .001) {
      vec3 c = vec3((1.5 - float(k))*PITCH, -.15, .25);
      col += nCol(k)*I*hazeBlob(ro, rd, c, .55, tHit)*.010;
    }
  }
  fragColor = vec4(max(col, 0.), 1.);
}
`;


// ---------------------------------------------------------------- RITUALS GLSL
const RITUALS = COMMON + `
// a dark monolith of the same stone, three small arched niches each holding one candle;
// a vast warm light rises from the horizon behind it as the camera pulls far back.
const vec3 MC = vec3(0., 5.0, -.7);      // monolith centre
const vec3 MH = vec3(3.4, 5.0, .7);      // half extents (front face at z=0, base on ground y=0)
const float NY = 2.30;                   // niche floor height
const float NW = .19, NH = .29, NDEP = .30;
const float CH = .125;                   // candle height
const float CZ = -.15;                   // candle z
float nX(int i){ return i == 0 ? -.72 : i == 1 ? 0. : .72; }
float flick(int i){ return i == 0 ? uK[0].x : i == 1 ? uK[0].y : uK[0].z; }
float sway(int i){ return i == 0 ? uK[1].x : i == 1 ? uK[1].y : uK[1].z; }
const vec3 FLAME = vec3(1., .62, .26);

// horizon glow (dawn-like) — uK[2] = (intensity, centre elevation, core width, band height), uK[3] = (warmth 0..1, band width, stars, 0)
vec3 glowCol(){ return mix(vec3(1., .40, .11), vec3(1., .66, .30), uK[3].x); }
vec3 sky(vec3 rd, float blur){
  float el = rd.y;
  float az = atan(rd.x, -rd.z);
  vec3 c = mix(vec3(.016, .020, .030), vec3(.004, .006, .013), sat(el*2.5));
  float G = uK[2].x;
  float de = el - uK[2].y;
  float cw = uK[2].z + blur*.6;
  float core = exp(-(az*az + de*de)/(cw*cw));
  float bh = uK[2].w + blur*.3;
  float bandU = exp(-max(de, 0.)/bh)*exp(-az*az/(uK[3].y*uK[3].y + blur));
  float bandD = exp(-max(-de, 0.)/(bh*.35 + .01))*exp(-az*az/(uK[3].y*uK[3].y + blur));
  vec3 gc = glowCol();
  c += G*(gc*bandU*bandD*.55 + mix(gc, vec3(1., .86, .62), .35 + .4*uK[3].x)*core*1.1);
  c += gc*G*.018*exp(-max(de, 0.)/1.0)*exp(-az*az/6.);
  return c;
}
// box intersection: returns (tNear, tFar) and outward normal of entry
vec2 boxHit(vec3 ro, vec3 rd, vec3 c, vec3 h, out vec3 nrm){
  vec3 o = ro - c;
  vec3 inv = 1./vec3(abs(rd.x) > 1e-6 ? rd.x : 1e-6, abs(rd.y) > 1e-6 ? rd.y : 1e-6, abs(rd.z) > 1e-6 ? rd.z : 1e-6);
  vec3 t1 = (-h - o)*inv, t2 = (h - o)*inv;
  vec3 tn3 = min(t1, t2), tf3 = max(t1, t2);
  float tn = max(max(tn3.x, tn3.y), tn3.z), tf = min(min(tf3.x, tf3.y), tf3.z);
  nrm = tn3.x > tn3.y && tn3.x > tn3.z ? vec3(-sign(rd.x), 0., 0.) : tn3.y > tn3.z ? vec3(0., -sign(rd.y), 0.) : vec3(0., 0., -sign(rd.z));
  return vec2(tn, tf);
}
// small niche cavity + candle (local coords: niche floor at y=0, opening z=0)
float mapR(vec3 q, out float m){
  float cav = max(sdArchF(q.xy, NW, NH), -(q.z + NDEP));
  float d = -cav; m = 1.;
  vec3 cq = q - vec3(0., CH*.5, CZ);
  float cnd = sdCylY(cq, .030, CH*.5 - .004) - .004;
  // melted top dip
  cnd = max(cnd, -(length(q - vec3(0., CH + .012, CZ)) - .022));
  if (cnd < d) { d = cnd; m = 2.; }
  float wick = sdSeg(q, vec3(0., CH - .008, CZ), vec3(sway(0)*0., CH + .012, CZ), .0016);
  if (wick < d) { d = wick; m = 3.; }
  return d;
}
vec3 nrmR(vec3 p){ float m; const vec2 e = vec2(.0005, -.0005);
  return normalize(e.xyy*mapR(p + e.xyy, m) + e.yyx*mapR(p + e.yyx, m) + e.yxy*mapR(p + e.yxy, m) + e.xxx*mapR(p + e.xxx, m)); }

// candle light inside a niche (local coords), i = niche index
vec3 candleLit(vec3 q, vec3 n, int i, vec3 alb){
  vec3 F = vec3(sway(i)*.4, CH + .035, CZ);
  vec3 L = F - q; float d = length(L); L /= d;
  float I = .055*flick(i);
  return alb*FLAME*I*max(dot(n, L), 0.)/(d*d + .002);
}

vec3 shadeNiche(vec3 ro, vec3 rd, int i, float t0, out float tOut){
  vec3 o = ro - vec3(nX(i), NY, 0.);
  float t = t0, m = 0.; bool hit = false;
  for (int k=0;k<56;k++){
    vec3 q = o + rd*t;
    float d = mapR(q, m);
    if (d < .0003*t) { hit = true; break; }
    t += d;
    if (t > t0 + 2.5) break;
  }
  tOut = t;
  vec3 q = o + rd*t;
  vec3 n = nrmR(q);
  float fp = t*gPA;
  vec3 col;
  if (m == 2.) {
    vec3 wax = vec3(.78, .70, .56);
    col = candleLit(q, n, i, wax)*.6;
    // translucent wax glows near the flame
    col += FLAME*flick(i)*.9*exp(-(CH - q.y)/.025)*(.5 + .5*sat(n.z));
    col += wax*vec3(.02, .015, .01);
  } else if (m == 3.) {
    col = vec3(.02, .01, .005) + FLAME*2.*smoothstep(CH + .002, CH + .012, q.y);
  } else {
    vec3 alb = stoneAlbM(q.xy*2.1 + q.zz*1.7 + float(i)*4., fp, 2. + float(i), .4)*1.3;
    col = candleLit(q, n, i, alb) + alb*vec3(.004, .005, .008);
  }
  return col;
}
// flame emission along the ray (analytic teardrop, closest approach to the flame axis)
vec3 flameEm(vec3 ro, vec3 rd, int i, float tMax){
  vec3 base = vec3(nX(i), NY + CH + .008, CZ);
  float hgt = .058*(.92 + .08*flick(i));
  // approx: intersect ray with the vertical plane through the flame axis facing the camera
  vec3 toF = base - ro;
  vec3 pn = normalize(vec3(rd.x, 0., rd.z));
  float t = dot(toF, pn)/dot(rd, pn);
  if (t <= 0. || t > tMax) return vec3(0.);
  vec3 p = ro + rd*t - base;
  float s = p.y/hgt;                                 // 0 at base .. 1 at tip
  float tipSway = sway(i)*s*s;
  float x = length(vec2(p.x - tipSway, p.z));
  float r = .0105*pow(sat(s), .55)*pow(sat(1. - s), .85)*1.9;
  float fp = t*gPA;
  float inside = smoothstep(r + fp, r - fp, x)*step(0., s)*step(s, 1.);
  float core = smoothstep(r*.65 + fp, r*.2, x)*smoothstep(.05, .3, s)*smoothstep(.95, .5, s);
  vec3 c = FLAME*inside*2.2 + vec3(1., .9, .7)*core*7.;
  c += vec3(.15, .3, 1.)*inside*smoothstep(.25, .0, s)*1.2;   // blue root
  // soft halo
  float hx = length(vec2(p.x, p.y - hgt*.45));
  c += FLAME*.12*exp(-hx*hx/(.03*.03))*flick(i);
  return c*flick(i);
}

void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  gPA = tan(radians(uFov)*.5)/uRes.y;
  vec3 col = sky(rd, 0.);
  col += starfield(rd, .05, uTime*.2)*uK[3].z*.6;
  float tHit = 1e5;
  vec3 mn;
  vec2 bh = boxHit(ro, rd, MC, MH, mn);
  float tg = rd.y < -1e-5 ? -ro.y/rd.y : 1e5;
  float Gl = uK[2].x;
  vec3 gc = glowCol();
  vec3 Lg = normalize(vec3(0., .10 + uK[2].y, -1.));
  if (bh.x < bh.y && bh.x > 0. && bh.x < tg) {
    tHit = bh.x;
    vec3 p = ro + rd*bh.x;
    float fp = bh.x*gPA/max(abs(dot(rd, mn)), .15);
    int ni = -1;
    float nearN = 1e3;
    for (int i=0;i<3;i++){
      vec2 q = p.xy - vec2(nX(i), NY);
      float a = sdArchF(q, NW, NH);
      if (mn.z > .5 && a < nearN) { nearN = a; ni = i; }
    }
    vec3 alb = stoneAlbM(p.xy*1.2 + p.zz, fp, 4.2, .3)*1.1;
    // engraved grid of sealed compartments (the same wall, faint)
    vec2 gq = p.xy - vec2(0., NY + .25 - .72);
    vec2 gcell = gq/.72 + .5;
    vec2 gf = abs(fract(gcell) - .5)*.72;
    float groove = mn.z > .5 ? band(.36 - max(gf.x, gf.y), 0., .008, fp) : 0.;
    float coolPool = exp(-dot(p.xy - vec2(0., NY + .3), p.xy - vec2(0., NY + .3))/(2.*2.2*2.2));
    vec3 c = alb*vec3(.012, .016, .025) + alb*.32*max(dot(mn, normalize(vec3(-.3, .8, .5))), 0.)*vec3(.45, .62, .85)*(.35 + .65*coolPool);
    c *= 1. - .6*groove;
    c += vec3(.45, .62, .85)*groove*.004;
    // glow from behind: rims on top / sides, faint bounce on the front
    c += alb*gc*Gl*(max(dot(mn, Lg), 0.)*.45 + .012);
    float edgeX = MH.x - abs(p.x), edgeY = MC.y + MH.y - p.y;
    float rim = exp(-min(edgeX, edgeY)/(.04 + fp))*(mn.z > .5 ? 1. : 0.);
    c += gc*Gl*rim*.09;
    // bounce of the rising light from the polished ground onto the lower face
    c += alb*gc*Gl*.10*exp(-p.y/2.5)*(mn.z > .5 ? 1. : .4);
    if (ni >= 0) {
      // candle spill around each opening
      for (int i=0;i<3;i++){
        vec2 q = p.xy - vec2(nX(i), NY);
        float a = sdArchF(q, NW, NH);
        if (a > 1.) continue;
        c += alb*FLAME*flick(i)*(1.2*exp(-max(a, 0.)/.05) + .9*exp(-max(a, 0.)/.28))*smoothstep(.5, -.1, q.y - NH)*.5;
        c += FLAME*flick(i)*band(a, 0., .012, fp)*.05*smoothstep(-.02, .05, -q.y + .04);
      }
      float cov = sat(nearN/fp + .5);         // 1 = front face
      if (cov < 1.) {
        float tO;
        vec3 ci = shadeNiche(ro, rd, ni, bh.x, tO);
        c = mix(ci, c, cov);
        tHit = mix(tO, bh.x, cov);
      }
    }
    col = mix(c, sky(normalize(vec3(rd.x, .0, rd.z)), .0)*.42, 1. - exp(-bh.x*.0028));
  } else if (tg < 1e4) {
    // polished dark ground reflecting the glow
    tHit = tg;
    vec3 p = ro + rd*tg;
    float fp = tg*gPA/max(-rd.y, .02);
    vec3 alb = vec3(.025, .023, .022)*(1. + fbmF(p.xz*.6, fp*.6)*.8);
    vec3 r = reflect(rd, vec3(0., 1., 0.));
    float rough = .05 + .25*sat(fbmF(p.xz*.15 + 3., fp*.15) + .5);
    vec3 refl = sky(r, rough);
    vec3 dum; vec2 rb = boxHit(p + r*.001, r, MC, MH, dum);
    if (rb.x < rb.y && rb.y > 0.) refl *= .04;
    float fr = .04 + .96*pow(1. - max(r.y, 0.), 5.);
    vec3 c = refl*fr*.26 + alb*(gc*Gl*.05 + vec3(.012, .016, .024));
    float fog = 1. - exp(-tg*.0028);
    c = mix(c, sky(normalize(vec3(rd.x, .0, rd.z)), .0)*.42, fog);
    col = c;
  }
  // flames (occluded by geometry in front)
  for (int i=0;i<3;i++) col += flameEm(ro, rd, i, tHit + .01);
  // warm haze around the niches
  for (int i=0;i<3;i++) col += FLAME*flick(i)*hazeBlob(ro, rd, vec3(nX(i), NY + .2, .15), .45, tHit)*.010;
  // atmospheric scatter of the rising light
  col += gc*Gl*.006*(1. - exp(-min(tHit, 400.)*.004));
  fragColor = vec4(max(col, 0.), 1.);
}
`;

// ---------------------------------------------------------------- JS helpers
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const easeSine = (x) => { x = clamp(x, 0, 1); return 0.5 - 0.5 * Math.cos(Math.PI * x); };
const easeIO = (x) => { x = clamp(x, 0, 1); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
// cubic Hermite through keys [[t, v0, v1, ...], ...] with finite-difference tangents
function hermite(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
  const k0 = keys[i], k1 = keys[i + 1];
  const h = k1[0] - k0[0], s = (t - k0[0]) / h;
  const tan = (j, d) => {
    const a = keys[Math.max(0, j - 1)], b = keys[Math.min(n - 1, j + 1)];
    if (j === 0 || j === n - 1) return 0;
    return (b[d] - a[d]) / (b[0] - a[0]);
  };
  const h00 = 2 * s * s * s - 3 * s * s + 1, h10 = s * s * s - 2 * s * s + s, h01 = -2 * s * s * s + 3 * s * s, h11 = s * s * s - s * s;
  const out = [];
  for (let d = 1; d < k0.length; d++) out.push(h00 * k0[d] + h10 * h * tan(i, d) + h01 * k1[d] + h11 * h * tan(i + 1, d));
  return out;
}
// smooth organic drift (sum of incommensurate sines)
const drift = (t, s) => Math.sin(t * 0.37 + s) * 0.6 + Math.sin(t * 0.23 + s * 2.1) * 0.4;

// ---------------------------------------------------------------- niches timeline
const VERDICT = [10.16, 12.62, 15.26, 17.68];
const ON = [[8.75, 9.25], [10.55, 11.05], [12.85, 13.40], [15.45, 15.95]];
const IMPACT = 20.12;
// engine camRay uses focal = 1/tan(fov/2) with uv in [-.5,.5]: convert a desired effective vertical fov
const FOVP = (eff) => 2 * Math.atan(2 * Math.tan(eff * Math.PI / 360)) * 180 / Math.PI;

// camera keys: t, x, y, z (dolly right -> left, gentle push-in on each niche)
const CAMK = [
  [8.80, 2.95, .30, 3.40],
  [9.40, 2.40, .26, 3.05],
  [10.35, 2.17, .25, 2.80],
  [10.75, 1.50, .27, 3.02],
  [11.20, .86, .26, 2.96],
  [12.75, .66, .25, 2.76],
  [13.30, .00, .27, 3.02],
  [13.85, -.66, .26, 2.96],
  [15.40, -.84, .25, 2.76],
  [15.95, -1.50, .27, 3.02],
  [16.45, -2.16, .26, 2.96],
  [17.85, -2.33, .25, 2.74],
];

function nicheCam(t) {
  let x, y, z, tx, ty, fov = 32;
  if (t <= 17.85) {
    [x, y, z] = hermite(CAMK, t);
    tx = x; ty = y - .47;
  } else {
    const u = easeSine((t - 17.85) / 2.25);
    const [x0, y0, z0] = hermite(CAMK, 17.85);
    x = lerp(x0, 0, u); y = lerp(y0, 2.4, u);
    z = Math.exp(lerp(Math.log(z0), Math.log(27), u));
    tx = x; ty = lerp(y0 - .47, -.95, u);
    fov = lerp(32, 38, u);
    // after the impact: slow push into the breach
    const w = easeIO((t - 20.35) / 2.05);
    z -= 6.5 * w; y -= 0.9 * w; ty += 0.25 * w;
  }
  // organic drift (<= ~0.3 deg)
  const dr = 0.0045 * Math.max(z, 2);
  tx += drift(t, 1.3) * dr; ty += drift(t, 4.1) * dr * .7;
  // verdict micro push (stamp)
  for (const tv of VERDICT) { const a = t - tv; if (a > 0 && a < 1) z -= 0.025 * Math.exp(-a * 7) * Math.sin(Math.min(a * 18, Math.PI)); }
  // impact shake (decays 20.12 -> 20.6)
  let roll = drift(t, 7.7) * 0.0012;
  const a = t - IMPACT;
  if (a > 0 && a < 0.9) {
    const A = Math.exp(-a * 6.5) * Math.min(1, a / 0.02);
    const ang = 0.0105 * A; // radians
    tx += Math.sin(a * 71.0) * ang * z; ty += Math.sin(a * 89.0 + 1.3) * ang * z * 0.8;
    x += Math.sin(a * 53.0 + .7) * 0.06 * A; y += Math.sin(a * 61.0 + 2.1) * 0.05 * A;
    roll += Math.sin(a * 47.0) * 0.006 * A;
  }
  return { pos: [x, y, z], tgt: [tx, ty, 0], fov: FOVP(fov), roll };
}

function shatterState(t) {
  const a = t - IMPACT;
  if (a < 0) return { k4: [0, .3, 0, 0], k5: [0, 0, 0, 0], flash: 0 };
  const core = 8 * sstep(0, 0.06, a) * (0.55 + 0.45 * Math.exp(-a * 2.2));
  const sc = 0.18 + 0.55 * (1 - Math.exp(-a * 0.9));
  const broad = 0.9 * sstep(0.02, 0.7, a) * (0.85 + 0.15 * Math.exp(-a));
  return { k4: [core, sc, broad, sstep(0, 0.25, a)], k5: [sstep(0.05, 0.4, a), 0, 0, 0], flash: 0 };
}

function nicheState(t) {
  const L = [], F = [];
  for (let k = 0; k < 4; k++) {
    const on = sstep(ON[k][0], ON[k][1], t);
    const tv = VERDICT[k];
    const a = t - tv;
    const pulse = a > -0.03 ? sstep(-0.03, 0.02, a) * Math.exp(-Math.max(a, 0) * 4.5) : 0;
    let lvl = 0.015 + 0.985 * on;
    // dim a little once the camera has left (still lit: isolated boxes)
    const leave = [11.0, 13.4, 16.0, 99][k];
    lvl *= 1 - 0.3 * sstep(leave, leave + 1.0, t);
    L.push(lvl * (1 + 0.85 * pulse));
    F.push(sstep(tv - 0.02, tv + 0.06, t) * (0.55 + 1.6 * pulse));
  }
  return { L, F };
}


// ---------------------------------------------------------------- rituals timeline
function ritualsState(t) {
  const lt = t - 115.0;
  // candles: smooth, slow flicker (< 6 Hz, temporally stable)
  const fl = [0, 1, 2].map((i) => 1 + 0.07 * Math.sin(t * 2 * Math.PI * 1.9 + i * 2.1) + 0.045 * Math.sin(t * 2 * Math.PI * 3.3 + i * 4.7) + 0.025 * Math.sin(t * 2 * Math.PI * 5.1 + i * 1.3));
  const sw = [0, 1, 2].map((i) => 0.0035 * Math.sin(t * 2 * Math.PI * 0.9 + i * 1.7) + 0.002 * Math.sin(t * 2 * Math.PI * 2.3 + i));
  // camera: slow push 115.0-116.4, then fast eased pull back
  let x = 0, y = 2.58, z, tx = 0, ty = 2.42, tz = 0, fov = 34;
  const push = sstep(115.0, 116.4, t);
  z = lerp(3.25, 2.85, push);
  const u = easeIO((t - 116.4) / 2.55);
  if (t > 116.4) {
    z = Math.exp(lerp(Math.log(2.85), Math.log(80), u));
    y = lerp(2.58, 7.5, u);
    ty = lerp(2.42, 4.2, u);
    tz = lerp(0, -30, u);
    fov = lerp(34, 42, u);
  }
  const dr = 0.0035 * z;
  tx += drift(t, 2.2) * dr; ty += drift(t, 5.3) * dr * 0.7;
  // rising light: amber line -> gold dawn -> near-white gold (118.6-119.2, under the flash transition)
  const g = sstep(116.4, 119.2, t);
  const fin = Math.pow(sstep(118.45, 119.2, t), 1.5);
  const G = 0.04 + 0.45 * sstep(116.4, 117.6, t) + 0.8 * sstep(117.4, 118.5, t) + 3.2 * fin;
  const elc = lerp(-0.05, 0.03, g);
  const cw = 0.04 + 0.05 * sstep(116.8, 118.5, t) + 0.16 * fin;
  const bh = 0.012 + 0.05 * sstep(116.6, 118.0, t) + 0.06 * sstep(117.8, 118.5, t) + 0.25 * fin;
  const warm = sstep(117.4, 119.1, t);
  return {
    cam: { pos: [x, y, z], tgt: [tx, ty, tz], fov: FOVP(fov), roll: drift(t, 9.1) * 0.001 },
    k: [[fl[0], fl[1], fl[2], 0], [sw[0], sw[1], sw[2], 0], [G, elc, cw, bh], [warm, lerp(0.9, 2.0, g), 1 - g, 0]],
    grade: { exposure: 1.0 + 0.15 * fin, bloom: 0.55, vignette: 0.6, contrast: 1.05, grain: 0.022 },
  };
}

export const SCENES = [
  {
    id: 'e2_niches', start: 8.80, end: 22.40, rs: 0.75, frag: NICHES,
    update(t, lt, p) {
      const { L, F } = nicheState(t);
      const cam = nicheCam(t);
      const tilt = 0.045 * Math.sin(t * 0.9 + 0.4) + 0.02 * Math.sin(t * 1.7);
      const sh = shatterState(t);
      return {
        cam,
        k: [L, F, [t - IMPACT, 0, 0, 0.22], [tilt, 0, 0, 0], sh.k4, sh.k5],
        grade: { exposure: 1.0, bloom: 0.7, vignette: 0.6, contrast: 1.05, grain: 0.022, flash: sh.flash },
      };
    },
  },
  {
    id: 'e2_rituals', start: 115.00, end: 119.20, rs: 0.75, frag: RITUALS,
    update(t) { return ritualsState(t); },
  },
];

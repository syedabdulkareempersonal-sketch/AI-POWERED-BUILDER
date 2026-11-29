// E5 LIBRARY — the Ulama's madrasa arcade; lamps of guidance.  Film 62.60 – 78.90
// World: hall along +z. Bays of length BAY between transverse pointed arches (walls at z = k*BAY).
// Side walls at |x| = XW with book niches; jali windows high on both walls; the low sun enters
// through the -x windows (screen-right when looking down the hall). Lamp pairs hang at x = ±LX
// in the middle of each bay. End wall with an open doorway at z = ZEND onto blue dusk.

const FRAG = `
const float BAY = 3.2;
const float NBAY = 13.;
const float XW = 3.4;
const float AW = 2.1;
const float AH = 2.9;
const float TH = .28;
const float CEIL = 6.9;
const float ZEND = 41.6;
const float ZOUT = 42.3;
const float LX = 1.3;
const float LY = 3.05;
const float SY = 1.6;                         // sun slope: travel dir = (1, -SY, 0)
const float JX = 3.65;                        // jali plane |x|
const float WSILL = 4.3;
const vec3  REH = vec3(-.85, 0., 1.45);       // reading table position
const float REHC = .8200, REHS = .5724;       // reader looks along local +z = world (-REHS, 0, REHC)
const float SLOT = .059;
const vec3  LAMPC = vec3(1., .56, .24);
const vec3  SUNC  = vec3(1., .74, .48);
const vec3  GOLD  = vec3(1., .72, .38);

float gPix = .001;
float gDist = 0.;
float erfA(float x){ float x2 = x*x; float e = 1. - exp(-x2*(1.2732 + .147*x2)/(1. + .147*x2)); return sign(x)*sqrt(max(e, 0.)); }

float lampI(int i){ return uK[2 + i/4][i - (i/4)*4]; }
float lampF(int i){ float k = float(i/2); float x = uTime - (70. + k*.2417); return x > 0. ? (x/.1)*exp(1. - x/.1) : 0.; }

// exact pointed (two-centred) arch opening, open downward: vertical sides tangent to the arcs at the springing
// line y = h. Negative inside. (The lib version has a zero-distance seam at the springing line.)
float archO(vec2 p, float w, float h){
  p.x = abs(p.x);
  float r = w*1.35;
  return p.y < h ? p.x - w : length(p - vec2(w - r, h)) - r;
}
// same with a sill at y = 0
float archB(vec2 p, float w, float h){ return max(archO(p, w, h), -p.y); }

float sdCappedCone(vec3 p, float h, float r1, float r2){
  vec2 q = vec2(length(p.xz), p.y);
  vec2 k1 = vec2(r2, h);
  vec2 k2 = vec2(r2 - r1, 2.*h);
  vec2 ca = vec2(q.x - min(q.x, (q.y < 0.) ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2*clamp(dot(k1 - q, k2)/dot(k2, k2), 0., 1.);
  float s = (cb.x < 0. && ca.y < 0.) ? -1. : 1.;
  return s*sqrt(min(dot(ca, ca), dot(cb, cb)));
}

// 8-point star (khatam) & cross tiling, cell units: signed distance to the star outline (negative inside a star)
float khatam(vec2 g){
  vec2 f = fract(g) - .5;
  return min(sdBox2(f, vec2(.3536)), sdBox2(rot(PI*.25)*f, vec2(.3536)));
}

vec3 rehLocal(vec3 p){
  vec3 q = p - REH;
  return vec3(REHC*q.x + REHS*q.z, q.y, -REHS*q.x + REHC*q.z);
}

// ---------------------------------------------------------------- geometry
vec3 bookHash(float j, float row, float kb, float sg){ return hash33(vec3(j*1.37 + kb*41.3, row*7.1 + sg*3.3, kb*.71 + j*.13)); }
float bookBox(float ax, float py, float zs, float j, float yr0, float row, float kb, float sg){
  if (j < 0. || j > 39.) return .05;
  vec3 h = bookHash(j, row, kb, sg);
  if (h.x*h.z > .8) return .05;                // a missing book
  float hb = .25 + .19*h.x;
  float db = .23 + .1*h.y;
  float wb = .0215 + .006*h.z;
  vec3 c = vec3(XW + .36 - db*.5, yr0 + hb*.5, (j + .5)*SLOT);
  return sdBox(vec3(ax, py, zs) - c, vec3(db*.5, hb*.5, wb) - .003) - .003;
}

vec2 mapRehal(vec3 p){
  vec3 q = rehLocal(p);
  float bb = sdBox(q - vec3(0., .34, 0.), vec3(.56, .34, .4));
  if (bb > .06) return vec2(bb, 4.);
  // low reading table
  float d = sdBox(q - vec3(0., .342, 0.), vec3(.5, .018, .34));
  d = min(d, sdBox(vec3(abs(q.x) - .45, q.y - .165, abs(q.z) - .29), vec3(.022, .165, .022)));
  d = min(d, sdBox(vec3(q.x, q.y - .3, abs(q.z) - .31), vec3(.46, .022, .008)));
  d = min(d, sdBox(vec3(abs(q.x) - .465, q.y - .3, q.z), vec3(.008, .022, .3)));
  vec2 res = vec2(d, 4.);
  // rehal: X-shaped folding stand
  vec3 r = q - vec3(0., .36, 0.);
  float ax = abs(r.x);
  const float CA = .848, SA = .530;
  vec2 v = vec2(ax, r.y - .13);
  float u1 = dot(v, vec2(CA, SA)), w1 = dot(v, vec2(-SA, CA));
  float u2 = dot(v, vec2(CA, -SA)), w2 = dot(v, vec2(SA, CA));
  float arm = sdBox(vec3(u1 - .115, w1, r.z), vec3(.125, .009, .15));
  float leg = sdBox(vec3(u2 - .12, w2, r.z), vec3(.125, .009, .15));
  leg = max(leg, -archB(vec2(r.z, .215 - u2), .06, .035));
  float st = min(arm, leg);
  if (st < res.x) res = vec2(st, 11.);
  // open book resting in the upper V
  float wb = w1 - .009;
  float cover = sdBox(vec3(u1 - .118, wb - .002, r.z), vec3(.112, .0025, .153));
  if (cover < res.x) res = vec2(cover, 12.);
  float th = .004 + .017*smoothstep(0., .05, u1) - .005*sat(u1/.22);
  float pg = max(max(abs(u1 - .117) - .103, abs(r.z) - .14), max(.0045 - wb, wb - (.0045 + th)))*.85;
  if (pg < res.x) res = vec2(pg, 8.);
  // a small stack of closed books on the table
  vec3 s = r - vec3(.37, 0., -.05);
  float sk = sdBox(s - vec3(0., .022, 0.), vec3(.085, .022, .125) - .002) - .002;
  vec3 s2 = s - vec3(-.005, .062, .01); s2.xz = rot(.12)*s2.xz;
  sk = min(sk, sdBox(s2, vec3(.078, .018, .112) - .002) - .002);
  vec3 s3 = s - vec3(.004, .095, -.004); s3.xz = rot(-.09)*s3.xz;
  sk = min(sk, sdBox(s3, vec3(.07, .014, .1) - .002) - .002);
  if (sk < res.x) res = vec2(sk, 13.);
  return res;
}

vec2 map(vec3 p){
  float ax = abs(p.x);
  // ---- side walls: book niches + window recesses
  float kb = floor(p.z/BAY);
  float zb = p.z - (kb + .5)*BAY;
  float sd = max(XW - ax, p.z - ZOUT);
  float niche = max(archB(vec2(zb, p.y - .08), 1.18, 2.5), ax - (XW + .36));
  sd = max(sd, -niche);
  float win = max(archB(vec2(zb, p.y - WSILL), .55, .9), ax - JX);
  sd = max(sd, -win);
  vec2 res = vec2(sd, 1.);
  // ---- shelves and books (only close to the walls)
  if (ax > XW - .3 && p.z < ZEND) {
    float yy = p.y - .08;
    float ib = clamp(floor(yy/.5 + .5), 0., 5.);
    float sh = sdBox(vec3(ax - (XW + .18), yy - ib*.5, zb), vec3(.18, .016, 1.18));
    sh = min(sh, sdBox(vec3(ax - (XW + .18), yy - 1.25, zb), vec3(.18, 1.25, .018)));
    if (sh < res.x) res = vec2(sh, 4.);
#ifndef NO_BOOKS
    if (yy > 0. && yy < 2.5) {
      float row = clamp(floor(yy/.5), 0., 4.);
      float yr0 = .08 + row*.5 + .016;
      float zs = zb + 1.18;
      float j = floor(zs/SLOT);
      float jn = j + (fract(zs/SLOT) < .5 ? -1. : 1.);
      float sg = sign(p.x);
      float bk = min(bookBox(ax, p.y, zs, j, yr0, row, kb, sg), bookBox(ax, p.y, zs, jn, yr0, row, kb, sg));
      if (bk < res.x) res = vec2(bk, 3.);
    }
#endif
  }
  // ---- transverse arches
  float k = clamp(floor(p.z/BAY + .5), -2., NBAY - 1.);
  float zl = p.z - k*BAY;
  float az = abs(zl);
  float open = archO(vec2(p.x, p.y + .5), AW, AH + .5);
  float tw = max(az - TH, -open);
  float open2 = archO(vec2(p.x, p.y + .5), AW + .2, AH + .5);
  tw = max(tw, -max(open2, TH - .07 - az));
  tw = max(tw, (.075 - (TH - az) - open)*.7071);          // chamfered arris along the opening
  float imp = sdBox(vec3(ax - (AW - .06 + XW)*.5, p.y - AH, zl), vec3((XW - AW + .06)*.5, .075, TH + .04));
  float pl = sdBox(vec3(ax - (AW - .05 + XW)*.5, p.y - .14, zl), vec3((XW - AW + .05)*.5, .14, TH + .05));
  tw = min(tw, min(imp, pl));
  if (tw < res.x) res = vec2(tw, 2.);
  // ---- end wall with doorway
  float ew = max(abs(p.z - (ZEND + .35)) - .35, -archO(vec2(p.x, p.y + .5), 1.35, 3.5));
  ew = max(ew, -max(sdBox2(p.xy - vec2(0., 2.75), vec2(2.05, 2.75)), p.z - (ZEND + .08)));
  if (ew < res.x) res = vec2(ew, 2.);
  // ---- ceiling
  float ce = max(CEIL - p.y, p.z - ZOUT);
  if (ce < res.x) res = vec2(ce, 9.);
  // ---- reading table + rehal + open book
  vec2 rh = mapRehal(p);
  if (rh.x < res.x) res = rh;
  return res;
}

// hanging glass lamp in its local frame (origin = flame); x = mat id (5 glass, 6 brass)
vec2 lampSDF(vec3 lq){
  float bowl = (length(vec3(lq.x, (lq.y + .03)*1.25, lq.z)) - .14)/1.25;
  float neck = sdCappedCone(lq - vec3(0., .14, 0.), .09, .055, .125);
  float gl = smin(bowl, neck, .035);
  float br = sdTorus(lq - vec3(0., .23, 0.), vec2(.125, .01));
  br = min(br, sdTorus(lq - vec3(0., -.03, 0.), vec2(.142, .008)));
  br = min(br, length(lq - vec3(0., -.16, 0.)) - .026);
  br = min(br, sdCylY(lq - vec3(0., .27, 0.), .013, .045));
  br = min(br, sdCappedCone(lq - vec3(0., .31, 0.), .018, .042, .01));
  return gl < br ? vec2(gl, 5.) : vec2(br, 6.);
}
vec3 lampN(vec3 lq){
  vec2 k = vec2(1., -1.); const float e = .0008;
  return normalize(k.xyy*lampSDF(lq + k.xyy*e).x + k.yyx*lampSDF(lq + k.yyx*e).x + k.yxy*lampSDF(lq + k.yxy*e).x + k.xxx*lampSDF(lq + k.xxx*e).x);
}
vec3 calcN(vec3 p, float t){
  float e = max(.0007, t*gPix*.6);
  vec2 k = vec2(1., -1.);
  return normalize(k.xyy*map(p + k.xyy*e).x + k.yyx*map(p + k.yyx*e).x + k.yxy*map(p + k.yxy*e).x + k.xxx*map(p + k.xxx*e).x);
}
float calcAO(vec3 p, vec3 n){
  float o = 0., w = 1.;
  for (int i = 1; i <= 3; i++){ float h = .04 + .12*float(i*i); o += (h - map(p + n*h).x)*w; w *= .55; }
  return sat(1. - o*1.5);
}

// ---------------------------------------------------------------- light
float jaliHoles(vec2 w, float aa){
  float jl = abs(khatam(w/.24 + vec2(.5, 0.)))*.24;
  return sat((jl - .017)/(2.*aa) + .5);
}
// patterned sunlight that came through the -x jali window of some bay
float sunMask(vec3 p, float pen){
  float s = p.x + JX;
  if (s < 0.) return 0.;
  vec2 w = vec2(p.z, p.y + SY*s - WSILL);
  float kz = floor(w.x/BAY);
  if (kz < -2. || kz > NBAY - 1.) return 0.;
  w.x -= (kz + .5)*BAY;
  float aa = pen + .008*s;
  float m = sat(.5 - archB(w, .55, .9)/(2.*aa));
  if (m < .001) return 0.;
  return m*jaliHoles(w, aa);
}
float beamMaskV(vec3 p){
  float s = p.x + JX;
  vec2 w = vec2(p.z, p.y + SY*s - WSILL);
  float kz = floor(w.x/BAY);
  w.x -= (kz + .5)*BAY;
  float m = sat(.5 - archB(w, .55, .9)/.14);
  m *= .35 + .65*noise2(w*vec2(10., 2.4) + kz*13.7);
  return (kz < -2. || kz > NBAY - 1. || s < 0.) ? 0. : m;
}

vec3 lampLight(vec3 p, vec3 n, vec3 rd, float shin, out vec3 spec){
  vec3 dif = vec3(0.); spec = vec3(0.);
  float kc = floor(p.z/BAY);
  for (int j = -2; j <= 2; j++){
    float k = kc + float(j);
    if (k < 0. || k > NBAY - 1.) continue;
    for (int s = 0; s < 2; s++){
      int idx = int(k)*2 + s;
      float I = lampI(idx) + .5*lampF(idx);
      if (I < .002) continue;
      vec3 L = vec3(s == 0 ? LX : -LX, LY - .02, (k + .5)*BAY);
      vec3 dl = L - p;
      float d2 = dot(dl, dl);
      vec3 l = dl*inversesqrt(d2);
      float w = smoothstep(2.45*BAY, 1.5*BAY, abs(dl.z));
      float ndl = max(dot(n, l), 0.);
      float att = I*w*smoothstep(.09, .2, d2)/(d2 + .04)*mix(.1, 1., smoothstep(-.6, .3, l.y))*exp(-.16*sqrt(d2));
      dif += vec3(ndl*att);
      vec3 hv = normalize(l - rd);
      spec += vec3(pow(max(dot(n, hv), 0.), shin)*att*ndl);
    }
  }
  return dif;
}
float bounceSun(vec3 p, vec3 n){
  float kc = floor(p.z/BAY);
  float b = 0.;
  for (int j = -1; j <= 1; j++){
    float k = kc + float(j);
    if (k < -2. || k > NBAY - 1.) continue;
    vec3 P = vec3(-.3, .3, (k + .5)*BAY);
    vec3 dl = P - p;
    float d2 = dot(dl, dl);
    float w = smoothstep(1.5*BAY, .8*BAY, abs(p.z - (k + .5)*BAY));
    b += w*(.1 + .9*max(dot(n, dl*inversesqrt(d2)), 0.))/(d2 + 1.5);
  }
  return b;
}

// ---------------------------------------------------------------- sky (seen through the doorway)
vec3 skyC(vec3 rd){
  float dusk = uK[1].x;
  float y = rd.y;
  vec3 zen = mix(vec3(.04, .075, .2), vec3(.008, .016, .06), dusk);
  vec3 hor = mix(vec3(.3, .4, .58), vec3(.085, .14, .3), dusk);
  vec3 c = mix(hor, zen, pow(sat(y*1.4), .55));
  c += mix(vec3(.5, .3, .17), vec3(.2, .1, .07), dusk)*exp(-max(y, 0.)*26.)*.5;
  float az = atan(rd.x, rd.z);
  float hh = .006 + .012*noise2(vec2(az*7., 1.3)) + .004*noise2(vec2(az*29., 2.));
  float hm = sat((hh - y)/(gPix*1.5));
  c = mix(c, mix(vec3(.05, .06, .09), vec3(.018, .025, .045), dusk), hm*.9);
  c += starfield(rd, .06, uTime*.3)*.35*dusk*sat(y*6.);
  // a young crescent low over the horizon and the evening star (seen through the doorway)
  vec3 md = normalize(vec3(-.035, .042, 1.));
  vec3 e1 = normalize(cross(md, vec3(0., 1., 0.))), e2 = cross(e1, md);
  vec2 mq = vec2(dot(rd - md, e1), dot(rd - md, e2));
  float aa = gPix*1.2;
  float dm1 = length(mq) - .0095;
  float dm2 = length(mq - vec2(-.0036, .0042)) - .0091;
  float cres = sat(.5 - max(dm1, -dm2)/aa);
  float vis = smoothstep(.45, .85, dusk);
  c += vec3(1.9, 1.7, 1.3)*cres*vis + vec3(.5, .55, .7)*.035*sat(.5 - dm1/aa)*vis;
  c += vec3(.25, .3, .45)*exp(-dot(mq, mq)/.0012)*.25*vis;
  vec3 sd = normalize(vec3(.022, .062, 1.));
  float ds = length(rd - sd);
  c += vec3(1.2, 1.15, 1.)*(exp(-ds*ds/(aa*aa*.6)) + .15*exp(-ds*ds/(aa*aa*6.)))*vis*1.6;
  return c;
}

// ---------------------------------------------------------------- materials
vec3 floorAlb(vec3 p, float fp, out float lineM){
  vec2 g = p.xz/.8 + vec2(.5, 0.);
  vec2 f = fract(g) - .5;
  float w = max(fp/.8, 1e-4);
  float star = khatam(g);
  float cov = sat(.5 - star/w);
  float dl = abs(star);
  lineM = sat((.02 - dl)/w + .5)*min(1., .04/w);
  float fade = 1. - smoothstep(.07, .3, w);
  float hv = hash12(floor(g) + 7.);
  vec3 cs = vec3(.46, .39, .30)*(.92 + .16*hv);
  vec3 cb = vec3(.25, .12, .07)*(.9 + .2*hash12(floor(g) + 3.1));
  vec3 a = mix(cb, cs, cov);
  a = mix(a, vec3(.09, .065, .04), lineM*.85);
  return mix(vec3(.3, .21, .15), a, fade);
}

vec3 stoneAlb(vec3 p, float m, float fp){
  vec3 c = vec3(.55, .44, .31);
  float v = noise3(p*vec3(1.6, 3.1, 1.6))*.65 + noise3(p*6.3)*.35;
  c *= .8 + .36*v;
  float ax = abs(p.x);
  float fpp = max(fp, 1e-4);
  if (m < 1.5) {
    // side wall: ashlar courses, carved niche frame, shell fluting above the shelves
    float kb = floor(p.z/BAY);
    float zb = p.z - (kb + .5)*BAY;
    float cy = p.y/.42;
    float jy = abs(fract(cy) - .5)*.42;
    float jz = abs(fract(zb/.7 + .5*floor(cy)) - .5)*.7;
    float jn = min(jy, jz);
    c *= 1. - .2*sat((.006 - jn)/fpp + .5)*min(1., .012/fpp);
    float nd = archB(vec2(zb, p.y - .08), 1.18, 2.5);
    if (nd > -.02 && nd < .18) {
      c *= vec3(1.08, 1., .9);
      c *= 1. - .3*sat((.01 - abs(nd - .13))/fpp + .5)*min(1., .02/fpp);
      c *= 1. - .3*sat((.008 - abs(nd - .03))/fpp + .5)*min(1., .016/fpp);
    }
    if (ax > XW + .3 && p.y > 2.58) {
      float a = atan(p.y - 2.58, zb);
      float fl = .5 + .5*cos(a*15.);
      c *= .7 + .3*fl;
    }
  } else {
    // transverse arch: ablaq voussoirs around the pointed head, carved girih in the spandrels
    float open = archO(p.xy, AW, AH);
    if (open < .42 && p.y > AH && p.z < ZEND - .5) {
      vec2 cc = vec2(ax - (AW - AW*1.35), p.y - AH);
      float ph = atan(cc.y, cc.x)/.105;
      float par = mod(floor(ph), 2.);
      float jl = abs(fract(ph) - .5)*.105*length(cc);
      vec3 red = vec3(.21, .095, .065)*(.85 + .3*v);
      vec3 ivo = vec3(.5, .43, .33)*(.85 + .3*v);
      vec3 vc = par > .5 ? red : ivo;
      vc = mix(vc, (red + ivo)*.5, smoothstep(9., 26., gDist));
      float edge = sat((.42 - open)/max(fpp*2., .01));
      c = mix(c, vc, edge);
      c *= 1. - .4*sat((.006 - jl)/fpp + .5)*min(1., .012/fpp)*edge;
      c *= 1. - .3*sat((.01 - abs(open - .42))/fpp + .5)*min(1., .02/fpp);
    } else if (open < .42 && p.z < ZEND - .5) {
      // jamb: plain ashlar courses
      float jy = abs(fract(p.y/.45) - .5)*.45;
      c *= 1. - .22*sat((.005 - jy)/fpp + .5)*min(1., .01/fpp);
    } else if (p.y < AH - .1 && p.z < ZEND - .5) {
      // pier face: a carved, recessed panel with a faint star lattice
      vec2 pq = vec2(ax - (AW + .2 + XW)*.5, p.y - (AH*.5 + .2));
      float pb = sdBox2(pq, vec2((XW - AW - .2)*.5 - .14, AH*.5 - .55));
      c *= 1. - .32*sat((.008 - abs(pb))/fpp + .5)*min(1., .016/fpp);
      c *= 1. - .2*sat((.006 - abs(pb + .045))/fpp + .5)*min(1., .012/fpp);
      if (pb < -.06) {
        float sl = abs(khatam(pq*2.6 + .5))/2.6;
        c *= 1. - .22*sat((.006 - sl)/fpp + .5)*min(1., .012/fpp);
        c *= .93;
      }
    } else if (p.y > AH + .15) {
      float gd = girih(p.xy*1.4 + vec2(.5, .2))/1.4;
      float gr = sat((.01 - gd)/fpp + .5)*min(1., .02/fpp);
      c *= 1. - .35*gr;
    }
  }
  return c;
}

void bookParams(vec3 p, out vec3 alb, out float gold, out float topf){
  float ax = abs(p.x);
  float kb = floor(p.z/BAY);
  float zb = p.z - (kb + .5)*BAY;
  float yy = p.y - .08;
  float row = clamp(floor(yy/.5), 0., 4.);
  float yr0 = .08 + row*.5 + .016;
  float zs = zb + 1.18;
  float j = floor(zs/SLOT);
  float jn = j + (fract(zs/SLOT) < .5 ? -1. : 1.);
  float sg = sign(p.x);
  if (bookBox(ax, p.y, zs, jn, yr0, row, kb, sg) < bookBox(ax, p.y, zs, j, yr0, row, kb, sg)) j = jn;
  vec3 h = bookHash(j, row, kb, sg);
  float hb = .25 + .19*h.x;
  vec3 h2 = hash33(vec3(j, row, kb) + sg*5.7);
  float ci = floor(h2.x*8.);
  vec3 c = vec3(.2, .035, .03);
  if (ci == 1.) c = vec3(.40, .22, .065);
  if (ci == 2.) c = vec3(.17, .17, .065);
  if (ci == 3.) c = vec3(.03, .055, .14);
  if (ci == 4.) c = vec3(.19, .085, .035);
  if (ci == 5.) c = vec3(.04, .10, .065);
  if (ci == 6.) c = vec3(.07, .04, .03);
  if (ci == 7.) c = vec3(.30, .06, .035);
  c *= .8 + .4*h2.y;
  float f = (p.y - yr0)/hb;
  float b1 = step(abs(f - .12), .018) + step(abs(f - .18), .008) + step(abs(f - .86), .015);
  b1 += (h2.z > .5) ? step(abs(f - .62), .006) + step(abs(f - .38), .006) : 0.;
  float lbl = (h2.z < .35) ? step(abs(f - .55), .08) : 0.;
  c = mix(c, c*.45, lbl);
  gold = sat(b1);
  alb = mix(c, vec3(.75, .52, .2), gold);
  topf = step(hb + yr0 - .006, p.y);
}

// dust motes on world-fixed planes (plane axis = .z of the swizzled input)
vec3 moteLayer(vec3 ro, vec3 rd, float tEnd, float focusD, bool swz){
  vec3 acc = vec3(0.);
  const float DZ = .4;
  float sgn = rd.z > 0. ? 1. : -1.;
  float zs = (sgn > 0. ? floor(ro.z/DZ) + 1. : ceil(ro.z/DZ) - 1.)*DZ;
  for (int i = 0; i < 13; i++){
    float zp = zs + sgn*float(i)*DZ;
    float tp = (zp - ro.z)/rd.z;
    if (tp > tEnd) break;
    vec3 q = ro + rd*tp;
    vec2 drift = vec2(uTime*.017, uTime*.012 + sin(uTime*.21)*.04);
    vec2 g = (q.xy - drift)/.3;
    vec2 cid = floor(g);
    vec3 h = hash33(vec3(cid, zp*7.13 + (swz ? 50. : 0.)));
    if (h.z > .32) continue;
    vec2 off = .25 + .5*h.xy + .07*vec2(sin(uTime*.6 + h.z*40.), cos(uTime*.47 + h.x*40.));
    vec3 M = vec3((cid + off)*.3 + drift, zp);
    vec3 om = M - ro;
    float tm = dot(om, rd);
    if (tm < .25 || tm > tEnd) continue;
    float d = length(om - rd*tm);
    float pix = tm*gPix;
    float coc = .007*abs(tm - focusD)/max(tm, .5);
    float r = max(.003, max(pix*.8, coc));
    float b = (.003*.003)/(r*r)*exp(-d*d/(r*r));
    vec3 Mw = swz ? M.zyx : M;
    float bm = beamMaskV(Mw);
    float lit = bm*bm*uK[0].x*uK[1].w*4. + .06*uK[0].y;
    acc += b*lit*(.2 + 1.6*h.y*h.y)*(.7 + .3*sin(uTime*1.1 + h.x*30.));
  }
  return acc;
}

// ---------------------------------------------------------------- main
void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  gPix = 2.*tan(radians(uFov)*.5)/uRes.y;
  float sunI = uK[0].x, fill = uK[0].y, pathZ = uK[0].z, pathI = uK[0].w;
  float dusk = uK[1].x, moteA = uK[1].y, doorI = uK[1].z, beamI = uK[1].w;
  float focusD = uK[9].x;

  float tF = rd.y < -1e-5 ? -ro.y/rd.y : 1e5;
  float tMax = min(tF, 95.);
  float t = .03;
  float mat = -1., lastM = 1.;
  bool esc = false;
  for (int i = 0; i < 140; i++){
    vec3 p = ro + rd*t;
    vec2 h = map(p);
    lastM = h.y;
    if (h.x < max(.0005, t*gPix*.5)) { mat = h.y; break; }
    t += h.x*.92;
    if (t > tMax) { esc = true; break; }
  }
  if (mat < 0. && !esc) mat = lastM;       // step budget exhausted next to a surface: shade it, never punch a hole
  bool hitFloor = false, isSky = false;
  if (mat < 0.) {
    if (tF < 1e4) { t = tF; hitFloor = true; mat = 0.; }
    else { isSky = true; t = 400.; }
  }
  // ---- hanging lamps: analytic bounding spheres + a short dedicated march (keeps the main march cheap)
  vec3 lampC = vec3(0.);
  {
    float tL = isSky ? 400. : t;
    float lm = -1.;
    for (int k = 0; k < 13; k++){
      for (int s = 0; s < 2; s++){
        vec3 L = vec3(s == 0 ? LX : -LX, LY, (float(k) + .5)*BAY);
        vec3 oc = ro - L;
        float b = dot(oc, rd);
        float hq = b*b - (dot(oc, oc) - .1444);
        if (hq <= 0.) continue;
        hq = sqrt(hq);
        float ta = max(-b - hq, 0.), tb = min(-b + hq, tL);
        if (tb <= ta) continue;
        float tt = ta;
        for (int j = 0; j < 40; j++){
          vec2 dl = lampSDF(ro + rd*tt - L);
          if (dl.x < max(.0004, tt*gPix*.4)) { tL = tt; lampC = L; lm = dl.y; break; }
          tt += dl.x;
          if (tt > tb) break;
        }
      }
    }
    if (lm > 0.) { t = tL; mat = lm; hitFloor = false; isSky = false; }
  }
  vec3 p = ro + rd*t;
  vec3 col = vec3(0.);
  float fp = t*gPix;                         // pixel footprint (m)
#ifdef DBG_MAT
  { vec3 dc = vec3(fract(mat*.37), fract(mat*.61), fract(mat*.83)); if (isSky) dc = vec3(0.,0.,1.); fragColor = vec4(dc*(.3 + .7*exp(-t*.03)) + vec3(0.,0.,0.), 1.); return; }
#endif
  gDist = t;
  if (isSky) {
    col = skyC(rd);
  } else {
    bool isLamp = mat > 4.5 && mat < 6.5;
    vec3 n = hitFloor ? vec3(0., 1., 0.) : (isLamp ? lampN(p - lampC) : calcN(p, t));
    float fpn = fp/max(abs(dot(n, rd)), .12);
    vec3 alb = vec3(.5);
    float shin = 16., specA = .04, metal = 0.;
    vec3 emit = vec3(0.);
    float ax = abs(p.x);
    bool outside = p.z > ZOUT - .01;
    float lineM = 0.;
    if (mat < .5) {
      if (outside) {
        alb = vec3(.07, .068, .064)*(.8 + .4*noise2(p.xz*1.3));
        float pv = 1. - smoothstep(1.0, 1.06, ax);
        vec2 g = p.xz/.8 + vec2(.5, 0.);
        float dl = abs(khatam(g));
        float w = max(fpn/.8, 1e-4);
        lineM = sat((.02 - dl)/w + .5)*min(1., .04/w)*pv;
        alb = mix(alb, vec3(.2, .17, .13), pv*.8);
        alb *= 1. - .6*lineM;
      } else {
        alb = floorAlb(p, fpn, lineM);
        // rug under the reading table
        vec3 q = rehLocal(p);
        vec2 rq = abs(q.xz);
        float rug = max(rq.x - .82, rq.y - .62);
        float aa = max(fpn, .002);
        float rm = sat(.5 - rug/aa);
        if (rm > 0.) {
          vec3 ra = vec3(.24, .03, .025);
          float bd = -rug;
          ra = mix(ra, vec3(.025, .035, .08), sat((.12 - bd)/aa + .5));
          ra = mix(ra, vec3(.40, .25, .08), sat((.012 - abs(bd - .14))/aa + .5));
          ra = mix(ra, vec3(.40, .25, .08), sat((.01 - abs(bd - .03))/aa + .5));
          float md = min(sdBox2(q.xz, vec2(.17)), sdBox2(rot(PI*.25)*q.xz, vec2(.17)));
          ra = mix(ra, vec3(.36, .21, .07), sat(.5 - md/aa)*.85);
          ra = mix(ra, vec3(.05, .05, .1), sat(.5 - (md + .07)/aa)*.9);
          ra *= .85 + .3*noise2(q.xz*40.);
          alb = mix(alb, ra, rm);
          lineM *= 1. - rm;
        }
      }
      shin = 160.; specA = .45;
    } else if (mat < 2.5) {
      bool jali = mat < 1.5 && ax > JX - .01 && p.y > WSILL - .01 && p.z < ZEND;
      alb = stoneAlb(p, mat, fpn);
      if (jali) {
        float kb = floor(p.z/BAY);
        vec2 w = vec2(p.z - (kb + .5)*BAY, p.y - WSILL);
        float ho = jaliHoles(w, max(fpn, .002));
        vec3 thru = p.x < 0. ? (vec3(1.25, .9, .62)*7.*sunI + vec3(.3, .38, .5)*.5) : vec3(.16, .22, .34)*(1.1 - .6*dusk);
        emit = thru*ho;
        alb *= (1. - ho)*.6;
      }
    } else if (mat < 3.5) {
      float gold, topf;
      bookParams(p, alb, gold, topf);
      if (topf > .5 && n.y > .5) alb = vec3(.5, .43, .31);
      metal = gold; shin = 40.; specA = .05 + .5*gold;
    } else if (mat < 4.5) {
      float gr = noise2(vec2(p.y*3., (p.x + p.z)*60.));
      alb = vec3(.15, .078, .04)*(.75 + .5*gr);
      shin = 30.; specA = .08;
    } else if (mat < 5.5) {
      // glass vessel of a lamp: smoky amber glass, glowing around the flame when lit
      int idx = int(floor(lampC.z/BAY))*2 + (lampC.x > 0. ? 0 : 1);
      float I = lampI(idx) + lampF(idx)*.8;
      vec3 lq = p - lampC;
      vec3 fq = lq - vec3(0., -.015, 0.);
      vec3 fo = lampC + vec3(0., -.015, 0.) - ro;
      float fh2 = max(dot(fo, fo) - pow(dot(fo, rd), 2.), 0.);
      float core = exp(-fh2/.0045);
      alb = vec3(.03, .022, .014);
      float ang = atan(lq.z, lq.x);
      float rnd = smoothstep(.3, .42, abs(fract(ang*8./TAU) - .5));
      float enamel = smoothstep(.006, 0., abs(lq.y - .13) - .03)*(.35 + .65*(1. - rnd));
      float flame = exp(-fh2/.00035);
      float fres = .45 + .55*abs(dot(n, rd));
      emit = vec3(1., .38, .09)*I*(.16 + 1.5*core)*(1. - .55*enamel)*fres + vec3(1., .78, .5)*I*7.*flame;
      specA = .7; shin = 110.;
    } else if (mat < 6.5) {
      alb = vec3(.55, .38, .15); metal = 1.; specA = .9; shin = 50.;
      int idx = int(floor(lampC.z/BAY))*2 + (lampC.x > 0. ? 0 : 1);
      emit = alb*LAMPC*(lampI(idx) + lampF(idx))*.35;
    } else if (mat < 8.5) {
      // paper of the open book: warm tone, faint ruled hints, thin gold frame (no writing)
      vec3 q = rehLocal(p);
      vec3 r = q - vec3(0., .36, 0.);
      vec2 v = vec2(abs(r.x), r.y - .13);
      float u1 = dot(v, vec2(.848, .53));
      alb = vec3(.74, .66, .5);
      if (abs(dot(n, vec3(0., 1., 0.))) < .55) alb *= .82 + .1*sin(dot(p, vec3(0., 1., 0.))*2600.)*min(1., .0006/max(fpn, 1e-5));
      float aa = max(fpn, .0008);
      float inb = step(.03, u1)*step(u1, .19)*step(abs(r.z), .112);
      float li = abs(fract((r.z + .112)/.0145) - .5)*.0145;
      float lm = sat((.0022 - li)/aa + .5)*min(1., .0044/aa)*inb;
      lm *= .55 + .45*noise2(vec2(u1*90., r.z*30.));
      alb *= 1. - .14*lm;
      float fr = max(abs(u1 - .11) - .085, abs(r.z) - .122);
      alb = mix(alb, vec3(.7, .45, .15), sat((.0025 - abs(fr))/aa + .5)*.8);
      alb *= .88 + .12*smoothstep(.0, .05, u1);
      shin = 8.; specA = .02;
    } else if (mat < 9.5) {
      float bz = abs(fract(p.z/.55) - .5)*.55;
      alb = mix(vec3(.035, .022, .014), vec3(.11, .06, .03), sat((.09 - bz)/max(fpn, .002)));
    } else if (mat < 11.5) {
      alb = vec3(.25, .11, .05)*(.85 + .3*noise2(p.xy*50.));
      shin = 40.; specA = .1;
    } else if (mat < 12.5) {
      alb = vec3(.2, .04, .03);
      shin = 30.; specA = .15;
    } else {
      vec3 q = rehLocal(p);
      float hy = fract((q.y - .36)/.04);
      alb = mix(vec3(.05, .09, .06), vec3(.6, .52, .38), step(.2, hy)*step(hy, .8)*step(abs(n.y), .5));
      shin = 30.; specA = .1;
    }

    // ---- lighting
#ifdef NO_AO
    float ao = 1.;
#else
    float ao = (hitFloor || isLamp) ? 1. : calcAO(p, n);
#endif
    vec3 Ls = normalize(vec3(-1., SY, 0.));
    float sm = sunMask(p, max(fpn*.5, .002));
    // shadow of the reading table / rehal / book
    if (sm > 0.) {
      vec3 q0 = rehLocal(p);
      if (length(q0.xz) < 1.6 && p.y < .8) {
        float sh = 1., st = .02;
        for (int i = 0; i < 14; i++){
          float hh = mapRehal(p + Ls*st).x;
          sh = min(sh, 12.*hh/st);
          st += clamp(hh, .02, .2);
          if (sh < .02 || st > 1.6) break;
        }
        sm *= sat(sh);
      }
    }
    vec3 lspec;
    vec3 ld = lampLight(p, n, rd, shin, lspec);
    float bn = bounceSun(p, n)*sunI;
    vec3 amb = vec3(.012, .010, .0085)*(.6 + .4*n.y) + LAMPC*fill*.018 + vec3(.012, .018, .03)*doorI*smoothstep(ZEND - 16., ZEND, p.z);
    vec3 lit = vec3(0.);
    lit += SUNC*sunI*3.4*sm*max(dot(n, Ls), 0.);
    lit += LAMPC*ld*.6;
    lit += SUNC*bn*1.1*ao;
    lit += amb*ao;
    // blue dusk light from the doorway
    vec3 dP = vec3(0., 2.2, ZEND + .3) - p;
    float dd2 = dot(dP, dP);
    lit += vec3(.32, .45, .7)*doorI*max(dot(n, dP*inversesqrt(dd2)), 0.)/(dd2*.4 + 3.)*(outside ? 0. : 1.);
    // light from the glowing path
    if (pathI > 0.) {
      vec3 pP = vec3(0., .05, clamp(p.z, -2., min(pathZ, ZEND + 2.)));
      vec3 pd = pP - p;
      float pd2 = dot(pd, pd);
      lit += GOLD*pathI*.35*(.4 + .6*max(dot(n, pd*inversesqrt(pd2 + 1e-4)), 0.))/(pd2 + .5)*step(-1.5, pathZ - p.z + 1.5);
    }
    if (outside) lit = vec3(.1, .14, .25)*(1.1 - .65*dusk);
    vec3 base = mix(alb, vec3(0.), metal*.5);
    col = base*lit;
    vec3 sc = mix(vec3(1.), alb*2., metal);
    col += sc*specA*(LAMPC*lspec*.6 + SUNC*sunI*3.4*sm*pow(max(dot(n, normalize(Ls - rd)), 0.), shin));
    col += emit;
    if (mat < .5 && !outside) {
      // polished stone: soft streaks reflecting the lit lamps
      vec3 rr = vec3(rd.x, -rd.y, rd.z);
      float kc = floor(p.z/BAY);
      float refl = 0.;
      for (int j = -1; j <= 3; j++){
        float k = kc + float(j);
        if (k < 0. || k > NBAY - 1.) continue;
        for (int s = 0; s < 2; s++){
          int idx = int(k)*2 + s;
          float I = lampI(idx) + .6*lampF(idx);
          vec3 dl = vec3(s == 0 ? LX : -LX, LY - .02, (k + .5)*BAY) - p;
          float cs = dot(rr, normalize(dl));
          refl += I*pow(max(cs, 0.), 900.)*smoothstep(3.6*BAY, 2.6*BAY, abs(dl.z));
        }
      }
      col += vec3(1., .5, .18)*refl*.9*(1. - lineM);
    }
    // glowing inlay path (beat 4): the lamplight flows along the floor and out of the doorway
    if (mat < .5 && pathI > 0.) {
      float bw = outside ? .6 : 1.05;
      float band = 1. - smoothstep(bw*.65, bw*1.15, ax);
      float front = smoothstep(pathZ + .5, pathZ - 6., p.z);
      float head = exp(-pow((p.z - pathZ + 1.)/1.8, 2.));
      float nearW = .12 + .88*smoothstep(ro.z + 5., ro.z + 24., p.z);
      float fadeOut = outside ? exp(-(p.z - ZOUT)*.012) : 1.;
      float flow = .72 + .28*sin((p.z - uTime*7.)*.55) * (outside ? .5 : 1.);
      float g = band*(front + 1.3*head)*fadeOut*pathI*nearW*flow;
      col += GOLD*g*(lineM*(outside ? 3.2 : 3.4) + (outside ? .055 : .02));
    }
  }
  float tHit = t;

#ifndef NO_CHAINS
  // ---- chains of the lamps (analytic, anti-aliased)
  for (int k = 0; k < 13; k++){
    for (int s = 0; s < 2; s++){
      vec2 L = vec2(s == 0 ? LX : -LX, (float(k) + .5)*BAY);
      vec2 dxz = L - ro.xz;
      float a = max(dot(rd.xz, rd.xz), 1e-5);
      float tc = dot(dxz, rd.xz)/a;
      if (tc < .1 || tc > tHit) continue;
      float yc = ro.y + rd.y*tc;
      if (yc < LY + .32 || yc > CEIL) continue;
      float dist = length(ro.xz + rd.xz*tc - L);
      float pix = tc*gPix;
      float W = .012;
      float wE = max(W, pix);
      float cov = (W/wE)*sat((wE*.5 + pix*.5 - dist)/pix);
      if (cov <= 0.) continue;
      int idx = k*2 + s;
      float I = lampI(idx) + lampF(idx);
      vec3 cc = vec3(.02, .016, .012) + LAMPC*I*.35/(1. + 5.*(yc - LY)*(yc - LY)) + SUNC*sunI*.02;
      col = mix(col, cc, cov*.9);
    }
  }

#endif
  // ---- atmosphere
  float tIn = tHit;
  float tDoor = rd.z > 1e-4 ? (ZOUT - ro.z)/rd.z : 1e5;
  bool through = tDoor < tHit;
  if (through) tIn = tDoor;
  vec3 fogC = vec3(.010, .0075, .0055) + LAMPC*fill*.006 + SUNC*sunI*.005;
  float ext = exp(-.017*tIn);
  if (through) {
    float to = min(tHit, 600.) - tDoor;
    float eo = exp(-.0045*to);
    vec3 hz = mix(mix(vec3(.05, .06, .09), vec3(.018, .025, .045), dusk), skyC(normalize(vec3(rd.x, .03, rd.z))), .3);
    col = col*eo + hz*(1. - eo);
  }
  col = col*ext + fogC*(1. - ext);

#ifndef NO_BEAMS
  // ---- sun beams (analytic per-bay intervals, a few deterministic samples inside each)
  if (sunI*beamI > .001) {
    float Ay = ro.y + SY*(ro.x + JX), By = rd.y + SY*rd.x;
    float Az = ro.z, Bz = rd.z;
    float t0 = 0., t1 = min(tIn, 70.);
    float ylo = WSILL - .1, yhi = WSILL + 1.72;
    if (abs(By) < 1e-5) { if (Ay < ylo || Ay > yhi) t1 = -1.; }
    else { float ta = (ylo - Ay)/By, tb = (yhi - Ay)/By; t0 = max(t0, min(ta, tb)); t1 = min(t1, max(ta, tb)); }
    // only inside the hall (x > -JX)
    if (rd.x < -1e-5) t1 = min(t1, (-JX - ro.x)/rd.x);
    vec3 acc = vec3(0.);
    if (t1 > t0) {
      float z0 = Az + Bz*t0, z1 = Az + Bz*t1;
      float zlo = min(z0, z1), zhi = max(z0, z1);
      float kmin = max(ceil((zlo - .7)/BAY - .5), -2.);
      float kmax = min(floor((zhi + .7)/BAY - .5), NBAY - 1.);
      for (int i = 0; i < 16; i++){
        float k = kmin + float(i);
        if (k > kmax) break;
        float c0 = (k + .5)*BAY;
        float ta = t0, tb = t1;
        if (abs(Bz) > 1e-5) {
          float u0 = (c0 - .7 - Az)/Bz, u1 = (c0 + .7 - Az)/Bz;
          ta = max(ta, min(u0, u1)); tb = min(tb, max(u0, u1));
        }
        if (tb <= ta) continue;
        float dt = (tb - ta)/5.;
        float s = 0.;
        for (int j = 0; j < 5; j++){
          float tt = ta + dt*(float(j) + .5);
          vec3 q = ro + rd*tt;
          s += beamMaskV(q)*(.6 + .4*sat(1. - q.y/6.));
        }
        acc += s*dt*exp(-.02*(ta + tb)*.5);
      }
    }
    col += SUNC*acc*sunI*beamI*.075;
  }

#endif
#ifndef NO_GLOW
  // ---- lamp glow (closed-form in-scattering of each point light)
  float gl = 0.;
  for (int k = 0; k < 13; k++){
    for (int s = 0; s < 2; s++){
      int idx = k*2 + s;
      float I = lampI(idx) + 1.6*lampF(idx);
      if (I < .002) continue;
      vec3 L = vec3(s == 0 ? LX : -LX, LY - .02, (float(k) + .5)*BAY);
      vec3 oc = L - ro;
      float t0 = dot(oc, rd);
      float h2 = max(dot(oc, oc) - t0*t0, 0.);
      float hh = sqrt(h2 + .002);
      float te = min(tIn, 80.);
      gl += I*(atan((te - t0)/hh) - atan(-t0/hh))/hh*exp(-.02*max(t0, 0.));
    }
  }
  col += LAMPC*gl*.0022;

#endif
  // ---- warm mist riding above the path (closed-form Gaussian tube integral)
  if (pathI > 0.) {
    const float SG2 = .14;
    float ox = ro.x, oy = ro.y - .18;
    float A = (rd.x*rd.x + rd.y*rd.y)/SG2;
    float Bq = 2.*(ox*rd.x + oy*rd.y)/SG2;
    float C = (ox*ox + oy*oy)/SG2;
    float t1 = min(tHit, 70.);
    if (rd.z > 1e-4) t1 = min(t1, min((pathZ - ro.z)/rd.z, (ZOUT + 12. - ro.z)/rd.z));
    if (t1 > 0.) {
      float I;
      if (A < 1e-5) I = exp(-C)*t1;
      else {
        float sA = sqrt(A), m = Bq/(2.*A);
        I = exp(min(Bq*Bq/(4.*A) - C, 0.))*.886227/sA*(erfA(sA*(t1 + m)) - erfA(sA*m));
      }
      col += GOLD*I*pathI*.016;
    }
    // the travelling head of the stream: a low glow skimming the floor
    float te = min(tHit, 200.);
    vec3 Lh = vec3(0., .2, pathZ - 1.);
    vec3 oc = Lh - ro; float t0 = dot(oc, rd); float hh = sqrt(max(dot(oc, oc) - t0*t0, 0.) + .02);
    col += GOLD*(atan((te - t0)/hh) - atan(-t0/hh))/hh*pathI*.008*smoothstep(150., 40., pathZ);
  }
  // ---- ignition flares: soft horizontal streak + halo pulse per lamp
  if (uTime > 69.9 && uTime < 73.6) {
    vec3 fw = normalize(uCamTgt - uCamPos);
    vec3 rt = normalize(cross(fw, vec3(sin(uCamRoll), cos(uCamRoll), 0.)));
    vec3 up = cross(rt, fw);
    float fl = 1./tan(radians(uFov)*.5);
    vec2 uv = (gl_FragCoord.xy - .5*uRes)/uRes.y;
    vec3 fsum = vec3(0.);
    for (int k = 0; k < 13; k++){
      for (int s = 0; s < 2; s++){
        float F = lampF(k*2 + s);
        if (F < .01) continue;
        vec3 d = vec3(s == 0 ? LX : -LX, LY - .02, (float(k) + .5)*BAY) - ro;
        float z = dot(d, fw);
        if (z < .5) continue;
        vec2 lp = vec2(dot(d, rt), dot(d, up))/z*fl;
        vec2 dd = uv - lp;
        float wy = max(.0016, 1.2/uRes.y);
        float streak = exp(-abs(dd.y)/wy)*exp(-abs(dd.x)/(.07 + .02*F));
        float halo = exp(-dot(dd, dd)/(.0016 + .0004*z));
        fsum += (vec3(1., .62, .3)*streak*.3 + vec3(1., .55, .25)*halo*.35)*F*min(1., 6./z);
      }
    }
    col += fsum;
  }
#ifndef NO_MOTES
  // ---- dust motes drifting through the light (world-fixed planes, two orientations)
  if (moteA > .01) {
    vec3 acc = vec3(0.);
    float wz = smoothstep(.3, .5, abs(rd.z)), wx = smoothstep(.3, .5, abs(rd.x));
    if (wz > 0.) acc += wz*moteLayer(ro, rd, tIn, focusD, false);
    if (wx > 0.) acc += wx*moteLayer(ro.zyx, rd.zyx, tIn, focusD, true);
    col += vec3(1., .7, .42)*acc*moteA*.55;
  }

#endif
  fragColor = vec4(max(col, 0.), 1.);
}
`;

// ------------------------------------------------------------------ timing / camera (JS)
const T0 = 62.60, T1 = 78.90;
const IGN0 = 70.0, IGNDT = 0.2417;   // lamp pair k ignites at IGN0 + k*IGNDT (k = 0..12): 70.00 … 72.90
const sat = (x) => Math.min(1, Math.max(0, x));
const sm = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// camera keys: time, position, look-at, vertical fov, tangent scale (0 = come to rest at this key)
const KEYS = [
  { t: 62.60, pos: [1.25, 1.42, -6.2], tgt: [-0.2, 2.45, 20.0], fov: 44, ts: 1 },
  { t: 65.30, pos: [1.10, 1.48, -4.4], tgt: [-4.0, 1.9, 8.0], fov: 42, ts: 1 },
  { t: 66.60, pos: [0.85, 1.56, -1.7], tgt: [-3.4, 1.2, 1.9], fov: 38, ts: 1 },
  { t: 67.80, pos: [0.33, 1.60, -0.25], tgt: [-0.85, 0.64, 1.45], fov: 33, ts: 0.6 },
  { t: 68.45, pos: [0.30, 1.59, -0.15], tgt: [-0.85, 0.64, 1.45], fov: 32, ts: 0.25 },
  { t: 69.95, pos: [0.20, 1.85, -0.50], tgt: [-2.2, 3.3, 20.0], fov: 40, ts: 0.6 },
  { t: 73.40, pos: [0.10, 1.98, -1.15], tgt: [-0.6, 3.0, 20.0], fov: 40, ts: 0 },
  { t: 78.90, pos: [0.00, 2.85, 17.0], tgt: [0.00, 2.55, 41.6], fov: 38, ts: 1, vEnd: [0, 0.1, 3.9] },
];
function dirAngles(k) {
  const d = [k.tgt[0] - k.pos[0], k.tgt[1] - k.pos[1], k.tgt[2] - k.pos[2]];
  return [Math.atan2(d[0], d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2]))];
}
const CH = KEYS.map((k) => { const [yaw, pitch] = dirAngles(k); return [...k.pos, yaw, pitch, k.fov]; });
const TAN = CH.map((_, i) => {
  const n = KEYS.length, a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
  const m = CH[i].map((_, c) => (CH[b][c] - CH[a][c]) / (KEYS[b].t - KEYS[a].t) * KEYS[i].ts);
  if (KEYS[i].vEnd) { m[0] = KEYS[i].vEnd[0]; m[1] = KEYS[i].vEnd[1]; m[2] = KEYS[i].vEnd[2]; m[3] = 0; m[4] = 0; m[5] = 0; }
  return m;
});
function camAt(t) {
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
  const t0 = KEYS[i].t, t1 = KEYS[i + 1].t, h = t1 - t0;
  const s = sat((t - t0) / h);
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  return CH[i].map((_, c) => h00 * CH[i][c] + h10 * h * TAN[i][c] + h01 * CH[i + 1][c] + h11 * h * TAN[i + 1][c]);
}

function lampIntensity(k, side, t) {
  const x = t - (IGN0 + k * IGNDT);
  const on = x > 0 ? 1 - Math.exp(-x * 6) : 0;
  let pre = 0;
  if (k === 0 && side === 1) pre = 0.75;   // the lamp above the reading table is already burning
  if (k === 7 && side === 0) pre = 0.55;   // and one far down the hall
  const fl = 1 + 0.03 * Math.sin(t * 7.3 + k * 1.7 + side * 2.1) + 0.02 * Math.sin(t * 12.7 + k * 0.7 + side);
  return Math.max(on, pre) * fl;
}

export const SCENES = [{
  id: 'e5_library',
  start: T0, end: T1,
  rs: 0.7,
  frag: FRAG,
  update(t, lt, p) {
    const c = camAt(t);
    // organic drift (<= ~0.25 deg)
    const dy = 0.0035 * Math.sin(t * 0.41 + 0.7) + 0.0018 * Math.sin(t * 0.93 + 2.1);
    const dp = 0.0028 * Math.sin(t * 0.37 + 1.9) + 0.0015 * Math.sin(t * 0.81);
    const yaw = c[3] + dy, pitch = c[4] + dp;
    const pos = [c[0] + 0.012 * Math.sin(t * 0.53), c[1] + 0.01 * Math.sin(t * 0.47 + 1.0), c[2]];
    const dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const tgt = [pos[0] + dir[0] * 10, pos[1] + dir[1] * 10, pos[2] + dir[2] * 10];
    const roll = 0.002 * Math.sin(t * 0.33);
    const focus = t < 65.6 ? 7 : t < 69.0 ? lerp(7, 2.25, sm(65.6, 67.6, t)) : lerp(2.25, 9, sm(68.4, 70, t));

    const lamps = [];
    let fill = 0;
    for (let k = 0; k < 13; k++) for (let s = 0; s < 2; s++) { const v = lampIntensity(k, s, t); lamps.push(v); fill += v; }
    fill /= 26;
    while (lamps.length < 28) lamps.push(0);
    const sunI = lerp(1.0, 0.12, sm(69.2, 73.6, t));
    const beamI = lerp(1.0, 0.0, sm(69.0, 72.0, t));
    const pathI = sm(73.4, 74.4, t);
    const pathZ = t < 73.4 ? -2 : t < 75.4 ? lerp(-2, 44, sm(73.4, 75.4, t) * 0.5 + (t - 73.4) / 2 * 0.5) : 44 + Math.pow((t - 75.4) / 2.2, 1.6) * 260;
    const dusk = lerp(0.25, 1.0, sm(64, 75, t));
    const motes = lerp(1.0, 0.5, sm(70, 74, t));
    const doorI = lerp(0.7, 0.45, sm(64, 75, t));
    const k = [[sunI, fill, pathZ, pathI], [dusk, motes, doorI, beamI]];
    for (let i = 0; i < 7; i++) k.push(lamps.slice(i * 4, i * 4 + 4));
    k.push([focus, 0, 0, 0]);
    return {
      cam: { pos, tgt, fov: c[5], roll },
      k,
      grade: { exposure: 1.05, bloom: 0.75, threshold: 1.0, vignette: 0.6, contrast: 1.14, sat: 1.05,
        highTint: [1.06, 1.0, 0.9], shadowTint: [0.93, 0.97, 1.06], grain: 0.02 },
    };
  },
}];

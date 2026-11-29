// E6 DASTOOR — the monumental rosette: constitution of life, every sphere, the complete Deen (CLIMAX)
// Film 118.60 – 166.00. A vertical 8-fold carved gold/ivory rosette (~36 m across) in plane z=0, relief toward +z,
// floating in the oculus of an immense dome of concentric carved rings (dome axis = z, revealed in the finale).
// Rendering: analytic slab + heightfield relief march (secant refinement), analytic dome (ray/sphere),
// analytic volumetric in-scatter from the lit elements, world-anchored drifting motes. All timing in update().

const FRAG = `
#define RO 19.3
#define HTOP 1.22
#define HBOT -0.40
#define VC 10.85
#define ESC 1.08

// ------------------------------------------------------------------ utils
vec2 rot2(vec2 p, float a){ float c=cos(a), s=sin(a); return vec2(c*p.x-s*p.y, s*p.x+c*p.y); }
float aaL(float d, float w, float pw){ float x = sat(.5 + (w - d)/(2.*pw)); return x*x*(3.-2.*x); }
float bead(float d, float w, float H){ float x = min(d/w, 1.); float y = 1.-x*x; return H*y*(1.6 - .6*y); }   // rounded, finite-slope moulding
float ndot2(vec2 a, vec2 b){ return a.x*b.x - a.y*b.y; }
float sdRhombus(vec2 p, vec2 b){ p = abs(p); float h = clamp(ndot2(b-2.*p,b)/dot(b,b), -1., 1.);
  float d = length(p-.5*b*vec2(1.-h,1.+h)); return d*sign(p.x*b.y + p.y*b.x - b.x*b.y); }

// fold the plane into the 8-fold fundamental domain: x = along the petal axis, 0 <= angle <= 22.5deg
vec2 fold8(vec2 p){
  p = abs(p);
  if (p.y > p.x) p = p.yx;
  const vec2 n = vec2(-0.38268343, 0.92387953);
  float d = dot(p, n);
  if (d > 0.) p -= 2.*d*n;
  return p;
}

// ------------------------------------------------------------------ rosette 2D layout (folded coords)
const vec2 KN = vec2(4.9, 0.), KB = vec2(11.0, 3.6), KT = vec2(16.2, 0.);   // petal kite
const vec2 S0 = vec2(4.1, 0.), S1 = vec2(5.0813, 2.1048);                     // star notch -> tip (r=5.5 @22.5deg)
const vec2 CBOSS = vec2(13.858, 5.740);                                       // lozenge boss, r=15.0 @22.5deg
const vec2 CBEAD = vec2(7.206, 2.985);                                        // bead, r=7.8 @22.5deg

float kiteSD(vec2 q){
  vec2 e1 = KB-KN, e2 = KT-KB, w1 = q-KN, w2 = q-KB;
  float h1 = clamp(dot(w1,e1)/dot(e1,e1),0.,1.), h2 = clamp(dot(w2,e2)/dot(e2,e2),0.,1.);
  float d = min(length(w1-e1*h1), length(w2-e2*h2));
  float s1 = e1.x*w1.y - e1.y*w1.x, s2 = e2.x*w2.y - e2.y*w2.x;
  return (s1 < 0. && s2 < 0.) ? -d : d;
}
float starSD(vec2 q){
  vec2 e = S1-S0, w = q-S0;
  float h = clamp(dot(w,e)/dot(e,e),0.,1.);
  float d = length(w-e*h);
  return (e.x*w.y - e.y*w.x) > 0. ? -d : d;
}
float bossSD(vec2 q){
  vec2 b = q - CBOSS;
  b = vec2(b.x*0.92387953 + b.y*0.38268343, -b.x*0.38268343 + b.y*0.92387953);
  return sdRhombus(b, vec2(1.45, 0.70));
}
// moulded frame profile: rounded main bead + flat fillets either side
float frameH(float ad, float w, float H){ return max(bead(ad, w, H), H*.28*smoothstep(w + .19, w + .04, ad)); }

// height of the relief top surface (z) at plane point p. Assembly via uK[5] (extrusion) / uK[6], uK[13]
float hMap(vec2 p){
  float r2 = dot(p, p);
  if (r2 > RO*RO) return -9.;
  float r = sqrt(r2);
  vec4 ex = uK[5];
  float h = 0.;
  if (r < 6.4) {                                   // central star
    vec2 qs = (ex.x < 1.) ? fold8(vec2(uK[13].z*p.x - uK[13].w*p.y, uK[13].w*p.x + uK[13].z*p.y)) : fold8(p);
    float sd = starSD(qs);
    if (sd < 0.) h = mix(0., .20, smoothstep(-.42, -.56, sd))*ex.x;
    h = max(h, frameH(abs(sd), .29, 1.0*ex.x));
  }
  if (r > 4.3 && r < 16.8) {                       // petals + bosses
    vec2 q = (ex.y < 1.) ? fold8(vec2(uK[13].x*p.x - uK[13].y*p.y, uK[13].y*p.x + uK[13].x*p.y)) : fold8(p);
    float kd = kiteSD(q - vec2(uK[6].y, 0.));
    if (kd < 0.) h = mix(.12, -.36, smoothstep(-.46, -.64, kd))*ex.y;
    h = max(h, frameH(abs(kd), .24, .86*ex.y));
    if (r > 6.9) {
      float bd = bossSD(q - vec2(uK[6].y*.7, 0.));
      float hb = bd < 0. ? .62*sqrt(sat(-bd/.55)) : 0.;
      hb = max(hb, bead(length(q - CBEAD), .36, .52));
      h = max(h, hb*ex.z);
    }
  }
  if (r > 16.6) {                                  // outer ring (the Shariah); plate margin to RO, soft outer chamfer
    h -= .30*smoothstep(19.12, 19.3, r);
    float rr = r - uK[6].z;
    float hr = max(bead(abs(rr-16.95), .19, .95), bead(abs(rr-18.78), .40, 1.10));
    float band = smoothstep(17.10, 17.17, rr)*smoothstep(18.42, 18.35, rr);
    hr = max(hr, band*(.62 - .26*smoothstep(.23, .16, abs(rr-17.76))));
    h = max(h, hr*ex.w);
  }
  return h;
}

// ------------------------------------------------------------------ emblem line art (draw-on strokes)
float gL, gG, gF, gPW, gE;
const float EW = 0.050;
vec2 segP(vec2 p, vec2 a, vec2 b){ vec2 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return vec2(length(pa-ba*h), h); }
// arc of circle (c,r) from angle a0 to a1 (a0<a1), param 0 at a0
vec2 arcP(vec2 p, vec2 c, float r, float a0, float a1){
  vec2 d = p - c; float a = atan(d.y, d.x);
  float am = a0 + mod(a - a0, TAU);
  if (am <= a1) return vec2(abs(length(d) - r), (am - a0)/(a1 - a0));
  vec2 e0 = c + r*vec2(cos(a0), sin(a0)), e1 = c + r*vec2(cos(a1), sin(a1));
  float d0 = length(p - e0), d1 = length(p - e1);
  return d0 < d1 ? vec2(d0, 0.) : vec2(d1, 1.);
}
void stkW(vec2 dp, float w0, float w1, float wid){
  float loc = sat((gE - w0)/(w1 - w0));
  if (loc <= 0.) return;
  float vis = loc >= 1. ? 1. : smoothstep(loc + .015, loc - .015, dp.y);
  gL = max(gL, aaL(dp.x, wid, gPW) * vis);
  gG = max(gG, exp(-dp.x*dp.x*16.) * vis);
}
void stk(vec2 dp, float w0, float w1){ stkW(dp, w0, w1, EW); }
float angP(vec2 d){ return atan(d.y, d.x)/TAU + .5; }

void emBook(vec2 p){
  vec2 a = vec2(abs(p.x), p.y);
  stk(segP(p, vec2(0.,-1.0), vec2(0.,0.95)), 0., .22);
  vec2 t1 = arcP(a, vec2(0.975,-1.10), 2.27, 1.1279, 2.0137); stk(vec2(t1.x, 1.-t1.y), .15, .55);
  vec2 t2 = arcP(a, vec2(0.975,-3.05), 2.27, 1.1279, 2.0137); stk(vec2(t2.x, 1.-t2.y), .2, .6);
  stk(segP(a, vec2(1.95,0.95), vec2(1.95,-1.0)), .5, .7);
  vec2 t3 = arcP(a, vec2(1.0,-3.24), 2.29, 1.1279, 2.0137); stk(vec2(t3.x, 1.-t3.y), .55, .8);
  stk(segP(a, vec2(2.08,0.82), vec2(2.08,-1.18)), .65, .85);
  stk(segP(p, vec2(-1.3,-1.12), vec2(0.95,-2.12)), .7, 1.);
  stk(segP(p, vec2(1.3,-1.12), vec2(-0.95,-2.12)), .7, 1.);
}
void emSapling(vec2 p){
  stk(segP(p, vec2(2.15,-0.55), vec2(-2.15,-0.55)), 0., .3);
  vec2 s = arcP(p, vec2(0.,-0.55), 1.28, 0., PI); stk(s, .15, .55);
  vec2 d = p - vec2(0.,-0.55);
  float a = atan(d.y, d.x);
  float k = clamp(floor(a/(PI/8.) + .5), 1., 7.);
  vec2 dir = vec2(cos(k*PI/8.), sin(k*PI/8.));
  if (d.y > -0.3) stk(segP(d, dir*1.55, dir*1.98), .35 + k*.03, .55 + k*.03);
  stk(arcP(p, vec2(0.,-2.62), 0.85, 0.85, 2.29), .45, .65);
  stk(segP(p, vec2(0.,-1.80), vec2(0.07,-0.62)), .5, .7);
  stk(segP(p, vec2(0.07,-0.62), vec2(0.,0.30)), .6, .78);
  vec2 l1 = rot2(p - vec2(-0.40, 0.10), -0.95);
  vec2 l2 = rot2(p - vec2(0.38, 0.44), 0.85);
  vec2 l3 = rot2(p - vec2(0.02, 0.72), -0.08);
  float b = .3666;
  vec2 q1 = abs(l1); float v1 = ((q1.y-b)*.5 > q1.x*b) ? length(q1-vec2(0.,b)) : length(q1-vec2(-.5,0.))-.62;
  vec2 q2 = abs(l2); float v2 = ((q2.y-b)*.5 > q2.x*b) ? length(q2-vec2(0.,b)) : length(q2-vec2(-.5,0.))-.62;
  vec2 q3 = abs(l3*1.15);
  float v3 = (((q3.y-b)*.5 > q3.x*b) ? length(q3-vec2(0.,b)) : length(q3-vec2(-.5,0.))-.62)/1.15;
  stk(vec2(abs(v1), l1.y/.73 + .5), .72, .9);
  stk(vec2(abs(v2), l2.y/.73 + .5), .78, .95);
  stk(vec2(abs(v3), l3.y/.64 + .5), .84, 1.);
}
void emRings(vec2 p){
  vec2 cA = vec2(-0.62, 0.), cB = vec2(0.62, 0.);
  float rA = length(p - cA), rB = length(p - cB);
  float gapB = (p.y > 0. && abs(rA - 1.12) < 0.19) ? 1. : 0.;
  float gapA = (p.y < 0. && abs(rB - 1.12) < 0.19) ? 1. : 0.;
  float pa = fract(angP(p - cA) + .25), pb = fract(.75 - angP(p - cB));
  if (gapA < .5) { stk(vec2(abs(rA - 1.22), pa), 0., .7); stk(vec2(abs(rA - 1.02), pa), .1, .8); }
  if (gapB < .5) { stk(vec2(abs(rB - 1.22), pb), .2, .9); stk(vec2(abs(rB - 1.02), pb), .3, 1.); }
  vec2 lz = p - vec2(0., 1.72);
  stk(vec2(abs(sdRhombus(lz, vec2(.22,.34))), angP(lz)), .8, 1.);
}
void emHouse(vec2 p){
  vec2 bc = p - vec2(0.,-0.75);
  stk(vec2(abs(sdBox2(bc, vec2(1.25, 1.0))), angP(bc)), 0., .45);
  stk(segP(p, vec2(-1.62,0.18), vec2(0.,1.55)), .3, .6);
  stk(segP(p, vec2(1.62,0.18), vec2(0.,1.55)), .3, .6);
  vec2 dp = p - vec2(-0.48,-1.75);
  float ad = sdPointedArch2(dp, 0.30, 0.55);
  stk(vec2(abs(ad), angP(dp - vec2(0.,.4))), .5, .8);
  vec2 wp = p - vec2(0.55,-0.92);
  float aw = sdPointedArch2(wp, 0.27, 0.32);
  stk(vec2(abs(aw), angP(wp - vec2(0.,.3))), .6, .85);
  float wl = sat((gE - .82)/.18);
  gF = max(gF, aaL(aw, -0.07, gPW) * wl);
  stk(segP(wp, vec2(0.,0.04), vec2(0.,0.55)), .85, 1.);
  stk(segP(wp, vec2(-0.25,0.30), vec2(0.25,0.30)), .85, 1.);
}
void emScale(vec2 p){
  vec2 a = vec2(abs(p.x), p.y);
  stk(segP(p, vec2(0.,-1.72), vec2(0.,1.22)), 0., .3);
  stk(segP(a, vec2(0.,-1.32), vec2(0.62,-1.78)), .1, .3);
  stk(segP(p, vec2(-0.9,-1.80), vec2(0.9,-1.80)), .15, .35);
  stk(segP(a, vec2(0.,0.96), vec2(1.78,0.96)), .3, .5);
  stk(vec2(abs(length(p - vec2(0.,1.42)) - 0.17), angP(p - vec2(0.,1.42))), .35, .5);
  stk(segP(a, vec2(1.78,0.96), vec2(1.22,-0.32)), .5, .7);
  stk(segP(a, vec2(1.78,0.96), vec2(2.34,-0.32)), .5, .7);
  stk(segP(a, vec2(1.17,-0.32), vec2(2.39,-0.32)), .65, .8);
  stk(arcP(a, vec2(1.78,-0.32), 0.61, PI, TAU), .72, 1.);
}
void emGear(vec2 p){
  vec2 g = p - vec2(-0.58, 0.42);
  float a = atan(g.y, g.x);
  float sec = floor(a/(TAU/10.) + .5);
  vec2 lg = rot2(g, -sec*TAU/10.);
  float sdg = min(length(g) - 0.98, sdBox2(lg - vec2(1.08, 0.), vec2(0.20, 0.15)) - 0.03);
  stk(vec2(abs(sdg), angP(g)), 0., .55);
  stk(vec2(abs(length(g) - 0.36), angP(g)), .3, .6);
  vec2 hd = vec2(0.5594, 0.8288);
  vec2 h0 = vec2(0.05,-1.85), h1 = h0 + hd*2.35;
  vec2 hp = p - (h0 + h1)*.5;
  vec2 hl = vec2(dot(hp, vec2(hd.y,-hd.x)), dot(hp, hd));
  stk(vec2(abs(sdBox2(hl, vec2(0.085, 1.12))), hl.y/2.3 + .5), .45, .8);
  vec2 hh = hl - vec2(0., 1.22);
  stk(vec2(abs(sdBox2(hh, vec2(0.58, 0.19)) - 0.02), angP(hh)), .7, 1.);
}
void emAbstractA(vec2 p){
  float ap = angP(p);
  stk(vec2(abs(sdBox2(p, vec2(0.98))), ap), 0., .5);
  stk(vec2(abs(sdBox2(rot2(p, PI*.25), vec2(0.98))), ap), .1, .6);
  stk(vec2(abs(length(p) - 1.78), ap), .3, .85);
  stk(vec2(abs(length(p) - 0.42), ap), .5, 1.);
  vec2 f = fold8(p);
  stk(segP(f, vec2(0.62,0.), vec2(1.62,0.)), .6, 1.);
}
void emAbstractB(vec2 p){
  vec2 f = fold8(p);
  float ap = angP(p);
  float oc = (f.y < 0.435) ? abs(f.x - 1.05) : length(f - vec2(1.05, 0.435));
  stk(vec2(oc, ap), 0., .5);
  stk(vec2(abs(sdRhombus(f - vec2(1.55, 0.), vec2(0.36, 0.22))), ap), .3, .8);
  stk(vec2(abs(length(p) - 2.0), ap), .45, 1.);
  stk(vec2(abs(length(p) - 0.5), ap), .6, 1.);
}
void emPetal(int k, vec2 p){
  if (k == 0) emBook(p);
  else if (k == 1) emSapling(p);
  else if (k == 2) emRings(p);
  else if (k == 3) emHouse(p);
  else if (k == 4) emScale(p);
  else if (k == 5) emGear(p);
  else if (k == 6) emAbstractA(p);
  else emAbstractB(p);
}
// centre emblems (frame aligned to the final dial orientation): prayer arch (right), crescent, miswak (left)
void emCentre(vec2 p, vec3 e3){
  if (e3.x > 0.) { gE = e3.x;
    vec2 a = p - vec2(1.85, -0.95);
    float ar = sdPointedArch2(a, 0.52, 0.72);
    stk(vec2(abs(ar), angP(a - vec2(0.,.5))), 0., .6);
    stk(vec2(abs(ar + 0.16), angP(a - vec2(0.,.5))), .25, .85);
    stk(segP(a, vec2(-0.72, 0.), vec2(0.72, 0.)), .6, 1.);
  }
  if (e3.y > 0.) { gE = e3.y;
    vec2 c = p - vec2(0., -0.12);
    float cr = max(length(c) - 0.86, -(length(c - vec2(0.34, 0.17)) - 0.74));
    stk(vec2(abs(cr), fract(angP(c) + .6)), 0., 1.);
  }
  if (e3.z > 0.) { gE = e3.z;
    vec2 m = p - vec2(-1.80, -0.12);
    vec2 m0 = vec2(-0.30, -0.92), m1 = vec2(0.14, 0.52);
    vec2 sg = segP(m, m0, m1);
    vec2 md = normalize(m1 - m0), mn = vec2(md.y, -md.x);
    float wdt = 0.095 - 0.02*sg.y;
    stk(vec2(abs(sg.x - wdt), sg.y), 0., .45);                          // twig outline (tapered capsule)
    stk(segP(m, m0 + (m1-m0)*.80 - mn*.11, m0 + (m1-m0)*.80 + mn*.11), .4, .55);   // binding
    stk(segP(m, m0 + (m1-m0)*.25 - mn*.11, m0 + (m1-m0)*.25 + mn*.11), .4, .55);   // knot
    for (int i=0;i<7;i++){
      float fi = float(i) - 3.;
      vec2 b0 = m1 - md*.02 + mn*fi*0.022;
      vec2 tip = m1 + md*(0.42 - .03*abs(fi)) + mn*fi*0.075;
      stkW(segP(m, b0, tip), .5 + float(i)*.04, .75 + float(i)*.035, 0.024);   // frayed bristles
    }
  }
}

// ------------------------------------------------------------------ lighting helpers
vec3 envGold(vec3 R, float alpha, float lod){
  vec2 rd2 = rot2(R.xy, -alpha);
  vec3 c = vec3(.008,.011,.020);
  c += vec3(1.0,.80,.56)*.36*smoothstep(-.1, .9, rd2.y)*smoothstep(-.4, .6, R.z);
  c += vec3(1.0,.78,.52)*.10*smoothstep(.2, 1., R.z)*(.6 + .4*smoothstep(-.6, .6, rd2.y));   // soft frontal sheen
  c += vec3(1.0,.86,.66)*.45*pow(sat(dot(R, normalize(vec3(rot2(vec2(-.30,.62), alpha), .72)))), mix(10., 2.5, lod))*mix(1., .5, lod);
  return c;
}
float ptScatter(vec3 ro, vec3 rd, vec3 c, float T, float eps){
  vec3 oc = c - ro; float tc = dot(oc, rd);
  float h = sqrt(max(dot(oc,oc) - tc*tc, 0.) + eps*eps);
  return (atan((T - tc)/h) + atan(tc/h))/h;
}

// ------------------------------------------------------------------ dome of concentric carved rings
const vec3 DCN = vec3(0., 0., 70.1);
const float DRAD = 75.;
const float PSI0 = 0.27685;   // asin(20.5/75)
const float DPSI = 0.0611;    // 3.5 deg per tier

// ------------------------------------------------------------------ main
void main(){
  vec3 ro; vec3 rd = camRay(gl_FragCoord.xy, ro);
  float pixA = tan(radians(uFov)*.5)/uRes.y;
  float alpha = uK[4].x;
  vec3 keyL = normalize(vec3(rot2(vec2(-.24, .86), alpha), .44));
  vec3 EMI = vec3(1.0, .40, .10);
  vec3 F0 = vec3(1.0, .74, .36);
  vec3 col = vec3(0);
  float tHit = 400.;
  bool hitR = false;

  // ---------------- relief: slab + radius bound, linear search + secant refinement
  if (rd.z < -1e-3) {
    float tA = (HTOP - ro.z)/rd.z, tB = (HBOT - ro.z)/rd.z;
    vec2 o2 = ro.xy, d2 = rd.xy;
    float a2 = dot(d2,d2), b2 = dot(o2,d2), c2 = dot(o2,o2) - RO*RO;
    float disc = b2*b2 - a2*c2;
    if (disc > 0. && a2 > 1e-8) {
      float sq = sqrt(disc);
      tA = max(tA, (-b2 - sq)/a2); tB = min(tB, (-b2 + sq)/a2);
    } else if (c2 > 0.) tB = -1.;
    tA = max(tA, 0.);
    if (tB > tA) {
      const int NS = 13;
      float dt = (tB - tA)/float(NS);
      float tp = tA, fp = (ro.z + rd.z*tA) - hMap(ro.xy + rd.xy*tA);
      for (int i=1;i<=NS;i++){
        float tc = tA + dt*float(i);
        vec3 pc = ro + rd*tc;
        float fc = pc.z - hMap(pc.xy);
        if (fc < 0.) {
          float t0 = tp, t1 = tc, f0 = fp, f1 = fc;
          for (int j=0;j<5;j++){                       // bisection (robust on steep moulding flanks)
            float tm = .5*(t0 + t1);
            vec3 pm = ro + rd*tm; float fm = pm.z - hMap(pm.xy);
            if (fm < 0.) { t1 = tm; f1 = fm; } else { t0 = tm; f0 = fm; }
          }
          tHit = t0 + (t1 - t0)*f0/(f0 - f1); hitR = true; break;
        }
        tp = tc; fp = fc;
      }
    }
  }

  // global states
  vec4 G0 = uK[0], G1 = uK[1], E0 = uK[2], E1 = uK[3];
  float dimR = uK[8].z, resid = uK[8].w;
  float expR = uK[9].w;
  float waveR = uK[10].x, finL = uK[10].y;
  float calm = uK[8].y;
  vec3 hazeC = vec3(.012,.017,.030);

  if (hitR) {
    vec3 p = ro + rd*tHit;
    vec2 xy = p.xy;
    float r = length(xy);
    float pw = tHit*pixA;
    float e = max(0.012, pw*1.5);
    float h0 = max(hMap(xy), HBOT);
    float hx = max(hMap(xy + vec2(e, 0.)), HBOT), hy = max(hMap(xy + vec2(0., e)), HBOT);
    vec2 gr = vec2(hx - h0, hy - h0)/e;
    gr *= min(1., 5.5/max(length(gr), 1e-4));
    vec3 n = normalize(vec3(-gr, 1.));
    if (dot(n, rd) > 0.) n = normalize(n - rd*dot(n, rd)*1.01);

    // ---- layout at hit
    float ang = atan(xy.y, xy.x);
    float kf = mod(floor((ang - PI*.5)/(PI*.25) + .5), 8.);
    int k = int(kf);
    float thk = PI*.5 + kf*PI*.25;
    vec2 ax = vec2(cos(thk), sin(thk));
    vec2 pl = vec2(dot(xy, vec2(ax.y, -ax.x)), dot(xy, ax));       // petal local (u right, v outward)
    vec4 exS = uK[5];
    vec2 q = fold8(xy);
    vec2 qa = (exS.y < 1.) ? fold8(vec2(uK[13].x*xy.x - uK[13].y*xy.y, uK[13].y*xy.x + uK[13].x*xy.y)) : q;
    vec2 qsa = (exS.x < 1.) ? fold8(vec2(uK[13].z*xy.x - uK[13].w*xy.y, uK[13].w*xy.x + uK[13].z*xy.y)) : q;
    float kd = kiteSD(qa - vec2(uK[6].y, 0.));
    float sd = starSD(qsa);
    float bd = bossSD(qa - vec2(uK[6].y*.7, 0.));
    float bdd = length(qa - CBEAD) - .36;
    float side = sign(dot(xy, vec2(-ax.y, ax.x)) + 1e-6);    // +1 = towards next petal (ccw)
    int kn = int(mod(kf + side, 8.));
    float gk = (k < 4) ? G0[k] : G1[k-4];
    float gn = (kn < 4) ? G0[kn] : G1[kn-4];
    float radMask = mix(resid, 1., smoothstep(dimR + 1.6, dimR - 1.6, r));
    float cLight = uK[8].x * smoothstep(expR + 1.4, expR - 1.4, r);
    float wave = smoothstep(waveR, waveR - 2.5, r);
    float front = exp(-pow((r - waveR + 1.2)/1.4, 2.)) * step(.01, waveR) * step(waveR, 60.);
    float gkE = max(gk*radMask, finL*wave);
    float gnE = max(gn*radMask, finL*wave);

    // ---- materials
    float ringR = r - uK[6].z;
    float mFrame = (1. - smoothstep(.33, .36, abs(kd)))*smoothstep(.0, .35, exS.y);
    float mLedge = smoothstep(-.33, -.37, kd)*smoothstep(-.49, -.45, kd)*smoothstep(.0, .35, exS.y);
    float mStarF = (1. - smoothstep(.38, .41, abs(sd)))*smoothstep(.0, .35, exS.x);
    float mRingB = max(1. - smoothstep(.18, .21, abs(ringR-16.95)), 1. - smoothstep(.36, .40, abs(ringR-18.78)))*smoothstep(.0, .35, exS.w);
    float mBoss = max(smoothstep(.02, -.02, bd), smoothstep(.02, -.02, bdd))*smoothstep(.0, .35, exS.z);
    float inField = smoothstep(-.46, -.56, kd)*smoothstep(.0, .4, exS.y);
    float inStar = smoothstep(-.42, -.50, sd)*smoothstep(.0, .4, exS.x);
    float inBand = smoothstep(17.14, 17.20, ringR)*smoothstep(18.37, 18.31, ringR)*smoothstep(.0, .4, exS.w);
    float chan = smoothstep(.21, .16, abs(ringR - 17.76))*inBand;

    float stn = noise2(xy*.55 + 3.1)*.6 + noise2(xy*2.3)*.4;
    vec3 ivory = vec3(.31,.265,.21)*(.80 + .32*stn);
    vec3 plate = vec3(.075,.066,.058)*(.8 + .45*stn);
    // engraved + gold-inlaid girih on the plate (folded -> 8-fold coherent)
    float gz = abs(starLines(q*.52 + vec2(.5, .5), 0.))/.52;
    float onPlate = (1. - inField) * (1. - inStar) * step(ringR, 16.8) * (1. - mFrame) * (1. - mStarF) * (1. - mBoss);
    float inl = aaL(gz, .019, pw) * onPlate;
    // ring band cartouches (64 around): engraved double arches + studs
    float ca = ang*64./TAU; float cf = fract(ca) - .5;
    float bandY = abs(ringR - 17.76);
    float cart = max(aaL(abs(abs(cf)*TAU*17.8/64. - .6), .03, pw), 0.)*step(.24, bandY)*inBand;
    float stud = aaL(length(vec2(cf*TAU*17.76/64., ringR - 17.76)), .07, pw)*inBand;
    vec3 alb = plate;
    alb = mix(alb, ivory, max(inField, inStar));
    alb = mix(alb, ivory*.70, inBand*(1. - chan));
    float mInlay = max(inl, cart*.9);

    // ---- AO (analytic, from distances to raised work)
    float ao = 1.;
    ao *= mix(.30, 1., sat(smoothstep(0., 1.6, -kd - .56)*inField + (1. - inField)));
    ao *= kd > 0. ? mix(.45, 1., smoothstep(.0, 1.1, kd - .33)) : 1.;
    ao *= mix(.45, 1., smoothstep(.0, 1.0, abs(sd) - .40));
    ao *= mix(.55, 1., smoothstep(0., .8, bd));
    ao *= mix(.6, 1., smoothstep(0., .5, bdd));
    ao *= mix(.45, 1., smoothstep(0., .8, abs(ringR - 16.95) - .19));
    ao *= mix(.55, 1., smoothstep(0., .3, abs(ringR - 17.76) - .17) + (1. - inBand));
    ao = mix(ao, 1., max(max(mFrame, mStarF), max(mRingB, mBoss))*.65);
    ao = sat(ao);

    // ---- key light soft shadow (heightfield)
    float sh = 1.;
    {
      float dd = .12;
      for (int i=0;i<5;i++){
        vec3 sp = p + n*.02 + keyL*dd;
        float hh = hMap(sp.xy);
        sh = min(sh, sat(1. - (hh - sp.z)*5./(dd + .25)));
        dd *= 2.0;
      }
      sh = sh*sh*(3. - 2.*sh);
    }

    // key light pool (a broad shaft from above) + centre calm + assembly sweep
    vec2 kd2 = rot2(xy, -alpha);
    vec2 pd = (kd2 - vec2(0., 7.5))/vec2(17., 13.);
    float keyI = uK[12].x * mix(.30, 1., exp(-dot(pd, pd))) * (1. - .35*finL);
    keyI *= 1. - calm*.65*smoothstep(10.5, 3.5, r);
    float sweep = uK[4].w;
    float swb = exp(-pow((dot(kd2, normalize(vec2(1., .55))) - sweep)/2.4, 2.)) * step(-40., sweep) * step(sweep, 40.);
    vec3 keyC = vec3(1., .84, .66)*keyI;

    vec3 V = -rd;
    vec3 H = normalize(keyL + V);
    float ndl = max(dot(n, keyL), 0.);
    float ndh = max(dot(n, H), 0.);
    float ndv = max(dot(n, V), 1e-3);
    vec3 fill = vec3(.020,.028,.050)*(.55 + .45*n.z);

    // emissive light from lit fields (area-ish light per petal) -> both stone and gold
    vec3 pc = vec3(ax*VC, -.2);
    vec3 axn = vec3(rot2(ax, side*PI*.25), 0.);
    vec3 pcn = vec3(axn.xy*VC, -.2);
    vec3 Lg = normalize(pc - p + vec3(0.,0.,.8)), Lgn = normalize(pcn - p + vec3(0.,0.,.8));
    float dk = length(pc.xy - xy), dn = length(pcn.xy - xy);
    float eK = gkE / (1. + dk*dk*.03), eN = gnE / (1. + dn*dn*.03);
    vec3 glowC = vec3(1., .50, .18);
    float eC = cLight / (1. + r*r*.03);
    vec3 Lc = normalize(vec3(-xy, 1.2));

    // ring illumination state at this angle (arc sweep)
    float a01 = fract((ang - uK[7].y)/TAU);
    float arcOn = smoothstep(uK[7].x + .003, uK[7].x - .003, a01) * step(.0005, uK[7].x);
    float arcHead = exp(-pow((a01 - uK[7].x)*TAU*17.76/1.5, 2.)) * step(.0005, uK[7].x) * step(uK[7].x, .999);
    arcHead += exp(-pow(a01*TAU*17.76/1.5, 2.)) * step(.0005, uK[7].x) * step(uK[7].x, .999)*.35;   // origin spark
    float ringLit = max(arcOn*uK[7].z*mix(resid, 1., smoothstep(dimR + 1.6, dimR - 1.6, 17.76)), finL*wave);

    // ---- surface shading
    float lod = sat(max(pw*2.2/.25, pw*3.0/max(abs(dot(n, rd)), .12)));   // footprint vs moulding size (grazing-aware)
    float rough = max(.32 - .08*mRingB, min(lod, .75));             // specular AA: widen lobes when under-resolved
    float a2r = rough*rough;
    float Dg = a2r*a2r/(PI*pow(ndh*ndh*(a2r*a2r - 1.) + 1., 2.));
    vec3 Fk = F0 + (1. - F0)*pow(1. - max(dot(H, V), 0.), 5.);
    float Gk = ndl/(ndl*(1. - a2r*.5) + a2r*.5) * ndv/(ndv*(1. - a2r*.5) + a2r*.5);
    vec3 specK = Fk*Dg*Gk/(4.*ndv*max(ndl,1e-3) + 1e-3) * ndl * sh;
    vec3 R = reflect(rd, n);
    vec3 envC = envGold(R, alpha, lod)*(.3 + .7*ao)*(.35 + .65*keyI/max(uK[12].x, .01));
    float rk = pow(sat(dot(R, Lg)), 3.), rn = pow(sat(dot(R, Lgn)), 3.), rc = pow(sat(dot(R, Lc)), 3.);
    vec3 goldCol = F0*(keyC*specK + envC + glowC*(eK*(.6*rk + .22) + eN*(.5*rn + .14))*(1.15 - .45*finL*wave) + glowC*eC*(.6*rc + .3)*.95)
                 + F0*keyC*ndl*sh*.08 + F0*fill*ao*.6;
    goldCol += F0*vec3(1.,.9,.75)*swb*(.5 + 2.2*pow(sat(dot(R, keyL)), 4.))*uK[12].w;
    vec3 stoneCol = alb*(keyC*ndl*sh + fill*ao + glowC*(eK*max(dot(n, Lg), 0.) + eN*max(dot(n, Lgn), 0.))*.75*ao
                 + glowC*eC*max(dot(n, Lc), 0.)*.75*ao)
                 + alb*vec3(1.,.9,.75)*swb*.6*uK[12].w;
    stoneCol += .035*envGold(R, alpha, lod)*ao;            // faint polish on stone
    float mGold = max(max(max(mFrame, mStarF), max(mRingB, mBoss)), max(mInlay*.38, chan*.75));
    col = mix(stoneCol, goldCol, mGold);
    col *= 1. - .25*cart*(1. - mInlay);
    col += F0*stud*(keyC*.25*sh + envC*.5);

    // ---- emissive: fields, seams, emblems, centre, ring channel, assembly lines
    float lit = min(gkE, 1.15);
    float fin = finL*wave;
    float fg = smoothstep(-.5, -2.8, kd);
    col += EMI*(.04 + .34*fg)*inField*lit*(.65 + .35*stn);
    col *= mix(1., .72, fin*(1. - mGold)*(1. - inField*.4));
    col += EMI*mLedge*lit*1.4;
    float sealK = uK[11].x;
    if (abs(float(k) - sealK) < .5) col += EMI*(mFrame*1.2 + mLedge*2.)*uK[11].w;

    // emblem line art in this petal: faint engraving always present, gold draws on along it at ignition
    gL = 0.; gG = 0.; gF = 0.; gPW = pw/ESC;
    float eK2 = (k < 4) ? E0[k] : E1[k-4];
    eK2 = max(eK2, finL*wave);
    float exP = uK[5].y;
    if (kd < -.4 && exP > .5) {
      vec2 lp = (pl - vec2(0., VC))/ESC;
      gE = 1.; emPetal(k, lp);
      float enL = gL, enG = gG, enF = gF;
      if (eK2 < 1.) { gL = 0.; gG = 0.; gF = 0.; if (eK2 > 0.) { gE = eK2; emPetal(k, lp); } }
      float fadeE = smoothstep(.88, 1., exP);
      vec3 inlay = F0*(keyC*max(ndl, .25)*sh*.45 + envC*.6);
      col = mix(col, col*.35, enG*.40*fadeE*(1. - min(lit, 1.)));          // carved groove
      col = mix(col, inlay, enL*.45*fadeE*(1. - min(lit, 1.)*.7));          // dormant gold inlay
      col += EMI*(gL*1.25 + gG*.20)*lit;
      col += vec3(1., .46, .14)*gF*1.6*lit + vec3(1., .46, .14)*enF*.06*fadeE;
    }

    // centre star: emblems & light
    if (r < 6.) {
      float cg = max(uK[8].x, finL*wave);
      vec2 cp = rot2(xy, -uK[10].w)/1.36;
      gL = 0.; gG = 0.; gF = 0.; gPW = pw/1.36;
      vec3 ce = max(uK[9].xyz, vec3(finL*wave)*step(.5, uK[9].x));
      if (inStar > .01 && (ce.x + ce.y + ce.z) > 0.) {
        emCentre(cp, ce);
        col = mix(col, col*.45, gG*.4*(1. - min(cg, 1.)));
        col += EMI*(gL*1.5 + gG*.22)*(.35 + cg);
      }
      float sg = smoothstep(-.4, -2.2, sd);
      col += EMI*inStar*(.06 + .42*sg)*cg*(.65 + .35*stn);
      col += EMI*mStarF*cg*.25;
      // engraved inner octagram on the plateau
      float io = aaL(abs(sd + 1.05), .03, pw)*inStar;
      col = mix(col, goldCol*.8 + EMI*cg*.9, io*.8);
    }
    col += EMI*cLight*.18*(1. - inStar)*smoothstep(5.8, 7.6, r)*ao;

    // ring channel light (Shariah)
    float clo = uK[7].w;
    if (clo > .001) {
      float da = min(a01, 1. - a01)*TAU*17.76;                    // metres along the ring from the closing point
      float fl = exp(-da*da/2.2)*clo;
      col += EMI*(chan*fl*12. + mRingB*fl*3.2) + vec3(1., .7, .4)*fl*inBand*.8;
    }
    col += EMI*chan*(ringLit*1.8 + arcHead*7.);
    col += EMI*mRingB*(ringLit*.22 + arcHead*.9);
    col += EMI*mBoss*(finL*wave*.7 + uK[7].z*.25*step(.999, uK[7].x));

    // finale wavefront
    col += vec3(1., .78, .5)*front*finL*1.4*(mGold*1.4 + .35);

    // assembly line-art draw-on (emissive outlines tracing the pattern before the relief extrudes)
    float lineA = uK[4].y;
    float fadeA = uK[4].z;
    if (lineA > 0. && fadeA > 0.) {
      float ad = abs(ang - PI*.5); ad = min(ad, TAU - ad); float an = ad/PI;   // 0 at top -> 1 at bottom
      float wl = .05;
      float lk = aaL(abs(kd), wl, pw);
      float ls = aaL(abs(sd), wl, pw);
      float lr = max(aaL(abs(ringR - 16.95), wl, pw), aaL(abs(ringR - 18.72), wl, pw));
      float pS = sat(lineA*3.), pK = sat(lineA*2. - .35), pR = sat(lineA*1.6 - .55);
      float vS = smoothstep(pS + .02, pS - .02, an), vK = smoothstep(pK + .02, pK - .02, an), vR = smoothstep(pR + .02, pR - .02, an);
      float tipK = exp(-pow((an - pK)*24., 2.))*step(.001, pK)*step(pK, .999);
      float tipR = exp(-pow((an - pR)*24., 2.))*step(.001, pR)*step(pR, .999);
      col += EMI*((ls*vS + lk*vK + lr*vR)*3.2 + (lk*tipK + lr*tipR)*9.)*fadeA;
    }

    // atmospheric depth
    float fogA = 1. - exp(-tHit*.0050);
    col = mix(col, hazeC, fogA);
  } else {
    // ---------------- dome or void
    vec3 oc = ro - DCN;
    float b = dot(oc, rd), c = dot(oc, oc) - DRAD*DRAD;
    float tD = -b + sqrt(max(b*b - c, 0.));
    vec3 P = ro + rd*tD;
    float cz = sat((DCN.z - P.z)/DRAD);
    float psi = acos(cz);
    vec3 voidc = vec3(.006,.009,.016);
    vec2 dv = rot2(rd.xy, -alpha);
    voidc += vec3(.004,.006,.011)*smoothstep(-.5, .9, dv.y);
    {
      float tb = (-30. - ro.z)/rd.z;
      vec2 pb = ro.xy + rd.xy*max(tb, 0.);
      float rb = length(pb);
      float tot = uK[12].y;
      voidc += vec3(.55,.34,.16)*tot*.05*exp(-max(rb - 14., 0.)/8.)*step(0., tb);
      voidc += vec3(.008,.011,.020)*(noise2(pb*.05 + vec2(uTime*.012, 0.)) - .45);
    }
    if (psi < PSI0 || tD < 0.) {
      col = voidc;
      tHit = 400.;
    } else {
      tHit = tD;
      float s = (psi - PSI0)/DPSI;
      float ti = floor(s), f = fract(s);
      float phi = atan(P.y, P.x);
      float rr = DRAD*sin(PSI0 + (ti + .5)*DPSI);
      float Nn = 8.*floor(rr*TAU/(8.*3.4));
      float u = phi*Nn/TAU + .5*mod(ti, 2.);
      float fu = fract(u) - .5;
      float tierW = DRAD*DPSI;
      float cellW = rr*TAU/Nn;
      float pwD = tD*pixA*1.3;
      float yo = (1. - f)*tierW;                     // metres from the tier's outer edge (towards the oculus)
      // tier bands alternate: khatam stars / interlaced lozenges / small arcade of pointed niches
      vec2 cp = vec2(fu*cellW, yo - tierW*.46);
      float typ = mod(ti, 3.);
      float pat, inner;
      if (typ < .5) {
        float sq = min(cellW, tierW*.78)*.36;
        float st = max(sdBox2(cp, vec2(sq)), sdBox2(rot2(cp, PI*.25), vec2(sq)));
        float st2 = max(sdBox2(cp, vec2(sq*.55)), sdBox2(rot2(cp, PI*.25), vec2(sq*.55)));
        vec2 ec = vec2((abs(fu) - .5)*cellW, cp.y);
        pat = min(min(abs(st), abs(st2)), abs(length(ec) - sq*.42));
        inner = st;
      } else if (typ < 1.5) {
        float bandH = tierW*.34;
        float lz = sdRhombus(cp, vec2(cellW*.5, bandH));
        float lz2 = sdRhombus(cp, vec2(cellW*.26, bandH*.52));
        vec2 ec = vec2((abs(fu) - .5)*cellW, cp.y);
        pat = min(min(abs(lz), abs(lz2)), abs(length(ec) - .28));
        inner = lz2;
      } else {
        float Rc = cellW*.62;
        vec2 cq = vec2(fu*cellW, yo - tierW*.46);
        float c0 = abs(length(cq) - Rc*.8);
        float c1 = abs(length(cq - vec2(sign(fu)*cellW, 0.)) - Rc*.8);
        float c2 = abs(length(cq) - Rc*.36);
        pat = min(min(c0, c1), c2);
        inner = length(cq) - Rc*.36;
      }
      // tier relief: moulded rim at the oculus side, recessed band, dark riser at the outer side
      float rimY = tierW - .45;
      float rimD = abs(yo - rimY);
      float riser = smoothstep(.6, .05, yo);
      vec3 Nsph = normalize(DCN - P);
      vec3 tPsi = normalize(vec3(cos(phi)*cz, sin(phi)*cz, sin(psi)));
      float bump = clamp((yo - rimY)/.32, -1., 1.)*smoothstep(.34, .2, rimD);
      float ribA = (fract(phi*16./TAU + .5) - .5)*TAU/16.*DRAD*sin(psi);   // metres to the nearest rib
      float ribW = .20 + .06*sin(psi);
      float rib = smoothstep(ribW + .05, ribW - .05, abs(ribA));
      vec3 Nd = normalize(Nsph + tPsi*(.85*riser*(1. - rib)) - tPsi*.6*bump*(1. - rib) + vec3(-sin(phi), cos(phi), 0.)*clamp(-ribA/ribW, -1., 1.)*rib*.7);
      float aoD = mix(1., .3, riser)*mix(1., .7, smoothstep(.5, .3, rimD)*step(yo, rimY));
      vec3 lapis = vec3(.016,.024,.050)*(.75 + .4*noise2(vec2(u*1.3, s*2.1)));
      vec3 Lr = normalize(vec3(0., 0., 2.) - P);
      float dl = length(P);
      float rosL = uK[10].z;
      vec3 lc = vec3(1., .66, .38)*rosL*900./(dl*dl + 200.);
      float ndlD = max(dot(Nd, Lr), 0.);
      // frame-relative calm: darker towards the bottom of the frame (text zone) in the finale
      float sy = gl_FragCoord.y/uRes.y;
      float lowCalm = mix(1., .14 + .86*smoothstep(.08, .44, sy), finL);
      col = lapis*(lc*ndlD*.9 + vec3(.25,.3,.45)*.05)*aoD + vec3(.004,.008,.022)*finL*aoD;
      float lineRim = aaL(rimD, .10, pwD);
      float linePat = aaL(pat, .032, pwD)*(1. - riser);
      float niche = 0.;
      vec3 gS = F0*(lc*(.18 + .5*ndlD) + .004);
      col = mix(col, gS*1.2, lineRim*.9);
      col = mix(col, gS*.75, linePat*.8*(1. - rib));
      float ribEdge = aaL(abs(abs(ribA) - ribW), .05, pwD);
      float fadeR = exp(-max(psi - PSI0, 0.)*6.0);
      col = mix(col, gS*(.25 + .55*fadeR)*(.5 + .5*max(dot(Nd, Lr), 0.)), rib*.85);
      // finale: tiers ignite outward (wave in compressed dome distance), falling off away from the oculus
      float wd = 18. + (length(P.xy) - 18.)*.42;
      float dw = smoothstep(waveR, waveR - 3., wd);
      float dfront = exp(-pow((wd - waveR + 1.5)/1.8, 2.))*step(.01, waveR);
      float fade = exp(-max(psi - PSI0, 0.)*6.0);
      col += EMI*(lineRim*1.25 + linePat*.85*(1. - rib) + ribEdge*.8 + rib*.12)*finL*dw*fade*lowCalm;
      col += vec3(1., .45, .16)*finL*dw*fade*.035*(1. - riser)*lowCalm*smoothstep(.0, -.5, inner)*(1. - niche);
      col += vec3(1., .74, .45)*dfront*finL*(max(lineRim, linePat)*2.2 + .08)*fade*lowCalm;
      col += EMI*lineRim*finL*dw*step(ti, .5)*2.2;                  // the oculus rim: a halo ring around the rosette
      col *= mix(1., lowCalm, .65);
      float fogD = 1. - exp(-tD*.0060);
      col = mix(col, voidc + vec3(.006,.009,.016), fogD);
    }
  }

  // ---------------- volumetric in-scatter from lit elements (analytic)
  {
    float T = tHit;
    vec3 sc = vec3(0);
    vec4 V4 = uK[14];
    if (V4.y > .003) {                                 // the active (most recently lit) petal
      float th = PI*.5 + V4.x*PI*.25;
      sc += V4.y*ptScatter(ro, rd, vec3(cos(th)*VC, sin(th)*VC, 1.4), T, 3.0);
    }
    if (V4.z > .003) sc += V4.z*ptScatter(ro, rd, vec3(0., 0., 2.5), T, 9.);      // whole-rosette halo
    float cg = uK[8].x*1.3;
    if (cg > .003) sc += cg*ptScatter(ro, rd, vec3(0., 0., 1.6), T, 2.4 + expR*.35);
    if (V4.w > .003) {                                 // the travelling head of the Shariah arc
      float th = uK[7].y + uK[7].x*TAU;
      sc += V4.w*ptScatter(ro, rd, vec3(cos(th)*17.76, sin(th)*17.76, 1.0), T, 2.2);
    }
    col += vec3(1., .66, .34)*sc*.030;
    // seal pulse ring in the air
    if (uK[11].z > .001) {
      float th = PI*.5 + uK[11].x*PI*.25;
      vec2 pc = vec2(cos(th), sin(th))*VC;
      float tz = (1.6 - ro.z)/rd.z;
      if (tz > 0. && tz < T) {
        vec2 pz = ro.xy + rd.xy*tz;
        float age = uK[11].y;
        float Rr = 1.2 + 9.5*(1. - exp(-age*2.2));
        float wv = .14 + .45*age;
        float dd = abs(length(pz - pc) - Rr);
        float pwz = tz*pixA;
        col += vec3(1., .56, .24)*uK[11].z*(aaL(dd, wv*.22, pwz)*.55 + exp(-dd*dd/(wv*wv))*.40 + exp(-dd/1.8)*.07);
      }
    }
    // light shafts radiating from the rosette through the haze (finale): fine radial streaks
    if (finL > .003) {
      float tq = clamp(-ro.z/rd.z, 0., T);
      vec2 pq = ro.xy + rd.xy*tq;
      float ph = atan(pq.y, pq.x) + uTime*.012;
      vec2 cph = vec2(cos(ph), sin(ph));
      float rn = noise2(cph*17. + 11.)*.55 + noise2(cph*43. + 3.)*.45;
      rn = smoothstep(.42, .95, rn);
      float rho = length(pq);
      float fall = smoothstep(18.5, 27., rho)*exp(-max(rho - 25., 0.)/26.);
      vec2 dsr = rot2(rd.xy, -alpha);
      col += vec3(1., .52, .20)*finL*rn*fall*.085*(.15 + .85*smoothstep(.10, .45, gl_FragCoord.y/uRes.y));
    }
    // finale: broad luminous haze in front of the structure
    col += vec3(1., .62, .32)*finL*.006*ptScatter(ro, rd, vec3(0., 0., 4.), T, 10.);
  }

  // ---------------- drifting motes (world-anchored planes, soft, size-clamped to pixel footprint)
  {
    vec3 mc = vec3(0);
    for (int l=0;l<5;l++){
      float fl = float(l);
      float zl = 2.2 + fl*fl*2.4 + fl*2.2;
      float tz = (zl - ro.z)/rd.z;
      if (tz < 1.2 || tz > tHit) continue;
      vec2 P = ro.xy + rd.xy*tz;
      float cs = 1.3 + fl*.55;
      P += vec2(sin(uTime*.05 + fl*1.7)*1.3, uTime*(.10 + .02*fl));
      vec2 g = P/cs; vec2 id = floor(g); vec2 f = fract(g) - .5;
      vec3 hh = hash33(vec3(id, fl*7.1));
      if (hh.x > .42) continue;
      vec2 o = (hh.yz - .5)*.6 + .08*vec2(sin(uTime*(.3 + hh.y) + hh.z*6.), cos(uTime*(.25 + hh.z*.5) + hh.y*6.));
      float d = length(f - o)*cs;
      float rad = .016 + .028*hh.y*hh.y;
      float pwm = tz*pixA*1.2;
      float rr = max(rad, pwm);
      float a = (rad*rad)/(rr*rr)*exp(-d*d/(rr*rr)*1.6);
      float near = smoothstep(1.2, 4., tz);
      float lr = uK[12].y*.08 + uK[8].x*.3/(1. + dot(P,P)*.01) + finL*.8;
      mc += a*near*(vec3(.30,.36,.50)*.22 + vec3(1.,.74,.45)*lr)*(.4 + 1.2*hh.z);
    }
    col += mc*uK[12].z;
  }
  float syF = gl_FragCoord.y/uRes.y;
  col *= 1. - uK[15].x*smoothstep(.40, .05, syF);
  fragColor = vec4(max(col, 0.), 1.);
}`;

// ===================================================================== JS timeline
const S = 118.60, E = 166.00;
const IGN = [126.47, 131.18, 134.50, 136.98, 140.58, 143.04];
const SEAL = [127.90, 132.50, 135.70, 139.14, 141.70, 144.26];
const RING_CLOSE = 148.55;
const DEG = Math.PI / 180;

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const sm = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const smr = (t, a, b) => sm((t - a) / (b - a));
const eio = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const eo = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const eoq = (x) => 1 - Math.pow(1 - clamp01(x), 2);
const lerp = (a, b, x) => a + (b - a) * x;
function pulse(t, t0, a, d) { if (t < t0) return 0; const x = t - t0; return x < a ? sm(x / a) : Math.exp(-(x - a) / d); }
const EASE = { io: eio, o: eo, s: sm, l: (x) => clamp01(x) };

// camera keyframes in the dial frame. a = dial angle (deg); F = focus on the rosette plane (dial frame);
// D distance; yaw/pitch view offset (deg); fov = EFFECTIVE vertical fov (deg)
const CK = [];
function key(t, o) { CK.push({ t, ...o }); }
const P1 = { fx: 0, fy: 9.3, D: 23.5, pitch: -10, fov: 38 };
key(118.60, { a: -26, fx: 0, fy: 0.3, D: 40, yaw: 3, pitch: -5, fov: 42 });
key(122.70, { a: -3, fx: 0, fy: 0.25, D: 60, yaw: 11, pitch: -7, fov: 40, e: 'o' });
key(124.30, { a: 0, fx: 0, fy: 0.25, D: 58.2, yaw: 11.5, pitch: -7.5, fov: 40, e: 's' });
for (let i = 0; i < 6; i++) {
  const yaw = i % 2 ? 4.5 : 7.5;
  // arrive (dial turn lands just after the ignition), then a gentle creep until the seal pulse
  key(IGN[i] + 0.30, { a: 45 * i, ...P1, yaw, e: 's', turn: i > 0 });
  key(SEAL[i] + 0.08, { a: 45 * i + 1.0, ...P1, D: P1.D - 0.8, yaw: yaw - 0.5, e: 's' });
}
key(148.30, { a: 270, fx: 0, fy: 0.3, D: 61, yaw: 10, pitch: -7, fov: 40, e: 'io' });
key(150.10, { a: 270.8, fx: 0, fy: 0.25, D: 60, yaw: 10.3, pitch: -7.2, fov: 40, e: 'l' });
key(156.30, { a: 271.5, fx: 0, fy: -1.6, D: 19.5, yaw: 5, pitch: -6, fov: 38, e: 'io' });
key(159.75, { a: 271.8, fx: 0, fy: -1.6, D: 18.3, yaw: 4.6, pitch: -5.8, fov: 38, e: 'l' });
key(161.75, { a: 272.5, fx: 0, fy: -2.4, D: 25.5, yaw: 4.8, pitch: -6, fov: 39, e: 'io' });
key(164.60, { a: 282, fx: 0, fy: -10.5, D: 62, yaw: 7, pitch: -11, fov: 54, e: 'io' });
key(166.00, { a: 285, fx: 0, fy: -11.2, D: 65, yaw: 7.5, pitch: -12, fov: 55, e: 'l' });

function camAt(t) {
  let i = 0;
  while (i < CK.length - 2 && t >= CK[i + 1].t) i++;
  const A = CK[i], B = CK[i + 1];
  const x = clamp01((t - A.t) / (B.t - A.t));
  const ef = EASE[B.e || 'io'](x);
  const o = {};
  for (const k of ['a', 'fx', 'fy', 'D', 'yaw', 'pitch', 'fov']) o[k] = lerp(A[k], B[k], ef);
  if (B.turn) o.D += 2.6 * Math.sin(Math.PI * ef);          // weight of the dial turn: ease back, then in
  return o;
}

function camera(t) {
  const c = camAt(t);
  // organic drift (<= ~0.3 deg)
  const dy = 0.22 * Math.sin(t * 0.31 + 1.3) + 0.08 * Math.sin(t * 0.77);
  const dp = 0.18 * Math.sin(t * 0.27 + 0.4) + 0.07 * Math.sin(t * 0.61 + 2.);
  const dr = 0.15 * Math.sin(t * 0.23 + 2.2);
  const yaw = (c.yaw + dy) * DEG, pitch = (c.pitch + dp) * DEG, al = c.a * DEG;
  const fd = [c.fx, c.fy, 0];
  const pd = [fd[0] + c.D * Math.sin(yaw) * Math.cos(pitch), fd[1] + c.D * Math.sin(pitch), c.D * Math.cos(yaw) * Math.cos(pitch)];
  const R = (v) => [v[0] * Math.cos(al) - v[1] * Math.sin(al), v[0] * Math.sin(al) + v[1] * Math.cos(al), v[2]];
  const fovNom = 2 * Math.atan(2 * Math.tan(c.fov * DEG / 2)) / DEG;
  return { pos: R(pd), tgt: R(fd), roll: -al + dr * DEG, fov: fovNom, alpha: al };
}

function petalGlow(t, k) {
  if (k < 6) {
    const T = IGN[k];
    if (t < T - 0.1) return 0;
    const ig = smr(t, T - 0.05, T + 0.55);
    const fl = pulse(t, T + 0.05, 0.3, 0.7) * 0.55;
    let lvl = 1.0;
    if (k < 5) lvl = lerp(1.0, 0.46, smr(t, IGN[k + 1] - 0.2, IGN[k + 1] + 0.9));
    else lvl = lerp(1.0, 0.62, smr(t, 145.2, 146.6));
    const seal = pulse(t, SEAL[k], 0.12, 0.5) * 0.35;
    // every sphere: all petals swell when the ring closes
    const close = smr(t, RING_CLOSE - 0.1, RING_CLOSE + 0.6) * 0.30 + pulse(t, RING_CLOSE, 0.1, 0.6) * 0.5;
    return ig * (lvl + close) + fl + seal;
  }
  const T = RING_CLOSE - 0.05 + (k - 6) * 0.14;
  return smr(t, T, T + 0.55) * 0.92 + pulse(t, T + 0.1, 0.2, 0.6) * 0.55;
}
function emblemDraw(t, k) {
  if (k < 6) return smr(t, IGN[k] - 0.06, IGN[k] + 0.62) * 0.999 + (t > IGN[k] + 0.62 ? 0.001 : 0);
  const T = RING_CLOSE - 0.05 + (k - 6) * 0.14;
  return clamp01((t - T) / 0.7);
}

export const SCENES = [{
  id: 'e6_dastoor', start: S, end: E, rs: 0.75, frag: FRAG,
  update(t) {
    const cam = camera(t);
    const g = [], e = [];
    for (let k = 0; k < 8; k++) { g.push(petalGlow(t, k)); e.push(emblemDraw(t, k)); }
    // ---- assembly (118.6 – 120.4)
    const lineA = clamp01((t - 118.42) / 1.4);
    const lineFade = 1 - smr(t, 120.0, 121.4);
    const exStar = eo((t - 118.85) / 0.75), exPet = eio((t - 119.05) / 1.0), exBoss = eo((t - 119.45) / 0.6), exRing = eio((t - 119.35) / 1.05);
    const petRot = -(1 - exPet) * 0.55, starRot = (1 - exStar) * 0.4;
    const slide = (1 - exPet) * 3.2, ringDrop = (1 - exRing) * 2.2;
    const sweep = lerp(-34, 34, clamp01((t - 119.55) / 1.25));
    const sweepI = sm((t - 119.5) / 0.3) * (1 - sm((t - 120.6) / 0.3));
    // ---- centre & contraction
    const calm = smr(t, 120.0, 120.6) * (1 - smr(t, 125.6, 126.4));
    let cg = 0;
    cg += 0.10 * smr(t, 119.2, 120.2) * (1 - calm);                            // faint star lit after assembly
    cg = Math.max(cg, 0.85 * smr(t, 149.6, 151.2));                            // centre stays lit (contraction)
    cg += 0.25 * smr(t, 154.3, 156.9);
    cg += 1.05 * smr(t, 158.55, 159.25) - 0.25 * smr(t, 159.6, 160.6);         // strong glow ("certainly a part")
    cg += 0.3 * smr(t, 159.78, 161.0);
    const dimR = lerp(30, 5.6, eio((t - 150.9) / 1.6));
    const resid = 0.11;
    const expR = lerp(5.4, 11.5, eio((t - 159.78) / 1.22));
    const ce = [clamp01((t - 154.48) / 0.6), clamp01((t - 154.80) / 0.55), clamp01((t - 156.42) / 0.6)];
    // ---- ring arc (closes exactly at 148.55)
    const arc = eio((t - 146.15) / (RING_CLOSE - 146.15));
    const ringLvl = smr(t, 146.1, 146.4) * (0.85 + 0.6 * pulse(t, RING_CLOSE, 0.08, 0.7));
    const arcStart = (270 + 90) * DEG;        // screen top at the final dial angle (270deg) -> world angle 0 + 90
    // ---- finale
    const waveR = t < 161.83 ? 0 : 46 * eoq((t - 161.83) / 1.05);
    const finL = smr(t, 161.80, 162.1) * (1 + 0.18 * pulse(t, 161.83, 0.25, 0.9));
    // ---- seal pulse (most recent)
    let si = -1;
    for (let i = 0; i < 6; i++) if (t >= SEAL[i] - 0.02 && t < SEAL[i] + 1.9) si = i;
    const sAge = si >= 0 ? Math.max(0, t - SEAL[si]) : 0;
    const sAmp = si >= 0 ? sm(sAge / 0.12) * Math.pow(1 - clamp01(sAge / 1.9), 2) : 0;
    // ---- haze sources: active petal, whole-rosette halo, arc head
    let act = 0, actG = 0;
    for (let i = 0; i < 6; i++) if (t >= IGN[i] - 0.1) act = i;
    if (t < 145.5) actG = g[act] * 0.9;
    let gsum = 0; for (let k = 0; k < 8; k++) gsum += g[k];
    const ring01 = smr(t, 146.1, 146.4);
    const dimAll = 1 - 0.75 * smr(t, 150.9, 152.5);
    const haloG = (gsum * 0.22 + ring01 * 0.8) * dimAll + finL * 4.0;
    const arcHeadG = (arc > 0.001 && arc < 0.999) ? 1.6 : 3.2 * pulse(t, RING_CLOSE, 0.05, 0.55);
    // ---- lower-third calm (graduated) while text sits there
    const lowZ = 0.30 * smr(t, 120.2, 121.0) * (1 - smr(t, 125.3, 125.9)) + 0.45 * smr(t, 125.9, 126.6) * (1 - smr(t, 165.2, 165.8))
      + 0.15 * smr(t, 153.8, 154.6) * (1 - smr(t, 161.4, 162.2));
    // ---- global light levels
    let tot = 0; for (let k = 0; k < 8; k++) tot += g[k];
    tot = tot / 4 + cg + ringLvl * 0.5 + finL * 3;
    const keyI = 1.4 * smr(t, 118.7, 119.6) + 0.35 * (1 - smr(t, 118.6, 119.4));
    const domeL = 0.06 + 0.04 * tot + 0.9 * finL;
    const motes = 0.6 + 0.4 * smr(t, 125, 127);
    // ---- grade
    const flash = 1.15 * sm((t - 165.35) / 0.65);
    const grade = {
      exposure: 1.0 + 0.35 * sm((t - 165.4) / 0.6),
      bloom: 0.75 + 0.35 * finL + 0.3 * sm((t - 165.4) / 0.6),
      threshold: 1.0,
      vignette: 0.6 - 0.15 * finL,
      sat: 1.0 + 0.08 * finL,
      flash,
      highTint: [1.06, 1.0, 0.9],
      gain: [1, 1 - 0.03 * sm((t - 165.4) / 0.6), 1 - 0.10 * sm((t - 165.4) / 0.6)],
    };
    return {
      cam: { pos: cam.pos, tgt: cam.tgt, fov: cam.fov, roll: cam.roll },
      k: [
        [g[0], g[1], g[2], g[3]], [g[4], g[5], g[6], g[7]],
        [e[0], e[1], e[2], e[3]], [e[4], e[5], e[6], e[7]],
        [cam.alpha, lineA, lineFade, sweep],
        [exStar, exPet, exBoss, exRing],
        [petRot, slide, ringDrop, starRot],
        [arc, arcStart, ringLvl, pulse(t, RING_CLOSE, 0.06, 0.55)],
        [cg, calm, dimR, resid],
        [ce[0], ce[1], ce[2], expR],
        [waveR, finL, domeL, 270 * DEG],
        [si, sAge, sAmp, si >= 0 ? pulse(t, SEAL[si], 0.1, 0.5) : 0],
        [keyI, tot, motes, sweepI],
        [Math.cos(petRot), Math.sin(petRot), Math.cos(starRot), Math.sin(starRot)],
        [act, actG, haloG, arcHeadG],
        [lowZ, 0, 0, 0],
      ],
      grade,
    };
  },
}];

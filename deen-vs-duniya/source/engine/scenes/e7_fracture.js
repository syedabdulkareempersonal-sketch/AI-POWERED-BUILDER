// E7 FRACTURE — the Ummah's unity (a gigantic inlaid 8-fold star floor) cracks open into the void (khala).
// Film window 21.80 – 33.70 s.  World: ground top surface at y=0, the fault runs along +z through the origin.
// Half A occupies x < fault(z) - sep/2, half B occupies x > fault(z) + sep/2. Moon from +x, high.
//
// uK[0] = (yaw, pitch, roll, sep)                camera angles (rad) + chasm separation (m)
// uK[1] = (pulseR, pulseAmp, lineGlow, crackClk) warm unity pulse radius/amp, inlay glow level, t-23.16
// uK[2] = (lipHeat, voidDeep, puff, debris)      hot fracture faces, darkness swell, dust puff, falling stones amount
// uK[3] = (lowerCalm, mist, impactT, motes)      text-zone calming, ground mist, time since impact, dust motes amount

const FRAG = `
#define SEP uK[0].w
const vec3 MOONC = vec3(.50,.63,.92);
const vec3 VOIDC = vec3(.006,.009,.016);
const vec3 GOLD  = vec3(1.,.72,.38);
const vec3 HOT   = vec3(1.,.40,.10);
const float MOONI = .33;
vec3 LDIR;
float gF0;
float gPix;   // radians per pixel

// ---------- camera (yaw/pitch/roll; safe for straight-down views)
vec3 camRay2(vec2 fc, out vec3 ro){
  vec2 uv = (fc - .5*uRes)/uRes.y;
  float yaw = uK[0].x, pit = uK[0].y, rl = uK[0].z;
  vec3 fw = vec3(cos(pit)*sin(yaw), sin(pit), cos(pit)*cos(yaw));
  vec3 up = vec3(-sin(pit)*sin(yaw), cos(pit), -sin(pit)*cos(yaw));
  vec3 rt = cross(fw, up);
  float c = cos(rl), s = sin(rl);
  vec3 rt2 = rt*c + up*s; vec3 up2 = up*c - rt*s;
  float f = .5/tan(radians(uFov)*.5);      // true vertical field of view
  ro = uCamPos;
  return normalize(uv.x*rt2 + uv.y*up2 + f*fw);
}

// ---------- 1D jagged noise for fractures
float lnz(float x){ float i = floor(x); float f = x - i; f = mix(f, f*f*(3.-2.*f), .35);
  return mix(hash11(i*1.731+.37), hash11((i+1.)*1.731+.37), f)*2. - 1.; }
float faultRaw(float z){
  return 7.0*lnz(z/52.+11.3) + 2.6*lnz(z/16.+4.1) + .9*lnz(z/5.1+7.9) + .32*lnz(z/1.7+2.3);
}
float fault(float z){ return faultRaw(z) - gF0; }
float snz(float x){ float i = floor(x); float f = x - i; f = f*f*(3.-2.*f); return mix(hash11(i*1.731+.37), hash11((i+1.)*1.731+.37), f)*2. - 1.; }
float faultC(float z){ return 7.0*lnz(z/52.+11.3) + 2.6*lnz(z/16.+4.1) + .9*lnz(z/5.1+7.9) - gF0; }   // |error| <= .32
float fbm3o(vec2 p){ return .5*noise2(p) + .25*noise2(p*2.03 + 1.7) + .125*noise2(p*4.01 + 3.1); }
// planar-faceted 2D noise (triangulated value noise) in [0,1]
float facet(vec2 p){
  vec2 i = floor(p), f = fract(p);
  float a = hash12(i), b = hash12(i+vec2(1,0)), c = hash12(i+vec2(0,1)), d = hash12(i+vec2(1,1));
  return f.x > f.y ? a + (b-a)*f.x + (d-b)*f.y : a + (d-c)*f.x + (c-a)*f.y;
}

// ---------- star geometry helpers
vec2 fold16(vec2 p){ // fold to wedge [0, 22.5deg]
  p = abs(p); if (p.y > p.x) p = p.yx;
  const vec2 n = vec2(-.38268343, .92387953);
  float d = dot(p, n); if (d > 0.) p -= 2.*d*n;
  return p;
}
vec2 fold32(vec2 p){ // fold to wedge [0, 11.25deg]
  p = fold16(p);
  const vec2 n = vec2(-.19509032, .98078528);
  float d = dot(p, n); if (d > 0.) p -= 2.*d*n;
  return p;
}
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p-a, ba = b-a; float h = sat(dot(pa,ba)/dot(ba,ba)); return length(pa - ba*h); }
const vec2 D225 = vec2(.92387953, .38268343);
const vec2 D1125 = vec2(.98078528, .19509032);

// field: star-and-cross tiling, 8-fold stars at cell centres. returns distance (m)
const float CELL = 26.;
float patField(vec2 q){
  vec2 c = fract(q/CELL) - .5;
  vec2 f = fold16(c);
  float d = sdSeg(f, vec2(.5, 0.), D225*.3827);                 // {8/2} star, tips touching
  d = min(d, sdSeg(f, D225*.30, vec2(.30*.5412, 0.)));          // inner {8/3}, rotated 22.5
  d = min(d, sdSeg(f, D225*.3827, D225*.30));                   // ties
  d = min(d, abs(length(c) - .065));
  vec2 cc = fold16(.5 - abs(c));                                // cross ornament at the corner
  d = min(d, sdSeg(cc, vec2(.12, 0.), D225*.12*.7654));
  return d*CELL;
}
// central rosette (16-fold) radius RM metres
const float RM = 50.;
float patMedallion(vec2 q, out float wmul){
  vec2 f = fold32(q);
  float r = length(q);
  vec2 f8 = fold16(q);
  float d = sdSeg(f8, vec2(8.2, 0.), D225*8.2*.5412);           // core {8/3}
  d = min(d, abs(r - 2.6));
  d = min(d, abs(r - 14.6));
  d = min(d, sdSeg(f, vec2(27.7, 0.), D1125*27.7*.6888));        // {16/6} star
  d = min(d, sdSeg(f, vec2(27.7, 0.), D1125*39.7));              // petals
  d = min(d, sdSeg(f, D1125*39.7, vec2(45.9, 0.)));              // outer points
  float ds = sdSeg(f, D1125*27.7*.6888, D1125*39.7);             // separators (thinner)
  float dr = min(abs(r - RM + 1.8), abs(r - RM));
  wmul = 1.;
  if (ds < d) wmul = .7;
  d = min(d, ds);
  if (dr < d) wmul = 1.15;
  return min(d, dr);
}
// combined inlay pattern distance (m); hw = half width
float pattern(vec2 q, out float hw){
  float r = length(q);
  float wm;
  float dm = patMedallion(q, wm);
  if (r < RM + .9) { hw = .34*wm; return dm; }
  float df = patField(q);
  df = max(df, RM + 1.6 - r);
  // eight monumental avenues radiating from the rosette (double strap lines, field cleared between)
  vec2 fa = fold16(q);
  const float AW = 3.2;
  df = max(df, AW + 1.2 - fa.y);
  float dav = max(abs(fa.y - AW), RM - r);
  float dav2 = max(abs(fa.y - AW + 1.1), RM - r);
  hw = .27;
  float dr = abs(r - RM);
  if (dr < df) hw = .34*1.15;
  float d = min(df, dr);
  if (dav < d) { d = dav; hw = .34; }
  if (dav2 < d) { d = dav2; hw = .18; }
  return d;
}

// ---------- crack network (half-local, pre-split coords). returns (dist m, arrival s after 23.16, width scale)
const float VF = 260.;
const float VB = 150.;
// Each crack is a segment along its own coordinate u in [0,len] whose front races at speed v from time ta0.
// Only the part behind the front exists. Glow is accumulated over all active cracks using true segment distance.
// returns (distance to nearest active crack, arrival time there, width there, accumulated glow)
vec4 gCk;
float gClk;
float crackHeat(float tau){ return 11.*exp(-tau/.07) + 2.2*exp(-tau/.35) + .45*exp(-tau/1.8); }
// blackbody-ish ramp: deep red when cooling, orange when hot, white-gold at the racing tip
vec3 heatCol(float h){ return h*mix(mix(vec3(.9,.12,.02), vec3(1.,.38,.08), sat(h/1.5)), vec3(1.,.7,.42), sat((h - 2.)/7.)); }
void addCrack(float d, float u, float ta0, float v, float len, float w0, float tp){
  float uf = (gClk - ta0)*v;
  if (uf <= 0.) return;
  float ue = min(len, uf);
  float uc = clamp(u, 0., ue);
  float de = length(vec2(d, u - uc));
  if (de > 30.) return;
  float ta = ta0 + uc/v;
  float tau = gClk - ta;
  float w = w0*(tp + (1. - tp)*sqrt(sat(1. - uc/len)));
  float ww = w*(.1 + .42*sat(tau/.22));
  gCk.w += crackHeat(tau)*(.45*exp(-de/(ww + .35)) + .035*exp(-de/4.5))*(w0 > 1.2 ? 1.1 : .85);
  if (de - ww < gCk.x - gCk.z*.3) gCk.xyz = vec3(de, ta, w);
}
vec4 crackField(vec2 q, float fzq, float clk){
  gClk = clk;
  gCk = vec4(1e3, 0., 0., 0.);
  if (clk <= 0.) return gCk;
  // main fault, racing both ways from the centre
  addCrack(abs(q.x - fzq), abs(q.y), 0., VF, 1e4, 1.6, 1.);
  // branches spawned along the fault, racing outward
  float sgn = q.x >= fzq ? 1. : -1.;
  float dir = q.y >= 0. ? 1. : -1.;
  const float LB = 22.;
  float jc = floor(q.y/LB);
  for (int k=-1;k<3;k++){
    float j = jc - dir*float(k);
    vec2 hh = hash22(vec2(j*1.13 + 4.1, sgn*7.31 + 3.3));
    float h3 = hash12(vec2(j*1.7 + .3, sgn*3.1 + 9.));
    if (h3 > .76) continue;
    float zj = (j + .08 + .84*hh.x)*LB;
    float dirj = zj >= 0. ? 1. : -1.;
    float fzj = fault(zj);
    float u = sgn*(q.x - fzj);
    if (u < -20.) continue;
    float tb = dirj*(.05 + .85*h3*h3);
    float len = min(22. + 120.*hh.y*hh.y + 20.*h3, 38./abs(tb));
    float uu = max(u, 0.);
    float ja = min(1., uu/6.);
    float zb = zj + tb*uu + (1.5*lnz(uu/7. + j*3.3) + .5*lnz(uu/2.2 + j*1.9) + .15*lnz(uu/.7 + j))*ja;
    float d = abs(q.y - zb)*inversesqrt(1. + tb*tb);
    float ta0 = abs(zj)/VF;
    addCrack(d, u, ta0, VB, len, 1., .3);
    // sub-branch
    float uf = len*(.25 + .35*hh.x);
    if (u > uf - 20.) {
      float tb2 = tb + (hh.y > .5 ? .7 : -.6)*dirj;
      float len2 = min(16. + 45.*h3, max(40. - abs(tb*uf), 4.)/max(abs(tb2), .05));
      float zf = zj + tb*uf + (1.5*lnz(uf/7. + j*3.3) + .5*lnz(uf/2.2 + j*1.9) + .15*lnz(uf/.7 + j));
      float u2 = u - uf;
      float uu2 = max(u2, 0.);
      float zs = zf + tb2*uu2 + (1.1*lnz(u/5. + j*2.1 + 5.) + .3*lnz(u/1.3 + j*.7))*min(1., uu2/5.);
      float d2 = abs(q.y - zs)*inversesqrt(1. + tb2*tb2);
      addCrack(d2, u2, ta0 + uf/VB, VB*.9, len2, .75, .33);
    }
  }
  // the rosette core shatters radially (own + nearest neighbouring sector)
  float r = length(q) + 1e-3;
  if (r < 60.) {
    float th = atan(q.y, q.x);
    const float NS = 7.;
    float seg = TAU/NS;
    float sf = (th + PI)/seg;
    float s0 = floor(sf);
    float s1 = fract(sf) > .5 ? s0 + 1. : s0 - 1.;
    for (int m=0;m<2;m++){
      float si = m == 0 ? s0 : s1;
      float sw = mod(si + NS, NS);
      float h1 = hash11(sw*3.71 + .5), h2 = hash11(sw*7.13 + 1.9);
      float thc = -PI + (si + .5 + (h1 - .5)*.4)*seg;
      float J = (1.2*lnz(r/6. + sw*7.3) + .4*lnz(r/2. + sw*3.1))*min(1., r/14.);
      float dm = abs(r*(th - thc) - J);
      float r1 = 18. + 22.*h2;
      addCrack(dm, r - 1.5, .02, 110., r1 - 1.5, .85, .3);
    }
  }
  return gCk;
}

// ---------- chasm walls
float gLod = 0.;   // metres per pixel at the current march distance

float wallWc(float y, float z, float side){
  float dpt = -y;
  return smoothstep(0., 3., dpt)*(2.6*snz(z/38. + side*17.3 + 9.)*sat(dpt/25.) + 1.33);
}
float wallW(float y, float z, float side){
  float dpt = -y;
  float k = smoothstep(0., 3., dpt);
  float sd = side*17.3;
  float yy = dpt + 3.*snz(z/45. + sd) + 1.2*snz(z/13. + sd + 3.);
  const float L = 5.2;
  float li = floor(yy/L); float lf = yy/L - li;
  float hA = hash11(li*3.17 + sd);
  float lw = .16 + sat(gLod*1.5/L);
  float ledge = (.2 + hA*1.9) * smoothstep(0., lw, lf) * (1. - smoothstep(.45, 1., lf));
  float fac = 2.*facet(vec2(z*.11 + dpt*.03, dpt*.075) + sd) + .7*facet(vec2(z*.37, dpt*.26) + sd + 5.);
  float big = 2.6*snz(z/38. + sd + 9.)*sat(dpt/25.);
  return k*(ledge + fac + big - .6);
}
float wallX(float y, float z, float side, float fz){
  return side < .5 ? fz - SEP*.5 + wallW(y, z, 0.) : fz + SEP*.5 - wallW(y, z, 1.);
}
float moonVis(vec3 p){ // analytic lip shadow for points in the gap below y=0
  if (p.y >= 0.) return 1.;
  float k = -p.y/LDIR.y;
  vec3 q = p + LDIR*k;
  float fz = fault(q.z);
  float pen = .25 + k*.012;
  return smoothstep(-pen, pen, q.x - (fz - SEP*.5)) * smoothstep(-pen, pen, (fz + SEP*.5) - q.x);
}

// ---------- sky
vec3 skyCol(vec3 rd){
  float h = rd.y;
  vec3 c = mix(vec3(.016,.022,.038), vec3(.004,.007,.015), sat(h*1.6));
  float m = max(dot(rd, LDIR), 0.);
  c += MOONC*(pow(m, 24.)*.05 + pow(m, 4.)*.015);
  c += vec3(.016,.021,.034)*exp(-abs(h)*9.);
  return c;
}

float ggx(vec3 n, vec3 v, vec3 l, float rough){
  vec3 h = normalize(v + l);
  float a = rough*rough, a2 = a*a;
  float nh = max(dot(n,h), 0.), nl = max(dot(n,l), 0.), nv = max(dot(n,v), 1e-3);
  float dd = nh*nh*(a2 - 1.) + 1.;
  float D = a2/(PI*dd*dd);
  float k = a*.5;
  float G = nl/(nl*(1.-k)+k) * nv/(nv*(1.-k)+k);
  return D*G/(4.*nv);
}
// box-filtered line coverage: distance d>=0 to line centre, half width hw, pixel footprint fp
float lineCov(float d, float hw, float fp){
  return sat((min(d + fp*.5, hw) - max(d - fp*.5, -hw))/fp);
}

// ---------- ground (top surface of one half)
vec3 shadeGround(vec3 p, vec3 rd, float side, float fp, out float glowOut){
  float sgn = side < .5 ? 1. : -1.;
  vec2 q = p.xz + vec2(sgn*SEP*.5, 0.);
  vec3 n = vec3(0,1,0);
  float crackClk = uK[1].w;

  // loose slabs near cracks (tilt + drop)
  const float S = 3.;
  vec2 sid = floor(q/S);
  vec2 sc = (sid + .5)*S;
  float hs = hash12(sid + 17.3);
  float crev = 0.; float crevLit = 0.; float slabAO = 1.;
  vec4 ck = crackField(q, fault(q.y), crackClk);
  bool moved = false;
  if (hs < .3 && crackClk > 0. && ck.x < 6.) {
    vec4 cs = crackField(sc, fault(sc.y), crackClk);
    if (cs.x < 1.9*cs.z + .5) {
      float k = easeOut((crackClk - cs.y - .04)/.5);
      if (k > 0.) {
        vec2 hh = hash22(sid + 3.1);
        // hinged on one edge (most) or dropped flat
        float hi = floor(hs/.3*4.);
        vec2 hd = hi < 1. ? vec2(1,0) : hi < 2. ? vec2(-1,0) : hi < 3. ? vec2(0,1) : vec2(0,-1);
        bool hinged = hh.x > .3;
        float ang = k*(hinged ? .1 + .22*hh.y : .03*hh.y);
        float drop = hinged ? 0. : k*(.3 + .6*hh.y);
        vec3 nn = normalize(vec3(-hd.x*sin(ang), cos(ang), -hd.y*sin(ang)));
        vec3 P0 = vec3(sc.x - sgn*SEP*.5 + (hinged ? hd.x*S*.5 : 0.), -drop, sc.y + (hinged ? hd.y*S*.5 : 0.));
        float tt = dot(P0 - uCamPos, nn)/min(dot(rd, nn), -1e-4);
        vec3 hp = uCamPos + rd*tt;
        vec2 loc = hp.xz - vec2(sc.x - sgn*SEP*.5, sc.y);
        float edge = max(abs(loc.x), abs(loc.y)) - (S*.5 - .05);
        float fp2 = tt*gPix/max(abs(rd.y), .1);
        float inside = sat(-edge/fp2 + .5);
        // crevice wall seen: which side of the hole faces the moon
        vec2 lp = p.xz - vec2(sc.x - sgn*SEP*.5, sc.y);
        vec2 wn = abs(lp.x) > abs(lp.y) ? vec2(-sign(lp.x), 0.) : vec2(0., -sign(lp.y));
        crevLit = sat(dot(wn, normalize(LDIR.xz))*1.3);
        crev = 1. - inside;
        if (inside > 0.) {
          // the neighbouring floor shadows part of the sunken slab
          vec2 sh = loc + LDIR.xz*max(-hp.y, 0.)/LDIR.y;
          float shd = sat((max(abs(sh.x), abs(sh.y)) - S*.5)/fp2 + .5);
          p = hp; q = p.xz + vec2(sgn*SEP*.5, 0.); n = nn; moved = true;
          slabAO = (.75 + .25*(1. - k))*(1. - .85*shd);
        }
      }
    }
  }

  // stone
  vec2 sid2 = floor(q/S);
  vec2 sf = abs(fract(q/S) - .5)*S;
  float seam = lineCov(min(S*.5 - sf.x, S*.5 - sf.y), .03, fp);
  float lod1 = sat(1. - fp/(S*.3));
  float var = (hash12(sid2) - .5)*.26*lod1;
  float gr = fbm3o(q*.022 + 3.)*1.1 + .05 + noise2(q*.29)*.35*sat(1. - fp/2.) + noise2(q*2.1)*.2*sat(1. - fp/.3);
  vec3 alb = vec3(.62,.55,.45)*(.62 + var + (gr - .65)*.55);
  alb *= mix(vec3(1.), vec3(.9,.95,1.05), hash12(sid2 + 5.7)*lod1);
  alb *= 1. - seam*.6;

  // inlay pattern
  float hw;
  float dl = pattern(q, hw);
  float brass = lineCov(dl, hw, fp);
  float groove = lineCov(dl, hw + .09, fp) - brass;
  alb *= 1. - groove*.65;

  // cracks here
  if (moved) ck = crackField(q, fault(q.y), crackClk);
  float tau = ck.x < 999. ? crackClk - ck.y : -1.;
  float wcr = 0.;
  float heat = 0.;
  if (tau > 0.) {
    wcr = ck.z*(.1 + .42*sat(tau/.22))*(.55 + .6*noise2(q*.8));
    heat = crackHeat(tau)*(ck.z > 1.2 ? 1.1 : .85);
  }
  float ccov = tau > 0. ? lineCov(ck.x, wcr, fp) : 0.;
  // a crack interrupts the brass strip
  brass *= 1. - sat(ccov*1.5);

  // lighting
  vec3 v = -rd;
  float nl = max(dot(n, LDIR), 0.);
  vec3 amb = vec3(.009,.012,.022);
  vec3 col = alb*(MOONC*MOONI*nl + amb)*slabAO;
  col += MOONC*MOONI*nl*ggx(n, v, LDIR, .42)*.09*slabAO;
  // brass: metallic sheen + warm emission
  vec3 bcol = GOLD*.45*(MOONC*MOONI*nl*.3 + amb) + GOLD*MOONC*MOONI*nl*ggx(n, v, LDIR, .3)*.9;
  float r = length(q);
  float pulse = uK[1].y*exp(-pow((r - uK[1].x)/13., 2.));
  float base = uK[1].z*(r < RM + 1. ? 1.4 : 1.)*(.4 + .6*exp(-r/130.));
  float glow = base*(.85 + .15*noise2(q*.05 + uTime*.15)) + pulse*2.6;
  glow *= 1. - .5*uK[3].x*sat(1. - gl_FragCoord.y/(uRes.y*.4));
  bcol += GOLD*glow;
  col = mix(col, bcol*slabAO, brass);
  col += alb*GOLD*(base*exp(-dl/1.6)*.45 + pulse*exp(-dl/.8)*.5)*(1. - brass);
  glowOut = glow;

  // cracks: dark fissure with hot glowing interior + rim
  if (tau > 0.) {
    vec3 inner = alb*amb*2. + alb*MOONC*MOONI*.05 + heatCol(heat*1.25) + vec3(1.,.85,.6)*8.*exp(-tau/.05);
    col = mix(col, inner, ccov);
  }
  col += heatCol(ck.w)*(1. - ccov);
  // crevices around sunken slabs
  vec3 crevCol = alb*(MOONC*MOONI*.8*crevLit + amb*.5)*.7;
  col = mix(col, crevCol, crev);
  return col;
}

// ---------- chasm wall shading
vec3 shadeWall(vec3 p, float side, vec3 rd){
  float fz = fault(p.z);
  float e = .12;
  float x0 = wallX(p.y, p.z, side, fz);
  float xy = wallX(p.y + e, p.z, side, fz);
  float xz = wallX(p.y, p.z + e, side, fault(p.z + e));
  vec3 n = side < .5 ? normalize(vec3(1., -(xy - x0)/e, -(xz - x0)/e)) : normalize(vec3(-1., (xy - x0)/e, (xz - x0)/e));
  float dpt = -p.y;
  float sd = side*17.3;
  {
    // fine faceted rock bump (fades with distance)
    float fpw = length(p - uCamPos)*gPix/max(abs(dot(n, rd)), .2);
    float bk = sat(1. - fpw/.2)*.55;
    vec2 bq = vec2(p.z*1.3 + dpt*.4, dpt*1.1) + sd;
    float b0 = facet(bq), bz = facet(bq + vec2(.05, 0.)), by = facet(bq + vec2(0., .05));
    n = normalize(n + bk*vec3(0., (by - b0)*20., (bz - b0)*20.));
  }
  // strata colouring
  float yy = dpt + 3.*snz(p.z/45. + sd) + 1.2*snz(p.z/13. + sd + 3.);
  float fpw0 = length(p - uCamPos)*gPix/max(abs(dot(n, rd)), .2);
  float lyf = yy/5.2;
  float li = floor(lyf);
  // strata colours, blended across layer boundaries over the pixel footprint
  float bw = clamp(fpw0/5.2*1.5, .02, .5);
  float bl = smoothstep(1. - bw, 1., lyf - li);
  vec3 c0 = mix(vec3(.44,.40,.35), vec3(.25,.21,.18), hash11(li*3.17 + sd + 40.));
  c0 = mix(c0, vec3(.52,.47,.40), step(.78, hash11(li*1.3 + 2. + sd)));
  vec3 c1 = mix(vec3(.44,.40,.35), vec3(.25,.21,.18), hash11((li + 1.)*3.17 + sd + 40.));
  c1 = mix(c1, vec3(.52,.47,.40), step(.78, hash11((li + 1.)*1.3 + 2. + sd)));
  vec3 alb = mix(c0, c1, bl);
  float fineL = yy*1.9 + 1.5*noise2(vec2(p.z*.08, dpt*.05));
  float stripe = mix(.5 + .5*sin(fineL*TAU), .5, sat(fpw0*3.));
  alb *= .78 + .22*stripe*(.6 + .4*noise2(vec2(p.z*.9, dpt*2.)));
  alb *= .68 + .55*noise2(vec2(p.z*.21 + 3., dpt*.18) + sd);
  // fresh pale fracture near top
  alb = mix(alb, vec3(.5,.46,.4), exp(-dpt/3.)*.3);
  // pavement cross-section
  float pave = 1. - smoothstep(.8, .95, dpt);
  float bed = smoothstep(.8, .95, dpt)*(1. - smoothstep(1.4, 1.7, dpt));
  alb = mix(alb, vec3(.6,.54,.45)*.85, pave);
  alb = mix(alb, vec3(.16,.13,.11), bed);
  float vis = moonVis(p);
  float nl = max(dot(n, LDIR), 0.);
  // ledges above cast shadows down the wall (short march toward the moon)
  if (vis*nl > 0.) {
    float sh = 1.;
    for (int i=0;i<3;i++){
      float sl = .6 + float(i)*float(i)*1.1;
      vec3 q = p + n*.06 + LDIR*sl;
      float fq = fz + (fault(q.z) - fz)*step(2., float(i));
      float dx = side < .5 ? q.x - wallX(q.y, q.z, 0., fq) : wallX(q.y, q.z, 1., fq) - q.x;
      sh = min(sh, sat(dx*2.5/sl + .15));
    }
    vis *= sh;
  }
  // cheap AO along the normal
  float ao;
  {
    vec3 q2 = p + n*2.2;
    float d2 = side < .5 ? q2.x - wallX(q2.y, q2.z, 0., fz) : wallX(q2.y, q2.z, 1., fz) - q2.x;
    ao = sat(.3 + .7*sat(d2/2.2));
  }
  float skyv = .2 + .8*sat(SEP/(SEP + dpt*1.8));
  vec3 amb = vec3(.012,.017,.034)*skyv*(.25 + .75*sat(n.y*.8 + .35)*sat(n.y*.8 + .35)) * 1.6;
  // bounce from the moonlit wall onto the shadowed one (comes from -x), and from the lit haze
  float bdir = side > .5 ? sat(dot(n, vec3(-1., .15, 0.))*.8 + .2) : sat(dot(n, vec3(1., .1, 0.))*.5)*.3;
  vec3 bounce = MOONC*MOONI*(.26*bdir + .04)*exp(-dpt/75.)*sat(SEP/25.);
  vec3 col = alb*(MOONC*MOONI*1.9*nl*vis + (amb + bounce)*ao);
  // fresh hot fracture: glowing veins near the lip
  float vein = smoothstep(.62, .82, facet(vec2(p.z*.25, dpt*.35) + sd + 11.));
  float heat = uK[2].x*(exp(-dpt/2.2)*.6 + exp(-dpt/7.)*vein*1.1);
  col += heatCol(heat*2.);
  return col;
}

// ---------- falling debris: dust trickling down the walls, small stones, and soft motes in the air
// one particle per grid cell on horizontal sheets that fall through the world; vertical motion-blur segments
vec3 particles(vec3 ro, vec3 rd, float tg, float tEnd, vec3 col){
  if (uK[3].w + uK[2].w < .01 || rd.y > -1e-3) return col;
  for (int i=0;i<8;i++){
    float fi = float(i);
    int fam = i < 3 ? 0 : i < 5 ? 1 : 2;      // 0 trickle along walls, 1 stones, 2 air motes
    float span = fam == 0 ? 60. : fam == 1 ? 120. : 75.;
    float spd  = fam == 0 ? 8.5 : fam == 1 ? 17. : 1.6;
    float ytop = fam == 2 ? 48. : -.3;
    float nl   = fam == 0 ? 3. : fam == 1 ? 2. : 3.;
    float y = ytop - mod(uTime*spd + fi*span/nl + hash11(fi*3.3)*9., span);
    float t = (y - ro.y)/rd.y;
    if (t < (fam == 2 ? .5 : tg) || t > tEnd) continue;
    vec3 p = ro + rd*t;
    vec3 c; vec3 h;
    float amt;
    if (fam == 0) {
      // 1D cells along z, particle hugs one wall
      float G = 2.2;
      float cz = floor(p.z/G);
      h = hash33(vec3(cz, fi*7.1 + 1.3, 2.));
      amt = uK[2].w;
      if (h.z > .55*amt) continue;
      c.z = (cz + .2 + .6*h.x)*G;
      float fz = fault(c.z);
      float side = h.y > .5 ? 1. : 0.;
      float off = .4 + 3.2*fract(h.y*13.7);
      c.x = side > .5 ? fz + SEP*.5 - off - 1.2*sat(-y/6.) : fz - SEP*.5 + off + 1.2*sat(-y/6.);
      c.y = y + (fract(h.x*9.1) - .5)*3.;
    } else {
      float G = fam == 1 ? 6. : 3.5;
      vec2 cid = floor(p.xz/G);
      h = hash33(vec3(cid, fi*7.1 + 1.3));
      amt = fam == 1 ? uK[2].w : uK[3].w;
      if (h.z > amt*(fam == 1 ? .4 : .1)) continue;
      c = vec3((cid.x + .2 + .6*h.x)*G, y + (h.y - .5)*1.4, (cid.y + .2 + .6*fract(h.x*7.3 + h.y))*G);
      c.x += .5*sin(uTime*.5 + h.y*20.);
      if (fam == 1 && abs(c.x - fault(c.z)) > SEP*.5 - 1.2) continue;
    }
    float vis = moonVis(c);
    float hl = spd/96. + .001;
    vec3 w0 = ro - c;
    float dnm = max(1. - rd.y*rd.y, 1e-4);
    float sp = clamp((w0.y - rd.y*dot(rd, w0))/dnm, -hl, hl);
    vec3 cp = c + vec3(0., sp, 0.);
    float tc = dot(cp - ro, rd);
    if (tc < .3) continue;
    float dd = length(ro + rd*tc - cp);
    float fp = tc*gPix;
    float rad = fam == 0 ? .03 + .05*h.y : fam == 1 ? .06 + .14*h.y : .012 + .02*h.x;
    float coc = fam == 2 ? min(.18*abs(tc - 38.)/max(tc, 1.), .22) : 0.;
    float rr = max(max(rad, fp*.85), coc);
    float a = smoothstep(rr, rr*(fam == 2 ? .7 : .3), dd)*(rad*rad)/(rr*rr)*rad/(rad + hl);
    if (a <= 0.) continue;
    float dpt = max(-c.y, 0.);
    float od = c.y < 0. ? (tc - tg)*(.0025 + .00011*(1. + 1.8*uK[2].y)*dpt*.5) : 0.;
    float tr = exp(-od);
    if (fam == 1) {
      vec3 sc = vec3(.25,.23,.2)*(MOONC*MOONI*1.8*vis + vec3(.01,.013,.022));
      col = mix(col, sc*tr + VOIDC*(1. - tr), sat(a*1.6));
    } else if (fam == 0) {
      col += MOONC*(vis*1.4 + .03)*a*tr*(.5 + h.x)*amt*2.5;
    } else {
      col += MOONC*vis*a*(.5 + h.y)*amt*5.;
    }
  }
  return col;
}

vec3 chasm(vec3 ro, vec3 rd, float tg, out float tHit){
  float t = tg + .01;
  bool hit = false; float side = 0.;
  float bfog = .00011*(1. + 1.8*uK[2].y);
  for (int i=0;i<80;i++){
    vec3 p = ro + rd*t;
    // coarse bound: smooth walls, coarse fault (conservative by 3.3 m)
    float fc = faultC(p.z);
    float dc = min(p.x - (fc - SEP*.5 + wallWc(p.y, p.z, 0.)), (fc + SEP*.5 - wallWc(p.y, p.z, 1.)) - p.x) - 3.3;
    if (dc > .4) { t += dc*.85; }
    else {
      gLod = t*gPix;
      float fz = fault(p.z);
      float dA = p.x - wallX(p.y, p.z, 0., fz);
      float dB = wallX(p.y, p.z, 1., fz) - p.x;
      float d = min(dA, dB);
      if (d < .0015*t) { hit = true; side = dA < dB ? 0. : 1.; break; }
      t += max(d*.5, .015);
    }
    // nothing further can be seen through the void fog
    float dpq = max(-p.y, 0.);
    if ((t - tg)*(.0025 + bfog*dpq*.5) > 5.5) break;
  }
  tHit = t;
  vec3 ph = ro + rd*t;
  float chasmLen = t - tg;
  float hitDepth = max(-ph.y, 0.);
  vec3 col = hit ? shadeWall(ph, side, rd) : VOIDC;
  // void darkness (density grows with depth; the void 'swells' after the impact)
  float a = .0025, b = .00011*(1. + 1.8*uK[2].y);
  float od = chasmLen*(a + b*hitDepth*.5);
  float Tv = exp(-od);
  col = col*Tv + VOIDC*(1. - Tv);
  // moonlit haze and the impact dust (short march, stable per-pixel jitter)
  float jit = hash12(gl_FragCoord.xy);
  float L = min(chasmLen, 160.);
  vec3 sc = vec3(0); float Tr = 1.;
  float dt = L/6.;
  for (int i=0;i<6;i++){
    float tt = tg + (float(i) + jit)*dt;
    vec3 p = ro + rd*tt;
    float dp = -p.y;
    float den = .0008*(1. - .5*uK[2].y);
    float mv = moonVis(p);
    sc += Tr*den*dt*(MOONC*MOONI*mv*1.1 + MOONC*.035*exp(-dp/160.)*sat(SEP/30.) + vec3(.002,.003,.006));
    Tr *= exp(-den*dt*.4);
  }
  col += sc*exp(-od*.35);
  // cold mist sheets deep in the chasm (analytic crossing of thin horizontal layers)
  if (rd.y < -.02) {
    for (int k=0;k<3;k++){
      float fk = float(k);
      float D = k == 0 ? 52. : k == 1 ? 98. : 165.;
      D += 25.*uK[2].y*fk;                   // the void deepens: mist sinks
      float tl = (-D - ro.y)/rd.y;
      if (tl > t || tl < tg) continue;
      vec3 pl = ro + rd*tl;
      float fz = fault(pl.z);
      float dw = min(pl.x - (fz - SEP*.5), (fz + SEP*.5) - pl.x);
      vec2 mq = pl.xz*(.045 - .01*fk) + vec2(uTime*.05, -uTime*.03) + fk*7.;
      float m = fbm3o(mq + .7*vec2(noise2(mq*1.7 + 3.), noise2(mq*1.7 - 2.)));
      m = smoothstep(.34, .74, m)*sat(dw/6.);
      float thick = 6. + 4.*fk;
      float dens = m*(k == 0 ? .75 : k == 1 ? .65 : .55)*min(thick/max(-rd.y, .15)*.11, 1.);
      float mv = k == 0 ? moonVis(pl) : 0.;
      vec3 lc = MOONC*(MOONI*mv*1.1 + .2*exp(-D/130.)) + vec3(.008,.012,.024);
      float odl = (tl - tg)*(.0025 + .00011*(1. + 1.8*uK[2].y)*D*.5);
      col = mix(col, lc*.55, dens*exp(-odl*.5)*(1. - .4*uK[2].y));
    }
  }
  col *= 1. - .5*uK[2].y*sat(chasmLen/110.);
  col = particles(ro, rd, tg, t, col);
  return col;
}

void main(){
  LDIR = normalize(vec3(.58, .74, .20));
  gF0 = faultRaw(0.);
  vec3 ro; vec3 rd = camRay2(gl_FragCoord.xy, ro);
  gPix = 2.*tan(radians(uFov)*.5)/uRes.y;
  vec3 col;
  float glow = 0.;

  float tg = rd.y < -1e-4 ? -ro.y/rd.y : 1e9;
  vec3 pg = ro + rd*tg;
  float tHit = tg;
  if (tg > 1e8) {
    col = skyCol(rd);
  } else {
    float fzg = fault(pg.z);
    float xa = fzg - SEP*.5, xb = fzg + SEP*.5;
    float fp = tg*gPix/max(abs(rd.y), .08);
    // signed distance to the lip (positive = inside the gap), anti-aliased over the pixel footprint
    float eg = min(pg.x - xa, xb - pg.x);
    float cov = SEP > 0. ? sat(eg/fp + .5) : 0.;
    vec3 cg = vec3(0), cc = vec3(0);
    if (cov < 1.) {
      float side = pg.x - fzg < 0. ? 0. : 1.;
      cg = shadeGround(pg, rd, side, fp, glow);
      float fogd = 1. - exp(-tg*.0014);
      cg = mix(cg, skyCol(vec3(rd.x, .02, rd.z)), fogd);
    }
    if (cov > 0.) { cc = chasm(ro, rd, tg, tHit); }
    col = mix(cg, cc, cov);
  }

  // ground mist above the plain (analytic exponential layer, patchy)
  {
    float Hg = 6.;
    float y0 = ro.y, y1 = max(ro.y + rd.y*min(tHit, tg), 0.);
    float od;
    if (abs(rd.y) > 1e-3) od = Hg/(-rd.y)*(exp(-y1/Hg) - exp(-y0/Hg)); else od = exp(-y0/Hg)*min(tHit, 4000.);
    vec2 mp = pg.xz;
    float mn = sat(.15 + 1.3*(fbm3o(mp*.009 + vec2(uTime*.018, uTime*.011)) - .26));
    od = max(od, 0.)*.05*uK[3].y*mn;
    float Tm = exp(-od);
    vec3 mc = vec3(.042,.055,.085) + GOLD*glow*.08;
    col = col*Tm + mc*(1. - Tm);
  }

  // impact dust: billowing curtains shaken off both lips (above and into the chasm)
  float dLip = 1e3;
  if (tg < 1e8) { float fzl = fault(pg.z); dLip = min(abs(pg.x - (fzl - SEP*.5)), abs(pg.x - (fzl + SEP*.5))); }
  if (uK[2].z > .01 && rd.y < -.05 && dLip < 4. + 30.*abs(rd.x)/max(-rd.y, .2) + 4.*uK[3].z) {
    float ti = uK[3].z;
    float ya = 3.5, yb = -6. - 26.*sat(ti/1.6);
    float tEndP = tHit;
    float t0 = (ya - ro.y)/rd.y, t1 = min(tEndP, (yb - ro.y)/rd.y);
    t0 = max(t0, 0.);
    if (t1 > t0) {
      float jit = hash12(gl_FragCoord.xy + 7.);
      float dtp = (t1 - t0)/8.;
      vec3 acc = vec3(0); float trp = 1.;
      for (int i=0;i<8;i++){
        vec3 p = ro + rd*(t0 + (float(i) + jit)*dtp);
        float fz = fault(p.z);
        float dw = min(abs(p.x - (fz - SEP*.5)), abs((fz + SEP*.5) - p.x));
        float dp = -p.y;
        float front = 3. + 9.*ti + 3.*ti*ti;
        float nz = noise3(vec3(p.x*.45, p.y*.26 + ti*2.2, p.z*.38));
        float vert = p.y > 0. ? exp(-p.y/(1. + 1.5*ti)) : smoothstep(front + 4., front - 2., dp);
        float den = uK[2].z*.9*exp(-dw/(1.4 + .9*ti))*vert*smoothstep(.4, .75, nz);
        float mv = moonVis(p);
        acc += trp*den*dtp*(vec3(.42,.4,.37)*(MOONC*MOONI*1.5*mv + vec3(.02,.026,.045)));
        trp *= exp(-den*dtp);
      }
      col = col*trp + acc;
    }
  }

  // text-zone calming (lower third)
  float yb = gl_FragCoord.y/uRes.y;
  col *= 1. - .32*uK[3].x*smoothstep(.45, .06, yb);

  col = max(col, vec3(0.));
  fragColor = vec4(col, 1.);
}`;

// ---------------- JS side
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const D2R = Math.PI / 180;

// float32 replica of the shader's fault() so the camera can follow the chasm
const fr = Math.fround, fract = (x) => x - Math.floor(x);
function hash11(p) { p = fr(fract(fr(p * fr(0.1031)))); p = fr(p * fr(p + fr(33.33))); p = fr(p * fr(p + p)); return fract(p); }
function lnz(x) { const i = Math.floor(x); let f = x - i; f = f + (f * f * (3 - 2 * f) - f) * 0.35; return (hash11(i * 1.731 + 0.37) * (1 - f) + hash11((i + 1) * 1.731 + 0.37) * f) * 2 - 1; }
function faultRaw(z) { return 7.0 * lnz(z / 52 + 11.3) + 2.6 * lnz(z / 16 + 4.1) + 0.9 * lnz(z / 5.1 + 7.9) + 0.32 * lnz(z / 1.7 + 2.3); }
const F0 = faultRaw(0);
const fault = (z) => faultRaw(z) - F0;
// smoothed fault centreline (camera should not follow small jags)
function faultSmooth(z) { let s = 0, w = 0; for (let i = -6; i <= 6; i++) { const k = Math.exp(-(i * i) / 12); s += fault(z + i * 4) * k; w += k; } return s / w; }

// monotone cubic (Fritsch–Carlson) through [t, v] keys; endpoint slopes given (default 0)
function mono(keys, s0 = 0, s1 = 0) {
  const n = keys.length, ts = keys.map((k) => k[0]), vs = keys.map((k) => k[1]);
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((vs[i + 1] - vs[i]) / (ts[i + 1] - ts[i]));
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const h0 = ts[i] - ts[i - 1], h1 = ts[i + 1] - ts[i]; const w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  m[0] = s0; m[n - 1] = s1;
  return (t) => {
    if (t <= ts[0]) return vs[0] + s0 * (t - ts[0]);
    if (t >= ts[n - 1]) return vs[n - 1] + s1 * (t - ts[n - 1]);
    let i = 0; while (t > ts[i + 1]) i++;
    const h = ts[i + 1] - ts[i], u = (t - ts[i]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * vs[i + 1] + (u3 - u2) * h * m[i + 1];
  };
}

// camera channels (film time). CXO = lateral offset from the chasm centreline (+x = toward half B / screen-left)
const CXO = mono([[21.8, 0], [25.0, 0], [26.6, 0], [27.6, 1.5], [28.3, 2], [29.9, 2.5], [31.7, 2.5], [33.7, 2]]);
const CXW = mono([[21.8, 0], [24.6, 0], [26.0, 1]]);              // how much the camera follows the fault centreline
const CY = mono([[21.8, 345], [24.0, 318], [25.4, 232], [26.6, 118], [27.6, 46], [28.3, 30], [29.2, 32], [29.9, 35], [31.7, 33], [33.7, 30]]);
const CZ = mono([[21.8, 0], [24.0, 0], [25.4, -38], [26.6, -95], [27.6, -115], [28.3, -100], [29.2, -86], [29.9, -80], [31.7, -73], [33.7, -63]]);
const CYAW = mono([[21.8, 67], [24.0, 59], [25.2, 47], [26.6, 13], [27.6, 0], [33.7, 0]], -3.6, 0);
const CPIT = mono([[21.8, -90], [24.5, -90], [25.4, -80], [26.6, -50], [27.6, -16], [28.3, -22], [29.2, -50], [29.9, -66], [31.7, -70], [33.7, -71]]);
const CFOV = mono([[21.8, 29], [24.0, 29.5], [26.6, 32], [27.6, 31], [28.3, 34], [29.9, 56], [33.7, 54]]);
const SEPK = mono([[24.0, 0], [24.6, 1.4], [25.4, 6.5], [26.4, 17], [27.4, 30], [28.6, 40], [30.5, 45], [33.7, 48]]);

function update(t) {
  // organic drift (< 0.3 deg)
  const dyaw = (0.11 * Math.sin(t * 0.37 + 1.3) + 0.08 * Math.sin(t * 0.73 + 0.2)) * D2R;
  const dpit = (0.10 * Math.sin(t * 0.43 + 2.1) + 0.07 * Math.sin(t * 0.91 + 0.7)) * D2R;
  const drol = (0.12 * Math.sin(t * 0.29 + 0.4)) * D2R;
  // impact shake at 30.80
  const ti = t - 30.80;
  let sy = 0, sp = 0, sr = 0, spos = 0;
  if (ti > 0) {
    const a = Math.exp(-ti / 0.3) * smooth(ti / 0.025);
    sy = a * 0.30 * D2R * Math.sin(ti * 71 + 0.3);
    sp = a * 0.45 * D2R * Math.sin(ti * 83 + 1.1);
    sr = a * 0.30 * D2R * Math.sin(ti * 59 + 2.0);
    spos = a * 0.10 * Math.sin(ti * 67);
  }
  const yaw = CYAW(t) * D2R + dyaw + sy;
  let pit = CPIT(t) * D2R + sp;
  pit = Math.max(pit + (pit > -89.5 * D2R ? dpit : 0), -90 * D2R);
  const roll = drol + sr;
  const z = CZ(t);
  const x = CXW(t) * faultSmooth(z) + CXO(t);
  const pos = [x, CY(t) + spos, z];
  const fw = [Math.cos(pit) * Math.sin(yaw), Math.sin(pit), Math.cos(pit) * Math.cos(yaw)];
  const tgt = [pos[0] + fw[0] * 10, pos[1] + fw[1] * 10, pos[2] + fw[2] * 10];
  const sep = Math.max(0, SEPK(t));

  // warm unity pulse (22.40) travelling outward through the inlay
  const tp = t - 22.40;
  const pulseR = tp > 0 ? 95 * tp : -100;
  const pulseAmp = tp > 0 ? smooth(tp / 0.2) * Math.exp(-tp / 1.9) : 0;
  const lineGlow = 0.62 * (1 - 0.72 * smooth((t - 23.4) / 4.8));
  const crackClk = t - 23.16;
  const lipHeat = t > 24.0 ? smooth((t - 24.0) / 0.35) * (0.8 * Math.exp(-(t - 24.0) / 0.9) + 0.2 * Math.exp(-(t - 24.0) / 1.8)) : 0;
  const voidDeep = smooth((t - 30.8) / 1.7);
  const puff = ti > 0 ? Math.exp(-ti / 0.85) * smooth(ti / 0.12) : 0;
  const debris = Math.max(smooth((t - 24.3) / 0.8) * (0.55 + 0.45 * Math.exp(-(t - 24.3) / 2.5)), 0) * (1 - 0.6 * smooth((t - 31.9) / 1.0)) + 0.6 * puff;
  const motes = smooth((t - 25.0) / 2.0);
  const lowerCalm = Math.max(smooth((t - 22.2) / 0.4) * (1 - smooth((t - 24.0) / 0.4)), smooth((t - 28.7) / 0.3) * (1 - smooth((t - 30.0) / 0.4)));
  return {
    cam: { pos, tgt, fov: CFOV(t), roll },
    k: [[yaw, pit, roll, sep], [pulseR, pulseAmp, lineGlow, crackClk], [lipHeat, voidDeep, puff, Math.min(1, debris)], [lowerCalm, 1.0, Math.max(ti, 0), motes]],
    grade: { exposure: 1.0 - 0.08 * voidDeep, bloom: 0.8, vignette: 0.62 + 0.1 * voidDeep, grain: 0.022, contrast: 1.06, sat: 0.95 },
  };
}

export const SCENES = [{
  id: 'e7_fracture', start: 21.80, end: 33.70, rs: 0.7, frag: FRAG,
  update(t) { return update(t); },
}];

// ---------- shared GLSL library (prepended to every scene shader) ----------
precision highp float;
precision highp int;
uniform vec2  uRes;      // render target resolution
uniform float uTime;     // global time (s)
uniform float uT;        // scene-local time (s)
uniform float uP;        // scene progress 0..1
uniform vec3  uCamPos;
uniform vec3  uCamTgt;
uniform float uCamRoll;
uniform float uFov;      // vertical fov in degrees
uniform vec4  uK[16];    // per-scene animated parameters
out vec4 fragColor;

#define PI 3.14159265359
#define TAU 6.28318530718
#define sat(x) clamp(x, 0., 1.)

float hash11(float p){ p = fract(p*.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2  hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float hash13(vec3 p3){ p3 = fract(p3*.1031); p3 += dot(p3, p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
vec3  hash33(vec3 p3){ p3 = fract(p3*vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }

float noise2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x), u.y); }
float noise3(vec3 p){ vec3 i=floor(p), f=fract(p); vec3 u=f*f*(3.-2.*f);
  return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),u.x), mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),u.x),u.y),
             mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),u.x), mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),u.x),u.y), u.z); }
float fbm2(vec2 p){ float a=.5, s=0.; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ s+=a*noise2(p); p=m*p; a*=.5; } return s; }
float fbm3(vec3 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*noise3(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=.5; } return s; }

mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float ease(float x){ x=sat(x); return x*x*(3.-2.*x); }
float easeOut(float x){ x=sat(x); return 1.-pow(1.-x,3.); }
float easeIn(float x){ x=sat(x); return x*x*x; }
float remap(float x, float a, float b){ return sat((x-a)/(b-a)); }

// ---- SDF primitives
float sdBox(vec3 p, vec3 b){ vec3 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.); }
float sdBox2(vec2 p, vec2 b){ vec2 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,q.y),0.); }
float sdSphere(vec3 p, float r){ return length(p)-r; }
float sdCylY(vec3 p, float r, float h){ vec2 d=abs(vec2(length(p.xz),p.y))-vec2(r,h); return min(max(d.x,d.y),0.)+length(max(d,0.)); }
float sdCylZ(vec3 p, float r, float h){ return sdCylY(p.xzy, r, h); }
float sdTorus(vec3 p, vec2 t){ vec2 q=vec2(length(p.xz)-t.x,p.y); return length(q)-t.y; }
float smin(float a, float b, float k){ float h=sat(.5+.5*(b-a)/k); return mix(b,a,h)-k*h*(1.-h); }
// Pointed (two-centred) Islamic arch opening in the XY plane, springing line at y=h, half-width w.
// Returns signed 2D distance: negative inside the opening. Base of opening at y=0.
float sdPointedArch2(vec2 p, float w, float h){
  p.x = abs(p.x);
  float r = w * 1.35;                       // arc radius (>w gives a pointed apex)
  vec2  c = vec2(w - r, h);                 // centre of the right-hand arc lies left of the axis
  float dRect = sdBox2(p - vec2(0., h*.5), vec2(w, h*.5));
  float dArc  = max(length(p - c) - r, h - p.y);
  return min(dRect, dArc);
}
// height of the arch apex above the springing line for sdPointedArch2
float archApex(float w){ float r = w*1.35; return sqrt(max(r*r - (r - w)*(r - w), 0.)); }

// ---- 2D Islamic geometric star pattern (8-fold rosette lattice). returns line distance
float starLines(vec2 p, float width){
  vec2 g = fract(p) - .5;
  float d = 1e3;
  // 8-point star: two overlapping squares
  vec2 q = g;
  for (int k=0;k<2;k++){
    vec2 r = q * rot(float(k)*PI*.25);
    d = min(d, abs(sdBox2(r, vec2(.27))));
  }
  // connecting lattice lines
  vec2 a = abs(g);
  d = min(d, abs(a.x + a.y - .72) * .7071);
  d = min(d, abs(max(a.x, a.y) - .5));
  return d - width;
}
// fancier girih-like 8/16 star field, returns distance to interlace lines
float girih(vec2 p){
  vec2 id = floor(p); vec2 g = fract(p) - .5;
  float d = 1e3;
  for (int k=0;k<4;k++){
    vec2 r = g * rot(float(k)*PI*.125*2.);
    vec2 a = abs(r);
    d = min(d, abs(a.x*.9239 + a.y*.3827 - .30));
  }
  float c = length(g);
  d = min(d, abs(c - .12));
  vec2 a = abs(g);
  d = min(d, abs(a.x + a.y - .70)*.7071);
  return d;
}

// ---- camera
vec3 camRay(vec2 fc, out vec3 ro){
  vec2 uv = (fc - .5*uRes) / uRes.y;
  ro = uCamPos;
  vec3 fw = normalize(uCamTgt - uCamPos);
  vec3 upw = vec3(sin(uCamRoll), cos(uCamRoll), 0.);
  vec3 rt = normalize(cross(fw, upw));
  vec3 up = cross(rt, fw);
  float f = 1. / tan(radians(uFov) * .5);
  return normalize(uv.x*rt + uv.y*up + f*.5*fw*2.);
}
vec2 projectToScreen(vec3 wp){ // inverse of camRay (approx): returns pixel coord
  vec3 fw = normalize(uCamTgt - uCamPos);
  vec3 upw = vec3(sin(uCamRoll), cos(uCamRoll), 0.);
  vec3 rt = normalize(cross(fw, upw)); vec3 up = cross(rt, fw);
  vec3 d = wp - uCamPos; float z = dot(d, fw);
  float f = 1. / tan(radians(uFov) * .5);
  vec2 uv = vec2(dot(d, rt), dot(d, up)) / z * f;
  return uv * uRes.y + .5*uRes;
}

// ---- atmosphere helpers
vec3 starfield(vec3 rd, float density, float t){
  vec3 col = vec3(0);
  for (int l=0;l<3;l++){
    float sc = 120. + float(l)*90.;
    vec3 p = rd * sc;
    vec3 id = floor(p); vec3 f = fract(p) - .5;
    vec3 h = hash33(id + float(l)*17.);
    if (h.x < density){
      vec3 o = (h - .5) * .7;
      float d = length(f - o);
      float tw = .6 + .4*sin(t*(1.+h.y*3.) + h.z*TAU);
      float b = smoothstep(.09, 0., d) * tw * (.3 + h.y*h.y*1.6);
      col += b * mix(vec3(.85,.9,1.), vec3(1.,.85,.6), h.z);
    }
  }
  return col;
}
// soft film-like lens dust / particles in screen space
float bokeh(vec2 uv, float t, float n, float size){
  float s = 0.;
  for (int i=0;i<24;i++){
    float fi = float(i);
    if (fi >= n) break;
    vec2 h = hash22(vec2(fi, 3.7));
    vec2 c = vec2(h.x*1.8-.9, fract(h.y - t*(.01+.02*hash11(fi))) * 1.2 - .6);
    c.x += sin(t*.3 + fi)*.03;
    float r = size*(.4 + hash11(fi*7.3));
    float d = length(uv - c);
    s += smoothstep(r, r*.6, d) * (.25 + .75*hash11(fi*1.7));
  }
  return s;
}

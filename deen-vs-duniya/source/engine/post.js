// Post-processing shaders: composite, bloom chain, transitions, final grade.
export const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*.5+.5; gl_Position = vec4(aPos,0.,1.); }`;

const HDR = `#version 300 es
precision highp float; precision highp int; in vec2 vUv; out vec4 o;`;

// scene (possibly lower-res HDR) + text layer (premultiplied sRGB-ish) -> HDR composite
export const FS_COMPOSITE = HDR + `
uniform sampler2D uScene; uniform sampler2D uText; uniform vec2 uRes; uniform vec2 uSceneRes;
uniform float uTextGain; uniform float uCA; uniform float uTime; uniform int uBicubic;
uniform vec4 uTextTint; // rgb tint multiplier, a = emissive boost
vec3 cr(vec2 uv){ // 9-tap Catmull-Rom bicubic
  vec2 sp = uv*uSceneRes - .5; vec2 tp = floor(sp) + .5; vec2 f = sp - floor(sp);
  vec2 w0 = f*(-.5 + f*(1. - .5*f)), w1 = 1. + f*f*(-2.5 + 1.5*f), w2 = f*(.5 + f*(2. - 1.5*f)), w3 = f*f*(-.5 + .5*f);
  vec2 w12 = w1 + w2, o12 = w2/w12;
  vec2 t0 = (tp - 1.)/uSceneRes, t3 = (tp + 2.)/uSceneRes, t12 = (tp + o12)/uSceneRes;
  vec3 r = vec3(0);
  r += texture(uScene, vec2(t0.x, t0.y)).rgb*w0.x*w0.y + texture(uScene, vec2(t12.x, t0.y)).rgb*w12.x*w0.y + texture(uScene, vec2(t3.x, t0.y)).rgb*w3.x*w0.y;
  r += texture(uScene, vec2(t0.x, t12.y)).rgb*w0.x*w12.y + texture(uScene, vec2(t12.x, t12.y)).rgb*w12.x*w12.y + texture(uScene, vec2(t3.x, t12.y)).rgb*w3.x*w12.y;
  r += texture(uScene, vec2(t0.x, t3.y)).rgb*w0.x*w3.y + texture(uScene, vec2(t12.x, t3.y)).rgb*w12.x*w3.y + texture(uScene, vec2(t3.x, t3.y)).rgb*w3.x*w3.y;
  return max(r, 0.);
}
void main(){
  vec2 uv = vUv;
  vec2 dc = uv - .5;
  float r2 = dot(dc, dc);
  vec2 off = dc * r2 * uCA;   // lateral chromatic aberration toward the edges
  vec3 col;
  if (uBicubic == 1) { col = cr(uv); float ca = clamp(length(off)*400., 0., 1.); col.r = mix(col.r, texture(uScene, uv - off).r, ca); col.b = mix(col.b, texture(uScene, uv + off).b, ca); }
  else { col.r = texture(uScene, uv - off).r; col.g = texture(uScene, uv).g; col.b = texture(uScene, uv + off).b; }
  vec4 tx = texture(uText, vec2(uv.x, 1.-uv.y));
  vec3 tl = pow(max(tx.rgb, 0.), vec3(2.2));
  col = col*(1.-tx.a) + tl*uTextGain*uTextTint.rgb*(1.+uTextTint.a);
  o = vec4(col, 1.);
}`;

// bright-pass + 13-tap downsample (CoD/Jimenez style)
export const FS_DOWN = HDR + `
uniform sampler2D uSrc; uniform vec2 uSrcTexel; uniform float uThreshold; uniform int uFirst;
vec3 S(vec2 o){ return texture(uSrc, vUv + o*uSrcTexel).rgb; }
void main(){
  vec3 a=S(vec2(-2,2)), b=S(vec2(0,2)), c=S(vec2(2,2)), d=S(vec2(-2,0)), e=S(vec2(0,0)), f=S(vec2(2,0)),
       g=S(vec2(-2,-2)), h=S(vec2(0,-2)), i=S(vec2(2,-2)), j=S(vec2(-1,1)), k=S(vec2(1,1)), l=S(vec2(-1,-1)), m=S(vec2(1,-1));
  vec3 col = e*.125 + (a+c+g+i)*.03125 + (b+d+f+h)*.0625 + (j+k+l+m)*.125;
  if (uFirst == 1){
    float br = max(col.r, max(col.g, col.b));
    float soft = clamp(br - uThreshold + .5, 0., 1.); soft = soft*soft*.5;
    float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
    col *= contrib;
    col = min(col, vec3(40.));
  }
  o = vec4(col, 1.);
}`;

// tent upsample, additive onto the next-larger level
export const FS_UP = HDR + `
uniform sampler2D uSrc; uniform vec2 uSrcTexel; uniform float uRadius;
vec3 S(vec2 o){ return texture(uSrc, vUv + o*uSrcTexel*uRadius).rgb; }
void main(){
  vec3 col = S(vec2(0))*4. + (S(vec2(-1,0))+S(vec2(1,0))+S(vec2(0,-1))+S(vec2(0,1)))*2.
           + S(vec2(-1,-1))+S(vec2(1,-1))+S(vec2(-1,1))+S(vec2(1,1));
  o = vec4(col/16., 1.);
}`;

export const FS_COPY = HDR + `uniform sampler2D uSrc; void main(){ o = texture(uSrc, vUv); }`;

// transition between two HDR scene buffers
export const FS_TRANS = HDR + `
uniform sampler2D uA; uniform sampler2D uB; uniform float uP; uniform int uType; uniform vec2 uRes; uniform float uTime;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h12(i),h12(i+vec2(1,0)),u.x), mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n2(p); p*=2.03; a*=.5; } return s; }
void main(){
  vec2 uv = vUv; float p = uP;
  vec3 A = texture(uA, uv).rgb, B = texture(uB, uv).rgb;
  vec3 col;
  if (uType == 0) {               // smooth crossfade (in log-luminance space for a filmic feel)
    float e = p*p*(3.-2.*p);
    col = exp(mix(log(A+1e-3), log(B+1e-3), e)) - 1e-3;
  } else if (uType == 1) {        // dust / ember dissolve with glowing edge
    vec2 asp = vec2(uRes.x/uRes.y, 1.);
    float n = fbm(uv*asp*3.5 + 3.1) * .8 + fbm(uv*asp*14.) * .2;
    float th = mix(-.15, 1.15, p);
    float m = smoothstep(th - .06, th + .06, n);
    float edge = exp(-pow((n - th)/.03, 2.));
    col = mix(B, A, m) + vec3(1.6, .9, .35) * edge * 3. * sin(p*3.14159);
  } else if (uType == 2) {        // light bloom flash: A burns to light, B emerges
    float f = sin(p*3.14159);
    float e = smoothstep(.35, .65, p);
    col = mix(A, B, e) * (1. + f*4.) + vec3(1., .85, .6) * f*f * 1.5;
  } else if (uType == 3) {        // radial zoom push with blur
    vec2 c = uv - .5; vec3 a = vec3(0), b = vec3(0);
    for (int i=0;i<12;i++){ float k = float(i)/11.;
      a += texture(uA, .5 + c*(1. - k*.12*p)).rgb; b += texture(uB, .5 + c*(1. + k*.12*(1.-p))).rgb; }
    a/=12.; b/=12.;
    float e = smoothstep(.3, .7, p);
    col = mix(a, b, e);
  } else if (uType == 4) {        // dip through black (pause)
    float a = smoothstep(.5, 0., p), b = smoothstep(.5, 1., p);
    col = A*a*a + B*b*b;
  } else {                        // horizontal light-wipe (right to left, like reading Urdu)
    float x = 1. - uv.x;
    float w = mix(-.2, 1.2, p);
    float m = smoothstep(w - .12, w + .12, x + (fbm(uv*vec2(2., 8.)) - .5)*.15);
    float edge = exp(-pow((x - w)/.05, 2.));
    col = mix(B, A, m) + vec3(1.4, 1., .6) * edge * 1.5 * sin(p*3.14159);
  }
  o = vec4(max(col, 0.), 1.);
}`;

// final: bloom add, exposure, ACES, grade, vignette, grain, dither
export const FS_FINAL = HDR + `
uniform sampler2D uComp; uniform sampler2D uBloom; uniform vec2 uRes; uniform float uTime; uniform float uFrame;
uniform float uExposure; uniform float uBloomAmt; uniform float uSat; uniform float uContrast;
uniform vec3 uLift; uniform vec3 uGain; uniform float uVignette; uniform float uGrain; uniform float uFade;
uniform vec3 uShadowTint; uniform vec3 uHighTint; uniform float uFlash; uniform float uLetterbox;
vec3 aces(vec3 x){ const float a=2.51,b=.03,c=2.43,d=.59,e=.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.,1.); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
void main(){
  vec2 uv = vUv;
  vec3 hdr = texture(uComp, uv).rgb + texture(uBloom, uv).rgb * uBloomAmt;
  hdr += vec3(1., .9, .75) * uFlash;
  hdr *= uExposure;
  vec3 c = aces(hdr);
  // split toning in display space
  float l = dot(c, vec3(.2126,.7152,.0722));
  c = mix(c, c * uShadowTint, (1. - smoothstep(0., .45, l)) * .6);
  c = mix(c, c * uHighTint, smoothstep(.45, 1., l) * .5);
  c = pow(max(c, 0.), vec3(1./2.2));                  // to gamma
  c = (c - .5) * uContrast + .5;
  c = c * uGain + uLift * (1. - c);
  float g = dot(c, vec3(.2126,.7152,.0722));
  c = mix(vec3(g), c, uSat);
  // vignette (elliptical, soft)
  vec2 d = (uv - .5) * vec2(uRes.x/uRes.y, 1.);
  float v = smoothstep(1.05, .25, length(d) * 1.05);
  c *= mix(1., v, uVignette);
  // film grain (luma weighted, temporally varying)
  float gr = h12(gl_FragCoord.xy + fract(uFrame*.6180339)*917.) + h12(gl_FragCoord.xy*1.37 + fract(uFrame*.414)*511.) - 1.;
  c += gr * uGrain * (.35 + .65*(1.-g)) ;
  c *= uFade;
  // letterbox
  float lb = uLetterbox * .5;
  if (uv.y < lb || uv.y > 1. - lb) c = vec3(0.);
  o = vec4(clamp(c, 0., 1.), 1.);
}`;

// Pack graded RGB (float, display-referred) into planar YUV 4:2:0, BT.709 limited range, top row first.
// Output texture is (W/4) x (3H/2) RGBA8; each texel carries 4 consecutive bytes of the yuv420p stream.
export const FS_PACK = `#version 300 es
precision highp float; precision highp int; out vec4 o;
uniform sampler2D uSrc; uniform ivec2 uSize; uniform float uFrame;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 rgbAt(int x, int y){ return texelFetch(uSrc, ivec2(x, uSize.y - 1 - y), 0).rgb; } // y counted from top
float Yof(vec3 c){ return 16. + 219.*dot(c, vec3(.2126,.7152,.0722)); }
void main(){
  int W = uSize.x, H = uSize.y;
  int tx = int(gl_FragCoord.x), r = int(gl_FragCoord.y);
  vec4 res;
  if (r < H) {
    for (int k = 0; k < 4; k++){
      int x = tx*4 + k;
      float d = h12(vec2(float(x), float(r)) + uFrame*1.618) - h12(vec2(float(r), float(x))*1.13 + uFrame*.7);
      res[k] = floor(Yof(rgbAt(x, r)) + .5 + d) / 255.;
    }
  } else {
    int rr = r - H; int q = H/4; bool isV = rr >= q; if (isV) rr -= q;
    int cw = W/2;
    for (int k = 0; k < 4; k++){
      int s = rr*W + tx*4 + k;
      int cy = s / cw, cx = s - cy*cw;
      vec3 c = (rgbAt(2*cx, 2*cy) + rgbAt(2*cx+1, 2*cy) + rgbAt(2*cx, 2*cy+1) + rgbAt(2*cx+1, 2*cy+1)) * .25;
      float y = dot(c, vec3(.2126,.7152,.0722));
      float v = isV ? 128. + 224.*(c.r - y)/1.5748 : 128. + 224.*(c.b - y)/1.8556;
      float d = h12(vec2(float(cx), float(cy)) + uFrame*2.3 + (isV ? 7. : 3.)) - .5;
      res[k] = clamp(floor(v + .5 + d), 0., 255.) / 255.;
    }
  }
  o = res;
}`;

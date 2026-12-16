/*
 * Capability detection: chooses the rendering tier once at boot.
 *
 *  full    WebGL2 + float render targets  -> GPU position pass, HDR, 160k particles
 *  lite    WebGL without float targets    -> vertex-evaluated particles, LDR, 58k particles
 *  canvas  no WebGL, or WebGL on a        -> Canvas2D renderer, 23k particles
 *          software rasteriser
 *
 * `?tier=full|lite|canvas` forces a tier (used by QA and capture, also on software WebGL).
 */
export function detectCapabilities(forced) {
  const caps = {
    webgl2: false,
    webgl1: false,
    floatRT: false,
    halfRT: false,
    floatLinear: false,
    maxTexture: 0,
    renderer: 'unknown',
    mobile: /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''),
    lowMemory: (navigator.deviceMemory || 8) <= 2,
    reducedMotion: matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  try {
    const c = document.createElement('canvas');
    let gl = c.getContext('webgl2');
    if (gl) {
      caps.webgl2 = true;
      caps.floatRT = !!gl.getExtension('EXT_color_buffer_float');
      caps.halfRT = caps.floatRT || !!gl.getExtension('EXT_color_buffer_half_float');
      caps.floatLinear = !!gl.getExtension('OES_texture_float_linear');
    } else {
      gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (gl) caps.webgl1 = true;
    }
    if (gl) {
      caps.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      caps.renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    }
  } catch (e) {
    /* no WebGL */
  }

  // WebGL on a software rasteriser (no GPU, a blocklisted driver, a VM): it reports every
  // feature, yet plays the WebGL tiers at a few fps, in slow motion. Privacy modes mask the
  // renderer string: main.js then catches it by timing a frame (SPEED_PROBE)
  caps.software = /SwiftShader|llvmpipe|lavapipe|softpipe|Software|Basic Render|WARP/i.test(caps.renderer);

  let tier;
  if (caps.webgl2 && caps.floatRT && caps.maxTexture >= 4096) tier = 'full';
  else if (caps.webgl2 || caps.webgl1) tier = 'lite';
  else tier = 'canvas';
  // phones and very weak devices: prefer the lite tier even when float targets exist
  // (fill rate and thermal limits, not features, decide there)
  if (tier === 'full' && (caps.lowMemory || caps.mobile)) tier = 'lite';
  // the Canvas2D tier is built for a CPU budget; a forced tier (QA, capture) still wins below
  if (caps.software) tier = 'canvas';
  if (forced && ['full', 'lite', 'canvas'].includes(forced)) {
    if (forced === 'full' && !(caps.webgl2 && caps.floatRT)) tier = caps.webgl2 || caps.webgl1 ? 'lite' : 'canvas';
    else if (forced === 'lite' && !(caps.webgl2 || caps.webgl1)) tier = 'canvas';
    else tier = forced;
  }
  caps.tier = tier;
  return caps;
}

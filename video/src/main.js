/* main.js — boot: load contract + assets, build DOM, wait for fonts/images, expose window.__frame(t). */
(async function () {
  const getJson = async (u) => { try { const r = await fetch(u); if (!r.ok) return null; return await r.json(); } catch (e) { return null; } };
  const T = await getJson('timing.json');
  V.T = T;
  let manifest = await getJson('assets/site/manifest.json');
  if (!manifest) {
    // placeholder strip so scenes can be developed before real captures exist
    const H = { hero: 1500, tools: 200, services: 1700, marketing: 1500, about: 1500, work: 1800, toolkit: 900 };
    manifest = { placeholder: true, order: Object.keys(H), segments: {}, rects: {} };
    for (const k in H) manifest.segments[k] = { file: '', cssH: H[k], placeholder: true };
  }
  const projects = (await getJson('assets/projects/projects.json')) || [];
  V.assets = { manifest, projects };
  V.buildPage(manifest);
  V.initScenes(V.assets);

  const fams = [['Plus Jakarta Sans', [500, 600, 700, 800]], ['Inter', [400, 500, 600, 700]]];
  await Promise.all(fams.flatMap(([f, ws]) => ws.map((w) => document.fonts.load(`${w} 48px "${f}"`, 'Syed Abdul Kareem 0123456789 AaBb'))));
  await document.fonts.ready;
  await Promise.all([...document.images].map((i) => (i.complete && i.naturalWidth ? Promise.resolve() : i.decode().catch(() => {}))));

  window.__frame = (t) => V.frame(t);
  window.__sfx = () => V.collectSfx();
  V.frame(0);
  window.__ready = true;
})();

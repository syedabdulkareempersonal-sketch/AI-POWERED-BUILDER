/* Scene 5 — STUB. Starts pose {470,760,.55,0,-28,0,o.22}. */
V.scene({
  id: 5,
  springIn: true,
  init(ctx) {},
  frame(t, ctx) {},
  pose(t) { return { x: 470, y: 760, s: 0.55, rx: 0, ry: -28, rz: 0, o: 0.22 }; },
  page(t) { return { y: V.page.abs('work'), bar: 0 }; },
});

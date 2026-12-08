/* Scene 4 — STUB. Starts/ends pose {540,1000,.92,rx6,ry-16,rz-2}. */
V.scene({
  id: 4,
  init(ctx) {},
  frame(t, ctx) {},
  pose(t) { return { x: 540, y: 1000, s: 0.92, rx: 6, ry: -16, rz: -2 }; },
  page(t) { return { y: V.page.abs('work'), bar: 0 }; },
});

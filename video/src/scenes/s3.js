/* Scene 3 — STUB. Starts pose {540,1000,1}, page y = anchor('work'); ends same pose, page showing Work. */
V.scene({
  id: 3,
  init(ctx) {},
  frame(t, ctx) {},
  pose(t) { return { x: 540, y: 1000, s: 1 }; },
  page(t) { return { y: V.page.abs('work'), bar: 0 }; },
});

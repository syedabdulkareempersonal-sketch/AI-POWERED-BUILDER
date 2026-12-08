/* Scene 2 — STUB. Starts pose {540,1000,1}, ends pose {540,860,.8}, page y = anchor('work')-120. */
V.scene({
  id: 2,
  init(ctx) {},
  frame(t, ctx) {},
  pose(t) { return { x: 540, y: V.track(t, [[8.25, 1000], [9.0, 860]]), s: V.track(t, [[8.25, 1], [9.0, 0.8]]) }; },
  page(t) { return { y: V.track(t, [[4.2, 0], [10.8, V.page.abs('work') - 120]]), bar: V.track(t, [[4.4, 1], [4.9, 0]]) }; },
});

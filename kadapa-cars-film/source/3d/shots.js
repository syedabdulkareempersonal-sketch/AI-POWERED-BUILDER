// Shot list -> world state at film time t. Everything here is a pure function of t (deterministic).
import * as THREE from 'three';
import { clamp, lerp, smoothstep, mono } from './car.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = (a, b, t) => smoothstep(a, b, t);                      // smooth in/out 0..1 between a..b
const easeOut = (a, b, t) => { const u = clamp((t - a) / (b - a), 0, 1); return 1 - (1 - u) * (1 - u) * (1 - u); };
const easeIn = (a, b, t) => { const u = clamp((t - a) / (b - a), 0, 1); return u * u * u; };
const lin = (a, b, t) => clamp((t - a) / (b - a), 0, 1);
const mix = (a, b, k) => a.clone().lerp(b, k);
// gentle handheld micro drift (metres / radians)
function drift(t, amp = 1) {
  return { x: amp * 0.012 * (Math.sin(t * 0.9) + 0.5 * Math.sin(t * 2.3 + 1.0)), y: amp * 0.010 * (Math.sin(t * 1.3 + 2.0) + 0.5 * Math.sin(t * 3.1)), z: amp * 0.012 * Math.sin(t * 0.7 + 4.0), roll: amp * 0.0015 * Math.sin(t * 0.6 + 1.5) };
}
const TYRE_R = 0.32;
// raise a camera until the terrain no longer blocks the view of the target
function clearView(pos, target, H, margin = 8) {
  for (let it = 0; it < 3; it++) {
    let worst = -1e9;
    for (let i = 1; i < 40; i++) { const u = i / 40; const x = lerp(pos.x, target.x, u), z = lerp(pos.z, target.z, u), y = lerp(pos.y, target.y, u); const h = H(x, z) + margin * (1 - u * 0.8); worst = Math.max(worst, (h - y) / (1 - u)); }
    if (worst > 0) pos.y += worst + 0.5; else break;
  }
  return pos;
}

export class Shots {
  constructor(W, car) {
    this.W = W; this.car = car;
    // ghat road arc-length bookkeeping
    const c = W.ghat.curve; this.ghatLen = c.getLength();
    // find arc-length of the hairpin apex nearest to (10,41,112)
    let best = 1e9, bs = 0; for (let i = 0; i <= 400; i++) { const u = i / 400; const p = c.getPointAt(u); const d = p.distanceTo(V3(10, 41, 112)); if (d < best) { best = d; bs = u; } }
    this.sHair = bs * this.ghatLen;
    this.ghatV = 10.5;
    this.ghatS0 = this.sHair - this.ghatV * 2.2;     // reach the apex at t ~ 26.2
  }
  ghatPose(s) {
    const c = this.W.ghat.curve, u = clamp(s / this.ghatLen, 0, 1);
    const p = c.getPointAt(u), tan = c.getTangentAt(u);
    const heading = Math.atan2(-tan.z, tan.x), pitch = Math.asin(clamp(tan.y, -1, 1));
    // curvature -> body roll
    const u2 = clamp((s + 3) / this.ghatLen, 0, 1), tan2 = c.getTangentAt(u2);
    const h2 = Math.atan2(-tan2.z, tan2.x); let dh = h2 - heading; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI;
    return { pos: p.clone().add(V3(0, 0.05, 0)), heading, pitch, curv: dh / 3 };
  }
  carFrame(pos, heading) { // helper: world point from car-local offset
    const s = Math.sin(heading), c = Math.cos(heading);
    return (lx, ly, lz) => V3(pos.x + c * lx + s * lz, pos.y + ly, pos.z - s * lx + c * lz);
  }

  evaluate(t) {
    const S = {
      world: 'studio', cam: { pos: V3(8, 1.5, 6), look: V3(0, 0.8, 0), fov: 40, roll: 0 },
      car: { visible: true, pos: V3(0, 0, 0), heading: 0, pitch: 0, roll: 0, bob: 0, spin: 0, steer: 0, lights: { drl: 0, head: 0, tail: 0 } },
      studio: { key: 0, rim: 0, fill: 0, bar: { x: 0, i: 0 }, sweep: null, floorEnv: 0.6, dust: 0, env: 0.8 },
      focus: null, aperture: 1.0, mb: 1, exposure: 1.0, driftAmp: 1,
    };
    const d = drift(t);
    if (t < 6) this.studioDetails(t, S);
    else if (t < 14) this.studioReveal(t, S);
    else if (t < 24) this.dawnDrive(t, S);
    else if (t < 32) this.ghatDrive(t, S);
    else if (t < 40) this.viewpoint(t, S);
    else if (t < 43) this.teaPlate(t, S);
    else if (t < 46) this.valleyPlate(t, S);
    else this.hero(t, S);
    // handheld drift
    S.cam.pos.add(V3(d.x, d.y, d.z).multiplyScalar(S.driftAmp)); S.cam.roll += d.roll * S.driftAmp;
    if (S.focus === null) S.focus = S.cam.pos.distanceTo(S.car.visible ? S.car.pos.clone().add(V3(0, 0.8, 0)) : S.cam.look);
    return S;
  }

  // ---------- 0-6: extreme close-ups revealed by a light sweep ----------
  studioDetails(t, S) {
    S.world = 'studio'; S.car.lights = { drl: 1, head: 0, tail: 0.35 };
    S.studio.fill = 0.02; S.studio.floorEnv = 0.05; S.studio.dust = 0.5; S.studio.env = 0.12;
    const sweep = (t0, t1, from, to, target) => { const k = lin(t0, t1, t); return { pos: mix(from, to, k), target, i: 9 * Math.sin(Math.PI * clamp(k, 0, 1)) ** 0.5 }; };
    if (t < 2) {
      const k = ease(0, 2, t);
      S.cam.pos = mix(V3(3.05, 0.98, 1.35), V3(2.92, 0.96, 1.05), k); S.cam.look = mix(V3(2.2, 0.85, 0.66), V3(2.15, 0.84, 0.55), k); S.cam.fov = 24;
      S.studio.sweep = sweep(0, 2.2, V3(1.5, 2.6, 3.5), V3(4.0, 2.2, 1.0), V3(2.25, 0.85, 0.55));
      S.focus = S.cam.pos.distanceTo(V3(2.26, 0.86, 0.62)); S.aperture = 1.6;
    } else if (t < 4) {
      const k = ease(2, 4, t);
      S.cam.pos = mix(V3(3.25, 0.83, 0.55), V3(3.2, 0.80, -0.25), k); S.cam.look = mix(V3(2.3, 0.80, 0.15), V3(2.3, 0.79, -0.1), k); S.cam.fov = 22;
      S.studio.sweep = sweep(2, 4.2, V3(4.5, 2.4, -2.5), V3(4.2, 2.0, 2.5), V3(2.3, 0.8, 0));
      S.focus = S.cam.pos.distanceTo(V3(2.3, 0.8, 0)); S.aperture = 1.6;
    } else {
      const k = ease(4, 6, t);
      S.cam.pos = mix(V3(2.6, 0.42, 2.25), V3(2.1, 0.5, 2.05), k); S.cam.look = mix(V3(1.5, 0.36, 0.8), V3(1.42, 0.45, 0.75), k); S.cam.fov = 26;
      S.studio.sweep = sweep(4, 6.2, V3(-1.0, 2.6, 4.5), V3(4.5, 2.2, 3.5), V3(1.46, 0.5, 0.8)); S.studio.env = 0.3;
      S.focus = S.cam.pos.distanceTo(V3(1.5, 0.4, 0.82)); S.aperture = 1.4;
    }
    S.driftAmp = 0.35;
  }

  // ---------- 6-14: lights rise, slow orbit front 3/4 -> side -> rear 3/4 ----------
  studioReveal(t, S) {
    S.world = 'studio'; S.car.lights = { drl: 1, head: 0, tail: 0.35 };
    const rise = ease(6, 8.5, t);
    S.studio.key = 0.15 + 0.85 * rise; S.studio.rim = 0.2 + 0.8 * rise; S.studio.fill = 0.05 + 0.25 * rise; S.studio.floorEnv = 0.1 + 0.3 * rise; S.studio.env = 0.12 + 0.7 * rise; S.studio.dust = 0.4 * (1 - rise) + 0.15;
    S.studio.bar = { x: lerp(-5.5, 5.5, ease(6, 14, t)), i: 0.35 };
    const az = mono([[6, 38], [9.5, 90], [14, 142]])(t) * Math.PI / 180;   // 0 = front, 90 = side
    const sz = Math.sin(az) ** 2, r = 8.8 + 2.6 * sz, h = lerp(1.1, 1.4, ease(6, 14, t));
    S.cam.pos = V3(Math.cos(az) * r, h, Math.sin(az) * r); S.cam.look = V3(0.1, 0.78, 0); S.cam.fov = 42 + 5 * sz;
    S.focus = r; S.aperture = 0.5; S.driftAmp = 0.6;
    S.exposure = lerp(0.85, 1.0, rise);
  }

  // ---------- 14-24: dawn highway ----------
  dawnDrive(t, S) {
    S.world = 'dawn'; const v = 24, dist = v * (t - 14) + 40;
    const pos = V3(dist, 0, 1.8); const heading = 0;
    S.car.pos = pos; S.car.heading = heading; S.car.spin = dist / TYRE_R; S.car.lights = { drl: 1, head: 0.4, tail: 0.3 }; S.car.blur = 1;
    S.car.bob = 0.006 * Math.sin(dist * 0.9) + 0.004 * Math.sin(dist * 2.3); S.car.pitch = -0.003 + 0.002 * Math.sin(dist * 0.7); S.car.roll = 0.003 * Math.sin(dist * 0.5 + 1);
    const F = this.carFrame(pos, heading);
    if (t < 17) {
      const k = ease(14, 17, t);
      S.cam.pos = F(lerp(3.4, 2.6, k), lerp(0.42, 0.5, k), lerp(3.0, 2.7, k)); S.cam.look = F(lerp(1.5, 1.7, k), 0.5, 0.6); S.cam.fov = 40;
      S.focus = S.cam.pos.distanceTo(F(1.46, 0.4, 0.85)); S.aperture = 0.9; S.mb = 3; S.driftAmp = 0.5;
    } else if (t < 20.5) {
      const k = ease(17, 20.5, t);
      // camera on the right side (sun rises behind the car on the left/+z)
      S.cam.pos = F(lerp(0.4, -0.6, k), lerp(0.95, 1.15, k), lerp(-7.5, -8.5, k)); S.cam.look = F(lerp(0.2, -0.2, k), 0.85, 0); S.cam.fov = 40;
      S.focus = 8; S.aperture = 0.6; S.mb = 2; S.driftAmp = 0.6;
    } else {
      const k = ease(20.5, 24, t);
      S.cam.pos = F(lerp(-9, -62, k), lerp(3.5, 42, k), lerp(4, 30, k)); S.cam.look = F(lerp(1, 22, k), lerp(0.7, 0, k), lerp(0.5, -4, k)); S.cam.fov = lerp(42, 50, k);
      S.focus = null; S.aperture = 0.25; S.mb = 1; S.driftAmp = 0.3;
    }
  }

  // ---------- 24-32: ghat road ----------
  ghatDrive(t, S) {
    S.world = 'ghat'; const s = this.ghatS0 + this.ghatV * (t - 24);
    const g = this.ghatPose(s);
    S.car.pos = g.pos; S.car.heading = g.heading; S.car.pitch = -g.pitch * 0.9 + 0.002 * Math.sin(s * 0.8); S.car.roll = clamp(g.curv * 0.9, -0.03, 0.03); S.car.spin = s / TYRE_R; S.car.steer = clamp(g.curv * 7, -0.45, 0.45);
    S.car.bob = 0.005 * Math.sin(s * 1.1); S.car.lights = { drl: 1, head: 0.5, tail: 0.3 }; S.car.blur = 0.6;
    const F = this.carFrame(g.pos, g.heading);
    if (t < 27.5) {
      const k = ease(24, 27.5, t);
      // drone high above, drifting across the hairpin (world-anchored offset so the car turns under it)
      const anchor = this.ghatPose(this.sHair).pos;
      S.cam.pos = mix(anchor.clone().add(V3(-22, 26, -30)), anchor.clone().add(V3(14, 22, 8)), k); S.cam.look = mix(g.pos.clone().add(V3(0, 0.8, 0)), g.pos.clone().add(V3(0, 0.8, 0)), 0).lerp(anchor, 0.25); S.cam.fov = 40;
      S.focus = S.cam.pos.distanceTo(g.pos); S.aperture = 0.35; S.mb = 2; S.driftAmp = 0.4;
    } else if (t < 30) {
      const k = ease(27.5, 30, t);
      const ahead = this.ghatPose(s + lerp(8.5, 7.5, k));
      S.cam.pos = ahead.pos.clone().add(V3(0, lerp(0.85, 1.05, k), 0)); S.cam.look = g.pos.clone().add(V3(0, 1.15, 0)); S.cam.fov = 40; S.exposure = 1.4;
      S.focus = S.cam.pos.distanceTo(g.pos); S.aperture = 0.45; S.mb = 2; S.driftAmp = 0.8;
    } else {
      const k = lin(30, 32, t);
      const sView = this.ghatS0 + this.ghatV * 7.5; const anchor = this.ghatPose(sView).pos;
      const H = this.W.ghat.heightAt; const cp = g.pos.clone().add(V3(135 - k * 6, 22, 75 - k * 5)); cp.y = Math.max(cp.y, H(cp.x, cp.z) + 16); const lk = g.pos.clone().add(V3(0, 5, 0)); clearView(cp, lk, H, 6); S.cam.pos = cp; S.cam.look = lk; S.cam.fov = 30;
      S.focus = null; S.aperture = 0.2; S.mb = 1; S.driftAmp = 0.5;
    }
  }

  // ---------- 32-40: viewpoint ----------
  viewpoint(t, S) {
    S.world = 'view';
    const D = 18, u = lin(32, 35, t), dd = D * (1 - Math.pow(1 - u, 3));            // eased deceleration to a stop at x = 0
    const x = -D + dd, vel = u < 1 ? 3 * D * (1 - u) * (1 - u) / 3 : 0;
    const pos = V3(x, 0, 0), heading = 0;
    const stopDip = u < 1 ? 0 : 0; const settle = Math.exp(-Math.max(0, t - 35) * 2.5) * Math.cos(Math.max(0, t - 35) * 9);
    S.car.pos = pos; S.car.heading = heading; S.car.spin = (x + 100) / TYRE_R; S.car.pitch = -0.012 * (u < 1 ? (1 - u) : 0) - 0.01 * settle + stopDip;
    S.car.bob = 0.004 * settle; S.car.steer = 0.0; S.car.lights = { drl: 1, head: 1, tail: u < 1 ? 1.0 : 0.6 }; S.car.blur = clamp(vel / 10, 0, 1) * 0.7;
    const F = this.carFrame(pos, heading);
    if (t < 35) {
      const k = ease(32, 35, t);
      S.cam.pos = mix(V3(7.5, 1.2, 4.5), V3(7.0, 1.25, 3.8), k); S.cam.look = pos.clone().add(V3(1.5, 0.8, 0)); S.cam.fov = 36;
      S.focus = S.cam.pos.distanceTo(pos.clone().add(V3(1.5, 0.8, 0))); S.aperture = 0.8; S.driftAmp = 0.7;
    } else if (t < 38) {
      const k = ease(35, 38, t);
      const az = lerp(2.55, 2.0, k), r = 6.4; const target = V3(-1.5, 0.75, 0.9);
      S.cam.pos = V3(target.x + Math.cos(az) * r, lerp(1.2, 1.5, k), target.z + Math.sin(az) * r); S.cam.look = target.clone().add(V3(0, 0.05, 0)); S.cam.fov = 38;
      S.focus = r; S.aperture = 1.0; S.driftAmp = 0.6;
    } else {
      const k = ease(38, 40, t);
      S.cam.pos = mix(V3(-7.5, 3.2, 0.6), V3(-1.5, 2.55, 0.3), k); S.cam.look = mix(V3(20, 2.2, 0), V3(60, 4.0, 0), k); S.cam.fov = lerp(42, 48, k);
      S.focus = null; S.aperture = 0.2; S.driftAmp = 0.4;
    }
  }

  // ---------- 40-43: tea terraces fly-through ----------
  teaPlate(t, S) {
    S.world = 'tea'; S.car.visible = false;
    const k = lin(40, 43, t);
    const H = this.W.tea.heightAt;
    const p = mix(V3(-70, 0, 110), V3(-45, 0, 80), k); p.y = H(p.x, p.z) + lerp(10, 9, k);
    const lk = V3(60, 0, -30); lk.y = H(lk.x, lk.z) + 1; clearView(p, lk, H, 4); S.cam.pos = p; S.cam.look = lk; S.cam.fov = 50; S.focus = 400; S.aperture = 0.0; S.driftAmp = 0.3;
  }
  // ---------- 43-46: sweeping valley ----------
  valleyPlate(t, S) {
    S.world = 'valley'; S.car.visible = false;
    const k = lin(43, 46, t);
    S.cam.pos = mix(V3(-240, 72, 140), V3(-205, 70, 118), k); S.cam.look = mix(V3(250, 30, -120), V3(250, 35, -90), k); S.cam.fov = 52; S.focus = 800; S.aperture = 0.0; S.driftAmp = 0.3;
  }

  // ---------- 46-58: brand hero + CTA hold ----------
  hero(t, S) {
    S.world = 'studio'; S.car.lights = { drl: 1, head: 0.25, tail: 0.35 };
    const k = ease(46, 52, t);
    const az = 36 * Math.PI / 180, r = lerp(11.4, 10.4, k), h = lerp(1.35, 1.25, k);
    S.cam.pos = V3(Math.cos(az) * r, h, Math.sin(az) * r); S.cam.look = V3(0.2, -0.85, 0); S.cam.fov = 40; S.cam.roll = 0;
    S.focus = r; S.aperture = 0.5; S.driftAmp = 0.35;
    const fade = ease(52, 55, t);                           // CTA hold: lights dim, car recedes into a calm gradient
    S.studio.key = lerp(1.0, 0.22, fade); S.studio.rim = lerp(1.0, 0.5, fade); S.studio.fill = lerp(0.3, 0.1, fade); S.studio.floorEnv = lerp(0.3, 0.12, fade); S.studio.dust = 0.12;
    S.studio.bar = { x: lerp(0.6, 0.2, k), i: lerp(0.3, 0.15, fade) }; S.studio.env = lerp(0.8, 0.3, fade); S.studio.key = lerp(1.0, 0.3, fade);
    S.aperture = lerp(0.5, 1.6, fade); S.exposure = lerp(1.0, 0.85, fade);
  }
}

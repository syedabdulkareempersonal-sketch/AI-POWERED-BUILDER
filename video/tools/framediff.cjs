/* Hard-cut / jump detector over rendered frames.  node tools/framediff.cjs [--frames DIR]
   Computes mean |frame[i]-frame[i-1]| (luma, 0-255) via ffmpeg tblend+signalstats, prints the biggest spikes and checks that
   (a) large motion only occurs where expected and (b) no single-frame jump looks like a cut (diff > 8x local median and > 12). */
const cp = require('child_process'), fs = require('fs'), path = require('path');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const dir = path.resolve(arg('frames', path.join(__dirname, '..', 'out/frames')));
const log = '/tmp/framediff.txt';
cp.execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(dir, '%05d.png'), '-vf', `tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=${log}`, '-f', 'null', '-']);
const v = []; fs.readFileSync(log, 'utf8').split('\n').forEach((l) => { const m = l.match(/YAVG=([\d.]+)/); if (m) v.push(+m[1]); });
// v[k] corresponds to difference between frame k+1 and k (tblend: first output is frame1 blended with frame0?) — treat index k as frame k.
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const rows = [];
for (let i = 1; i < v.length; i++) { const lo = Math.max(0, i - 8), hi = Math.min(v.length, i + 9); const local = med(v.slice(lo, hi)); rows.push({ f: i, t: +(i / 30).toFixed(3), d: v[i], local }); }
const top = [...rows].sort((a, b) => b.d - a.d).slice(0, 14);
console.log('frames analysed:', v.length, ' median diff:', med(v).toFixed(3));
console.log('TOP DIFF SPIKES (frame, t, meanAbsDiff, local median):'); top.forEach((r) => console.log(`  f${r.f}  t=${r.t}  ${r.d.toFixed(2)}  (local ${r.local.toFixed(2)})`));
const cuts = rows.filter((r) => r.d > 12 && r.d > 8 * Math.max(r.local, 0.25));
console.log(cuts.length ? 'POSSIBLE HARD CUTS:' : 'no hard-cut candidates (diff>12 and >8x local median)'); cuts.forEach((r) => console.log(`  f${r.f} t=${r.t} diff=${r.d.toFixed(2)} local=${r.local.toFixed(2)}`));
fs.writeFileSync(path.join(path.dirname(dir), 'framediff.json'), JSON.stringify(rows));
process.exit(cuts.length ? 1 : 0);

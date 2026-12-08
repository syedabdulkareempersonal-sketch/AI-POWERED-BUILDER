/* Static rules over video/src (excluding assets/ref). node tools/lint.cjs */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'src');
const files = []; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (p.includes(path.join('assets'))) continue; const s = fs.statSync(p); if (s.isDirectory()) walk(p); else if (/\.(js|html|css)$/.test(f)) files.push(p); } })(root);
const PAL = ['0F172A', '334155', '0369A1', 'FFFFFF', 'F8FAFC', '10B981', 'D4AF37'].map((x) => x.toLowerCase());
// engine/chrome neutrals (phone hardware, shadows) + the projects' own brand colours from the live site
const NEUTRAL = ['020617', '0b1220', '1e293b', '475569', '94a3b8', '0d0e11', '000', '000000', 'fff', '14161c', 'e0ba5c', '111216', 'faecc2', '8c877c'];
const BRAND = ['14264f', '0f7a5c', 'd0202a', '1f6bff', '5b4bff', 'e45626'];
const rules = [
  [/Math\.random\s*\(/, 'Math.random (use V.rand)'], [/Date\.now\s*\(|new Date\s*\(/, 'Date'], [/requestAnimationFrame|setTimeout|setInterval/, 'timer/raf'],
  [/(^|[^-\w])transition\s*:|@keyframes|(^|[^-\w])animation\s*:/m, 'CSS transition/animation'], [/ease\s*:\s*['"]?(none|linear)|cubic-bezier\(\s*0\s*,\s*0\s*,\s*1\s*,\s*1/, 'linear easing'], [/(^|[^-\w])linear(?!-gradient)\b(?!-)/m, "word 'linear' (non-gradient)"],
];
let bad = 0;
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8'), rel = path.relative(root, f);
  const noComments = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  for (const [re, name] of rules) if (re.test(noComments)) { console.log(`LINT ${rel}: ${name}`); bad++; }
  for (const m of noComments.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) { let h = m[1].toLowerCase(); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); if (!PAL.includes(h) && !NEUTRAL.map((x) => x.length === 3 ? x.split('').map((c) => c + c).join('') : x).includes(h) && !BRAND.includes(h)) { console.log(`COLOR ${rel}: #${h} not in palette/neutral/brand`); bad++; } }
}
console.log(bad ? `\nLINT FAIL (${bad})` : `lint ok (${files.length} files)`); process.exit(bad ? 1 : 0);

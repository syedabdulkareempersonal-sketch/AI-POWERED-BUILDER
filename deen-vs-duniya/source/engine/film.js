// Master film: all environments + typography, ordered, with transitions.
import { CUES } from './cues.js';

const MODULES = ['e1_medallion', 'e2_niches', 'e7_fracture', 'e3_chasm', 'e4_glass', 'e5_library', 'e6_dastoor'];

// transition INTO each scene: type (see post.js FS_TRANS): 0 crossfade, 1 ember dissolve, 2 light flash,
// 3 zoom push, 4 dip through black, 5 light wipe right->left. The overlap window is [scene.start, previous.end].
const TRANS_IN = {
  e2_niches: 1,        // medallion halves dissolve into the wall of compartments
  e7_fracture: 1,      // shattered wall's dust dissolves into the cracking floor
  e3_cliffs_dusk: 4,   // out of the silent void, through black, into the two cliffs
  e4_glass_youth: 5,   // light-wipe into the youth's world of separate panels
  e5_library: 0,       // cool glass -> warm arcade
  e3_night: 3,         // push through the library doorway out into the night
  e4_glass_mirror: 0,
  e3_nadir_dawn: 0,
  e2_rituals: 0,
  e6_dastoor: 2,       // light flash into the Dastoor
  e1_close: 2,         // light flash into the reunited medallion
};

const PLACEHOLDER = (id, start, end) => ({
  id: 'missing_' + id, start, end, rs: 0.5,
  frag: `void main(){ vec2 uv = gl_FragCoord.xy/uRes; float s = step(.5, fract((uv.x+uv.y)*8.)); fragColor = vec4(vec3(.25,.05,.05)*(.5+.5*s), 1.); }`,
});
const EXPECTED = {
  e1_medallion: [['e1_open', 0, 9.3], ['e1_close', 165.4, 172]],
  e2_niches: [['e2_niches', 8.8, 22.4], ['e2_rituals', 115, 119.2]],
  e7_fracture: [['e7_fracture', 21.8, 33.7]],
  e3_chasm: [['e3_cliffs_dusk', 33.2, 51.3], ['e3_night', 78.4, 90.2], ['e3_nadir_dawn', 102.5, 115.4]],
  e4_glass: [['e4_glass_youth', 50.8, 63.2], ['e4_glass_mirror', 89.8, 102.9]],
  e5_library: [['e5_library', 62.6, 78.9]],
  e6_dastoor: [['e6_dastoor', 118.6, 166]],
};

const scenes = [];
export const MISSING = [];
for (const m of MODULES) {
  try {
    const mod = await import(`./scenes/${m}.js`);
    scenes.push(...mod.SCENES);
  } catch (e) {
    MISSING.push(m + ': ' + String(e).slice(0, 200));
    for (const [id, s, en] of EXPECTED[m]) scenes.push(PLACEHOLDER(id, s, en));
  }
}
scenes.sort((a, b) => a.start - b.start);
for (const s of scenes) if (TRANS_IN[s.id] !== undefined) s.transIn = { type: TRANS_IN[s.id] };

export const FILM = {
  scenes,
  cues: CUES,
  missing: MISSING,
};

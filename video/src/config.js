/* ──────────────────────────────────────────────────────────────────────────
   config.js — ALL copy and data for the video lives here.
   Edit this file (and nothing else) to change wording or add real ad results,
   then re-render:  node tools/render.cjs
   Rule: only facts that are true.  Each number carries a `source`.
   ────────────────────────────────────────────────────────────────────────── */
window.CONFIG = {
  /* the site the video showcases */
  url: 'syedabdulkareemportfolio.syedabdulkareempersonal.workers.dev',
  urlLines: ['syedabdulkareemportfolio.', 'syedabdulkareempersonal.workers.dev'], // 2-line wrap for 48px lens/final frame

  /* Scene 1 — hero overlay copy (user's brief wording) */
  name: 'Syed Abdul Kareem',
  roles: ['Performance Marketer', 'Growth Strategist', 'AI-Powered Media Buyer'],
  slogan: 'Turning strategy into growth.',

  /* Scene 2 */
  callouts: [
    { text: 'Google Ads',       icon: 'target' },
    { text: 'Meta Ads',         icon: 'infinity' },
    { text: 'SEO',              icon: 'search' },
    { text: 'Content strategy', icon: 'pen' },
  ],
  industries: ['Startups', 'E-commerce', 'Clothing', 'Wellness', 'Real estate'],

  /* Scene 3 — delivered. Built-ins are REAL figures from the live site.
     Add real ad results here later, e.g.
       { id:'roas', value:4.2, decimals:1, suffix:'x', label:'ROAS', chart:'bars', source:'client X, Q3 report' }
     and they render with the same card component, no code changes. */
  METRICS: [
    { id: 'products',  value: 6,    suffix: '',  label: 'products shipped',        chart: 'bars6',
      source: 'site hero stats "Products shipped 6"; Work: "Six real products"' },
    { id: 'hours',     value: 8167, suffix: '+', label: 'hours with AI (est.)',    chart: 'curve', ends: ['2022', 'Now'],
      source: 'site hero stats "Hours with AI (est.) 8,167+"; AI daily since 2022' },
    { id: 'platforms', value: 4,    suffix: '',  label: 'AI platforms, daily',     chart: 'ring4',
      source: 'site hero stats "AI platforms daily 4"; Toolkit' },
    { id: 'cert',      display: 'A+',             label: 'Digital Marketing certified', chart: 'badge',
      source: 'Toolkit: Full Stack Digital Marketing Course, WsCube Tech, Grade A+' },
  ],
  resultChips: [
    { text: 'Kadapa Cars · live',            source: 'PROJECTS: Kadapa Cars "Live"' },
    { text: 'OCTO-SYNTH · 600 parts · 7 modes', source: 'PROJECTS: OCTO-SYNTH MK.IX' },
    { text: 'TKPL · live auction',           source: 'PROJECTS: TKPL' },
  ],

  /* Scene 4 */
  building: 'Building with AI',
  buildingProjects: [
    { key: 'waqtos',     name: 'WaqtOS',     line: 'Salah-centered personal operating system' },
    { key: 'hoor-e-ain', name: 'HOOR-E-AIN', line: 'Wellness, family and love companion with HOOR AI' },
    { key: 'cricapex',   name: 'CricApex',   line: 'Ball-by-ball cricket scoring and tournaments' },
  ],

  /* Scene 5 */
  kinetic: ['Websites.', 'Apps.', 'AI-driven ads.', 'Videos.'],
  cta: 'Contact me',

  /* palette (reference — CSS uses the same values) */
  palette: { navy: '#0F172A', slate: '#334155', blue: '#0369A1', white: '#FFFFFF', ice: '#F8FAFC', ok: '#10B981', gold: '#D4AF37' },
};

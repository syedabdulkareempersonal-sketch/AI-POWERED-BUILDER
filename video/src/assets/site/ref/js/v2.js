(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pad = (n) => String(n).padStart(2, '0');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hasGsap = typeof gsap !== 'undefined';
  if (hasGsap && typeof ScrollTrigger !== 'undefined') gsap.registerPlugin(ScrollTrigger);

  /* ---------- Projects ---------- */
  const PROJECTS = [
    {
      name: 'TKPL', kind: 'Cricket League Platform',
      logo: 'assets/img/tkpl-logo.webp', plate: '#ffffff', brand: '#14264f',
      blurb: 'A complete platform for the Kadapa Premier League: player registration, live franchise auction and a branded YouTube overlay, all under the TKPL name.',
      desc: 'A complete platform for TKPL, the Guru Lazer Red Hard Tennis Kadapa Premier League. Players register online, franchises bid in a live auction run from a presenter screen, and a branded YouTube overlay shows the auction on the broadcast, all under the TKPL name and identity. Built with AI from player registration to auction night.',
      tags: ['Player registration', 'Live franchise auction', 'YouTube live overlay', 'Presenter control screen', 'Franchise and player profiles', 'PDF receipts with QR', 'Telugu and English text', 'Branded poster kit'],
      shots: ['assets/img/tkpl-hero.webp', 'assets/img/tkpl-sultans.webp', 'assets/img/tkpl-kingstars.webp'],
      url: '',
    },
    {
      name: 'WaqtOS', kind: 'Personal Operating System',
      logo: 'assets/img/waqtos-logo.webp', plate: '#ffffff', brand: '#0f7a5c',
      desc: 'A Salah-centered personal operating system. It brings worship, time management, tasks, schedules and daily responsibilities into one place, so Muslims can live a more organized, balanced and purposeful life.',
      tags: ['Salah-centered', 'Time management', 'Tasks and schedules', 'Daily responsibilities'],
      url: '',
    },
    {
      name: 'HOOR-E-AIN', kind: 'App with AI Companion',
      logo: 'assets/img/hoor-e-ain-logo.webp', plate: '#000000', brand: '#d0202a',
      desc: 'A lifetime wellness, family and love companion. It organizes daily routines, tracks health and habits, supports spiritual and personal growth, keeps a private journal, and includes HOOR AI for everyday questions and support.',
      tags: ['Daily routines', 'Health and habits', 'Spiritual and personal growth', 'Private journal', 'HOOR AI'],
      url: '',
    },
    {
      name: 'CricApex', kind: 'Sports App',
      logo: 'assets/img/cricapex-logo.webp', plate: '#ffffff', brand: '#1f6bff',
      blurb: 'A full cricket scoring and tournament platform: ball-by-ball live scoring, digital scorecards and player statistics, plus league and knockout tournaments.',
      desc: 'A full cricket scoring and tournament platform: ball-by-ball live scoring, digital scorecards and player statistics, plus league and knockout tournaments with automatic fixtures, a points table and Net Run Rate. Also includes live match following, live broadcasting support, and player and team records.',
      tags: ['Ball-by-ball live scoring', 'Digital scorecards', 'Player statistics', 'League & knockout tournaments', 'Automatic fixtures', 'Points table & Net Run Rate', 'Live match following', 'Live broadcasting support', 'Player & team records'],
      url: '',
    },
    {
      name: 'Kadapa Cars', kind: 'Car rental website · Live',
      logo: 'assets/img/kadapa-cars-logo.webp', plate: '#ffffff', brand: '#5b4bff',
      desc: 'A self-drive car rental website for Kadapa. Visitors explore the 7-seater Maruti Suzuki Ertiga in a 9-image gallery, choose self-drive or a trip with a driver, pick collection and return dates, and book in one tap on WhatsApp, with no app or sign-up.',
      tags: ['Self-drive rentals', 'With-driver trips', 'Date & time booking', 'WhatsApp booking', '9-image car gallery', 'Mobile-first, no sign-up'],
      shots: ['assets/img/kadapa-shot-1.webp', 'assets/img/kadapa-shot-2.webp', 'assets/img/kadapa-shot-3.webp'],
      url: 'https://kadapacars.com/',
    },
    {
      name: 'OCTO-SYNTH MK.IX', kind: '3D Biomechanical Robotics · Live',
      logo: 'assets/img/octo-synth-logo.svg', plate: '#14161c', brand: '#e45626',
      embedUrl: 'octopus-lab/index.html',
      blurb: 'An interactive 600-part 3D biomechanical octopus robotics & CAD teardown lab running in WebGL, with 7 operating modes, real-time kinematic sliders, subsystem isolation, and procedural audio.',
      desc: 'An interactive 600-part 3D biomechanical octopus robotics and CAD teardown laboratory built with Three.js and WebGL. Operate all 7 kinematic modes, scrub real-time explosion, petal deployment, and tele-optics sliders, isolate 6 internal subsystems, switch 3 studio lighting bays, and toggle procedural WebAudio mechanical foley.',
      tags: ['600-part articulated 3D rig', '7 live operating modes', 'Interactive CAD teardown', '6 isolatable subsystems', 'Real-time kinematic sliders', '3 studio lighting bays', 'Procedural WebAudio foley', 'Orbit & click-to-inspect'],
      url: 'https://robot-octopus-mk9.syedabdulkareempersonal.workers.dev/',
      repo: 'https://github.com/syedabdulkareempersonal-sketch/robot-octopus-mk9',
    },
  ];
  const brandGrad = (b) => `--b1:${b};--b2:color-mix(in srgb, ${b} 32%, #0d0e11)`;
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ---------- Theme ---------- */
  const themeBtn = $('#themeBtn');
  const metaTheme = $('meta[name="theme-color"]');
  const syncThemeUi = () => {
    const light = root.dataset.theme === 'light';
    themeBtn.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    if (metaTheme) metaTheme.content = light ? '#f6f2e9' : '#111216';
  };
  themeBtn.addEventListener('click', () => {
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* storage unavailable */ }
    syncThemeUi();
  });
  syncThemeUi();

  /* ---------- Smooth scroll (Lenis) ---------- */
  let lenis = null;
  if (!reduced && typeof Lenis !== 'undefined') {
    lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.95 });
    if (hasGsap) {
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
    } else {
      const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
      requestAnimationFrame(raf);
    }
  }
  const scrollToEl = (el, off = -8) => {
    if (!el) return;
    if (lenis) lenis.scrollTo(el, { offset: off, duration: 1.3 });
    else el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };
  $$('a[href^="#"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      if (id.length < 2) return;
      const el = $(id);
      if (!el) return;
      e.preventDefault();
      closeMenu();
      scrollToEl(id === '#top' ? document.body : el, id === '#process' ? 0 : -8);
    });
  });

  /* ---------- Nav: sliding indicator + mobile menu ---------- */
  const navLinks = $('#navLinks');
  const navInd = $('#navInd');
  const burger = $('#burger');
  const navAnchors = $$('a', navLinks);
  let activeNav = 'top';
  const placeInd = () => {
    const a = navAnchors.find((x) => x.dataset.nav === activeNav);
    navAnchors.forEach((x) => { x.classList.toggle('is-active', x === a); });
    if (!a || getComputedStyle(navInd).display === 'none') { navInd.style.width = '0px'; return; }
    navInd.style.width = a.offsetWidth + 'px';
    navInd.style.transform = `translateX(${a.offsetLeft}px)`;
  };
  function closeMenu() {
    navLinks.classList.remove('is-open');
    burger.setAttribute('aria-expanded', 'false');
  }
  burger.addEventListener('click', () => {
    const open = navLinks.classList.toggle('is-open');
    burger.setAttribute('aria-expanded', String(open));
  });
  addEventListener('resize', placeInd);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeInd);
  placeInd();

  const sectionMap = { top: 'top', work: 'work', services: 'services', marketing: 'marketing', reel: 'reel', process: 'process', about: 'about', toolkit: 'about', contact: '' };
  const sectionEls = $$('[data-section]');
  const updateActive = () => {
    const mid = innerHeight * 0.4;
    let cur = 'top';
    sectionEls.forEach((s) => { if (s.getBoundingClientRect().top <= mid) cur = s.dataset.section; });
    const key = sectionMap[cur] ?? cur;
    if (key !== activeNav) { activeNav = key; placeInd(); }
  };
  addEventListener('scroll', updateActive, { passive: true });
  updateActive();

  /* ---------- Hero: rotating word ---------- */
  const rot = $('#rot');
  if (rot) {
    const words = $$('.rot__w', rot);
    let wi = 0;
    const start = () => {
      if (reduced || !hasGsap) return;
      gsap.set(words, { yPercent: 55, opacity: 0 });
      gsap.set(words[0], { yPercent: 0, opacity: 1 });
      setInterval(() => {
        const cur = words[wi];
        wi = (wi + 1) % words.length;
        const next = words[wi];
        gsap.to(cur, { yPercent: -55, opacity: 0, duration: .5, ease: 'power3.inOut' });
        gsap.fromTo(next, { yPercent: 55, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .6, ease: 'power3.out', delay: .12 });
      }, 2600);
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(start); else start();
  }

  /* ---------- Hero: 3D carousel of project cards ---------- */
  const deck = $('#deck');
  const DECK = [
    { img: 'assets/img/kadapa-shot-1.webp', t: 'Kadapa Cars', s: 'Booking site' },
    { img: 'assets/img/tkpl-hero.webp', t: 'TKPL', s: 'League platform', pos: '70% 50%' }, { img: 'assets/video/reel-3-poster.jpg', t: 'Kadapa Cars ad', s: 'AI video' },
    { p: 1 }, { img: 'assets/img/kadapa-shot-2.webp', t: 'Kadapa Cars', s: 'Gallery' },
    { p: 3 }, { img: 'assets/video/reel-poster.jpg', t: 'AI Recap', s: 'AI reel' },
    { p: 4 }, { img: 'assets/img/kadapa-shot-3.webp', t: 'Kadapa Cars', s: 'WhatsApp booking' },
    { p: 2 }, { img: 'assets/video/deen-vs-duniya-poster.jpg', t: 'Deen vs Duniya', s: 'AI film' },
    { p: 5 },
  ];
  const deckEls = DECK.map((d) => {
    const el = document.createElement('figure');
    if (d.img) {
      el.className = 'dcard';
      el.innerHTML = `<img class="cover" src="${d.img}" alt="" loading="lazy" draggable="false" style="object-position:${d.pos || '50% 50%'}"><figcaption>${esc(d.t)}<small>${esc(d.s)}</small></figcaption>`;
    } else {
      const p = PROJECTS[d.p];
      el.className = 'dcard dcard--plate';
      el.style.cssText = `${brandGrad(p.brand)};--plate:${p.plate}`;
      el.innerHTML = `<div class="plate"><img src="${p.logo}" alt="" loading="lazy" draggable="false"></div><figcaption>${esc(p.name)}<small>${esc(p.kind.split('·')[0].trim())}</small></figcaption>`;
    }
    deck.appendChild(el);
    return el;
  });
  const N = deckEls.length;
  const deckImgs = deckEls.map((el) => $('img.cover', el));
  let drift = 0, scrollKick = 0, ptrX = 0;
  const paintDeck = () => {
    const w = deckEls[0].offsetWidth || 240;
    const narrow = innerWidth < 700;
    const spacing = w * (narrow ? 0.86 : 0.78);
    deckEls.forEach((el, i) => {
      let off = (((i - drift) % N) + N) % N;
      if (off > N / 2) off -= N;
      const a = Math.abs(off);
      const x = off * spacing;
      const y = a * a * 3.2;
      const z = -a * 90;
      const ry = clamp(-off * 15, -52, 52);
      const s = a < 0.5 ? 1.08 - a * 0.1 : 1.03 - Math.min(a, 6) * 0.045;
      const op = clamp(1.15 - a / (N / 2 - 0.4), 0, 1);
      el.style.transform = `translate(-50%,-50%) translate3d(${x}px,${y}px,${z}px) rotateY(${ry}deg) scale(${s})`;
      el.style.opacity = op;
      el.style.zIndex = 100 - Math.round(a * 10);
      if (deckImgs[i]) deckImgs[i].style.transform = `translateX(${(-off * 7).toFixed(2)}%) scale(1.22)`;
    });
  };
  paintDeck();
  if (!reduced) {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      drift += dt * (0.34 + ptrX * 0.5) + scrollKick;
      scrollKick *= 0.86;
      paintDeck();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    if (finePointer) deck.parentElement.addEventListener('pointermove', (e) => { ptrX = (e.clientX / innerWidth - 0.5) * 2; }, { passive: true });
    if (lenis) lenis.on('scroll', ({ velocity }) => { scrollKick = clamp(scrollKick + velocity * 0.0009, -0.12, 0.12); });
  }

  /* ---------- Tools marquee: duplicate for a seamless loop ---------- */
  const track = $('#toolsTrack');
  if (track) {
    [...track.children].forEach((li) => { const c = li.cloneNode(true); c.setAttribute('aria-hidden', 'true'); track.appendChild(c); });
    if (hasGsap && !reduced) {
      track.style.animation = 'none';
      const mq = gsap.to(track, { xPercent: -50, ease: 'none', duration: 42, repeat: -1 });
      if (lenis) lenis.on('scroll', ({ velocity }) => {
        gsap.to(mq, { timeScale: 1 + Math.min(Math.abs(velocity) * 0.5, 7), duration: 0.25, overwrite: true });
        gsap.to(mq, { timeScale: 1, duration: 1.4, delay: 0.25, ease: 'power2.out' });
      });
    }
  }

  /* ---------- Work: folder cards ---------- */
  const grid = $('#projects');
  const sheetsFor = (p) => {
    const plate = `<div class="sheet sheet--plate" style="${brandGrad(p.brand)};--plate:${p.plate}"><div class="plate"><img src="${p.logo}" alt="" loading="lazy" draggable="false"></div></div>`;
    const ui = `<div class="sheet sheet--plate" style="${brandGrad(p.brand)}"><span style="position:absolute;left:12%;right:12%;top:16%;height:9%;border-radius:99px;background:rgba(255,255,255,.28)"></span><span style="position:absolute;left:12%;width:46%;top:36%;height:6%;border-radius:99px;background:rgba(255,255,255,.18)"></span><span style="position:absolute;left:12%;width:62%;top:50%;height:6%;border-radius:99px;background:rgba(255,255,255,.18)"></span><span style="position:absolute;left:12%;width:30%;bottom:14%;height:14%;border-radius:99px;background:#e0ba5c"></span></div>`;
    if (p.shots) return p.shots.map((s) => `<div class="sheet"><img class="cover" src="${s}" alt="" loading="lazy" draggable="false"></div>`).join('');
    const tag = (t) => `<div class="sheet sheet--plate" style="${brandGrad(p.brand)}"><b class="sheet__t">${esc(t)}</b></div>`;
    return tag(p.tags[0]) + plate + tag(p.tags[1]);
  };
  grid.innerHTML = PROJECTS.map((p, i) => `
    <button class="folder" type="button" data-i="${i}" aria-label="Open case study: ${esc(p.name)}">
      <div class="folder__sheets" aria-hidden="true">${sheetsFor(p)}</div>
      <div class="folder__front">
        ${p.url ? '<p class="folder__live">Live</p>' : ''}
        <p class="folder__kind">${esc(p.kind)}</p>
        <h3 class="folder__name">${esc(p.name)}</h3>
        <p class="folder__desc">${esc(p.blurb || p.desc)}</p>
        <div class="folder__meta">
          <ul class="folder__chips">${p.tags.slice(0, 3).map((t) => `<li>${esc(t)}</li>`).join('')}${p.tags.length > 3 ? `<li>+${p.tags.length - 3}</li>` : ''}</ul>
          <span class="folder__go" aria-hidden="true">${ARROW}</span>
        </div>
      </div>
    </button>`).join('');

  /* ---------- Case study dialog ---------- */
  const caseDlg = $('#case');
  caseDlg.setAttribute('data-lenis-prevent', '');
  const caseLab = $('#caseLab');
  let current = 0, lastBtn = null;
  const clearLab = () => { caseLab.innerHTML = ''; };
  function fillCase() {
    const p = PROJECTS[current];
    $('#casePlate').style.setProperty('--plate', p.plate);
    $('#caseImg').src = p.logo; $('#caseImg').alt = `${p.name} logo`;
    $('#caseKind').textContent = p.kind;
    $('#caseName').textContent = p.name;
    const st = [];
    if (p.url) st.push(`<a href="${p.url}" target="_blank" rel="noopener noreferrer">Visit live ↗</a>`);
    if (p.repo) st.push(`<a href="${p.repo}" target="_blank" rel="noopener noreferrer">GitHub repo ↗</a>`);
    $('#caseStatus').innerHTML = st.length ? st.join('<span class="case__sep" aria-hidden="true">·</span>') : 'Built with AI · live link coming soon';
    clearLab();
    if (p.embedUrl) {
      const th = root.dataset.theme === 'light' ? 'alabaster' : 'graphite';
      caseLab.innerHTML = `<iframe src="${p.embedUrl}?embed=1&amp;theme=${th}" title="${esc(p.name)} interactive 3D lab" allow="autoplay" loading="lazy"></iframe>`;
    }
    $('#caseDesc').textContent = p.desc;
    $('#caseFeatures').innerHTML = p.tags.map((t) => `<li>${esc(t)}</li>`).join('');
    $('#caseShots').innerHTML = (p.shots || []).map((s, k) => `<img src="${s}" alt="${esc(p.name)} screen ${k + 1}" loading="lazy">`).join('');
    $('#caseCount').textContent = `${pad(current + 1)} / ${pad(PROJECTS.length)}`;
    caseDlg.scrollTop = 0;
  }
  function openCase(i, btn) {
    current = i; lastBtn = btn; fillCase();
    if (typeof caseDlg.showModal === 'function') caseDlg.showModal(); else caseDlg.setAttribute('open', '');
    if (lenis) lenis.stop();
    $('#caseClose').focus({ preventScroll: true });
  }
  const step = (d) => { current = (current + d + PROJECTS.length) % PROJECTS.length; fillCase(); };
  grid.addEventListener('click', (e) => { const b = e.target.closest('.folder'); if (b) openCase(+b.dataset.i, b); });
  caseDlg.addEventListener('close', () => { clearLab(); if (lenis) lenis.start(); if (lastBtn) lastBtn.focus({ preventScroll: true }); });
  $('#caseClose').addEventListener('click', () => caseDlg.close());
  $('#casePrev').addEventListener('click', () => step(-1));
  $('#caseNext').addEventListener('click', () => step(1));
  caseDlg.addEventListener('click', (e) => { if (e.target === caseDlg) caseDlg.close(); });
  caseDlg.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });

  /* ---------- Services: cursor-following preview ---------- */
  const peek = $('#peek');
  const PEEK = ['AI Apps', 'AI Websites', 'AI Videos', 'AI Brand', 'Marketing'];
  if (finePointer && peek && hasGsap) {
    const qx = gsap.quickTo(peek, 'x', { duration: .45, ease: 'power3.out' });
    const qy = gsap.quickTo(peek, 'y', { duration: .45, ease: 'power3.out' });
    const list = $('#svcList');
    list.addEventListener('pointermove', (e) => { qx(e.clientX + 26); qy(e.clientY - 70); });
    $$('.svc__row', list).forEach((row) => {
      row.addEventListener('pointerenter', () => {
        const i = +row.dataset.i;
        $('#peekN').textContent = pad(i + 1);
        $('#peekT').textContent = PEEK[i];
        peek.classList.add('is-on');
      });
      row.addEventListener('pointerleave', () => peek.classList.remove('is-on'));
    });
  }

  $$('.svc__row[data-href]').forEach((row) => {
    const go = () => scrollToEl($(row.dataset.href), -8);
    row.addEventListener('click', go);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  });
  const PEEK_ = null; void PEEK_;

  /* ---------- Reel: vertical 3D stack driven by scroll ---------- */
  const REEL = [
    { title: 'AI Recap', tag: 'Portrait reel', poster: 'assets/video/reel-poster.jpg', video: 'assets/video/reel.mp4', cls: 'vcard--p' },
    { title: 'Deen vs Duniya', tag: 'AI film', poster: 'assets/video/deen-vs-duniya-poster.jpg', video: 'assets/video/deen-vs-duniya.mp4', cls: 'vcard--l' },
    { title: 'Kadapa Cars', tag: 'AI ad', poster: 'assets/video/reel-3-poster.jpg', video: 'assets/video/kadapa-cars-ad.mp4', cls: 'vcard--l' },
  ];
  const reelRow = $('#reelStage');
  const reelPin = $('#reelPin');
  reelRow.innerHTML = REEL.map((v, i) => `
    <article class="vcard ${v.cls}" data-i="${i}">
      <i class="vbg" style="background-image:url(${v.poster})"></i>
      <img class="poster" src="${v.poster}" alt="" loading="lazy" draggable="false">
      <div class="vcard__shade"></div>
      <div class="vcard__bar"><div><small>${esc(v.tag)}</small><b>${esc(v.title)}</b></div>
        <button class="vcard__play" type="button" aria-label="Play ${esc(v.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.8v12.4a.8.8 0 0 0 1.22.68l9.8-6.2a.8.8 0 0 0 0-1.36l-9.8-6.2a.8.8 0 0 0-1.22.68Z" fill="currentColor"/></svg></button></div>
    </article>`).join('');
  const reelCards = $$('.vcard', reelRow);
  $('#reelTot').textContent = String(REEL.length).padStart(2, '0');
  const reelNum = $('#reelNum');
  let reelP = 0;
  const paintReel = (p) => {
    reelP = p;
    const h = reelCards[0].offsetHeight;
    reelCards.forEach((c, i) => {
      const o = i - p, a = Math.abs(o);
      const y = o * h * 0.72;
      const sc = 1 - Math.min(a, 2) * 0.1;
      const rx = clamp(o, -1.5, 1.5) * -14;
      c.style.transform = `translate3d(-50%, calc(-50% + ${y.toFixed(1)}px), ${(-a * 120).toFixed(0)}px) rotateX(${rx.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
      c.style.opacity = clamp(1 - a * 0.5, 0, 1).toFixed(3);
      c.style.zIndex = String(10 - Math.round(a * 4));
      c.style.pointerEvents = a < 0.5 ? 'auto' : 'none';
    });
    reelNum.textContent = String(clamp(Math.round(p), 0, REEL.length - 1) + 1).padStart(2, '0');
  };
  if (reduced || !hasGsap) {
    reelPin.classList.add('is-flat');
  } else {
    paintReel(0);
    ScrollTrigger.create({ trigger: reelPin, start: 'top top', end: 'bottom bottom', onUpdate: (self) => paintReel(self.progress * (REEL.length - 1)), invalidateOnRefresh: true });
    addEventListener('resize', () => paintReel(reelP));
  }
  const stopAllReel = () => {
    $$('.vcard.is-playing', reelRow).forEach((c) => {
      $$('video, iframe', c).forEach((n) => n.remove());
      c.classList.remove('is-playing');
    });
  };
  reelRow.addEventListener('click', (e) => {
    const card = e.target.closest('.vcard');
    if (!card || card.classList.contains('is-playing')) return;
    stopAllReel();
    const v = REEL[+card.dataset.i];
    card.classList.add('is-playing');
    if (v.video) {
      const el = document.createElement('video');
      el.src = v.video; el.controls = true; el.autoplay = true; el.playsInline = true; el.poster = v.poster;
      card.appendChild(el);
      el.play().catch(() => {});
    } else {
      const f = document.createElement('iframe');
      f.src = v.embed; f.title = v.title; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
      card.appendChild(f);
    }
  });

  /* ---------- Process: glowing rope that draws itself on scroll ---------- */
  const ropeBox = $('#rope');
  const ropeSvg = $('#ropeSvg');
  const ropeLine = $('#ropeLine');
  const ropeGhost = $('#ropeGhost');
  const ropeHead = $('#ropeHead');
  const nodes = $$('#ropeNodes li');
  let ropeLen = 1, ropeProg = 0, nodeT = [];
  let tailExtra = 0, ropeAnchor = null;
  const buildRope = () => {
    const box = ropeBox.getBoundingClientRect();
    const W = box.width, H = box.height;
    if (!W || !H || !nodes.length) return;
    ropeSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const pts = nodes.map((li) => { const m = $('i', li).getBoundingClientRect(); return { x: m.left - box.left + m.width / 2, y: m.top - box.top + m.height / 2 }; });
    const last = pts[pts.length - 1];
    const lan = $('#lanyard');
    let tail = null;
    if (lan) { const lr = lan.getBoundingClientRect(); const ab = $('#about').getBoundingClientRect(); tail = { x: lr.left + lr.width / 2 - box.left, y: ab.top - box.top }; if (tail.y < last.y + 60) tail = null; }
    if (!ropeAnchor) { ropeAnchor = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); ropeAnchor.setAttribute('r', '8'); ropeAnchor.setAttribute('class', 'rope__anchor'); ropeSvg.appendChild(ropeAnchor); }
    if (tail) { ropeAnchor.setAttribute('cx', tail.x); ropeAnchor.setAttribute('cy', tail.y); ropeAnchor.style.display = ''; } else ropeAnchor.style.display = 'none';
    let d = `M ${pts[0].x} 0 L ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dy = b.y - a.y;
      d += ` C ${a.x} ${a.y + dy * 0.9}, ${b.x} ${b.y - dy * 0.9}, ${b.x} ${b.y}`;
    }
    if (tail) { const dy = tail.y - last.y; d += ` C ${last.x} ${last.y + dy * 0.55}, ${tail.x} ${tail.y - dy * 0.55}, ${tail.x} ${tail.y}`; tailExtra = tail.y - H; }
    else { d += ` L ${last.x} ${H}`; tailExtra = 0; }
    ropeLine.setAttribute('d', d);
    ropeGhost.setAttribute('d', d);
    ropeLen = ropeLine.getTotalLength();
    ropeLine.style.strokeDasharray = ropeLen;
    nodeT = pts.map((pt) => { let lo = 0, hi = ropeLen; for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (ropeLine.getPointAtLength(m).y < pt.y) lo = m; else hi = m; } return lo / ropeLen; });
    paintRope(ropeProg);
  };
  const paintRope = (p) => {
    ropeProg = p;
    ropeLine.style.strokeDashoffset = ropeLen * (1 - p);
    const pt = ropeLine.getPointAtLength(Math.max(0.001, ropeLen * p));
    ropeHead.setAttribute('cx', pt.x); ropeHead.setAttribute('cy', pt.y);
    ropeHead.style.opacity = p > 0.995 ? 0 : 1;
    if (ropeAnchor) ropeAnchor.classList.toggle('is-on', p > 0.985);
    nodes.forEach((li, i) => li.classList.toggle('is-on', p >= nodeT[i] - 0.012));
  };
  buildRope();
  addEventListener('resize', () => { buildRope(); if (hasGsap) ScrollTrigger.refresh(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(buildRope);
  addEventListener('load', () => { buildRope(); if (hasGsap) ScrollTrigger.refresh(); });
  if (reduced || !hasGsap) {
    paintRope(1);
  } else {
    ScrollTrigger.create({
      trigger: '#rope',
      start: 'top 62%',
      end: () => 'bottom+=' + Math.max(0, tailExtra) + ' 66%',
      onUpdate: (self) => paintRope(self.progress),
      invalidateOnRefresh: true,
    });
  }

  /* ---------- About: typewriter + swinging badge ---------- */
  const helloName = $('#helloName');
  const helloRole = $('#helloRole');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const NAME = helloName ? helloName.textContent : '';
  const ROLES = ['an AI Product Engineer', 'an app and website builder', 'an AI video creator', 'a brand content maker'];
  async function typewriter() {
    helloName.textContent = '';
    helloRole.textContent = '';
    for (const ch of NAME) { helloName.textContent += ch; await sleep(55); }
    await sleep(350);
    let ri = 0;
    for (;;) {
      const text = ROLES[ri % ROLES.length];
      for (let i = 1; i <= text.length; i++) { helloRole.textContent = text.slice(0, i); await sleep(42); }
      await sleep(1700);
      for (let i = text.length; i >= 0; i--) { helloRole.textContent = text.slice(0, i); await sleep(22); }
      await sleep(260);
      ri++;
    }
  }
  if (helloName && !reduced && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); typewriter(); } }, { threshold: 0.35 });
    io.observe($('#hello'));
  }

  const lanyard = $('#lanyard');
  const swing = $('#swing');
  const ropeEl = $('.lanyard__rope', lanyard);
  const badgeEl = $('.badge', swing);
  /* Rubber-cord badge: drag it anywhere, release and it snaps back with an elastic, bouncy swing. */
  let ang = 0, avel = 0, str = 0, svel = 0, dragging = false, ropeBase = 0;
  const placeLanyard = () => {
    const sec = $('#about');
    const up = lanyard.getBoundingClientRect().top - sec.getBoundingClientRect().top;
    swing.style.top = -up + 'px';
    ropeBase = up + 60;
    ropeEl.style.height = ropeBase + str + 'px';
  };
  placeLanyard();
  addEventListener('resize', placeLanyard);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeLanyard);
  swing.style.touchAction = 'none';
  const paintSwing = () => {
    swing.style.transform = `rotate(${ang}rad)`;
    ropeEl.style.height = (ropeBase + str) + 'px';
  };
  if (!reduced) {
    let last = performance.now();
    let tAng = 0, tStr = 0;
    const tick = (now) => {
      const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
      if (dragging) {
        const pa = ang, ps = str;
        ang += (tAng - ang) * Math.min(1, dt * 28);
        str += (tStr - str) * Math.min(1, dt * 22);
        avel = (ang - pa) / Math.max(dt, 0.001) * 0.9 + avel * 0.1;
        svel = (str - ps) / Math.max(dt, 0.001) * 0.9 + svel * 0.1;
      } else {
        const steps = 3, h = dt / steps;
        for (let i = 0; i < steps; i++) {
          avel += (-26 * Math.sin(ang) - 0.85 * avel) * h;
          ang += avel * h;
          svel += (-120 * str - 4.6 * svel) * h;
          str += svel * h;
        }
        str = clamp(str, -46, 320);
        if (Math.abs(ang) < 0.0004 && Math.abs(avel) < 0.003) { ang = 0; avel = 0; }
        if (Math.abs(str) < 0.05 && Math.abs(svel) < 0.4) { str = 0; svel = 0; }
      }
      paintSwing();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    if (lenis) lenis.on('scroll', ({ velocity }) => { if (!dragging) avel += clamp(velocity * 0.01, -0.6, 0.6); });
    if ('IntersectionObserver' in window) {
      const io2 = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io2.disconnect(); avel += 2.4; } }, { threshold: 0.3 });
      io2.observe(lanyard);
    }
    let pivot = { x: 0, y: 0 }, grab = { x: 0, y: 0 }, R0 = 400;
    swing.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = true; swing.setPointerCapture(e.pointerId);
      swing.style.cursor = 'grabbing';
      pivot = { x: lanyard.getBoundingClientRect().left + lanyard.clientWidth / 2, y: lanyard.getBoundingClientRect().top + parseFloat(swing.style.top || 0) };
      const br = badgeEl.getBoundingClientRect();
      grab = { x: e.clientX - (br.left + br.width / 2), y: e.clientY - (br.top + br.height / 2) };
      R0 = badgeEl.offsetTop + badgeEl.offsetHeight / 2 - str;
      tAng = ang; tStr = str;
    });
    swing.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const vx = e.clientX - grab.x - pivot.x, vy = Math.max(40, e.clientY - grab.y - pivot.y);
      const r = Math.hypot(vx, vy);
      tAng = clamp(-Math.atan2(vx, vy), -1.25, 1.25);
      const d = r - R0;
      tStr = d >= 0 ? 190 * Math.tanh(d / 190) : Math.max(-46, d * 0.5);
    });
    const release = () => {
      if (!dragging) return;
      dragging = false;
      swing.style.cursor = '';
      avel = clamp(avel, -9, 9); svel = clamp(svel, -900, 900);
    };
    swing.addEventListener('pointerup', release);
    swing.addEventListener('pointercancel', release);
  }

  /* ---------- Live hours + count-up numbers ---------- */
  const HOURS_BASE = 8000;
  const HOURS_EPOCH = Date.parse('2026-11-30T18:00:00+05:30');
  const liveHours = () => HOURS_BASE + Math.max(0, Math.floor((Date.now() - HOURS_EPOCH) / 3600000));
  const hoursEl = $('#hoursStat');
  if (hoursEl) { hoursEl.dataset.count = String(liveHours()); hoursEl.textContent = liveHours().toLocaleString('en-US'); }
  const countUp = () => {
    $$('.stats [data-count]').forEach((el) => {
      const to = +el.dataset.count;
      if (reduced || !hasGsap) { el.textContent = to.toLocaleString('en-US'); return; }
      const o = { v: 0 };
      gsap.to(o, { v: to, duration: 1.8, ease: 'power3.out', delay: .4, onUpdate: () => { el.textContent = Math.round(o.v).toLocaleString('en-US'); } });
    });
  };

  /* ---------- Reveal-on-scroll for sections ---------- */
  if (hasGsap && !reduced) {
    const reveals = ['.shead .eyebrow', '.folder', '.svc__row', '.kcard', '.cred', '.kit__chips > div', '.clink', '.journey li'];
    reveals.forEach((sel) => {
      $$(sel).forEach((el) => {
        gsap.from(el, { y: 44, opacity: 0, duration: .9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
      });
    });
  }


  /* ---------- Award-level polish: split-word headings, cursor, magnetic, tilt, nav, progress ---------- */
  function typeSetup(el) {
    const label = el.textContent.replace(/\s+/g, ' ').trim();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts = []; while (walker.nextNode()) texts.push(walker.currentNode);
    const chars = [];
    texts.forEach((n) => {
      const frag = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach((tok) => {
        if (!tok) return;
        if (/^\s+$/.test(tok)) { frag.appendChild(document.createTextNode(' ')); return; }
        const w = document.createElement('span'); w.className = 'tw';
        [...tok].forEach((c) => { const sp = document.createElement('span'); sp.className = 'ch'; sp.textContent = c; w.appendChild(sp); chars.push(sp); });
        frag.appendChild(w);
      });
      n.replaceWith(frag);
    });
    el.setAttribute('aria-label', label);
    el.querySelectorAll('.tw').forEach((w) => w.setAttribute('aria-hidden', 'true'));
    return chars;
  }
  function typeRun(chars, total) {
    const per = Math.max(10, Math.min(46, total / chars.length));
    let i = 0, last = null; const t0 = performance.now();
    const tick = (now) => {
      const n = Math.min(chars.length, Math.floor((now - t0) / per) + 1);
      while (i < n) { chars[i].classList.add('on'); if (last) last.classList.remove('cur'); chars[i].classList.add('cur'); last = chars[i]; i++; }
      if (i < chars.length) requestAnimationFrame(tick); else setTimeout(() => last && last.classList.remove('cur'), 1100);
    };
    requestAnimationFrame(tick);
  }
  if (hasGsap && !reduced) {
    $$('.h2, .contact__title, .shead__p, .about__lead').forEach((el) => {
      const chars = typeSetup(el);
      const heading = el.matches('.h2, .contact__title');
      ScrollTrigger.create({ trigger: el, start: 'top 88%', once: true, onEnter: () => typeRun(chars, heading ? 1100 : 1500) });
    });
  }

  const progressBar = $('#progressBar');
  const pnEl = $('#nav');
  const onScrollUi = (scroll, dir) => {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (progressBar && max > 0) progressBar.style.transform = `scaleX(${clamp(scroll / max, 0, 1)})`;
    if (!navLinks.classList.contains('is-open')) pnEl.classList.toggle('is-hidden', dir === 1 && scroll > 500);
  };
  if (lenis) lenis.on('scroll', ({ scroll, direction }) => onScrollUi(scroll, direction));
  else { let ly = 0; addEventListener('scroll', () => { onScrollUi(scrollY, scrollY > ly ? 1 : -1); ly = scrollY; }, { passive: true }); }

  if (finePointer && !reduced && hasGsap) {


    $$('.btn--gold, .pn__cta, .pn__theme').forEach((el) => {
      const qx = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3' });
      const qy = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3' });
      el.addEventListener('pointermove', (e) => { const r = el.getBoundingClientRect(); qx((e.clientX - r.left - r.width / 2) * 0.3); qy((e.clientY - r.top - r.height / 2) * 0.3); });
      el.addEventListener('pointerleave', () => { qx(0); qy(0); });
    });

    grid.addEventListener('pointermove', (e) => {
      const f = e.target.closest('.folder'); if (!f) return;
      const r = f.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      f.style.setProperty('--rx', (-py * 7).toFixed(2) + 'deg');
      f.style.setProperty('--ry', (px * 9).toFixed(2) + 'deg');
    });
    grid.addEventListener('pointerout', (e) => {
      const f = e.target.closest('.folder'); if (!f || f.contains(e.relatedTarget)) return;
      f.style.setProperty('--rx', '0deg'); f.style.setProperty('--ry', '0deg');
    });
  }


  /* ---------- Hero: pointer spotlight + scroll parallax ---------- */
  const heroEl = $('#top');
  if (heroEl && finePointer && !reduced) {
    heroEl.addEventListener('pointermove', (e) => {
      const r = heroEl.getBoundingClientRect();
      heroEl.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      heroEl.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
    }, { passive: true });
  }
  if (hasGsap && !reduced) {
    gsap.to('.hero__title', { yPercent: -9, ease: 'none', scrollTrigger: { trigger: '#top', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('.hero__sub, .hero__cta', { opacity: 0.0, y: -30, ease: 'none', scrollTrigger: { trigger: '#top', start: '12% top', end: '45% top', scrub: true } });
    gsap.to('.deck', { scale: 0.94, ease: 'none', scrollTrigger: { trigger: '#top', start: '30% top', end: 'bottom top', scrub: true } });
  }


  /* ---------- Golden light that follows the cursor + card spotlight ---------- */
  const aura = $('#aura');
  const GLOW = '.kcard, .cred, .clink, .mkt__panel, .mtab, .brief, .funnel li';
  if (aura && finePointer && !reduced && hasGsap) {
    let tx = -999, ty = -999, cx = -999, cy = -999, first = true;
    addEventListener('pointermove', (e) => { tx = e.clientX; ty = e.clientY; if (first) { cx = tx; cy = ty; first = false; } aura.classList.add('on'); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => aura.classList.remove('on'));
    gsap.ticker.add((t) => {
      cx += (tx - cx) * 0.2; cy += (ty - cy) * 0.2;
      const flick = Math.sin(t * 9) * 3 + Math.sin(t * 23) * 1.5;
      aura.style.setProperty('--ax', cx.toFixed(1) + 'px');
      aura.style.setProperty('--ay', cy.toFixed(1) + 'px');
      aura.style.setProperty('--r', (330 + flick).toFixed(1) + 'px');
    });
    document.addEventListener('pointermove', (e) => {
      const el = e.target.closest && e.target.closest(GLOW);
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      el.style.setProperty('--my', (e.clientY - r.top) + 'px');
    }, { passive: true });
  }

  /* ---------- Digital marketing channels ---------- */
  const MKT = [
    { id: 'seo', icon: '🔍', name: 'SEO', tag: 'Get found on Google', desc: 'Make your website show up when people search for what you sell, nationally and in your own town.', does: ['Keyword and competitor research', 'On-page SEO: titles, meta, headings, schema', 'Technical SEO: speed, mobile, crawlability, sitemap', 'Local SEO and Google Business Profile', 'Content plans that match search intent', 'Search Console tracking and reports'], tools: 'Google Search Console · Google Analytics · Google Business Profile' },
    { id: 'smo', icon: '📣', name: 'Social Media (SMO)', tag: 'Get seen and remembered', desc: 'Profiles, content and a posting rhythm that turn followers into customers, with AI speeding up the creative work.', does: ['Profile and brand optimization', 'Monthly content calendar', 'Reels, Shorts, carousels and posters', 'Captions and hashtag strategy', 'Community engagement and replies', 'AI-assisted video and visuals'], tools: 'Instagram · Facebook · YouTube · LinkedIn · X' },
    { id: 'gads', icon: '🎯', name: 'Google Ads', tag: 'Get clicks from buyers', desc: 'Paid search and video campaigns that put your offer in front of people already looking for it.', does: ['Search, Display and YouTube campaigns', 'Keyword and negative keyword planning', 'Ad copy and extensions', 'Conversion tracking setup', 'Budget and bidding strategy', 'A/B testing and weekly optimization'], tools: 'Google Ads · Google Tag Manager · GA4' },
    { id: 'meta', icon: '🧲', name: 'Meta Ads', tag: 'Get leads on Facebook and Instagram', desc: 'Creative-led campaigns with sharp targeting, built to bring enquiries straight to WhatsApp or a landing page.', does: ['Facebook and Instagram campaigns', 'Audience targeting and lookalikes', 'Creative testing: image, video, reels', 'Retargeting website visitors', 'Lead forms and click-to-WhatsApp ads', 'Pixel and conversion tracking'], tools: 'Meta Ads Manager · Meta Business Suite · Meta Pixel' },
    { id: 'content', icon: '✍️', name: 'Content & Copy', tag: 'Say it clearly', desc: 'Words that explain what you do and make people act, written fast with AI and edited by a human.', does: ['Website and landing page copy', 'Blog and SEO articles', 'Ad copy and hooks', 'Video scripts and captions', 'Product descriptions', 'Brand voice guide'], tools: 'Claude · ChatGPT · Canva' },
    { id: 'wa', icon: '💬', name: 'Email & WhatsApp', tag: 'Stay in touch', desc: 'Direct channels that bring past visitors and customers back, a natural fit for Indian local businesses.', does: ['Email sequences and newsletters', 'WhatsApp broadcast messages', 'Click-to-WhatsApp booking flows', 'Offer and festival campaigns', 'Lead follow-up templates', 'Simple customer lists'], tools: 'Email platforms · WhatsApp Business' },
    { id: 'an', icon: '📊', name: 'Analytics & CRO', tag: 'Know what works', desc: 'Measure every channel, then improve the pages and campaigns that matter most.', does: ['GA4 and Tag Manager setup', 'UTM tracking and goals', 'Simple reporting dashboards', 'Landing page testing', 'Funnel and drop-off review', 'Monthly improvement plan'], tools: 'GA4 · Tag Manager · Search Console · Looker Studio' },
    { id: 'brand', icon: '🎨', name: 'Brand & Creative', tag: 'Look premium', desc: 'Logos, posters, reels and AI videos that make a small business look established, built with generative AI.', does: ['Logo and brand kit', 'Posters and social creatives', 'AI video ads and reels', 'Product and offer visuals', 'Launch campaign assets', 'Consistent templates'], tools: 'Canva · Figma · AI image and video tools' },
  ];
  const mktTabs = $('#mktTabs'), mktPanel = $('#mktPanel');
  if (mktTabs && mktPanel) {
    mktTabs.innerHTML = MKT.map((m, i) => `<button class="mtab${i === 0 ? ' is-on' : ''}" role="tab" type="button" id="mt-${m.id}" aria-selected="${i === 0}" aria-controls="mktPanel" data-i="${i}"><i aria-hidden="true">${m.icon}</i><span><b>${esc(m.name)}</b><small>${esc(m.tag)}</small></span></button>`).join('');
    const paintMkt = (i, animate) => {
      const m = MKT[i];
      mktPanel.setAttribute('aria-labelledby', 'mt-' + m.id);
      mktPanel.innerHTML = `<p class="mkt__k">${esc(m.tag)}</p><h3>${esc(m.name)}</h3><p class="mkt__d">${esc(m.desc)}</p><ul class="mkt__does">${m.does.map((d) => `<li>${esc(d)}</li>`).join('')}</ul><p class="mkt__tools"><b>Tools and platforms</b>${esc(m.tools)}</p><a class="btn btn--gold" href="#contact"><span>Discuss ${esc(m.name)}</span><i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></i></a>`;
      $('.btn--gold', mktPanel).addEventListener('click', (e) => { e.preventDefault(); scrollToEl($('#contact'), -8); });
      if (animate && hasGsap && !reduced) gsap.from([...mktPanel.children], { y: 18, opacity: 0, duration: 0.55, ease: 'power3.out', stagger: 0.05 });
    };
    paintMkt(0, false);
    mktTabs.addEventListener('click', (e) => {
      const b = e.target.closest('.mtab'); if (!b) return;
      $$('.mtab', mktTabs).forEach((x) => { x.classList.toggle('is-on', x === b); x.setAttribute('aria-selected', String(x === b)); });
      paintMkt(+b.dataset.i, true);
    });
    mktTabs.addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return;
      const tabs = $$('.mtab', mktTabs); const i = tabs.indexOf(document.activeElement); if (i < 0) return;
      e.preventDefault();
      const n = tabs[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      n.focus(); n.click();
    });
  }

  /* ---------- Certificate popup ---------- */
  const certDlg = $('#cert'), certOpen = $('#certOpen');
  if (certDlg && certOpen) {
    certDlg.setAttribute('data-lenis-prevent', '');
    certOpen.addEventListener('click', () => {
      if (typeof certDlg.showModal === 'function') certDlg.showModal(); else certDlg.setAttribute('open', '');
      if (lenis) lenis.stop();
      $('#certClose').focus({ preventScroll: true });
    });
    certDlg.addEventListener('close', () => { certDlg.classList.remove('is-zoom'); if (lenis) lenis.start(); certOpen.focus({ preventScroll: true }); });
    $('#certClose').addEventListener('click', () => certDlg.close());
    certDlg.addEventListener('click', (e) => { if (e.target === certDlg) certDlg.close(); else if (e.target.closest('.cert__frame')) certDlg.classList.toggle('is-zoom'); });
  }

  /* ---------- Project brief → WhatsApp or email ---------- */
  const brief = $('#briefForm');
  if (brief) {
    const text = () => {
      const f = new FormData(brief);
      return `Hi Abdul, I'm ${f.get('name') || '(name)'}.\nI need: ${f.get('need')}.\n${f.get('msg') || ''}`.trim();
    };
    brief.addEventListener('submit', (e) => {
      e.preventDefault();
      window.open('https://wa.me/919515624770?text=' + encodeURIComponent(text()), '_blank', 'noopener');
    });
    $('#briefMail').addEventListener('click', () => {
      if (!brief.reportValidity()) return;
      location.href = 'mailto:syedabdulkareempersonal@gmail.com?subject=' + encodeURIComponent('Project enquiry from your portfolio') + '&body=' + encodeURIComponent(text());
    });
  }

  /* ---------- Footer year ---------- */
  const yr = $('#year'); if (yr) yr.textContent = new Date().getFullYear();

  /* ---------- Loader → intro ---------- */
  const loader = $('#loader');
  const ring = $('.loader__ring');
  const num = $('#loaderNum');
  const intro = () => {
    if (!hasGsap || reduced) { countUp(); return; }
    const tl = gsap.timeline();
    tl.from('[data-in]', { y: 36, opacity: 0, duration: 1, ease: 'power3.out', stagger: .09 }, 0.05)
      .from('.dcard', { scale: .86, opacity: 0, duration: 1.1, ease: 'power3.out', stagger: { each: .03, from: 'center' }, clearProps: 'opacity' }, 0.2)
      .from('.pn', { opacity: 0, duration: .9, ease: 'power2.out', clearProps: 'opacity' }, 0.1);
    countUp();
  };
  if (!loader || reduced || !hasGsap) {
    if (loader) loader.remove();
    intro();
  } else {
    if (lenis) lenis.stop();
    const o = { v: 0 };
    const tl = gsap.timeline({ onComplete: () => { loader.remove(); if (lenis) lenis.start(); } });
    tl.from('.loader__name span', { yPercent: 110, duration: .9, ease: 'power4.out' }, 0)
      .to(o, { v: 100, duration: 1.3, ease: 'power2.inOut', onUpdate: () => { num.textContent = Math.round(o.v); ring.style.strokeDashoffset = 327 * (1 - o.v / 100); } }, 0)
      .to(loader, { yPercent: -100, duration: .85, ease: 'power4.inOut' }, '+=.15')
      .add(intro, '-=.35');
  }
})();

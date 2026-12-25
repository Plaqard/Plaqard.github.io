(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');
  const near = (k) => document.querySelector(`.station[data-place="${k}"]`)?.classList.contains('near');

  /* copy buttons: the label rolls over to "Copied" and back */
  document.querySelectorAll('[data-copy]').forEach((b) => {
    let t = 0;
    const said = document.createElement('span');
    said.className = 'sr'; said.setAttribute('role', 'status'); b.after(said);
    b.addEventListener('click', async () => {
      const [idle, done] = b.querySelectorAll('.cp > span');
      try { await navigator.clipboard.writeText(b.dataset.copy); done.textContent = 'Copied ✓'; }
      catch { done.textContent = b.dataset.copy; }   // no clipboard access: show the address instead
      said.textContent = done.textContent;
      b.classList.add('done'); clearTimeout(t);
      t = setTimeout(() => { b.classList.remove('done'); said.textContent = ''; }, 2400);
    });
  });

  /* the 3D map also supplies two stills, each drawn once: the landscape at eye level behind Contact,
     and the papers model in the Papers room's empty corner */
  let m3d = null, stills = false;
  const drawStills = () => (window.requestIdleCallback || setTimeout)(() => {   // once, while the map is shut
    const m = m3d;
    if (stills || !m || m.isOpen || document.documentElement.classList.contains('m3-open')) return;
    stills = true;
    const put = (c, cls, into) => { c.className = cls; c.setAttribute('aria-hidden', 'true'); into.prepend(c); };
    const st = document.querySelector('.station.contact'), narrow = innerWidth < 820;
    if (st) {
      const w = Math.min(1600, st.offsetWidth * 1.5) | 0;
      put(m.still(w, (w * st.offsetHeight / st.offsetWidth) | 0, narrow ? { x: 0, y: 15, z: 0, yaw: 0.2, el: 0.2, d: 56 } : { x: 0, y: 8.6, z: 0, yaw: 0.22, el: 0.13, d: 40 }), 'st-art', st);
    }
    const pp = document.querySelector('.station.papers .st-in');
    if (pp && innerWidth >= 1100) put(m.still(900, 600, (P) => ({ x: P.papers.at.x, y: 1.25, z: P.papers.at.z, yaw: 0.25, el: 0.3, d: 9.6 }), 'papers'), 'pp-art', pp);
    // the project rooms: each one's own platform on the landscape, dim, along the floor behind the words.
    // One per idle moment, so arriving in a room never waits for them. Phones keep a plain floor.
    if (narrow) return;
    const VIEW = { xlerobot: [0.5, 0.2, 10], rover: [0.35, 0.18, 10, 1], nist: [-0.4, 0.17, 10], huibin: [0.55, 0.19, 10, 2], nycu: [0.3, 0.17, 10], theater: [-0.5, 0.2, 10.5], rust: [0.4, 0.18, 10] };
    const list = Object.keys(VIEW), idle = window.requestIdleCallback || setTimeout;
    const cur = document.querySelector('.station.here')?.dataset.place; if (VIEW[cur]) list.unshift(...list.splice(list.indexOf(cur), 1));   // the room you're in first
    const next = () => {
      const k = list[0], s = k && document.querySelector(`.station[data-place="${k}"]`); if (!s) return;
      if (m.isOpen) return addEventListener('map:closed', () => idle(next), { once: true });
      list.shift(); const [yaw, el, d, side = 0] = VIEW[k], w = Math.min(1200, s.offsetWidth) | 0;
      put(m.still(w, (w * s.offsetHeight / s.offsetWidth) | 0, (P) => ({ x: P[k].at.x - side * Math.cos(yaw), y: 2.5, z: P[k].at.z + side * Math.sin(yaw), yaw, el, d, calm: 1 })), 'rm-art', s);
      idle(next);
    };
    idle(next);
  });
  addEventListener('map:3d', (e) => { m3d = e.detail; drawStills(); });
  addEventListener('map:closed', drawStills);

  /* count-up for headline numbers, the first time you arrive in a room */
  const counted = new Set();
  function countUp(ch) {
    if (reduce || !ch || counted.has(ch)) return;
    counted.add(ch);
    ch.querySelectorAll('.stat b').forEach((el) => {
      const txt = el.textContent, m = txt.match(/^([−-]?)(\d+(?:\.\d+)?)(\D*)$/);
      if (!m) return; // e.g. "5 × 2.5 m": leave as is
      const [, sign, num, rest] = m, end = parseFloat(num), dec = (num.split('.')[1] || '').length;
      const t0 = performance.now(), dur = 1100;
      el.style.fontVariantNumeric = 'tabular-nums';
      (function step(t) {
        const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4);
        el.textContent = sign + (end * e).toFixed(dec) + rest;
        if (k < 1) requestAnimationFrame(step); else { el.textContent = txt; el.style.fontVariantNumeric = ''; }
      })(t0);
    });
  }

  /* planetarium dome: seeded star field */
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let stars = '';
  for (let i = 0; i < 260; i++) {
    const r = Math.sqrt(rnd()) * 125, a = rnd() * Math.PI * 2, s = rnd();
    stars += `<circle cx="${(102 + r * Math.cos(a)).toFixed(1)}" cy="${(110 + r * Math.sin(a)).toFixed(1)}" r="${(0.3 + s * s * 1.2).toFixed(2)}" fill="${s > 0.94 ? '#7d6213' : '#0c2340'}" opacity="${(0.3 + s * 0.7).toFixed(2)}"/>`;
  }
  // a faint constellation
  stars += '<path d="M60 140 L78 122 L96 128 L112 150 L90 168" fill="none" stroke="#7d6213" stroke-opacity=".45" stroke-width=".7"/>';
  document.getElementById('domeStars').innerHTML = stars;

  /* NYCU: the same cube drawn at 72 FPS (as gaussian splats) and 9 FPS (as a mesh) */
  const fpsCans = [...document.querySelectorAll('.fpscan')];
  const CV = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CV.push([x, y, z]);
  const EDGES = [];
  CV.forEach((a, i) => CV.forEach((b, j) => { if (j > i && a.filter((v, k) => v !== b[k]).length === 1) EDGES.push([i, j]); }));
  const SPLATS = [];
  for (const [i, j] of EDGES) for (let t = 0; t <= 1.001; t += 0.2) SPLATS.push(CV[i].map((v, k) => v + (CV[j][k] - v) * t));
  function project([x, y, z], ang, w) {
    const ca = Math.cos(ang), sa = Math.sin(ang), tx = -0.42, ct = Math.cos(tx), st = Math.sin(tx);
    let X = x * ca + z * sa, Z = -x * sa + z * ca, Y = y;
    const Y2 = Y * ct - Z * st, Z2 = Y * st + Z * ct;
    const f = 3.2 / (Z2 + 4.6);
    return [w / 2 + X * f * w * 0.3, w / 2 + Y2 * f * w * 0.3, Z2];
  }
  // one soft splat, drawn once and stamped (a fresh radial gradient per splat per frame is costly)
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  { const sg = sprite.getContext('2d'), grd = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(174,145,66,.85)'); grd.addColorStop(1, 'rgba(174,145,66,0)');
    sg.fillStyle = grd; sg.fillRect(0, 0, 64, 64); }
  function drawFps(cv, t) {
    const g = cv.getContext('2d'), w = cv.width, fps = +cv.dataset.fps;
    const frame = Math.floor((t / 1000) * fps);
    if (cv._frame === frame) return;   // the 9 FPS one only needs drawing 9 times a second
    cv._frame = frame;
    const ang = (frame / fps) * 1.05; // radians per second, sampled at fps
    g.clearRect(0, 0, w, w);
    if (cv.dataset.mode === 'mesh') {
      const P = CV.map((p) => project(p, ang, w));
      g.strokeStyle = '#53627a'; g.lineWidth = 2;
      g.beginPath(); for (const [i, j] of EDGES) { g.moveTo(P[i][0], P[i][1]); g.lineTo(P[j][0], P[j][1]); } g.stroke();
      g.fillStyle = '#14304f'; for (const p of P) { g.beginPath(); g.arc(p[0], p[1], 3, 0, 7); g.fill(); }
    } else {
      const P = SPLATS.map((p) => project(p, ang, w)).sort((a, b) => b[2] - a[2]);
      for (const [x, y, z] of P) {
        const r = 14 - z * 3;
        g.setTransform(1, 0, 0, 1, x, y); g.rotate(ang + z); g.scale(1, 0.7);
        g.drawImage(sprite, -r, -r, 2 * r, 2 * r);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  let fpsRunning = false;
  const farOut = () => document.getElementById('world')?.classList.contains('far');   // the whole map: too small to bother
  function fpsLoop(t) {
    if (!near('nycu') || farOut()) { fpsRunning = false; return; }
    fpsCans.forEach((c) => drawFps(c, t));
    requestAnimationFrame(fpsLoop);
  }
  function startFps() {
    if (reduce) { fpsCans.forEach((c) => drawFps(c, 600)); return; }
    if (!fpsRunning) { fpsRunning = true; requestAnimationFrame(fpsLoop); }
  }
  fpsCans.forEach((c) => drawFps(c, 600));
  addEventListener('map:near', (e) => {
    const set = e.detail.near;
    if (set.includes('nycu')) startFps();
  });
  // back in from the whole map: restart whatever is on screen
  const worldEl = document.getElementById('world');
  if (worldEl) new MutationObserver(() => { if (!farOut()) { if (near('nycu')) startFps(); } }).observe(worldEl, { attributes: true, attributeFilter: ['class'] });
  addEventListener('map:here', (e) => countUp(document.querySelector(`.station[data-place="${e.detail.place}"] .chapter`)));
})();

// blueprint crosshair: follows the mouse and reads out page coordinates in "mm"
(() => {
  const box = document.querySelector('.coords');
  if (!box || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
  const cx = box.querySelector('.cx'), cy = box.querySelector('.cy');
  const xv = document.getElementById('cxv'), yv = document.getElementById('cyv');
  const pad = (n) => String(Math.round(n)).padStart(4, '0');
  let raf = 0, x = 0, y = 0;
  addEventListener('pointermove', (e) => {
    x = e.clientX; y = e.clientY;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      cx.style.transform = `translateY(${y}px)`; cy.style.transform = `translateX(${x}px)`;
      const [wx, wy] = window.mapAt ? window.mapAt(x, y) : [x, y + scrollY];
      xv.textContent = pad(Math.max(0, wx) * 0.2646); yv.textContent = pad(Math.max(0, wy) * 0.2646);
      box.classList.add('on');
    });
  }, { passive: true });
  document.addEventListener('pointerleave', () => box.classList.remove('on'));
})();

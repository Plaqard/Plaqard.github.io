(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');

  /* ---------- reveals ---------- */
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

  /* ---------- SLAM map on canvas ---------- */
  const canvas = document.getElementById('map');
  const story = document.querySelector('.story');
  const chapters = [...document.querySelectorAll('.chapter')];
  const label = document.getElementById('stage-label');
  const panels = [...document.querySelectorAll('.panel')];
  const NAMES = { xlerobot: 'XLeRobot', rover: 'Domer Rover', theater: 'Planetarium', nist: 'NIST', huibin: 'Huibin Lab', nycu: 'NYCU' };
  const railLinks = [...document.querySelectorAll('.rail a')];
  const railN = document.getElementById('rail-n'), railName = document.getElementById('rail-name');

  /* count-up for headline numbers, once, the first time a chapter becomes active */
  const counted = new Set();
  function countUp(ch) {
    if (reduce || counted.has(ch)) return;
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

  /* nav: underline the section in view */
  const navLinks = [...document.querySelectorAll('.nav a[data-sec]')];
  const secs = [['play', document.getElementById('play')], ['work', document.getElementById('work'), document.getElementById('journey')], ['publications', document.getElementById('publications')]];
  function navState() {
    const y = innerHeight * 0.4;
    let cur = '';
    for (const [name, ...els] of secs) {
      const top = els[0].getBoundingClientRect().top, bot = els[els.length - 1].getBoundingClientRect().bottom;
      if (top < y && bot > y) cur = name;
    }
    navLinks.forEach((a) => a.classList.toggle('cur', a.dataset.sec === cur));
  }

  const LABELS = {
    xlerobot: 'First RTAB-Map room map, 0.05 m per cell. Route is illustrative.',
    rover: 'Hammer detection on the rover camera feed (illustrative)',
    theater: 'Live Digistar scene entities as Python objects (illustrative)',
    nist: 'User → agent → MCP → yabadaba → many databases, and back',
    huibin: 'Samples across the 72 h window, scored by one network with two heads',
    nycu: 'The same object rendered at each measured frame rate',
  };

  /* planetarium dome: seeded star field */
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let stars = '';
  for (let i = 0; i < 260; i++) {
    const r = Math.sqrt(rnd()) * 125, a = rnd() * Math.PI * 2, s = rnd();
    stars += `<circle cx="${(102 + r * Math.cos(a)).toFixed(1)}" cy="${(110 + r * Math.sin(a)).toFixed(1)}" r="${(0.3 + s * s * 1.2).toFixed(2)}" fill="${s > 0.94 ? '#ffcf5c' : '#fff'}" opacity="${(0.3 + s * 0.7).toFixed(2)}"/>`;
  }
  // a faint constellation
  stars += '<path d="M60 140 L78 122 L96 128 L112 150 L90 168" fill="none" stroke="#ffcf5c" stroke-opacity=".35" stroke-width=".7"/>';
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
  function drawFps(cv, t) {
    const g = cv.getContext('2d'), w = cv.width, fps = +cv.dataset.fps;
    const ang = (Math.floor((t / 1000) * fps) / fps) * 1.05; // radians per second, sampled at fps
    g.clearRect(0, 0, w, w);
    if (cv.dataset.mode === 'mesh') {
      const P = CV.map((p) => project(p, ang, w));
      g.strokeStyle = '#a6c0df'; g.lineWidth = 2;
      g.beginPath(); for (const [i, j] of EDGES) { g.moveTo(P[i][0], P[i][1]); g.lineTo(P[j][0], P[j][1]); } g.stroke();
      g.fillStyle = '#dce8f7'; for (const p of P) { g.beginPath(); g.arc(p[0], p[1], 3, 0, 7); g.fill(); }
    } else {
      const P = SPLATS.map((p) => project(p, ang, w)).sort((a, b) => b[2] - a[2]);
      for (const [x, y, z] of P) {
        const r = 14 - z * 3, grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, 'rgba(255,207,92,.85)'); grd.addColorStop(1, 'rgba(255,207,92,0)');
        g.fillStyle = grd; g.beginPath(); g.ellipse(x, y, r, r * 0.7, ang + z, 0, 7); g.fill();
      }
    }
  }
  let fpsRunning = false;
  function fpsLoop(t) {
    if (story.dataset.active !== 'nycu') { fpsRunning = false; return; }
    fpsCans.forEach((c) => drawFps(c, t));
    requestAnimationFrame(fpsLoop);
  }
  function startFps() {
    if (reduce) { fpsCans.forEach((c) => drawFps(c, 600)); return; }
    if (!fpsRunning) { fpsRunning = true; requestAnimationFrame(fpsLoop); }
  }
  fpsCans.forEach((c) => drawFps(c, 600));
  const ctx = canvas.getContext('2d');
  const S = 3; // canvas px per map cell
  let W = 0, H = 0, walls = [], freeLayer = null, path = [], start = null;
  const ACC = '#ffcf5c';

  const img = new Image();
  img.src = 'assets/rtabmap.png';
  img.onload = () => {
    W = img.width; H = img.height;
    canvas.width = W * S; canvas.height = H * S;
    const off = document.createElement('canvas'); off.width = W; off.height = H;
    const o = off.getContext('2d'); o.drawImage(img, 0, 0);
    const px = o.getImageData(0, 0, W, H).data;
    const free = new Uint8Array(W * H), occ = new Uint8Array(W * H);
    const fl = o.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      const v = px[i * 4];
      if (v > 220) { free[i] = 1; fl.data.set([243, 248, 255, 46], i * 4); }
      else if (v < 90) occ[i] = 1;
    }
    o.putImageData(fl, 0, 0);
    freeLayer = off;

    // path: BFS on free cells kept 3 cells away from walls
    const safe = new Uint8Array(W * H);
    const R = 3;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!free[y * W + x]) continue;
      let ok = 1;
      for (let dy = -R; dy <= R && ok; dy++) for (let dx = -R; dx <= R; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || occ[yy * W + xx]) { ok = 0; break; }
      }
      safe[y * W + x] = ok;
    }
    // start: safe cell nearest the free-space centroid's left side
    let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < W * H; i++) if (safe[i]) { sx += i % W; sy += (i / W) | 0; n++; }
    if (n) {
      const cx = sx / n, cy = sy / n;
      let best = -1, bd = 1e9;
      for (let i = 0; i < W * H; i++) if (safe[i]) {
        const d = Math.hypot(i % W - (cx - W * 0.25), ((i / W) | 0) - cy);
        if (d < bd) { bd = d; best = i; }
      }
      const prev = new Int32Array(W * H).fill(-1), q = [best]; prev[best] = best;
      let last = best;
      for (let h = 0; h < q.length; h++) {
        const c = q[h]; last = c;
        const x = c % W, y = (c / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy, k = yy * W + xx;
          if (xx >= 0 && yy >= 0 && xx < W && yy < H && safe[k] && prev[k] < 0) { prev[k] = c; q.push(k); }
        }
      }
      const raw = [];
      for (let c = last; ; c = prev[c]) { raw.push([c % W, (c / W) | 0]); if (c === best) break; }
      raw.reverse();
      // downsample and smooth (moving average) for a natural-looking route
      const ds = raw.filter((_, i) => i % 3 === 0 || i === raw.length - 1);
      path = ds.map((_, i) => {
        let ax = 0, ay = 0, k = 0;
        for (let j = Math.max(0, i - 4); j <= Math.min(ds.length - 1, i + 4); j++) { ax += ds[j][0]; ay += ds[j][1]; k++; }
        return [ax / k, ay / k];
      });
      start = path[0];
    }
    // walls revealed outward from the start, like a sensor sweeping the room
    const s0 = start || [W / 2, H / 2];
    for (let i = 0; i < W * H; i++) if (occ[i]) walls.push([i % W, (i / W) | 0, Math.hypot(i % W - s0[0], ((i / W) | 0) - s0[1])]);
    walls.sort((a, b) => a[2] - b[2]);
    update();
  };

  function draw(m, l, nv, t) {
    if (!W) return;
    const u = Math.max(1, canvas.width / (canvas.clientWidth || canvas.width)); // canvas px per CSS px
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // free space fades in with mapping
    ctx.globalAlpha = Math.min(1, m * 1.4);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(freeLayer, 0, 0, W * S, H * S);
    ctx.globalAlpha = 1;
    // walls sweep outward
    const k = Math.floor(walls.length * Math.min(1, m));
    ctx.fillStyle = '#f3f8ff';
    ctx.shadowColor = '#f3f8ff'; ctx.shadowBlur = 4 * u;
    for (let i = 0; i < k; i++) ctx.fillRect(walls[i][0] * S, walls[i][1] * S, S, S);
    ctx.shadowBlur = 0;
    if (!path.length) return;
    // sensing radius while mapping
    if (m > 0 && m < 1) {
      const r = walls[Math.max(0, k - 1)]?.[2] || 0;
      ctx.strokeStyle = 'rgba(255,207,92,.4)'; ctx.lineWidth = 1.5 * u;
      ctx.beginPath(); ctx.arc(start[0] * S, start[1] * S, r * S, 0, Math.PI * 2); ctx.stroke();
    }
    // route
    const pn = Math.max(1, Math.floor(path.length * nv));
    if (nv > 0) {
      ctx.strokeStyle = ACC; ctx.lineWidth = 2.5 * u; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.setLineDash([2 * u, 7 * u]);
      ctx.beginPath(); path.slice(0, pn).forEach(([x, y], i) => i ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S)); ctx.stroke();
      ctx.setLineDash([]);
      const g = path[path.length - 1];
      ctx.strokeStyle = ACC; ctx.lineWidth = 2 * u;
      ctx.beginPath(); ctx.arc(g[0] * S, g[1] * S, 9 * u, 0, Math.PI * 2); ctx.stroke();
    }
    // robot
    if (l > 0) {
      const [x, y] = path[Math.min(path.length - 1, pn - 1)];
      const nx = path[Math.min(path.length - 1, pn + 2)];
      const ang = Math.atan2(nx[1] - y, nx[0] - x) || 0;
      const unc = ((1 - Math.min(1, l)) * 40 + 12 + Math.sin(t / 300) * 2) * u;
      ctx.fillStyle = 'rgba(255,207,92,.14)';
      ctx.beginPath(); ctx.arc(x * S, y * S, unc, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(x * S, y * S); ctx.rotate(ang); ctx.scale(u, u);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-7, 7); ctx.lineTo(-4, 0); ctx.lineTo(-7, -7); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  const clamp = (v) => Math.max(0, Math.min(1, v));
  function progress(ch) {
    const r = ch.getBoundingClientRect(), vh = innerHeight;
    return clamp((vh * 0.75 - r.top) / (r.height * 0.8));
  }
  let ticking = false;
  function update(t = performance.now()) {
    ticking = false;
    const vh = innerHeight;
    let active = chapters[0];
    for (const c of chapters) {
      const r = c.getBoundingClientRect();
      if (r.top < vh * 0.55) active = c;
    }
    chapters.forEach((c) => c.classList.toggle('on', c === active));
    const name = active.dataset.ch;
    // rail: finished chapters full, the active one by progress, later ones empty
    const ai = chapters.indexOf(active);
    railLinks.forEach((a, i) => {
      const p = i < ai ? 1 : i > ai ? 0 : Math.max(0.04, progress(active));
      a.firstElementChild.style.setProperty('--p', p.toFixed(3));
      if (i === ai) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
    });
    navState();
    { const r = active.getBoundingClientRect(); if (r.top < innerHeight * 0.6 && r.bottom > innerHeight * 0.3) countUp(active); }
    if (story.dataset.active !== name) {
      railN.textContent = String(ai + 1).padStart(2, '0');
      railName.textContent = NAMES[name];
      story.dataset.active = name;
      panels.forEach((p) => p.classList.toggle('on', p.dataset.for === name));
      label.textContent = LABELS[name];
      if (name === 'nycu') startFps();
    }
    if (reduce) { draw(1, 1, 1, 0); return; }
    const px = progress(chapters[0]);
    if (name === 'xlerobot') draw(clamp(px * 2), clamp((px - 0.4) * 4), clamp((px - 0.5) * 2.2), t);
  }
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  // gentle pulse on the robot's pose, only while that chapter is on screen
  let pulsing = false;
  function pulse(t) { if (story.dataset.active !== 'xlerobot') { pulsing = false; return; } update(t); requestAnimationFrame(pulse); }
  if (!reduce) addEventListener('scroll', () => { if (!pulsing && story.dataset.active === 'xlerobot') { pulsing = true; requestAnimationFrame(pulse); } }, { passive: true });
  update();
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
    box.classList.toggle('off', !!e.target.closest?.('.console'));   // the playground has its own cursor
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      cx.style.transform = `translateY(${y}px)`; cy.style.transform = `translateX(${x}px)`;
      xv.textContent = pad(x * 0.2646); yv.textContent = pad((y + scrollY) * 0.2646);
      box.classList.add('on');
    });
  }, { passive: true });
  document.addEventListener('pointerleave', () => box.classList.remove('on'));
})();

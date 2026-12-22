(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');
  const canvas = document.getElementById('map');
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
    stars += `<circle cx="${(102 + r * Math.cos(a)).toFixed(1)}" cy="${(110 + r * Math.sin(a)).toFixed(1)}" r="${(0.3 + s * s * 1.2).toFixed(2)}" fill="${s > 0.94 ? '#ff6a3d' : '#fff'}" opacity="${(0.3 + s * 0.7).toFixed(2)}"/>`;
  }
  // a faint constellation
  stars += '<path d="M60 140 L78 122 L96 128 L112 150 L90 168" fill="none" stroke="#ff6a3d" stroke-opacity=".35" stroke-width=".7"/>';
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
    grd.addColorStop(0, 'rgba(255,106,61,.85)'); grd.addColorStop(1, 'rgba(255,106,61,0)');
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
      g.strokeStyle = '#8f8a82'; g.lineWidth = 2;
      g.beginPath(); for (const [i, j] of EDGES) { g.moveTo(P[i][0], P[i][1]); g.lineTo(P[j][0], P[j][1]); } g.stroke();
      g.fillStyle = '#e2ddd5'; for (const p of P) { g.beginPath(); g.arc(p[0], p[1], 3, 0, 7); g.fill(); }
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
  const ctx = canvas.getContext('2d');
  const S = 3; // canvas px per map cell
  let W = 0, H = 0, walls = [], freeLayer = null, wallLayer = null, path = [], start = null;
  const ACC = '#ff6a3d';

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
      if (v > 220) { free[i] = 1; fl.data.set([236, 232, 225, 40], i * 4); }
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
    // draw every wall, glow and all, once; each frame then just reveals it out to the sweep radius
    wallLayer = document.createElement('canvas'); wallLayer.width = W * S; wallLayer.height = H * S;
    const wl = wallLayer.getContext('2d');
    wl.fillStyle = '#ece8e1'; wl.shadowColor = '#ece8e1'; wl.shadowBlur = 4 * Math.max(1, (W * S) / 545);
    for (const [wx, wy] of walls) wl.fillRect(wx * S, wy * S, S, S);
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
    if (k > 0) {
      const rr = (walls[k - 1][2] + 0.75) * S;
      ctx.save();
      if (k < walls.length) { ctx.beginPath(); ctx.arc(start ? start[0] * S : W * S / 2, start ? start[1] * S : H * S / 2, rr, 0, Math.PI * 2); ctx.clip(); }
      ctx.drawImage(wallLayer, 0, 0);
      ctx.restore();
    }
    if (!path.length) return;
    // sensing radius while mapping
    if (m > 0 && m < 1) {
      const r = walls[Math.max(0, k - 1)]?.[2] || 0;
      ctx.strokeStyle = 'rgba(255,106,61,.4)'; ctx.lineWidth = 1.5 * u;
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
      ctx.fillStyle = 'rgba(255,106,61,.14)';
      ctx.beginPath(); ctx.arc(x * S, y * S, unc, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(x * S, y * S); ctx.rotate(ang); ctx.scale(u, u);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-7, 7); ctx.lineTo(-4, 0); ctx.lineTo(-7, -7); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  const clamp = (v) => Math.max(0, Math.min(1, v));
  /* the SLAM map plays out over time once you reach the XLeRobot room, then the robot idles */
  let t0 = 0, running = false;
  function play(t) {
    if (!near('xlerobot')) { running = false; return; }
    if (!t0) t0 = t;
    const p = clamp((t - t0) / 9000);
    draw(clamp(p * 2), clamp((p - 0.4) * 4), clamp((p - 0.5) * 2.2), t);
    if (p >= 1) { running = false; return; }   // finished: the last frame stays, and nothing redraws
    requestAnimationFrame(play);
  }
  function wake() {
    if (reduce) { draw(1, 1, 1, 0); return; }
    if (!running && near('xlerobot')) { running = true; requestAnimationFrame(play); }
  }
  addEventListener('map:near', (e) => {
    const set = e.detail.near;
    if (set.includes('xlerobot')) wake();
    if (set.includes('nycu')) startFps();
  });
  // back in from the whole map: restart whatever is on screen
  const worldEl = document.getElementById('world');
  if (worldEl) new MutationObserver(() => { if (!farOut()) { if (near('nycu')) startFps(); if (near('xlerobot')) wake(); } }).observe(worldEl, { attributes: true, attributeFilter: ['class'] });
  addEventListener('map:here', (e) => countUp(document.querySelector(`.station[data-place="${e.detail.place}"] .chapter`)));
  function update() { if (reduce || !t0) draw(reduce ? 1 : 0, reduce ? 1 : 0, reduce ? 1 : 0, 0); wake(); }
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

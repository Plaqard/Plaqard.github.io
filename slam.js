// The XLeRobot room's map: the real RTAB-Map scan (assets/rtabmap.png), revealed the way a sensor
// sweeps a room, and then playable. Tap a spot and the robot plans a route there with A* and drives
// it. The planner keeps clear of walls the way Nav2's costmap does: cells too close to a wall are
// off limits, and cells near one cost more. (On the robot itself, Nav2 does this job.)
// Nothing runs while the robot is parked.
(() => {
  const cv = document.getElementById('map');
  if (!cv) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const near = () => cv.closest('.station').classList.contains('near') && !document.getElementById('world')?.classList.contains('far');
  const say = document.getElementById('map-say'), dice = document.getElementById('map-dice');
  const ctx = cv.getContext('2d');
  const S = 3, RES = 0.05;                 // canvas px per map cell; metres per cell (from the map's own .yaml)
  const KEEP = 4, SOFT = 11;               // cells: no closer to a wall than this; and wary up to this far
  const SPEED = 46;                        // cells per second: brisk, so a trip takes seconds, not minutes
  const ACC = '#ff6a3d', CREAM = '#ece8e1';
  const { min, max, hypot, atan2, sin, cos, PI } = Math;
  let W = 0, H = 0, freeLayer, wallLayer, walls = [], clear, room;
  let bot = null, goal = null, route = null, trail = [], bad = null, seen = null, seenAt = 0;
  let phase = 'wait', t0 = 0, last = 0, raf = 0, waiting = null;

  /* ---------- the scan ---------- */
  const img = new Image();
  img.onload = () => {
    W = img.width; H = img.height; cv.width = W * S; cv.height = H * S;
    const off = document.createElement('canvas'); off.width = W; off.height = H;
    const o = off.getContext('2d'); o.drawImage(img, 0, 0);
    const px = o.getImageData(0, 0, W, H).data, fl = o.createImageData(W, H), N = W * H;
    const free = new Uint8Array(N);
    clear = new Uint8Array(N).fill(255);   // distance to the nearest wall or unknown cell, in cells
    let q = [];
    for (let i = 0; i < N; i++) {
      const v = px[i * 4], x = i % W, y = (i / W) | 0;
      if (v > 220) { free[i] = 1; fl.data.set([236, 232, 225, 40], i * 4); }
      if (v < 90) walls.push([x, y, 0]);
      if (v < 90 || !x || !y || x === W - 1 || y === H - 1) { clear[i] = 0; q.push(i); }
    }
    for (let d = 1; q.length && d < 40; d++) {   // brushfire outward from every wall
      const next = [];
      for (const c of q) for (const k of [c - 1, c + 1, c - W, c + W]) if (k >= 0 && k < N && clear[k] > d) { clear[k] = d; next.push(k); }
      q = next;
    }
    o.putImageData(fl, 0, 0); freeLayer = off;
    // where the robot can be: the largest connected patch that is free and clear enough
    const ok = (i) => free[i] && clear[i] >= KEEP, part = new Int32Array(N);
    let best = 0, size = 0, id = 0;
    for (let i = 0; i < N; i++) if (ok(i) && !part[i]) {
      id++; part[i] = id; const st = [i]; let n = 0;
      while (st.length) { const c = st.pop(); n++; for (const k of [c - 1, c + 1, c - W, c + W]) if (ok(k) && !part[k]) { part[k] = id; st.push(k); } }
      if (n > size) { size = n; best = id; }
    }
    room = new Uint8Array(N); const cells = [];
    for (let i = 0; i < N; i++) if (part[i] === best) { room[i] = 1; cells.push(i); }
    room.cells = cells;
    const near0 = (tx, ty) => cells.reduce((a, c) => { const d = hypot(c % W - tx, ((c / W) | 0) - ty); return d < a[1] ? [c, d] : a; }, [0, 1e9])[0];
    const s0 = near0(W * 0.3, H * 0.76); bot = { x: s0 % W, y: (s0 / W) | 0, a: 0 };
    for (const w of walls) w[2] = hypot(w[0] - bot.x, w[1] - bot.y);
    walls.sort((a, b) => a[2] - b[2]);
    wallLayer = document.createElement('canvas'); wallLayer.width = W * S; wallLayer.height = H * S;
    const wl = wallLayer.getContext('2d');   // every wall, glow and all, drawn once
    wl.fillStyle = CREAM; wl.shadowColor = CREAM; wl.shadowBlur = 4 * max(1, (W * S) / 545);
    for (const [x, y] of walls) wl.fillRect(x * S, y * S, S, S);
    first = near0(W * 0.8, H * 0.3);
    if (reduce) { phase = 'idle'; draw(1); tell(); } else { draw(0); wake(); }
  };
  let first = 0;
  img.src = 'assets/rtabmap.png';

  /* ---------- the planner: A* over the grid, eight ways, dearer near walls ---------- */
  const STEP = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  function plan(from, to) {
    const N = W * H, g = new Float32Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N), order = [];
    const tx = to % W, ty = (to / W) | 0, h = (i) => { const dx = Math.abs(i % W - tx), dy = Math.abs(((i / W) | 0) - ty); return max(dx, dy) + 0.414 * min(dx, dy); };
    const heap = [], key = [];   // a small binary heap of [cell], ordered by key
    const push = (c, k) => { let i = heap.length; heap.push(c); key.push(k); while (i) { const p = (i - 1) >> 1; if (key[p] <= k) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = c; key[i] = k; };
    const pop = () => { const top = heap[0], c = heap.pop(), k = key.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let j = 2 * i + 1; if (j >= n) break; if (j + 1 < n && key[j + 1] < key[j]) j++; if (key[j] >= k) break; heap[i] = heap[j]; key[i] = key[j]; i = j; } heap[i] = c; key[i] = k; } return top; };
    g[from] = 0; push(from, h(from));
    while (heap.length) {
      const c = pop(); if (done[c]) continue; done[c] = 1; order.push(c);
      if (c === to) break;
      for (const [dx, dy, w] of STEP) {
        const k = c + dx + dy * W; if (!room[k] || done[k]) continue;
        const cost = g[c] + w * (1 + 2.2 * max(0, 1 - (clear[k] - KEEP) / (SOFT - KEEP)));
        if (cost < g[k]) { g[k] = cost; prev[k] = c; push(k, cost + h(k)); }
      }
    }
    if (from !== to && prev[to] < 0) return null;
    let pts = []; for (let c = to; c >= 0; c = prev[c]) pts.push([c % W, (c / W) | 0]);
    pts.reverse();
    for (let n = 0; n < 3; n++) pts = pts.map((p, i) => {   // round the corners off, but never into a wall
      if (!i || i === pts.length - 1) return p;
      let x = 0, y = 0, k = 0; for (let j = max(0, i - 4); j <= min(pts.length - 1, i + 4); j++) { x += pts[j][0]; y += pts[j][1]; k++; }
      x /= k; y /= k; return clear[Math.round(y) * W + Math.round(x)] >= KEEP ? [x, y] : p;
    });
    const at = [0]; for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, at, len: at[at.length - 1], order };
  }
  function along(r, d) {
    let lo = 0, hi = r.at.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.at[m] <= d) lo = m; else hi = m; }
    const u = min(1, max(0, (d - r.at[lo]) / (r.at[hi] - r.at[lo] || 1))), a = r.pts[lo], b = r.pts[hi];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, lo];
  }
  const cell = (x, y) => Math.round(y) * W + Math.round(x);
  function snap(c, reach) {   // the nearest spot the robot fits, if there is one within reach
    if (room[c]) return c;
    const x = c % W, y = (c / W) | 0; let best = -1, bd = reach;
    for (let j = max(0, y - reach); j <= min(H - 1, y + reach); j++) for (let i = max(0, x - reach); i <= min(W - 1, x + reach); i++) if (room[j * W + i]) { const d = hypot(i - x, j - y); if (d < bd) { bd = d; best = j * W + i; } }
    return best;
  }
  function send(to) {
    const from = snap(cell(bot.x, bot.y), 12), r = to >= 0 && from >= 0 ? plan(from, to) : null;
    if (!r) return false;
    route = r; route.d = 0; route.v = 0; goal = [to % W, (to / W) | 0]; trail = [[bot.x, bot.y]]; bad = null;
    // the cells it looked at, in the order it looked at them
    seen = document.createElement('canvas'); seen.width = W; seen.height = H; seen.n = 0; seenAt = 0;
    if (reduce) { [bot.x, bot.y] = r.pts[r.pts.length - 1]; const k = r.pts.length, b = r.pts[max(0, k - 6)]; bot.a = atan2(bot.y - b[1], bot.x - b[0]); paintSeen(1); route.d = r.len; phase = 'idle'; draw(1); tell('done'); return true; }
    phase = 'think'; t0 = 0; tell('think'); wake();
    return true;
  }
  function paintSeen(k) {
    const n = Math.floor(route.order.length * k), g = seen.getContext('2d');
    g.fillStyle = 'rgba(95,212,224,.3)';
    for (; seen.n < n; seen.n++) { const c = route.order[seen.n]; g.fillRect(c % W, (c / W) | 0, 1, 1); }
  }
  const metres = (d) => (d * RES).toFixed(1) + ' m';
  function tell(s) {
    if (!say) return;
    say.textContent = s === 'think' ? 'Planning…' : s === 'go' ? `Driving ${metres(route.len)}, ${route.order.length.toLocaleString('en-US')} cells searched`
      : s === 'done' ? `Arrived after ${metres(route.len)}. Tap somewhere else` : s === 'no' ? 'No room for the robot there' : 'Tap the map to send the robot';
  }

  /* ---------- drawing ---------- */
  function draw(m) {   // m: how much of the room has been mapped, 0 to 1
    const u = max(1, cv.width / (cv.clientWidth || cv.width));   // canvas px per CSS px
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = min(1, m * 1.4); ctx.drawImage(freeLayer, 0, 0, W * S, H * S); ctx.globalAlpha = 1;
    const bx = bot.x * S, by = bot.y * S;
    if (seen && seenAt > 0) { ctx.globalAlpha = seenAt; ctx.drawImage(seen, 0, 0, W * S, H * S); ctx.globalAlpha = 1; }
    if (m < 1) {   // walls sweep outward from the robot
      const k = Math.floor(walls.length * m), rr = k ? (walls[k - 1][2] + 0.75) * S : 0;
      if (k) { ctx.save(); ctx.beginPath(); ctx.arc(bx, by, rr, 0, PI * 2); ctx.clip(); ctx.drawImage(wallLayer, 0, 0); ctx.restore(); ctx.strokeStyle = 'rgba(255,106,61,.4)'; ctx.lineWidth = 1.5 * u; ctx.beginPath(); ctx.arc(bx, by, rr, 0, PI * 2); ctx.stroke(); }
    } else { ctx.drawImage(wallLayer, 0, 0); ruler(u); }
    ctx.lineCap = ctx.lineJoin = 'round';
    const path = (P) => { ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S))); ctx.stroke(); };
    if (route && phase !== 'think') {
      ctx.strokeStyle = 'rgba(255,106,61,.38)'; ctx.lineWidth = 2 * u; path([...trail, [bot.x, bot.y]]);
      if (route.d < route.len) { ctx.strokeStyle = ACC; ctx.lineWidth = 2.5 * u; ctx.setLineDash([2 * u, 7 * u]); path([[bot.x, bot.y], ...route.pts.slice(along(route, route.d)[2] + 1)]); ctx.setLineDash([]); }
    }
    if (goal) { ctx.strokeStyle = ACC; ctx.lineWidth = 2 * u; const x = goal[0] * S, y = goal[1] * S, r = 8 * u; ctx.beginPath(); ctx.arc(x, y, r, 0, PI * 2); ctx.moveTo(x - r * 1.5, y); ctx.lineTo(x - r * 0.5, y); ctx.moveTo(x + r * 0.5, y); ctx.lineTo(x + r * 1.5, y); ctx.moveTo(x, y - r * 1.5); ctx.lineTo(x, y - r * 0.5); ctx.moveTo(x, y + r * 0.5); ctx.lineTo(x, y + r * 1.5); ctx.stroke(); }
    if (bad) { ctx.strokeStyle = CREAM; ctx.lineWidth = 2 * u; const [x, y] = bad.map((v) => v * S), r = 6 * u; ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke(); }
    if (m > 0) {   // the robot, with what its depth camera covers
      ctx.save(); ctx.translate(bx, by); ctx.rotate(bot.a); ctx.scale(u, u);
      const f = ctx.createRadialGradient(0, 0, 4, 0, 0, 46); f.addColorStop(0, 'rgba(255,106,61,.34)'); f.addColorStop(1, 'rgba(255,106,61,0)');
      ctx.fillStyle = f; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 46, -0.76, 0.76); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-7, 7); ctx.lineTo(-4, 0); ctx.lineTo(-7, -7); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  function ruler(u) {   // two metres, to scale
    const w = (2 / RES) * S, x = 10 * u, y = cv.height - 10 * u;
    ctx.strokeStyle = 'rgba(236,232,225,.75)'; ctx.lineWidth = 1.2 * u; ctx.beginPath(); ctx.moveTo(x, y - 5 * u); ctx.lineTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y - 5 * u); ctx.stroke();
    ctx.fillStyle = 'rgba(236,232,225,.85)'; ctx.font = `500 ${10 * u}px "JetBrains Mono", monospace`; ctx.textAlign = 'left'; ctx.fillText('2 m', x + 5 * u, y - 5 * u);
  }

  /* ---------- time ---------- */
  function wake() { if (!raf && W && phase !== 'idle' && near()) { last = 0; raf = requestAnimationFrame(tick); } }
  function tick(t) {
    raf = 0; if (!near()) return;   // off screen: stop where we are; wake() picks it up again
    const dt = last ? min(0.06, (t - last) / 1000) : 0; last = t; t0 += dt;
    if (phase === 'wait') {   // the first sweep
      const k = min(1, t0 / 4.5); draw(k * k * (3 - 2 * k));
      if (k === 1) { phase = 'idle'; if (waiting !== null) { send(waiting); waiting = null; } else { t0 = 0; send(first); } }
    } else if (phase === 'think') {   // the search spreads out
      const k = min(1, t0 / 1.3); paintSeen(k * k * (3 - 2 * k)); seenAt = 1; draw(1);
      if (k === 1) { phase = 'go'; tell('go'); }
    } else if (phase === 'go') {
      seenAt = max(0.22, seenAt - dt * 0.5);
      const left = route.len - route.d; route.v = min(route.v + 40 * dt, SPEED, 5 + left * 1.6); route.d = min(route.len, route.d + route.v * dt);
      const [x, y, i] = along(route, route.d); bot.x = x; bot.y = y;
      const [ax, ay] = along(route, min(route.len, route.d + 5)); if (hypot(ax - x, ay - y) > 0.5) { let d = atan2(ay - y, ax - x) - bot.a; d = atan2(sin(d), cos(d)); bot.a += d * min(1, dt * 7); }
      const lt = trail[trail.length - 1]; if (hypot(lt[0] - x, lt[1] - y) > 1.5) trail.push([x, y]);
      if (route.len - route.d < 0.05) { phase = 'idle'; tell('done'); }
      draw(1);
    }
    if (phase !== 'idle') raf = requestAnimationFrame(tick);
  }
  addEventListener('map:near', wake);
  const world = document.getElementById('world');
  if (world) new MutationObserver(wake).observe(world, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(() => { if (W && phase === 'idle') draw(1); }).observe(cv);   // line widths follow the size on screen

  /* ---------- you ---------- */
  cv.addEventListener('click', (e) => {
    if (!W) return;
    const b = cv.getBoundingClientRect(), k = min(b.width / cv.width, b.height / cv.height);   // object-fit: contain
    const x = (e.clientX - b.left - (b.width - cv.width * k) / 2) / k / S, y = (e.clientY - b.top - (b.height - cv.height * k) / 2) / k / S;
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const c = snap((y | 0) * W + (x | 0), 7);
    if (phase === 'wait') { waiting = c >= 0 ? c : null; t0 = max(t0, 3.4); wake(); return; }
    if (c < 0 || !send(c)) { bad = [x, y]; tell('no'); if (phase === 'idle') draw(1); }
  });
  dice?.addEventListener('click', () => {
    if (!W) return;
    let c = 0; for (let i = 0; i < 40; i++) { c = room.cells[(Math.random() * room.cells.length) | 0]; if (hypot(c % W - bot.x, ((c / W) | 0) - bot.y) > W * 0.3) break; }
    if (phase === 'wait') { waiting = c; t0 = max(t0, 3.4); wake(); } else send(c);
  });
})();

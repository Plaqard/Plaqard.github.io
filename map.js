/* The site as one floor plan. Scroll, swipe or press an arrow and a robot drives you down the hallway
   to the next room in the tour (STEPS); back goes to the previous one. The Map button shows it all.
   Rooms are laid out by CSS grid (style.css); this file only moves the camera over them. */
(() => {
  const map = document.querySelector('.map'), world = document.getElementById('world');
  if (!map || !world) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = () => innerWidth <= 820;
  const stations = [...world.querySelectorAll('.station')];
  const byPlace = Object.fromEntries(stations.map((s) => [s.dataset.place, s]));
  const TOUR = ['nycu', 'huibin', 'nist', 'theater', 'rover', 'xlerobot', 'now'];   // the order it happened, ending at now
  const STEPS = ['now', 'xlerobot', 'rover', 'theater', 'nist', 'huibin', 'nycu', 'papers', 'contact']; // n / p keys, same as the place list
  const placeLinks = [...document.querySelectorAll('.places a[data-go]')];
  let hint = document.getElementById('maphint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'maphint'; hint.className = 'ridehint'; hint.setAttribute('aria-hidden', 'true');
    document.body.append(hint);
  }
  const svg = document.getElementById('route'), bot = document.getElementById('bot');
  const mini = document.getElementById('minimap');

  let x = 0, y = 0, s = 1, minS = 0.1, maxS = 2;
  let WW = 0, WH = 0, R = {};                 // world size and room rectangles (world px)

  /* ---------- geometry ---------- */
  let G = { gx: 32, top: 94, bot: 96 };   // the frame's gutters, from the CSS variables
  function measure() {
    const cs = getComputedStyle(document.documentElement), num = (k, d) => parseFloat(cs.getPropertyValue(k)) || d;
    G = { gx: num('--gx', 32), top: num('--top', 94), bot: num('--bot', 96) };
    fitContents();
    WW = world.offsetWidth; WH = world.offsetHeight;
    for (const st of stations) R[st.dataset.place] = { x: st.offsetLeft, y: st.offsetTop, w: st.offsetWidth, h: st.offsetHeight };
    const v = view();
    minS = Math.min(0.5, overview().s * 0.8);
    maxS = phone() ? 2.2 : 1.8;
    drawRoute();
    sizeMini();
    neighbours();
  }
  function view() {   // the frame: between the header and the bottom bar
    return { l: 0, t: G.top, r: innerWidth, b: innerHeight - G.bot };
  }
  // A room is one screen. If its contents would spill out, shrink them (--k) until they fit;
  // on a phone, past a floor, let the room grow taller instead and scroll inside it.
  function fitContents() {
    const floor = phone() ? 0.72 : 0.5;
    for (const st of stations) {
      const inn = st.querySelector('.st-in');
      if (!inn) continue;
      st.style.height = '';
      const fits = (k) => {
        inn.style.setProperty('--k', k);
        return inn.scrollHeight <= inn.clientHeight && inn.scrollWidth <= inn.clientWidth;
      };
      if (fits(1)) continue;
      let lo = floor, hi = 1;
      if (!fits(lo)) { inn.style.setProperty('--k', lo); st.style.height = Math.ceil(inn.scrollHeight * lo) + 'px'; continue; }
      for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
      inn.style.setProperty('--k', lo.toFixed(3));
    }
  }
  const clampS = (v) => Math.max(minS, Math.min(maxS, v));
  const toWorld = (cx, cy) => [(cx - x) / s, (cy - y) / s];
  window.mapAt = toWorld;

  function overview() {
    const v = view(), m = 24;
    const ns = Math.min((v.r - v.l - 2 * m) / WW, (v.b - v.t - 2 * m) / WH);
    return { s: ns, x: v.l + (v.r - v.l - WW * ns) / 2, y: v.t + (v.b - v.t - WH * ns) / 2 };
  }
  function fit(r) {   // the camera that frames a room exactly (from its top, if a phone room runs long)
    const v = view(), aw = innerWidth - 2 * G.gx, ah = v.b - v.t;
    const ns = clampS(Math.min(1, aw / r.w));
    const nx = (innerWidth - r.w * ns) / 2 - r.x * ns;
    const ny = r.h * ns <= ah + 1 ? v.t + (ah - r.h * ns) / 2 - r.y * ns : v.t - r.y * ns;
    return { x: nx, y: ny, s: ns };
  }
  function bound() {   // keep the screen centre over the world
    const v = view(), cx = (v.l + v.r) / 2, cy = (v.t + v.b) / 2;
    x = Math.min(cx, Math.max(cx - WW * s, x));
    y = Math.min(cy, Math.max(cy - WH * s, y));
  }

  /* ---------- rooms and their neighbours ---------- */
  const ROOMY = 0.42;   // zoomed in past this you are "in" a room, and the view settles into it
  const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  const NAME = Object.fromEntries(placeLinks.map((a) => [a.dataset.go, a.querySelector('b').textContent]));
  let NB = {};
  function neighbours() {   // one line through every room: scroll / swipe / arrows forward = next, back = previous
    NB = {};
    STEPS.forEach((p, i) => {
      const o = {};
      if (STEPS[i + 1]) o.down = o.right = STEPS[i + 1];
      if (STEPS[i - 1]) o.up = o.left = STEPS[i - 1];
      NB[p] = o;
    });
  }
  function snapIn(place, p = { x, y, s }) {   // nearest camera (same zoom) that keeps you inside a room
    const r = R[place], v = view(), m = G.gx, tag = 0, ss = p.s;
    const aw = v.r - v.l, ah = v.b - v.t, w = r.w * ss, h = r.h * ss;
    const cl = (val, lo, hi) => Math.max(lo, Math.min(hi, val));
    return {
      s: ss,
      x: w <= aw - 2 * m ? v.l + (aw - w) / 2 - r.x * ss : cl(p.x, v.r - m - (r.x + r.w) * ss, v.l + m - r.x * ss),
      y: h <= ah + 1 ? v.t + (ah - h) / 2 - r.y * ss : cl(p.y, v.b - (r.y + r.h) * ss, v.t - r.y * ss),
    };
  }
  const inRoom = () => {
    if (!here && s >= ROOMY && R.now) sense();   // right after load the frame callback may not have run yet
    return here && s >= ROOMY ? here.dataset.place : null;
  };
  function more(room, dir) {   // can you still scroll inside this room that way?
    if (!room) return false;
    const dy = dir === 'down' ? -9 : dir === 'up' ? 9 : 0, dx = dir === 'right' ? -9 : dir === 'left' ? 9 : 0;
    const b = snapIn(room, { x, y, s }), t = snapIn(room, { x: b.x + dx, y: b.y + dy, s });   // from where you'd settle, ignoring any stretch
    return dy ? Math.abs(t.y - b.y) > 2 : Math.abs(t.x - b.x) > 2;
  }
  function goDir(dir) { const n = NB[inRoom()]?.[dir]; if (n) go(n, null, dir); return !!n; }

  /* ---------- camera ---------- */
  let raf = 0;
  function apply() {
    bound();
    world.style.transform = `translate3d(${x}px,${y}px,0) scale(${s})`;
    zoomVar(false);
    if (bgEl) {   // the dot grid lives on the fixed frame, not on the (huge) world layer
      const c1 = 120 * s, c2 = 24 * s;
      bgEl.style.backgroundSize = `${c1}px ${c1}px,${c2}px ${c2}px`;
      bgEl.style.backgroundPosition = `${x % c1}px ${y % c1}px,${x % c2}px ${y % c2}px`;
    }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; sense(); drawMini(); edgeState(); });
  }
  const bgEl = map;
  let zs = 0;
  function zoomVar(force) {   // restyling every label costs a few ms, so only do it when the zoom has really changed
    if (!force && zs && Math.abs(Math.log(s / zs)) < 0.18) return;
    zs = s;
    world.style.setProperty('--s', s.toFixed(2));
    world.classList.toggle('far', s < ROOMY);
  }
  let anim = 0, rover = null, driving = null, pending = 0, aim = null, refit = false;
  function queue(d) {   // remember extra steps asked for during a drive
    pending = Math.max(-2, Math.min(2, pending + d));
  }
  const stop = () => { cancelAnimationFrame(anim); anim = 0; cancelAnimationFrame(glide); glide = 0; document.body.classList.remove('moving', 'driving'); driving = null; if (rover) rover.style.opacity = 0; };
  const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function flyTo(t, done, ms) {
    stop();
    ex = ey = 0; acc = [0, 0]; pull('');
    const v = view(), cx = (v.l + v.r) / 2, cy = (v.t + v.b) / 2;
    const a = { x, y, s };
    const ca = [(cx - a.x) / a.s, (cy - a.y) / a.s], cb = [(cx - t.x) / t.s, (cy - t.y) / t.s];
    const d = Math.hypot(cb[0] - ca[0], cb[1] - ca[1]);
    if (reduce || d < 1 && Math.abs(t.s - a.s) < 0.001) { x = t.x; y = t.y; s = t.s; apply(); settle(); done?.(); return; }
    // long trips pull back so you see where you're going, then zoom in
    const dip = Math.min(a.s, t.s, (v.r - v.l) / (d + 900));
    const la = Math.log(a.s), lt = Math.log(t.s), lm = Math.min((la + lt) / 2, 2 * Math.log(dip) - (la + lt) / 2);
    const dur = ms || Math.min(1300, 520 + d * 0.28), t0 = performance.now();
    document.body.classList.add('moving');
    const stepF = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = ease(k);
      s = Math.exp((1 - e) * (1 - e) * la + 2 * e * (1 - e) * lm + e * e * lt);
      const wx = ca[0] + (cb[0] - ca[0]) * e, wy = ca[1] + (cb[1] - ca[1]) * e;
      x = cx - wx * s; y = cy - wy * s;
      if (k === 1) { x = t.x; y = t.y; s = t.s; }
      apply();
      if (k < 1) anim = requestAnimationFrame(stepF); else { anim = 0; document.body.classList.remove('moving'); zoomVar(true); settle(); done?.(); }
    };
    anim = requestAnimationFrame(stepF);
  }
  function zoomAt(cx, cy, f) {
    const ns = clampS(s * f);
    x = cx - ((cx - x) * ns) / s; y = cy - ((cy - y) * ns) / s; s = ns;
    apply();
  }
  function zoomBy(f) {
    const v = view(), cx = (v.l + v.r) / 2, cy = (v.t + v.b) / 2, ns = clampS(s * f);
    flyTo({ s: ns, x: cx - ((cx - x) * ns) / s, y: cy - ((cy - y) * ns) / s });
  }

  /* ---------- where am I ---------- */
  let here = null, nearKey = '';
  function sense() {
    const v = view(), va = (v.r - v.l) * (v.b - v.t);
    let best = null, ba = 0;
    const near = [];
    for (const st of stations) {
      const r = R[st.dataset.place];
      const l = r.x * s + x, t = r.y * s + y, w = r.w * s, h = r.h * s;
      const iw = Math.min(innerWidth, l + w) - Math.max(0, l), ih = Math.min(innerHeight, t + h) - Math.max(0, t);
      const on = iw > 0 && ih > 0;
      st.classList.toggle('near', on);
      if (on) near.push(st.dataset.place);
      const vw = Math.min(v.r, l + w) - Math.max(v.l, l), vh = Math.min(v.b, t + h) - Math.max(v.t, t);
      const area = vw > 0 && vh > 0 ? vw * vh : 0;
      if (area > ba) { ba = area; best = st; }
    }
    if (ba < va * 0.2 || s < ROOMY) best = null;   // zoomed out: nowhere in particular
    const nk = near.join();
    if (nk !== nearKey) { nearKey = nk; dispatchEvent(new CustomEvent('map:near', { detail: { near } })); }
    if (best !== here) {
      here?.classList.remove('here');
      here = best;
      here?.classList.add('here');
      const p = here?.dataset.place;
      placeLinks.forEach((a) => (a.dataset.go === p ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current')));
      if (phone() && p) placeLinks.find((a) => a.dataset.go === p)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      if (p) dispatchEvent(new CustomEvent('map:here', { detail: { place: p } }));
      chrome();
    }
  }
  function settle() {   // remember the room in the address bar (without adding history entries)
    zoomVar(true);
    if (refit) { refit = false; if (aim) { const t = fit(R[aim]); x = t.x; y = t.y; s = t.s; apply(); } }
    sense();
    aim = inRoom();
    if (document.querySelector('dialog[open]') || location.hash.startsWith('#more-')) return;
    const h = here ? '#' + here.id : '';
    if (location.hash !== h) history.replaceState(null, '', h || location.pathname + location.search);
  }

  /* ---------- go somewhere ---------- */
  function go(place, focusEl, dir) {
    if (place !== 'now') hideHint();
    aim = place === 'all' ? null : place;
    if (place === 'all') { flyTo(overview(), settle); return; }
    const st = byPlace[place];
    if (!st) return;
    const after = () => { if (focusEl && focusEl !== st) reveal(focusEl, true); };
    const from = inRoom();
    if (from && from !== place && !reduce && HALL) { drive(from, place, after, dir); return; }   // ride the robot there
    let t = fit(R[place]);
    if (dir === 'up') t = snapIn(place, { x: t.x, y: -1e9, s: t.s });   // coming up from below: arrive at its bottom
    flyTo(t, after);
  }
  function reveal(el, flash) {   // bring something inside a room on screen
    const st = el.closest('.station');
    if (!st) return;
    const v = view(), r = el.getBoundingClientRect();
    if (r.top >= v.t + 20 && r.bottom <= v.b - 20 && r.left >= v.l && r.right <= v.r) { if (flash) pulse(el); return; }
    const t = st === here ? { x, y, s } : fit(R[st.dataset.place]);
    const [, wy] = toWorld(0, r.top), [, wb] = toWorld(0, r.bottom);
    const top = wy * t.s + t.y, bottom = wb * t.s + t.y;
    if (bottom > v.b - 30) t.y -= bottom - (v.b - 30) + 20;
    if (top + (t.y - (wy * t.s + t.y)) < v.t + 30) t.y += v.t + 50 - (wy * t.s + t.y);
    flyTo(t, () => flash && pulse(el));
  }
  function pulse(el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  function mapGo(href) {
    if (href === '#map-all') { go('all'); return; }
    const el = document.querySelector(href);
    const st = el?.closest('.station');
    if (!st) return;
    history.replaceState(null, '', href);
    go(st.dataset.place, el);
    if (el !== st && el.matches('a,button,[tabindex]')) el.focus({ preventScroll: true });
  }
  window.mapGo = mapGo;
  document.addEventListener('close', () => setTimeout(settle, 50), true);   // a detail sheet closed

  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); go(g.dataset.go); return; }
    const a = e.target.closest('a[href^="#"]');
    if (!a || a.closest('dialog')) return;
    const href = a.getAttribute('href');
    if (href.length > 1 && !href.startsWith('#more-') && document.querySelector(href)?.closest('.station')) {
      e.preventDefault();
      mapGo(href);
      if (a.classList.contains('skip')) document.querySelector(href).querySelector('a,button')?.focus({ preventScroll: true });
    }
  });

  /* ---------- drag, pinch, glide ---------- */
  const pts = new Map();
  let drag = null, pinch = null, glide = 0, swallow = false, lastPointer = 0, swipe = null;
  map.addEventListener('dragstart', (e) => e.preventDefault());
  map.addEventListener('pointerdown', (e) => {
    lastPointer = performance.now();
    if (e.button > 0) return;
    if (e.pointerType === 'mouse' && e.target.closest('.sheet')) return;   // drag a robot sheet to orbit it instead
    if (driving) { swipe = [e.clientX, e.clientY]; return; }   // swiping mid-drive queues the next room
    stop();
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) drag = { room: inRoom(), more: { up: more(inRoom(), 'up'), down: more(inRoom(), 'down') }, sx: e.clientX, sy: e.clientY, x0: x, y0: y, moved: false, vx: 0, vy: 0, lt: e.timeStamp, lx: e.clientX, ly: e.clientY };
    if (pts.size === 2) startPinch();
  });
  function startPinch() {
    const [a, b] = [...pts.values()];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    pinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s0: s, w: toWorld(...mid) };
    if (drag) drag.moved = true;
    map.classList.add('dragging'); hideHint();
  }
  addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      s = clampS(pinch.s0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d0);
      x = mid[0] - pinch.w[0] * s; y = mid[1] - pinch.w[1] * s;
      apply();
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.moved = true; map.classList.add('dragging'); document.body.classList.add('moving'); hideHint();
      try { map.setPointerCapture(e.pointerId); } catch {}
    }
    const dt = Math.max(1, e.timeStamp - drag.lt);
    drag.vx = 0.8 * ((e.clientX - drag.lx) / dt) + 0.2 * drag.vx; drag.vy = 0.8 * ((e.clientY - drag.ly) / dt) + 0.2 * drag.vy;
    drag.lt = e.timeStamp; drag.lx = e.clientX; drag.ly = e.clientY;
    x = drag.x0 + dx; y = drag.y0 + dy;
    apply();
  });
  function up(e) {
    if (swipe) {
      const dx = e.clientX - swipe[0], dy = e.clientY - swipe[1];
      swipe = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 30) queue(Math.abs(dy) > Math.abs(dx) ? -Math.sign(dy) : -Math.sign(dx));
      return;
    }
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size === 1 && pinch) {   // one finger left: keep panning from here
      pinch = null;
      const [p] = [...pts.values()];
      drag = { room: inRoom(), sx: p[0], sy: p[1], x0: x, y0: y, moved: true, vx: 0, vy: 0, lt: e.timeStamp, lx: p[0], ly: p[1] };
      return;
    }
    if (pts.size) return;
    pinch = null;
    map.classList.remove('dragging');
    document.body.classList.remove('moving');
    if (drag?.moved) {
      swallow = true; setTimeout(() => { swallow = false; }, 0);
      const cap = (v) => Math.max(-2.2, Math.min(2.2, v)) * 16;   // px per frame, at most a flick
      let vx = cap(drag.vx), vy = cap(drag.vy);
      if (reduce || e.timeStamp - drag.lt > 80) { vx = vy = 0; }
      const start = drag.room;
      if (start && s >= ROOMY) {
        // in a room: drag past its edge (or flick) to go to the next room that way; otherwise settle back in
        const v = view(), aw = v.r - v.l, ah = v.b - v.t;
        const pr = { x: x + vx * 11, y: y + vy * 11, s }, t = snapIn(start, pr);
        const ox = (pr.x - t.x) / aw, oy = (pr.y - t.y) / ah;
        const dir = Math.abs(ox) > Math.abs(oy) ? (ox < 0 ? 'right' : 'left') : (oy < 0 ? 'down' : 'up');
        const n = drag.more?.[dir] ? null : NB[start][dir];   // a swipe that began with room to scroll only scrolls
        if (Math.max(Math.abs(ox), Math.abs(oy)) > 0.06 && n) go(n, null, dir);
        else flyTo(t.y === pr.y && t.x === pr.x ? pr : t, settle, 420);
        drag = null;
        return;
      }
      const g = () => {
        vx *= 0.92; vy *= 0.92; x += vx; y += vy; apply();
        if (Math.hypot(vx, vy) > 0.4) glide = requestAnimationFrame(g); else { glide = 0; settle(); }
      };
      glide = requestAnimationFrame(g);
    }
    drag = null;
  }
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('click', (e) => {
    if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; return; }
    const st = e.target.closest?.('.station');
    if (st && s < ROOMY) { e.preventDefault(); e.stopPropagation(); go(st.dataset.place); }   // zoomed out: a click enters the room
  }, true);

  /* ---------- wheel / trackpad ---------- */
  // In a room, scrolling moves you around inside it. Keep scrolling past an edge and you
  // stretch toward the next room (the arrow on that side lights up), then go there.
  let wheelMore = {}, wheelEnd = 0, wheelRoom = null, wheelLock = false, acc = [0, 0], ex = 0, ey = 0;
  const PULL = 46;
  const elastic = (a) => Math.sign(a) * Math.min(40, Math.abs(a) * 0.5);
  addEventListener('wheel', (e) => {
    if (!map.contains(e.target) || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(wheelDone, 220);
    if (wheelLock) return;   // swallow the rest of a trackpad fling after changing rooms
    if (driving) {   // a new flick while the robot drives: go one room further when it arrives
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (Math.abs(d) > 3 && !(e.ctrlKey || e.metaKey)) { wheelLock = true; queue(Math.sign(d)); }
      return;
    }
    stop(); hideHint();
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 18; dy *= 18; }
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    if (e.ctrlKey || e.metaKey) { zoomAt(e.clientX, e.clientY, Math.max(0.8, Math.min(1.25, Math.exp(-dy * 0.01)))); return; }
    const room = wheelRoom || inRoom();
    if (!room) { x -= dx; y -= dy; apply(); return; }
    if (!wheelRoom) wheelMore = { up: more(room, 'up'), down: more(room, 'down') };
    wheelRoom = room;
    const p = { x: x - ex, y: y - ey, s };
    const d = [-dx, -dy];
    for (let i = 0; i < 2; i++) {   // scrolling back first undoes any stretch
      if (acc[i] && d[i] && Math.sign(d[i]) !== Math.sign(acc[i])) {
        const take = Math.min(Math.abs(d[i]), Math.abs(acc[i]));
        acc[i] -= Math.sign(acc[i]) * take;
        d[i] -= Math.sign(d[i]) * take;
      }
    }
    p.x += d[0]; p.y += d[1];
    const t = snapIn(room, p);
    acc[0] += p.x - t.x; acc[1] += p.y - t.y;
    const i = Math.abs(acc[0]) > Math.abs(acc[1]) ? 0 : 1;
    const dir = i === 0 ? (acc[0] < 0 ? 'right' : 'left') : (acc[1] < 0 ? 'down' : 'up');
    const n = wheelMore[dir] ? null : NB[room][dir];   // a gesture that began with room to scroll only scrolls
    if (!n) acc[i] = Math.sign(acc[i]) * Math.min(Math.abs(acc[i]), 60);
    if (n && Math.abs(acc[i]) > PULL) { wheelLock = true; wheelRoom = null; go(n, null, dir); return; }
    ex = elastic(acc[0]); ey = elastic(acc[1]);
    x = t.x + ex; y = t.y + ey;
    pull(Math.abs(acc[i]) > 24 && n ? dir : '');
    apply();
  }, { passive: false });
  function wheelDone() {
    wheelLock = false;
    const room = wheelRoom;
    wheelRoom = null;
    if (room && (acc[0] || acc[1])) flyTo(snapIn(room, { x: x - ex, y: y - ey, s }), settle, 300);
    else settle();
  }

  /* ---------- keyboard ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open], .kbar.open, .kbar[open]')) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable], [role=tablist]')) return;
    const k = e.key, big = e.shiftKey ? 3 : 1, v = view();
    const pan = (dx, dy) => flyTo({ x: x + dx, y: y + dy, s });
    const room = inRoom();
    const vert = (sign, frac) => {   // scroll a tall room first; at its end, go to the room beyond
      if (!room) return pan(0, sign * 140 * big);
      const t = snapIn(room, { x, y: y + sign * (v.b - v.t) * frac, s });
      if (Math.abs(t.y - y) > 4) flyTo(t, settle, 320); else goDir(sign < 0 ? 'down' : 'up');
    };
    if (k === 'ArrowLeft') room ? goDir('left') : pan(160 * big, 0);
    else if (k === 'ArrowRight') room ? goDir('right') : pan(-160 * big, 0);
    else if (k === 'ArrowUp') vert(1, 0.45);
    else if (k === 'ArrowDown') vert(-1, 0.45);
    else if (k === 'PageDown' || k === ' ' && !e.target.closest('a,button')) vert(-1, 0.85);
    else if (k === 'PageUp') vert(1, 0.85);
    else if (k === '+' || k === '=') zoomBy(1.35);
    else if (k === '-' || k === '_') zoomBy(1 / 1.35);
    else if (k === '0') go('all');
    else if (k === 'Home') go('now');
    else if (k === 'n' || k === ']') step(1);
    else if (k === 'p' || k === '[') step(-1);
    else if (k === 'Escape' && placesEl.classList.contains('open')) togglePlaces(false);
    else return;
    e.preventDefault(); hideHint();
  });
  // tabbing into something off screen brings it into view
  document.addEventListener('focusin', (e) => {
    if (performance.now() - lastPointer < 600 || !world.contains(e.target) || e.target === world) return;
    map.scrollTop = map.scrollLeft = 0;
    reveal(e.target, false);
  });
  map.addEventListener('scroll', () => { map.scrollTop = map.scrollLeft = 0; });

  /* ---------- controls ---------- */
  document.getElementById('mapui')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-zoom]');
    if (!b) return;
    const z = +b.dataset.zoom;
    if (z === 0) go('all'); else zoomBy(z > 0 ? 1.4 : 1 / 1.4);
    hideHint();
  });
  function hideHint() { hint?.classList.add('gone'); }
  if (hint) hint.innerHTML = (matchMedia('(pointer:coarse)').matches ? 'Swipe up' : 'Scroll') + ' to ride to the next room <i>↓</i>';

  // arrows on each side of the screen, naming the room that way
  const ARROW = { left: '←', right: '→', up: '↑', down: '↓' };
  const edges = {};
  for (const d of Object.keys(DIRS)) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'edge edge-' + d; b.hidden = true;
    b.addEventListener('click', () => {
      hideHint();
      if (b.dataset.more) { const v = view(), room = inRoom(); flyTo(snapIn(room, { x, y: y - (v.b - v.t) * 0.7, s }), settle, 420); }
      else goDir(d);
    });
    document.body.append(b);
    edges[d] = b;
  }
  function pull(dir) { for (const d in edges) edges[d].classList.toggle('pull', d === dir); }

  // the tour: every place in order, newest first, with previous / next
  const tour = document.createElement('nav');
  tour.className = 'tour'; tour.setAttribute('aria-label', 'Tour');
  tour.innerHTML = '<button type="button" class="tour-prev"><i aria-hidden="true">←</i><span></span></button>'
    + '<button type="button" class="tour-cur" aria-haspopup="true" aria-expanded="false"><b></b><span></span></button>'
    + '<button type="button" class="tour-next"><span></span><i aria-hidden="true">→</i></button>'
    + '<button type="button" class="tour-map" title="Whole map (0)"><i aria-hidden="true">⤢</i><span>Map</span></button>';
  document.body.append(tour);
  const [tPrev, tCur, tNext, tMap] = tour.querySelectorAll('button');
  tMap.addEventListener('click', () => { togglePlaces(false); if (inRoom()) go('all'); else go(lastPlace); });
  let lastPlace = 'now';
  function step(d) {
    if (driving) { queue(d); return; }
    const p = inRoom();
    if (!p) { go(lastPlace); return; }
    const i = STEPS.indexOf(p);
    go(STEPS[(i + d + STEPS.length) % STEPS.length]);
    hideHint();
  }
  tPrev.addEventListener('click', () => step(-1));
  tNext.addEventListener('click', () => step(1));
  const placesEl = document.getElementById('places');
  function togglePlaces(on) {
    placesEl.classList.toggle('open', on);
    tCur.setAttribute('aria-expanded', on);
    if (on) (placesEl.querySelector('[aria-current]') || placeLinks[0]).focus({ preventScroll: true });
  }
  tCur.addEventListener('click', () => togglePlaces(!placesEl.classList.contains('open')));
  placesEl.addEventListener('click', (e) => { if (e.target.closest('a')) togglePlaces(false); });
  document.addEventListener('pointerdown', (e) => { if (placesEl.classList.contains('open') && !e.target.closest('.places, .tour')) togglePlaces(false); });

  // In a tall room the down arrow first offers the rest of the room; at the bottom it names the room below.
  const edgeKey = {};
  function edgeState() {
    const p = inRoom();
    for (const d in edges) {
      const b = edges[d];
      let n = p && (d === 'left' || d === 'right') && NB[p]?.[d], label = n ? NAME[n] : '', more = false;
      if (p) {
        const t = snapIn(p, { x: d === 'left' ? x + 9 : d === 'right' ? x - 9 : x, y: d === 'up' ? y + 9 : d === 'down' ? y - 9 : y, s });
        const room = d === 'left' || d === 'right' ? Math.abs(t.x - x) > 2 : Math.abs(t.y - y) > 2;   // can still move inside the room this way
        if (room) { more = d === 'down'; n = more ? n : null; if (more) label = 'More below'; }
      }
      const key = n || more ? d + label : '';
      if (edgeKey[d] === key) continue;
      edgeKey[d] = key;
      b.hidden = !(n || more);
      b.dataset.more = more ? '1' : '';
      if (!b.hidden) {
        b.innerHTML = d === 'left' || d === 'up' ? `<i aria-hidden="true">${ARROW[d]}</i>${label}` : `${label}<i aria-hidden="true">${ARROW[d]}</i>`;
        b.setAttribute('aria-label', more ? 'Scroll down this room' : `Go ${d} to ${label}`);
      }
    }
  }
  function chrome() {   // refresh the arrows and the tour bar for where you are
    const p = inRoom();
    if (p) lastPlace = p;
    edgeState();
    const i = STEPS.indexOf(p), L = STEPS.length;
    if (p) {
      tCur.querySelector('b').textContent = NAME[p];
      tCur.querySelector('span').textContent = `${i + 1} / ${L}`;
      tCur.title = 'All places';
      tMap.querySelector('span').textContent = 'Map';
      tMap.setAttribute('aria-label', 'See the whole map');
      tPrev.querySelector('span').textContent = NAME[STEPS[(i - 1 + L) % L]];
      tNext.querySelector('span').textContent = NAME[STEPS[(i + 1) % L]];
      tPrev.hidden = false;
      tNext.setAttribute('aria-label', 'Next: ' + NAME[STEPS[(i + 1) % L]]);
      tPrev.setAttribute('aria-label', 'Previous: ' + NAME[STEPS[(i - 1 + L) % L]]);
    } else {
      tCur.querySelector('b').textContent = 'Whole map';
      tCur.querySelector('span').textContent = 'click a room';
      tCur.title = 'All places';
      tMap.querySelector('span').textContent = 'Back';
      tMap.setAttribute('aria-label', 'Back to ' + NAME[lastPlace]);
      tPrev.hidden = true;
      tNext.querySelector('span').textContent = NAME[lastPlace];
      tNext.setAttribute('aria-label', 'Go to ' + NAME[lastPlace]);
    }
  }
  setTimeout(hideHint, 12000);

  /* ---------- the route: the order it all happened, drawn between rooms ---------- */
  /* ---------- hallways: the gaps between rooms are corridors, and every room has four doors ---------- */
  let HALL = null;   // { X: vertical street x's, Y: horizontal street y's, cell: place -> [col,row] }
  function halls() {
    const xs = [...new Set(stations.map((st) => R[st.dataset.place].x))].sort((a, b) => a - b);
    const ys = [...new Set(stations.map((st) => R[st.dataset.place].y))].sort((a, b) => a - b);
    const colR = xs.map((x0) => Math.max(...stations.filter((st) => R[st.dataset.place].x === x0).map((st) => x0 + R[st.dataset.place].w)));
    const rowB = ys.map((y0) => Math.max(...stations.filter((st) => R[st.dataset.place].y === y0).map((st) => y0 + R[st.dataset.place].h)));
    const gx = xs.length > 1 ? xs[1] - colR[0] : 160, gy = ys.length > 1 ? ys[1] - rowB[0] : 160;
    const X = [xs[0] - gx / 2, ...xs.slice(1).map((x0, i) => (colR[i] + x0) / 2), colR[colR.length - 1] + gx / 2];
    const Y = [ys[0] - gy / 2, ...ys.slice(1).map((y0, i) => (rowB[i] + y0) / 2), rowB[rowB.length - 1] + gy / 2];
    const cell = {};
    for (const st of stations) { const r = R[st.dataset.place]; cell[st.dataset.place] = [xs.indexOf(r.x), ys.indexOf(r.y)]; }
    HALL = { X, Y, cell, gx, gy };
  }
  // shortest walk from room a's centre to room b's: out a door, along the hallways, in b's door
  function walk(a, b) {
    const { X, Y, cell } = HALL, key = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1);
    const nodes = new Map(), edges = new Map();
    const node = (p) => { const k = key(p); if (!nodes.has(k)) { nodes.set(k, p); edges.set(k, []); } return k; };
    const link = (p, q) => { const i = node(p), j = node(q), d = Math.hypot(p[0] - q[0], p[1] - q[1]); edges.get(i).push([j, d]); edges.get(j).push([i, d]); };
    for (let i = 0; i < X.length; i++) for (let j = 0; j < Y.length; j++) {
      if (i + 1 < X.length) link([X[i], Y[j]], [X[i + 1], Y[j]]);
      if (j + 1 < Y.length) link([X[i], Y[j]], [X[i], Y[j + 1]]);
    }
    const doors = (pl) => {   // [door on the wall, where it meets the hallway, the two hallway corners either side]
      const r = R[pl], [c, w] = cell[pl], cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      return [
        [[r.x, cy], [X[c], cy], [X[c], Y[w]], [X[c], Y[w + 1]]],
        [[r.x + r.w, cy], [X[c + 1], cy], [X[c + 1], Y[w]], [X[c + 1], Y[w + 1]]],
        [[cx, r.y], [cx, Y[w]], [X[c], Y[w]], [X[c + 1], Y[w]]],
        [[cx, r.y + r.h], [cx, Y[w + 1]], [X[c], Y[w + 1]], [X[c + 1], Y[w + 1]]],
      ];
    };
    const A = R[a], B = R[b], ac = [A.x + A.w / 2, A.y + A.h / 2], bc = [B.x + B.w / 2, B.y + B.h / 2];
    const S = node(ac), T = node(bc);
    for (const [pl, c] of [[a, ac], [b, bc]]) for (const [door, street, m1, m2] of doors(pl)) { link(c, door); link(door, street); link(street, m1); link(street, m2); }
    // Dijkstra over (node, heading) so turns cost extra: the robot takes the route with the fewest corners
    const dirOf = (p, q) => (Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]) ? 0 : 1);
    const TURN = 260;
    const start = S + '|n', dist = new Map([[start, 0]]), prev = new Map(), todo = new Set([start]);
    let end = null;
    while (todo.size) {
      let u = null, du = Infinity;
      for (const k of todo) if (dist.get(k) < du) { du = dist.get(k); u = k; }
      todo.delete(u);
      const [uk, ud] = u.split('|');
      if (uk === T) { end = u; break; }
      for (const [v, d] of edges.get(uk)) {
        const nd2 = d < 0.5 ? ud : String(dirOf(nodes.get(uk), nodes.get(v)));
        const vs = v + '|' + nd2, cost = du + d + (ud !== 'n' && nd2 !== ud ? TURN : 0);
        if (cost < (dist.get(vs) ?? Infinity)) { dist.set(vs, cost); prev.set(vs, u); todo.add(vs); }
      }
    }
    const pts = [];
    for (let k = end; k; k = prev.get(k)) pts.push(nodes.get(k.split('|')[0]));
    pts.reverse();
    // drop collinear points
    return pts.filter((p, i) => i === 0 || i === pts.length - 1 || (p[0] - pts[i - 1][0]) * (pts[i + 1][1] - p[1]) !== (p[1] - pts[i - 1][1]) * (pts[i + 1][0] - p[0]));
  }
  const polyLen = (pts) => pts.reduce((L, p, i) => (i ? L + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  function along(pts, d) {   // point and heading at distance d along a polyline
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d <= l || i === pts.length - 1) { const k = l ? Math.min(1, d / l) : 0; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, Math.atan2(q[1] - p[1], q[0] - p[0])]; }
      d -= l;
    }
    return [...pts[0], 0];
  }
  const ptsD = (pts) => 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');

  function drawRoute() {
    if (!svg) return;
    halls();
    svg.setAttribute('width', WW); svg.setAttribute('height', WH);
    svg.setAttribute('viewBox', `0 0 ${WW} ${WH}`);
    const { X, Y, gx, gy } = HALL, x0 = X[0], x1 = X[X.length - 1], y0 = Y[0], y1 = Y[Y.length - 1];
    const lw = Math.min(gx, gy) * 0.62;
    let html = '<g class="halls">';
    for (const x of X) html += `<rect class="hall" x="${x - lw / 2}" y="${y0 - lw / 2}" width="${lw}" height="${y1 - y0 + lw}"/>`;
    for (const y of Y) html += `<rect class="hall" x="${x0 - lw / 2}" y="${y - lw / 2}" width="${x1 - x0 + lw}" height="${lw}"/>`;
    for (const x of X) html += `<path class="lane" d="M${x} ${y0}V${y1}"/>`;
    for (const y of Y) html += `<path class="lane" d="M${x0} ${y}H${x1}"/>`;
    html += '</g><g class="doors">';
    for (const st of stations) {   // a doorway in the middle of each wall
      const r = R[st.dataset.place], cx = r.x + r.w / 2, cy = r.y + r.h / 2, dw = 70;
      html += `<path class="doorway" d="M${cx - dw} ${r.y}H${cx + dw}M${cx - dw} ${r.y + r.h}H${cx + dw}M${r.x} ${cy - dw}V${cy + dw}M${r.x + r.w} ${cy - dw}V${cy + dw}"/>`;
    }
    html += '</g>';
    // the career route, oldest to now, walked along the hallways
    let route = [];
    for (let i = 0; i < TOUR.length - 1; i++) { const w = walk(TOUR[i], TOUR[i + 1]); route = route.concat(i ? w.slice(1) : w); }
    html += `<path class="leg" d="${ptsD(route)}"/>`;
    html += '<path class="trail" id="trail" d="M0 0"/>';
    svg.innerHTML = html;
  }

  /* ---------- the robot that drives you from room to room ---------- */
  rover = document.createElement('div');
  rover.className = 'rover'; rover.setAttribute('aria-hidden', 'true');
  rover.innerHTML = `<svg viewBox="-60 -60 120 120" width="120" height="120">
    <path class="cone" d="M18 0 L58 -26 L58 26 Z"/>
    <g class="chassis">
      <path class="base" d="M30 0 L-17 27 L-17 -27 Z" transform="scale(1.15)" stroke-linejoin="round"/>
      <rect class="wheel" x="26" y="-5" width="7" height="10" rx="2"/>
      <rect class="wheel" x="-27" y="20" width="10" height="7" rx="2" transform="rotate(-30 -22 24)"/>
      <rect class="wheel" x="-27" y="-27" width="10" height="7" rx="2" transform="rotate(30 -22 -24)"/>
      <rect class="body" x="-14" y="-15" width="26" height="30" rx="5"/>
      <path class="arm" d="M2 -15 L20 -22 L30 -14 M2 15 L20 22 L30 14"/>
      <circle class="grip" cx="31" cy="-13" r="3"/><circle class="grip" cx="31" cy="13" r="3"/>
      <rect class="head" x="8" y="-7" width="10" height="14" rx="2"/>
      <circle class="lens" cx="16" cy="0" r="2.6"/>
    </g></svg>`;
  document.body.append(rover);
  function drive(from, to, done, dir) {
    stop();
    const pts = walk(from, to), L = polyLen(pts);
    let t1 = fit(R[to]);
    if (dir === 'up') t1 = snapIn(to, { x: t1.x, y: -1e9, s: t1.s });
    const v = view(), cx = innerWidth / 2, cy = (v.t + v.b) / 2;
    const A = R[from], B = R[to];
    // keep whatever offset the current/target framing has from the room centre, blended over the trip
    const o0 = [(cx - x) / s - (A.x + A.w / 2), (cy - y) / s - (A.y + A.h / 2)];
    const o1 = [(cx - t1.x) / t1.s - (B.x + B.w / 2), (cy - t1.y) / t1.s - (B.y + B.h / 2)];
    const s0 = s, s1 = t1.s, sFly = Math.min(s0, s1, phone() ? 0.5 : ROOMY + 0.04);
    const dur = Math.max(620, Math.min(1150, 480 + L * 0.075)), t0 = performance.now();
    driving = to;
    const trail = svg?.querySelector('#trail');
    if (trail) { trail.setAttribute('d', ptsD(pts)); trail.style.strokeDasharray = `${L} ${L}`; trail.style.strokeDashoffset = L; trail.style.opacity = 1; }
    ex = ey = 0; acc = [0, 0]; pull('');
    document.body.classList.add('moving', 'driving');
    let heading = along(pts, 1)[2];
    const smooth = (k) => k * k * (3 - 2 * k);
    const stepF = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const u = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;   // ease in-out along the path
      const [px, py, ang] = along(pts, u * L);
      let da = ang - heading; da = Math.atan2(Math.sin(da), Math.cos(da)); heading += da * 0.25;
      s = k < 0.24 ? Math.exp(Math.log(s0) + (Math.log(sFly) - Math.log(s0)) * smooth(k / 0.24))
        : k > 0.76 ? Math.exp(Math.log(sFly) + (Math.log(s1) - Math.log(sFly)) * smooth((k - 0.76) / 0.24)) : sFly;
      const e = smooth(k), ox = o0[0] + (o1[0] - o0[0]) * e, oy = o0[1] + (o1[1] - o0[1]) * e;
      x = cx - (px + ox) * s; y = cy - (py + oy) * s;
      const fade = Math.min(1, Math.max(0, (k - 0.04) / 0.14), Math.max(0, (0.97 - k) / 0.14));
      rover.style.opacity = fade.toFixed(3);
      rover.style.transform = `translate(${cx + (-ox) * s}px,${cy + (-oy) * s}px) rotate(${heading}rad) scale(${(0.55 + 0.45 * Math.min(1, sFly / s)).toFixed(3)})`;
      if (trail) trail.style.strokeDashoffset = (L * (1 - u)).toFixed(1);
      if (k === 1) { x = t1.x; y = t1.y; s = t1.s; }
      apply();
      if (k < 1) anim = requestAnimationFrame(stepF);
      else {
        anim = 0; rover.style.opacity = 0; driving = null;
        document.body.classList.remove('moving', 'driving');
        if (trail) trail.style.opacity = 0;
        zoomVar(true); settle(); done?.();
        if (pending) { const d = Math.sign(pending); pending -= d; const n = STEPS[STEPS.indexOf(to) + d]; if (n) go(n, null, d < 0 ? 'up' : null); else pending = 0; }
      }
    };
    anim = requestAnimationFrame(stepF);
  }

  /* ---------- minimap ---------- */
  let mk = 1, mctx = mini?.getContext('2d');
  function sizeMini() {
    if (!mini) return;
    const w = 150, h = Math.round((w * WH) / WW), dpr = devicePixelRatio || 1;
    mini.style.height = h + 'px';
    mini.width = w * dpr; mini.height = h * dpr;
    mk = w / WW;
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function drawMini() {
    if (!mctx || !mini.offsetParent) return;
    const w = 150, h = (WH * mk);
    mctx.clearRect(0, 0, w, h);
    mctx.strokeStyle = 'rgba(255,106,61,.7)'; mctx.lineWidth = 1; mctx.setLineDash([2, 3]);
    mctx.beginPath();
    TOUR.forEach((p, i) => { const r = R[p], cx = (r.x + r.w / 2) * mk, cy = (r.y + r.h / 2) * mk; i ? mctx.lineTo(cx, cy) : mctx.moveTo(cx, cy); });
    mctx.stroke(); mctx.setLineDash([]);
    for (const st of stations) {
      const r = R[st.dataset.place], on = st === here;
      mctx.fillStyle = on ? 'rgba(255,106,61,.9)' : 'rgba(216,211,203,.28)';
      mctx.fillRect(r.x * mk, r.y * mk, r.w * mk, r.h * mk);
    }
    const [vx, vy] = toWorld(0, 56), [vx2, vy2] = toWorld(innerWidth, innerHeight);
    mctx.strokeStyle = '#fff'; mctx.lineWidth = 1.5;
    mctx.strokeRect(vx * mk, vy * mk, (vx2 - vx) * mk, (vy2 - vy) * mk);
  }
  if (mini) {
    let mdrag = false;
    const centerOn = (e, animate) => {
      const b = mini.getBoundingClientRect(), wx = (e.clientX - b.left) / mk, wy = (e.clientY - b.top) / mk;
      const v = view(), t = { s, x: (v.l + v.r) / 2 - wx * s, y: (v.t + v.b) / 2 - wy * s };
      if (animate) flyTo(t); else { stop(); x = t.x; y = t.y; apply(); }
    };
    mini.addEventListener('pointerdown', (e) => {
      hideHint();
      const b = mini.getBoundingClientRect(), wx = (e.clientX - b.left) / mk, wy = (e.clientY - b.top) / mk;
      const hit = stations.find((st) => { const r = R[st.dataset.place]; return wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h; });
      if (hit) { go(hit.dataset.place); return; }   // a room: go into it
      mdrag = true; mini.setPointerCapture(e.pointerId); centerOn(e, true);
    });
    mini.addEventListener('pointermove', (e) => { if (mdrag && e.buttons) centerOn(e, false); });
    mini.addEventListener('pointerup', () => { mdrag = false; settle(); });
  }

  /* ---------- start ---------- */
  measure();
  let lastW = innerWidth;
  new ResizeObserver(() => {
    const [cx, cy] = toWorld(innerWidth / 2, innerHeight / 2);
    const place = aim || (s >= ROOMY && here?.dataset.place);
    const old = place && R[place] ? { ...R[place] } : null;
    measure();
    if (anim) { refit = true; return; }   // mid-trip: finish it, then square up (settle)
    if (place && old) {   // layout changed: stay with your room, at the same spot inside it
      const nw = R[place];
      if (Math.abs(nw.w - old.w) > 1 || Math.abs(innerWidth - lastW) > 1) { const t = fit(nw); x = t.x; y = t.y; s = t.s; }
      else if (nw.x !== old.x || nw.y !== old.y || nw.h !== old.h) { const t = snapIn(place, { x: x + (old.x - nw.x) * s, y: y + (old.y - nw.y) * s, s }); x = t.x; y = t.y; }
      lastW = innerWidth; apply(); chrome();
      return;
    }
    else { s = clampS(s); x = innerWidth / 2 - cx * s; y = innerHeight / 2 - cy * s; }
    lastW = innerWidth;
    apply(); chrome();
  }).observe(world);
  addEventListener('resize', () => { measure(); apply(); });

  chrome();
  const h = location.hash;
  const target = h.startsWith('#more-') ? byPlace[h.slice(6)] && '#' + byPlace[h.slice(6)].id : h && h.length > 1 && document.querySelector(h)?.closest('.station') ? h : '';
  if (target) {
    const el = document.querySelector(target), st = el.closest('.station'), t = fit(R[st.dataset.place]);
    aim = st.dataset.place;
    x = t.x; y = t.y; s = t.s; apply();
    if (el !== st) requestAnimationFrame(() => reveal(el, true));
  } else {
    // open on Now, framed, with a slight settle-in
    const t = fit(R.now);
    aim = 'now';
    if (reduce) { x = t.x; y = t.y; s = t.s; apply(); }
    else {
      const v = view(), cx = innerWidth / 2, cy = (v.t + v.b) / 2, s0 = t.s * 0.94;
      s = s0; x = cx - ((cx - t.x) * s0) / t.s; y = cy - ((cy - t.y) * s0) / t.s; apply();
      requestAnimationFrame(() => { if (!anim && aim === 'now') flyTo(fit(R.now), settle, 700); });   // unless you've already scrolled on
    }
  }
  sense();   // know which room you're in from the first moment, not the first frame
})();

/* The site as one blueprint you move around: drag / scroll to pan, pinch / ⌘-scroll / buttons to zoom,
   and fly between rooms from the place list, the minimap, links or the keyboard.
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
  const hint = document.getElementById('maphint');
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
  function neighbours() {   // the room you reach going each way, from the layout itself
    NB = {};
    for (const a of stations) {
      const A = R[a.dataset.place], ac = [A.x + A.w / 2, A.y + A.h / 2], out = {};
      for (const [k, [dx, dy]] of Object.entries(DIRS)) {
        let best = null, bd = Infinity;
        for (const b of stations) {
          if (b === a) continue;
          const B = R[b.dataset.place], d = [B.x + B.w / 2 - ac[0], B.y + B.h / 2 - ac[1]];
          const along = d[0] * dx + d[1] * dy, perp = Math.abs(d[0] * dy - d[1] * dx);
          if (along > 0 && perp < along * 0.8 && along + perp < bd) { bd = along + perp; best = b.dataset.place; }
        }
        if (best) out[k] = best;
      }
      NB[a.dataset.place] = out;
    }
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
  const inRoom = () => (here && s >= ROOMY ? here.dataset.place : null);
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
  let anim = 0;
  const stop = () => { cancelAnimationFrame(anim); anim = 0; cancelAnimationFrame(glide); glide = 0; document.body.classList.remove('moving'); };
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
    if (document.querySelector('dialog[open]') || location.hash.startsWith('#more-')) return;
    const h = here ? '#' + here.id : '';
    if (location.hash !== h) history.replaceState(null, '', h || location.pathname + location.search);
  }

  /* ---------- go somewhere ---------- */
  function go(place, focusEl, dir) {
    if (place === 'all') { flyTo(overview(), settle); return; }
    const st = byPlace[place];
    if (!st) return;
    let t = fit(R[place]);
    if (dir === 'up') t = snapIn(place, { x: t.x, y: -1e9, s: t.s });   // coming up from below: arrive at its bottom
    flyTo(t, () => { if (focusEl && focusEl !== st) reveal(focusEl, true); });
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
  let drag = null, pinch = null, glide = 0, swallow = false, lastPointer = 0;
  map.addEventListener('dragstart', (e) => e.preventDefault());
  map.addEventListener('pointerdown', (e) => {
    lastPointer = performance.now();
    if (e.button > 0) return;
    if (e.pointerType === 'mouse' && e.target.closest('.sheet')) return;   // drag a robot sheet to orbit it instead
    stop();
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) drag = { room: inRoom(), sx: e.clientX, sy: e.clientY, x0: x, y0: y, moved: false, vx: 0, vy: 0, lt: e.timeStamp, lx: e.clientX, ly: e.clientY };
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
        const n = NB[start][dir];
        if (Math.max(Math.abs(ox), Math.abs(oy)) > 0.14 && n) go(n, null, dir);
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
  let wheelEnd = 0, wheelRoom = null, wheelLock = false, acc = [0, 0], ex = 0, ey = 0;
  const PULL = 150;
  const elastic = (a) => Math.sign(a) * Math.min(70, Math.abs(a) * 0.4);
  addEventListener('wheel', (e) => {
    if (!map.contains(e.target) || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(wheelDone, 220);
    if (wheelLock) return;   // swallow the rest of a trackpad fling after changing rooms
    stop(); hideHint();
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 18; dy *= 18; }
    if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    if (e.ctrlKey || e.metaKey) { zoomAt(e.clientX, e.clientY, Math.max(0.8, Math.min(1.25, Math.exp(-dy * 0.01)))); return; }
    const room = wheelRoom || inRoom();
    if (!room) { x -= dx; y -= dy; apply(); return; }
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
    const n = NB[room][dir];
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
  if (hint) hint.textContent = matchMedia('(pointer:coarse)').matches ? 'Swipe to the next room · pinch to zoom' : 'Scroll or use the arrows to move between rooms';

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
      let n = p && NB[p]?.[d], label = n ? NAME[n] : '', more = false;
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
  let routePath = null, routeLen = 0;
  function doorLeg(a, b) {   // an elbowed line from room a's facing wall to room b's, through both centres
    const A = R[a], B = R[b];
    const ac = [A.x + A.w / 2, A.y + A.h / 2], bc = [B.x + B.w / 2, B.y + B.h / 2];
    if (Math.abs(ac[1] - bc[1]) < Math.abs(ac[0] - bc[0])) {
      const r = ac[0] < bc[0], x1 = r ? A.x + A.w : A.x, x2 = r ? B.x : B.x + B.w, xm = (x1 + x2) / 2;
      return { d: `M${x1} ${ac[1]}H${xm}V${bc[1]}H${x2}`, p: [x1, ac[1]], q: [x2, bc[1]], ac, bc };
    }
    const dn = ac[1] < bc[1], y1 = dn ? A.y + A.h : A.y, y2 = dn ? B.y : B.y + B.h, ym = (y1 + y2) / 2;
    return { d: `M${ac[0]} ${y1}V${ym}H${bc[0]}V${y2}`, p: [ac[0], y1], q: [bc[0], y2], ac, bc };
  }
  function drawRoute() {
    if (!svg) return;
    svg.setAttribute('width', WW); svg.setAttribute('height', WH);
    svg.setAttribute('viewBox', `0 0 ${WW} ${WH}`);
    let html = '', full = '';
    for (let i = 0; i < TOUR.length - 1; i++) {
      const L = doorLeg(TOUR[i], TOUR[i + 1]);
      html += `<path class="leg" d="${L.d}"/><circle class="door" cx="${L.p[0]}" cy="${L.p[1]}" r="7"/><circle class="door" cx="${L.q[0]}" cy="${L.q[1]}" r="7"/>`;
      full += (i ? `L${L.ac[0]} ${L.ac[1]}` : `M${L.ac[0]} ${L.ac[1]}`) + `L${L.p[0]} ${L.p[1]}` + L.d.replace(/^M[^HV]+/, '') + `L${L.bc[0]} ${L.bc[1]}`;
    }
    for (const [a, b] of [['now', 'papers'], ['papers', 'contact']]) html += `<path class="branch" d="${doorLeg(a, b).d}"/>`;
    html += `<path class="trip" d="${full}" fill="none" stroke="none"/>`;
    svg.innerHTML = html;
    routePath = svg.querySelector('.trip');
    routeLen = routePath.getTotalLength();
  }
  // a little robot drives the route, room to room, in the order it happened
  let tripT = 0, lastT = 0;
  function drive(now) {
    const dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
    if (routePath && routeLen) {
      tripT = (tripT + dt * 260) % (routeLen + 600);   // px per second; a pause at the end
      const at = Math.min(routeLen, tripT);
      const p = routePath.getPointAtLength(at);
      const sx = p.x * s + x, sy = p.y * s + y;
      if (sx < -80 || sy < -80 || sx > innerWidth + 80 || sy > innerHeight + 80) { requestAnimationFrame(drive); return; }   // off screen: skip the work
      const q = routePath.getPointAtLength(Math.min(routeLen, at + 4));
      const ang = at >= routeLen ? 0 : Math.atan2(q.y - p.y, q.x - p.x);
      bot.style.transform = `translate(${p.x}px,${p.y}px) rotate(${ang}rad)`;
    }
    requestAnimationFrame(drive);
  }
  if (bot) {
    if (reduce) requestAnimationFrame(() => { if (routePath) { const p = routePath.getPointAtLength(routeLen * 0.9); bot.style.transform = `translate(${p.x}px,${p.y}px)`; } });
    else requestAnimationFrame(drive);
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
    const place = here?.dataset.place;
    measure();
    if (place && Math.abs(innerWidth - lastW) > 40) { const t = fit(R[place]); x = t.x; y = t.y; s = t.s; }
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
    x = t.x; y = t.y; s = t.s; apply();
    if (el !== st) requestAnimationFrame(() => reveal(el, true));
  } else {
    // open on Now, framed, with a slight settle-in
    const t = fit(R.now);
    if (reduce) { x = t.x; y = t.y; s = t.s; apply(); }
    else {
      const v = view(), cx = innerWidth / 2, cy = (v.t + v.b) / 2, s0 = t.s * 0.94;
      s = s0; x = cx - ((cx - t.x) * s0) / t.s; y = cy - ((cy - t.y) * s0) / t.s; apply();
      requestAnimationFrame(() => flyTo(t, settle, 700));
    }
  }
})();
